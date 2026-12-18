# CLAUDE.md: Bloodhound

Subscription finder: scans a user's inbox (later bank activity), flags forgotten, unused and
price-increased subscriptions, shows the true monthly cost, and drafts cancellation emails.
Tagline: "Sniff out the subscriptions quietly draining your bank account."
Target user: young professionals 25 to 35 who use Gmail.

## Stack
React 19 + TypeScript + Vite, react-router (real URLs), plain CSS in `src/styles.css`
(no Tailwind), Supabase for auth and database, Vitest. Deploy on Vercel (`vercel.json` SPA rewrite).
Env: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`. Without them the app runs demo-only.

**Bloodhound needs its own Supabase project.** Never point it at another app's project. The
Supabase project connected to Claude Code sessions (`cqxicmmgmntmnehygsbi`) is unrelated: never
run Bloodhound queries or migrations against it.

## Commands
- `npm run dev` · `npm run typecheck` (0 errors) · `npm test` · `npm run build`

## Where things are
- `src/lib/flags.ts`: the product rules. Change thresholds only in `RULES`, and update tests.
- `src/lib/store.ts`: `demoStore` (localStorage) and `liveStore` (Supabase) behind one interface.
- `src/data/guides.ts`: cancellation guides. Demo text until each is verified.
- `supabase/functions/`: Gmail Edge Functions (Deno). Pure logic in `_shared/` is tested with Vitest;
  `_shared/runtime.ts` and `connection.ts` are Deno-only (check with `deno check`).
- `supabase/migrations/`: SQL, run in the Supabase SQL editor, oldest first, idempotent.
- `prototype/`: original static demo, reference only. Don't edit.

## Rules
- Privacy first: Gmail scope is read-only (`gmail.readonly`), asked for in a separate "Connect
  Gmail" step, never at sign-in. Store extracted facts (service, amount, dates, message ids),
  never email bodies. OAuth tokens only in service-role tables the browser can't read.
- Every user table has RLS. Users can't change their own `plan` or subscription amounts.
- No affiliate offers or referral bounties, ever.
- Don't flag without evidence: missing usage data means no unused/forgotten flag.
- Never put a support email address in a guide unless it's verified.
- Design: dark theme tokens in `:root` of `src/styles.css`, accent lime `#a3e635`, radius 14px,
  system font, max width 960px, card layout, flag pills. Keep text contrast at 4.5:1 or better.
- Tone: sharp and a bit playful ("sniff out", "wasting", "forgotten"), no corporate speak, no em dashes.
- Never commit `.env`, tokens or keys.
