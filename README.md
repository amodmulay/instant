# Kiesel Instant

Turn any photo into an instant-film style print. A static PWA: photos are processed in the browser and never uploaded.

## Layout
- `index.html`, `app.js`, `sw.js`, `manifest.webmanifest`, icons: the app
- Opening screen: `#splash` in `index.html`, with Kiesel from the [kiesel-mascot](https://github.com/amodmulay/kiesel-mascot) skill. Shows on every load until Start.
- `impressum.html`: legal notice and privacy contact; keep in step with `config.js`
- `version.js`: bump on every release (drives footer + offline cache)
- `sponsors.js`: sponsor ids/names/logos (splash + editor band); `config.js`: analytics endpoint, operator/contact
- `api/`: Vercel functions (`e` events, `c` counted sponsor click, `r` report data); `report.html`: report page
- `supabase/001_instant_analytics.sql`: private `instant` schema + RPC functions

## Deploy (Vercel + Supabase)
Env vars on the Vercel project: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `ANALYTICS_SALT` (random string).

## Reports
Open `/report.html#<token>`. The admin token sees everything; a sponsor token sees only that sponsor.
Create a sponsor token (SQL editor), then give the sponsor `https://<host>/report.html#<token>`:
```sql
update instant.sponsors set token_hash = encode(extensions.digest('<token>','sha256'),'hex'), url = 'https://sponsor.example' where id = 'sponsor-1';
```
