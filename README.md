# GA4 realtime dashboard

One page that signs in to your Google account, finds every GA4 property you can see, and shows how many people are on each one right now, with a combined total. It updates every 30 seconds without reloading.

- **Overview:** total live users, a card per property with its count, a one-hour sparkline and the change against 5 minutes ago. Search, sort (most users, name, biggest change), filter by account, hide properties with 0 users, grid or table view, pause.
- **Property detail:** live users, views, events and key events for the last 30 minutes, users per minute, top pages and screens, countries, devices and events, and a link to the property's realtime report in Google Analytics.
- **Settings:** connected Google account (reconnect, disconnect), switch properties on or off, sync the property list, refresh interval (30 s, 1 min, 2 min).

Stack: NestJS (TypeScript) backend, React + Vite + Tailwind + Recharts front end, Supabase Postgres for storage.

```
ga-dashboard/
├─ server/                 NestJS API, Google OAuth, poller, SSE
│  ├─ src/
│  │  ├─ auth/             Google sign-in routes, session cookie, guard
│  │  ├─ api/              /api routes (overview, stream, detail, properties, settings)
│  │  ├─ google/           OAuth client, Admin API + Data API REST client
│  │  ├─ realtime/         poller, backoff, property sync, detail breakdowns
│  │  └─ store/            Postgres store and in-memory store
│  ├─ scripts/demo.ts      demo mode with made-up data
│  └─ test/                Jest unit and HTTP tests
├─ web/                    React front end
└─ supabase/migrations/    SQL schema
```

## 1. See it first with made-up data (2 minutes)

Needs Node.js 20 or newer. Nothing here talks to Google.

```bash
npm run install:all
npm run demo
```

Open http://localhost:3000 and click **Sign in with Google**. In demo mode the button signs you straight in as a demo user with seven sample properties whose counts move every 30 seconds.

## 2. Google Cloud setup (about 15 minutes, once)

Do this in your own Google Cloud account at https://console.cloud.google.com.

1. **Create a project.** Top bar project picker → **New project** → name it, for example `ga-realtime-dashboard` → **Create**, then select it.
2. **Turn on the two Analytics APIs.** **APIs & Services → Library**, search for and **Enable** each:
   - **Google Analytics Admin API** (lists your accounts and properties)
   - **Google Analytics Data API** (realtime counts)
3. **Set up the consent screen.** Open **Google Auth Platform** (in older consoles: **APIs & Services → OAuth consent screen**) → **Get started**:
   - App name, your support email, Audience **External**, your contact email, accept the policy, **Create**.
   - **Data Access → Add or remove scopes**: add `.../auth/analytics.readonly` (search "analytics.readonly"), plus `openid`, `.../auth/userinfo.email` and `.../auth/userinfo.profile`. **Update → Save**.
   - **Audience:** either add your Google email under **Test users** (simple, but Google expires refresh tokens after 7 days in Testing, so you sign in again weekly), or click **Publish app** to put it **In production**. For an app only you use, Google exempts it from verification; you'll see an "unverified app" warning on sign-in, click **Advanced → Go to (app name)**. Opening it to clients or teammates later needs Google's sensitive-scope verification (see "Opening it to other people" below).
4. **Create the OAuth client.** **Google Auth Platform → Clients → Create client** (older: **Credentials → Create credentials → OAuth client ID**):
   - Application type: **Web application**
   - Authorized JavaScript origins: `http://localhost:5173` (and later your real address, e.g. `https://live.example.com`)
   - Authorized redirect URIs: `http://localhost:5173/auth/google/callback` (and later `https://live.example.com/auth/google/callback`)
   - **Create**, then copy the **Client ID** and **Client secret** into `server/.env` (next step). Keep the secret private.

