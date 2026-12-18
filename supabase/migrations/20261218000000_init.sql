-- Bloodhound: initial schema (M1)
-- Run in the Supabase SQL editor of Bloodhound's OWN project. Safe to re-run.
--
-- Privacy rules baked in:
--   * We store extracted facts (service, amount, dates), never email bodies.
--   * charges.source_ref holds a message/transaction id only, so a charge can be traced without keeping content.
--   * OAuth tokens never live in tables the browser can read. M2 adds a service-role-only table for them.
--   * Every user table has row level security: people only ever see their own rows.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- profiles: one row per user, created automatically on sign-up
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  display_name text,
  plan text not null default 'free' check (plan in ('free', 'paid')),
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, display_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- merchants: known services (shared, read-only for users)
-- ---------------------------------------------------------------------------
create table if not exists public.merchants (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  domain text,
  category text,
  color text,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- cancellation_guides: per-service how-to (shared, public; the SEO pages in M4)
-- ---------------------------------------------------------------------------
create table if not exists public.cancellation_guides (
  slug text primary key,
  merchant_id uuid references public.merchants (id) on delete cascade,
  contact text not null,
  email text,
  steps jsonb not null default '[]'::jsonb,
  written_notice boolean not null default false,
  last_verified date,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- connections: which inboxes/banks a user connected (no tokens here)
-- ---------------------------------------------------------------------------
create table if not exists public.connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  provider text not null check (provider in ('gmail', 'bank')),
  account_label text,
  scope text,
  status text not null default 'active' check (status in ('active', 'revoked', 'error')),
  last_scan_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, provider, account_label)
);

-- ---------------------------------------------------------------------------
-- subscriptions: one row per recurring charge we found
-- ---------------------------------------------------------------------------
create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  merchant_id uuid references public.merchants (id) on delete set null,
  name text not null,
  plan text,
  category text,
  amount numeric(10, 2) not null check (amount >= 0),
  currency text not null default 'USD',
  cycle text not null default 'monthly' check (cycle in ('weekly', 'monthly', 'yearly')),
  avg_amount numeric(10, 2),          -- average of earlier charges, for price-increase detection
  first_seen_at timestamptz,
  last_charge_at timestamptz,
  next_renewal date,
  last_used_at timestamptz,           -- latest usage signal; null = we don't know
  status text not null default 'active' check (status in ('active', 'cancelled')),
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists subscriptions_user_idx on public.subscriptions (user_id);

-- ---------------------------------------------------------------------------
-- charges: individual payments behind a subscription
-- ---------------------------------------------------------------------------
create table if not exists public.charges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  subscription_id uuid references public.subscriptions (id) on delete cascade,
  merchant_id uuid references public.merchants (id) on delete set null,
  amount numeric(10, 2) not null,
  currency text not null default 'USD',
  charged_at timestamptz not null,
  source text not null check (source in ('email', 'bank')),
  source_ref text,                    -- Gmail message id or bank transaction id, never content
  created_at timestamptz not null default now(),
  unique (user_id, source, source_ref)
);
create index if not exists charges_sub_idx on public.charges (subscription_id, charged_at);

-- ---------------------------------------------------------------------------
-- usage_signals: evidence someone still uses a service (login emails, weekly summaries...)
-- ---------------------------------------------------------------------------
create table if not exists public.usage_signals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  subscription_id uuid references public.subscriptions (id) on delete cascade,
  merchant_id uuid references public.merchants (id) on delete set null,
  signal_type text not null,
  seen_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists usage_signals_sub_idx on public.usage_signals (subscription_id, seen_at desc);

-- ---------------------------------------------------------------------------
-- alerts: renewal and price-increase alerts we sent (M7)
-- ---------------------------------------------------------------------------
create table if not exists public.alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  subscription_id uuid references public.subscriptions (id) on delete cascade,
  type text not null check (type in ('renewal', 'priceup')),
  sent_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- updated_at upkeep
-- ---------------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
drop trigger if exists subscriptions_touch on public.subscriptions;
create trigger subscriptions_touch before update on public.subscriptions
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.merchants enable row level security;
alter table public.cancellation_guides enable row level security;
alter table public.connections enable row level security;
alter table public.subscriptions enable row level security;
alter table public.charges enable row level security;
alter table public.usage_signals enable row level security;
alter table public.alerts enable row level security;

-- Shared reference data: anyone can read, only the service role writes.
drop policy if exists "merchants readable" on public.merchants;
create policy "merchants readable" on public.merchants for select using (true);
drop policy if exists "guides readable" on public.cancellation_guides;
create policy "guides readable" on public.cancellation_guides for select using (true);

-- Profiles: read and edit your own (plan changes come from the server, see below).
drop policy if exists "own profile read" on public.profiles;
create policy "own profile read" on public.profiles for select using (auth.uid() = id);
drop policy if exists "own profile update" on public.profiles;
create policy "own profile update" on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);
-- Users can change their display name, but never their own plan.
revoke update on public.profiles from authenticated;
grant update (display_name) on public.profiles to authenticated;

-- Subscriptions: read your own; update only the cancel status. The scanner (service role) writes the rest.
drop policy if exists "own subscriptions read" on public.subscriptions;
create policy "own subscriptions read" on public.subscriptions for select using (auth.uid() = user_id);
drop policy if exists "own subscriptions update" on public.subscriptions;
create policy "own subscriptions update" on public.subscriptions for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "own subscriptions delete" on public.subscriptions;
create policy "own subscriptions delete" on public.subscriptions for delete using (auth.uid() = user_id);
revoke update on public.subscriptions from authenticated;
grant update (status, cancelled_at) on public.subscriptions to authenticated;

-- The rest: read-only for the owner.
drop policy if exists "own connections read" on public.connections;
create policy "own connections read" on public.connections for select using (auth.uid() = user_id);
drop policy if exists "own charges read" on public.charges;
create policy "own charges read" on public.charges for select using (auth.uid() = user_id);
drop policy if exists "own signals read" on public.usage_signals;
create policy "own signals read" on public.usage_signals for select using (auth.uid() = user_id);
drop policy if exists "own alerts read" on public.alerts;
create policy "own alerts read" on public.alerts for select using (auth.uid() = user_id);
