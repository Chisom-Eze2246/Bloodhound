-- Bloodhound: M2 Gmail scan
-- Run in the Supabase SQL editor of Bloodhound's OWN project, after 20261218000000_init.sql. Safe to re-run.
--
-- What this adds:
--   * gmail_tokens and oauth_states: service-role only. The browser can't read or write them.
--   * scan_runs: progress of a scan, so it can run in chunks and resume.
--   * merchant_key on subscriptions/charges/usage_signals: a stable key per service (merchant slug,
--     or sender domain / name for services we don't know yet), so rescans update instead of duplicating.
--   * account_events: cancellation confirmations found in the inbox (headers only).
--   * 'dismissed' subscription status: users hide a subscription instead of deleting it,
--     so the next rescan doesn't bring it back.
--   * Seed rows for the merchants the scanner knows (must match supabase/functions/_shared/scan/merchants.ts).

-- ---------------------------------------------------------------------------
-- Locked tables: RLS on, no policies, no grants. Only the service role (Edge Functions) gets in.
-- ---------------------------------------------------------------------------
create table if not exists public.gmail_tokens (
  connection_id uuid primary key references public.connections (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  refresh_token_enc text not null,    -- AES-GCM ciphertext (base64); the key is an Edge Function secret
  iv text not null,                   -- AES-GCM nonce (base64)
  scope text not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.oauth_states (
  state text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  code_verifier text not null,        -- PKCE
  expires_at timestamptz not null default now() + interval '10 minutes'
);

alter table public.gmail_tokens enable row level security;
alter table public.oauth_states enable row level security;
revoke all on public.gmail_tokens from anon, authenticated;
revoke all on public.oauth_states from anon, authenticated;

-- ---------------------------------------------------------------------------
-- scan_runs: one row per scan. The owner can read progress; only the scanner writes.
-- ---------------------------------------------------------------------------
create table if not exists public.scan_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  connection_id uuid not null references public.connections (id) on delete cascade,
  status text not null default 'running' check (status in ('running', 'done', 'error')),
  query text not null,                -- the Gmail search used, kept so a resumed run uses the same one
  page_token text,
  messages_seen integer not null default 0,
  receipts_found integer not null default 0,
  error text,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists scan_runs_user_idx on public.scan_runs (user_id, started_at desc);
alter table public.scan_runs enable row level security;
drop policy if exists "own scan runs read" on public.scan_runs;
create policy "own scan runs read" on public.scan_runs for select using (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- connections: room for an error message the dashboard can show
-- ---------------------------------------------------------------------------
alter table public.connections add column if not exists last_error text;

-- ---------------------------------------------------------------------------
-- merchant_key everywhere the scanner groups by service
-- ---------------------------------------------------------------------------
alter table public.subscriptions add column if not exists merchant_key text;
update public.subscriptions s
   set merchant_key = coalesce((select m.slug from public.merchants m where m.id = s.merchant_id), 'id:' || s.id::text)
 where s.merchant_key is null;
alter table public.subscriptions alter column merchant_key set not null;
create unique index if not exists subscriptions_user_merchant_key on public.subscriptions (user_id, merchant_key);

alter table public.charges add column if not exists merchant_key text;
alter table public.charges add column if not exists label text;       -- service name as the email gave it
alter table public.charges add column if not exists plan text;
alter table public.charges add column if not exists cycle_hint text;
alter table public.charges drop constraint if exists charges_cycle_hint_check;
alter table public.charges add constraint charges_cycle_hint_check
  check (cycle_hint is null or cycle_hint in ('weekly', 'monthly', 'yearly'));
create index if not exists charges_user_key_idx on public.charges (user_id, merchant_key, charged_at);

alter table public.usage_signals add column if not exists merchant_key text;
alter table public.usage_signals add column if not exists source_ref text;   -- Gmail message id, never content
create unique index if not exists usage_signals_user_ref on public.usage_signals (user_id, signal_type, source_ref);

-- ---------------------------------------------------------------------------
-- account_events: things the inbox tells us about an account besides charges and usage
-- ---------------------------------------------------------------------------
create table if not exists public.account_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  merchant_key text not null,
  kind text not null check (kind in ('cancel_confirm')),
  seen_at timestamptz not null,
  source_ref text not null,           -- Gmail message id, never content
  created_at timestamptz not null default now(),
  unique (user_id, kind, source_ref)
);
alter table public.account_events enable row level security;
drop policy if exists "own account events read" on public.account_events;
create policy "own account events read" on public.account_events for select using (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- Dismiss instead of delete
-- ---------------------------------------------------------------------------
alter table public.subscriptions drop constraint if exists subscriptions_status_check;
alter table public.subscriptions add constraint subscriptions_status_check
  check (status in ('active', 'cancelled', 'dismissed'));
drop policy if exists "own subscriptions delete" on public.subscriptions;
revoke delete on public.subscriptions from authenticated;

-- ---------------------------------------------------------------------------
-- Known merchants. Keep in step with KNOWN_MERCHANTS in supabase/functions/_shared/scan/merchants.ts
-- (a unit test checks the slugs match).
-- ---------------------------------------------------------------------------
insert into public.merchants (slug, name, domain, category, color) values
  ('netflix',    'Netflix',              'netflix.com',    'Streaming', '#b20710'),
  ('spotify',    'Spotify',              'spotify.com',    'Music',     '#1a8f47'),
  ('adobe',      'Adobe Creative Cloud', 'adobe.com',      'Software',  '#c4210f'),
  ('hbomax',     'HBO Max',              'hbomax.com',     'Streaming', '#4b2bb5'),
  ('duolingo',   'Duolingo',             'duolingo.com',   'Learning',  '#3f8a00'),
  ('hellofresh', 'HelloFresh',           'hellofresh.com', 'Food',      '#5a8a1f'),
  ('icloud',     'iCloud+',              'apple.com',      'Storage',   '#1f6fd1'),
  ('chatgpt',    'ChatGPT',              'openai.com',     'Software',  '#0d7a63'),
  ('headspace',  'Headspace',            'headspace.com',  'Wellness',  '#d6561f')
on conflict (slug) do update
  set name = excluded.name, domain = excluded.domain, category = excluded.category, color = excluded.color;
