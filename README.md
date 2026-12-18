# Bloodhound

**Sniff out the subscriptions quietly draining your bank account.**

Bloodhound scans your inbox (and later, bank activity), finds forgotten, unused and price-hiked
subscriptions, shows what they really cost you, and drafts a ready-to-send cancellation email.

## Status: M1 (app shell)

- React + TypeScript + Vite app with real URLs: `/`, `/demo/scan`, `/demo`, `/signin`, `/dashboard`, `/scan`
- **Demo mode** (no account): sample data, simulated scan, full dashboard and cancellation drafts
- **Accounts** with Supabase: Google sign-in and email sign-in links
- **Database schema** with row level security (`supabase/migrations/`)
- Signed-in dashboard reads the user's own subscriptions, connects Gmail (read-only), runs the live scan
  (`/scan`), rescans, disconnects, and hides "not a subscription" rows for good
- Flag rules, money maths, row mapping and drafts covered by unit tests

The original static prototype is kept in `prototype/` for reference.

## Run it

```bash
npm install
npm run dev
```

Without a `.env`, the app runs in **demo-only mode** (sign-in hidden, `/dashboard` goes to the demo).

Other commands: `npm run typecheck`, `npm test`, `npm run build`.

## Setting up the backend (one time)

1. Create a **new** Supabase project for Bloodhound (don't share one with another app).
2. In its SQL editor, run each file in `supabase/migrations/`, oldest first (they're safe to re-run).
3. Authentication > URL Configuration: set Site URL to your deployed URL and add
   `http://localhost:5173/dashboard` and `https://<your-domain>/dashboard` to Redirect URLs.
4. Authentication > Providers > Google: turn on, paste a Google OAuth client id and secret
   (Google Cloud Console > APIs & Services > Credentials; authorized redirect URI is
   `https://<project-ref>.supabase.co/auth/v1/callback`). Email sign-in links work without this.
5. Copy `.env.example` to `.env` and fill in the project URL and publishable (anon) key.
   On Vercel, add the same two variables and redeploy.

### Gmail scan (Edge Functions)

1. Google Cloud Console, same project as the sign-in client is fine:
   - APIs & Services > Library: enable the **Gmail API**.
   - OAuth consent screen > Data access: add `.../auth/gmail.readonly`. Add yourself under Test users
     (up to 100 until Google's security assessment, M5).
   - Credentials > your OAuth client > Authorized redirect URIs: add
     `https://<project-ref>.supabase.co/functions/v1/gmail-connect-callback`.
2. Set the function secrets and deploy (from the repo root):

   ```bash
   npx supabase login
   npx supabase link --project-ref <project-ref>
   npx supabase secrets set GOOGLE_CLIENT_ID=... GOOGLE_CLIENT_SECRET=... APP_URL=https://<your-domain>
   npx supabase secrets set TOKEN_ENC_KEY=$(openssl rand -base64 32)
   npx supabase functions deploy
   ```

   `ALLOWED_ORIGINS` (optional, comma separated) lets other origins call the functions,
   e.g. `http://localhost:5173` for local dev. Keep `TOKEN_ENC_KEY` safe: losing it means everyone reconnects Gmail.

| Function | Who calls it | What it does |
|---|---|---|
| `gmail-connect-start` | signed-in app | Returns Google's consent URL (read-only Gmail, PKCE) |
| `gmail-connect-callback` | Google | Saves the encrypted refresh token, redirects to `/dashboard?gmail=connected` |
| `gmail-scan` | signed-in app, in a loop | Reads one page of mail per call; on the last page rebuilds subscriptions |
| `gmail-disconnect` | signed-in app | Revokes access at Google and deletes the token. Found subscriptions stay |

## Project layout

```
src/lib/flags.ts       the product rules: computeFlags, monthlyCost, yearlyWaste, totals (+ tests)
src/lib/store.ts       demoStore (localStorage) and liveStore (Supabase), row mapping (+ tests)
src/lib/draft.ts       cancellation email builder
src/lib/auth.tsx       Supabase auth context (Google, email link)
src/data/demo.ts       demo subscriptions
src/data/guides.ts     cancellation guides (DEMO TEXT, not yet verified)
src/lib/gmail.ts       browser side of Gmail: connect, scan loop, disconnect (+ tests)
src/pages/             Landing, Scan (demo), LiveScan, Dashboard (demo/live), SignIn
src/components/        TopBar, SubRow, CancelSheet, Pill, Toast, Logo
supabase/migrations/   SQL to run in Supabase, oldest first
supabase/functions/     Edge Functions: gmail-connect-start, gmail-connect-callback, gmail-scan, gmail-disconnect
supabase/functions/_shared/scan/  M2 scan logic: Gmail query, header triage, receipt parsing,
                       recurrence detection (pure TS, runs in Edge Functions and Vitest)
prototype/             the original static HTML/CSS/JS demo
```

## Flag rules (`src/lib/flags.ts`)

| Flag | Rule |
|---|---|
| `unused` | No usage signal for 60+ days |
| `forgotten` | Renews within 7 days and no usage for 30+ days (and not already unused) |
| `priceup` | Current charge more than 10% above the average of earlier charges |
| `duplicate` | Later: two subscriptions in the same category with overlapping use |

With no usage signal at all, nothing is flagged unused or forgotten: we don't accuse without evidence.
"Wasted per year" counts the full cost of unused and forgotten subscriptions, and only the increase for price-up ones.

## Data model

| Table | Purpose |
|---|---|
| `profiles` | One per user, made on sign-up. `plan` is free/paid and only the server can change it |
| `merchants` | Known services (shared, read-only) |
| `cancellation_guides` | Per-service how-to (shared, public, for the SEO pages) |
| `connections` | Which inboxes/banks a user connected. No tokens in this table |
| `subscriptions` | One per recurring charge. Users can only change `status` / `cancelled_at` |
| `charges` | Individual payments; `source_ref` is a message or transaction id, never content |
| `usage_signals` | Evidence of use (login emails, weekly summaries) |
| `alerts` | Renewal and price-increase alerts sent |

## Design tokens

bg `#0b0f14` · panel `#141a22` · panel2 `#1a222d` · border `#26303c` · text `#e8eef4` ·
muted `#8b98a5` · accent `#a3e635` · warn `#fbbf24` · danger `#f87171` · radius 14px ·
system font stack · max width 960px.

## Milestones

1. ~~**M0** Static prototype~~ (in `prototype/`)
2. **M1** App shell: auth, database schema, same design ← here
3. **M2** Gmail scan: read-only OAuth, receipt search, parser for the top services, recurrence detection
   (built; needs a first run against a real inbox to tune the parsers)
4. **M3** Flag engine on real data (rules already tested)
5. **M4** Cancellation guide library plus public SEO pages (`/cancel/<service>`)
6. **M5** Privacy: plain-language policy, delete my data, Google security verification for the Gmail scope
7. **M6** Payments (one-time cleanup report or monthly monitoring)
8. **M7** Monitoring: scheduled rescans, renewal and price-increase alerts
9. **M8** Optional bank connection for charges with no email receipt

## Known gaps

- The Gmail scan hasn't run against a real inbox yet: expect parser fixes once it does.
  The restricted Gmail scope needs Google's security assessment before public launch.
- Usage evidence is sign-in alerts only, so real accounts rarely get unused/forgotten flags yet.
- Cancellation guides are demo text and must be verified per service before launch.
- No privacy policy page, account deletion or payments yet.