The browser only ever talks to one address (Vite's dev server forwards `/api` and `/auth` to NestJS), so the redirect URI uses port 5173 in development.

## 3. Configure and run

```bash
cp server/.env.example server/.env
cd server
npm run gen:key            # paste the output as TOKEN_ENCRYPTION_KEY
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"   # paste as SESSION_SECRET
```

Fill in `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `ALLOWED_EMAILS` (your Google email, so nobody else can sign in to your dashboard).

| Variable | Required | What it is |
| --- | --- | --- |
| `APP_URL` | yes | Where the browser opens the dashboard. `http://localhost:5173` in development. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | yes | From the OAuth client in step 2. |
| `GOOGLE_REDIRECT_URI` | yes | Must match the client's redirect URI exactly. Defaults to `APP_URL/auth/google/callback`. |
| `SESSION_SECRET` | yes | 32+ random characters; signs the login cookie. |
| `TOKEN_ENCRYPTION_KEY` | yes | 32 bytes, base64 (`npm run gen:key`); encrypts Google refresh tokens at rest with AES-256-GCM. |
| `DATABASE_URL` | no | Postgres connection string. Empty means in-memory storage, lost on restart. |
| `ALLOWED_EMAILS` | recommended | Comma-separated Google emails allowed to sign in. Empty allows any Google account. |
| `POLL_CONCURRENCY` | no | Realtime calls in flight at once, 1 to 10. Default 5. |
| `WEB_DIST` | no | Path to `web/dist` to serve the front end from the same server. |

Start it in two terminals:

```bash
cd server && npm run dev     # API on http://localhost:3000
cd web && npm run dev        # dashboard on http://localhost:5173
```

Open http://localhost:5173 and sign in with the Google account that has access to your GA4 properties. All of them show up on the first sync.

## 4. Supabase (to keep sign-in and history across restarts)

1. Pick the Supabase project to use (a new one, or an existing one: every table is prefixed `ga_`, so it won't clash with other apps).
2. **SQL Editor → New query**, paste `supabase/migrations/0001_ga_dashboard.sql`, **Run**. It's safe to run twice. With the Supabase CLI you can instead copy the file into your project's `supabase/migrations/` and run `supabase db push`.
3. **Connect** (top of the project dashboard) → **Session pooler** connection string → set it as `DATABASE_URL` in `server/.env`, with your database password in place of `[YOUR-PASSWORD]`.
4. Restart the server and sign in again.

Row Level Security is on for every table with no policies, so Supabase's public anon key can't read anything. Only the server, connecting with the database password, can. Refresh tokens are stored encrypted; the key never leaves `server/.env`.

## 5. Tests

```bash
cd server && npm test        # 43 tests: crypto, OAuth flow, poller, backoff, quota, SSE, HTTP API, store
cd web && npm test           # 14 tests: filters and sorting, overview, settings
```

The store tests also run against a real Postgres (6 more tests) when you point them at one with the migration applied:

```bash
createdb ga_dashboard_test && psql -d ga_dashboard_test -f supabase/migrations/0001_ga_dashboard.sql
cd server && TEST_DATABASE_URL=postgres://postgres@127.0.0.1:5432/ga_dashboard_test npm run test:pg
```

## 6. Production

The poller needs a process that stays running, so use a small VPS, Railway or Render, not serverless functions.

```bash
npm run install:all
npm run build                # builds web/dist and server/dist
npm start                    # one process serves the API and the front end on PORT
```

- Set `APP_URL=https://your-domain`, `GOOGLE_REDIRECT_URI=https://your-domain/auth/google/callback`, and add both to the OAuth client. Cookies switch to `Secure` automatically on https.
- Keep it alive with pm2 or systemd, e.g. `pm2 start "npm start" --name ga-dashboard`.
- Behind nginx, turn off buffering for the live stream:

```nginx
location / {
  proxy_pass http://127.0.0.1:3000;
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-Proto $scheme;
}
location /api/stream {
  proxy_pass http://127.0.0.1:3000;
  proxy_http_version 1.1;
  proxy_set_header Connection '';
  proxy_buffering off;
  proxy_read_timeout 1h;
}
```

## How it works

1. **Sign-in.** `/auth/google` sends you to Google with `analytics.readonly`, `openid`, `email`, `profile`, `access_type=offline` and `prompt=consent`, with a signed one-time `state` cookie. The callback checks the state, verifies the ID token, checks `ALLOWED_EMAILS` and the granted scope, encrypts the refresh token and sets a signed, http-only session cookie (30 days).
2. **Property sync.** The Admin API's `accountSummaries` (200 per page, all pages) lists every account and property. It runs on sign-in, every 6 hours while you're watching, and on **Sync now**. New properties appear switched on; ones you lose access to disappear.
3. **Polling.** Only while at least one dashboard tab is connected, the server calls the Data API's `runRealtimeReport` with `activeUsers` and no dimensions for each switched-on property, at most `POLL_CONCURRENCY` at a time, with `returnPropertyQuota: true`. One poll serves every open tab. Close or pause every tab and polling stops, so an idle dashboard uses no quota.
4. **Push.** Each cycle is sent to the browser over Server-Sent Events (`/api/stream`), with a ping every 20 s to keep proxies from closing the connection.
5. **History.** Each count is saved to `ga_realtime_snapshots`; the last hour draws the sparklines and the 5-minute change. Rows older than 24 hours are deleted hourly.
6. **Detail view.** Six realtime calls (summary metrics, `minutesAgo`, `unifiedScreenName`, `country`, `deviceCategory`, `eventName`), cached for 30 seconds so several tabs share them. It refreshes every 30 s while open, every 60 s in a background tab, and stops when you leave the page.

**Quota and errors.** At 30 seconds the overview costs about 1,200 tokens per property per hour, against Google's tightest limit of 14,000 per Cloud project per property per hour. A property with less than 20% of its hourly quota left is polled half as often. A quota (429) or Google server error backs that property off for 1, 2, 5, then 10 minutes, and its card shows the error, when it will retry, and its last good count. A 403 (access removed) waits 10 minutes. If Google rejects the refresh token, the connection is marked for reconnect and the dashboard shows a **Reconnect Google** button.

**Security.** Read-only Analytics scope; refresh tokens encrypted with AES-256-GCM; session and state cookies HMAC-signed, http-only and `SameSite=Lax`; every request that changes something also needs an `X-Requested-With: ga-dashboard` header; the browser never sees a Google token; **Disconnect** revokes the token at Google and deletes the stored token, property list and history.

## API

All `/api` routes need the session cookie. `PATCH` and `POST` also need `X-Requested-With: ga-dashboard`.

| Route | What it does |
| --- | --- |
| `GET /auth/google` | Start Google sign-in |
| `GET /auth/google/callback` | Google's redirect target |
| `POST /auth/logout` | Sign out (keeps the Google connection) |
| `GET /api/me` | Signed-in user and connection status |
| `GET /api/overview` | Latest counts for every switched-on property |
| `GET /api/stream` | Server-Sent Events: an `overview` event per poll |
| `GET /api/properties/:id/detail` | Breakdowns for one property (numeric id) |
| `GET /api/properties` | Property list with on/off state |
| `PATCH /api/properties/:id` | `{ "enabled": true \| false }` |
| `POST /api/properties/sync` | Re-read the property list from Google |
| `GET /api/settings`, `PATCH /api/settings` | `{ "refreshIntervalSeconds": 30 \| 60 \| 120 }` |
| `POST /api/connection/disconnect` | Revoke Google access, delete stored data, sign out |

## Opening it to other people

The data model already keeps each user's connection, properties and history separate. Before clients or teammates sign in: submit the app for Google's sensitive-scope verification (public home page, privacy policy on the same domain, the domain verified in Search Console, an unlisted YouTube video of the consent flow, a reason for each scope; Google says review takes up to 10 days), set `ALLOWED_EMAILS` to the people you invite or leave it empty, and, if you run more than one server process, move the in-memory poll cache to Redis so only one process polls each user.

## Not in this version

Historical reports beyond 24 hours, alerts, team sharing and billing. Universal Analytics properties don't appear: Google ended UA data and API access in July 2024.
