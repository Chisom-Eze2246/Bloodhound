# Bloodhound

**Sniff out the subscriptions quietly draining your bank account.**

Bloodhound scans your inbox (and later, bank activity), finds forgotten, unused and price-hiked
subscriptions, shows what they really cost you, and drafts a ready-to-send cancellation email.

This repo is currently a **front-end prototype**: plain HTML, CSS and JS, no build step, running on
demo data. Nothing connects to Gmail or a bank yet.

## Run it

Open `index.html` in a browser, or serve the folder:

```bash
python3 -m http.server 8000
```

Then visit http://localhost:8000.

## What's in the prototype

| File | What it does |
|---|---|
| `index.html` | Landing page, scan view, dashboard view, cancellation modal |
| `styles.css` | Dark fintech theme (tokens below), responsive down to phones |
| `app.js` | Demo data (10 subscriptions), flag rules, simulated scan, dashboard, filters and search, cancellation drafts with copy and mailto, mark as cancelled (saved in localStorage) |

Demo flags: **Unused** (Adobe 4 months, gym 7 months), **Forgotten** (HBO Max, Duolingo),
**Price ↑** (HelloFresh +17%). Reset the demo with `localStorage.removeItem('bloodhound-demo-v1')`.

## Flag rules (`computeFlags` in app.js)

| Flag | Rule |
|---|---|
| `unused` | No usage signal for 60+ days |
| `forgotten` | Renews within 7 days and no usage for 30+ days (and not already unused) |
| `priceup` | Current charge more than 10% above the historical average |
| `duplicate` | Later: two subscriptions in the same category with overlapping use |

"Wasted per year" counts the full cost of unused and forgotten subscriptions, and only the
increase for price-up ones.

## Design tokens

bg `#0b0f14` · panel `#141a22` · panel2 `#1a222d` · border `#26303c` · text `#e8eef4` ·
muted `#8b98a5` · accent `#a3e635` · warn `#fbbf24` · danger `#f87171` · radius 14px ·
system font stack · max width 960px.

## Gap to production

- **No real data.** Needs Google OAuth with the read-only Gmail scope, a receipt parser, and
  recurring-charge detection. The restricted Gmail scope requires Google's security assessment
  before public launch (up to 100 test users before that).
- **"Unused" is a guess.** Usage signals from email alone are weak. Copy should say "looks unused".
- **Cancellation guides are demo text.** Each one needs checking against the service's real flow,
  plus real support addresses, before it ships.
- **No backend, accounts, payments or alerts.**

## Milestones

1. **M0** Static prototype (this repo)
2. **M1** Real app shell: auth, database schema, same design
3. **M2** Gmail scan: OAuth, receipt search, parser for the top services, recurrence detection
4. **M3** Flag engine on real data, with tests
5. **M4** Cancellation guide library plus public SEO pages (`/cancel/<service>`)
6. **M5** Privacy: data minimization, plain-language policy, delete my data, Google verification
7. **M6** Payments (one-time cleanup report or monthly monitoring)
8. **M7** Monitoring: scheduled rescans, renewal and price-increase alerts
9. **M8** Optional bank connection for charges with no email receipt
