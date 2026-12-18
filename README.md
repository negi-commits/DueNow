# DueNow

A daily operations tracker. Every recurring task has a deadline, a colour-coded
status and notifications that get louder as the deadline gets closer. Overdue
work stays at the top until someone closes it.

- **Frontend:** Next.js (React), plain JavaScript, one CSS file
- **Backend:** Node.js, inside Next.js as API routes (`app/api/...`)
- **Database:** Supabase (Postgres)
- **Alerts:** browser push notifications (Web Push with VAPID keys), free
- **Hosting:** Vercel

No Python anywhere.

## Folder map

```
app/
  page.js              the dashboard (home page)
  login/page.js        the sign-in page
  m/[id]/page.js       page that opens when you tap a notification
  a/[action]/[id]/     the Done / Later / Pending buttons in a notification
  api/                 the backend: one folder per URL
  globals.css          all the styling
components/            the screen pieces (Dashboard, BoardTable, Charts, ...)
public/sw.js           the service worker: shows notifications, handles the buttons
lib/                   the backend logic
  config.js            every setting, read from environment variables
  db.js                talks to Supabase
  engine.js            date rules + deadline states (the "brain")
  scheduler.js         finds due alerts and sends them
  push.js              Web Push sending + saved devices
  notifier.js          sends to push / webhook / in-app
  seed.js              the starting list of tasks
tests/                 run with: npm test
schema.sql             the database tables (created automatically)
```

## Run it on your computer

```bash
npm install
cp .env.example .env.local     # then fill in the values
npm run dev
```

Open http://localhost:3000. On first run the app creates the tables, loads the
starter tasks and creates your login (username `admin`, password = `AUTH_PASSWORD`).

## Make the push keys (once)

```bash
npx web-push generate-vapid-keys
```

Copy the two values into `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`. Keep the
private key secret, and never change the pair later: every device would have to
turn notifications on again.

## Deploy to Vercel

1. Push this folder to GitHub (it must be the **root** of the repo).
2. Vercel → your project → **Settings → Build & Development**: Framework Preset = **Next.js**,
   Root Directory = empty, nothing overridden.
3. **Settings → Environment Variables**: add everything marked Required (table below), then **Redeploy**.
4. Set up the deadline timer (next section).
5. Open the site, sign in, and turn notifications on.

## The deadline timer (important)

Vercel is serverless: nothing runs between visits, and its free cron only runs
once a day. So a free outside timer calls the scanner every 5 minutes:

1. Sign up at <https://cron-job.org> (free).
2. Create a job with this URL, every **5 minutes**:
   `https://YOUR-APP.vercel.app/api/cron/scan?secret=YOUR_CRON_SECRET`
3. Save. Extra calls are harmless: every alert is sent only once.

## Notifications (Web Push)

Alerts arrive as normal notifications on phones and computers, even when the
website is closed. **Each person turns them on once, on their own device:**

1. Open the site → click **Turn on** in the yellow bar (or ⚙ → **Turn on notifications**) → **Allow**.
2. ⚙ → press **Critical** under "Send a test notification".

Good to know:
- **iPhone / iPad (iOS 16.4+):** first tap Share → **Add to Home Screen**, then open
  DueNow from the new icon and turn notifications on there. A normal Safari tab cannot
  receive push. iPhones show no buttons in the notification; tapping it opens the task page.
- **Android / Windows / Mac:** works in Chrome, Edge and Firefox. Notifications show
  **Done** and **Later** buttons that act without opening the app.
- The site must be on **https** (Vercel is) or `localhost`.
- If you see nothing on Android, check the browser is allowed to run in the background
  and that Do Not Disturb is not muting it.

Alert schedule: 4 hours, 1 hour and 15 minutes before the deadline, then every
2 hours while overdue (up to 8 times), plus a daily summary at 09:00.

## Environment variables

| Name | Needed? | What it is |
|---|---|---|
| `DATABASE_URL` | **Required** | Supabase → Project Settings → Database → Connection string → **Transaction pooler** (port 6543) |
| `SESSION_SECRET` | **Required** | Long random string that signs login cookies |
| `ACTION_SECRET` | **Required** | Long random string that signs the notification buttons |
| `CRON_SECRET` | **Required** | Long random string that protects `/api/cron/scan` |
| `AUTH_PASSWORD` | **Required** | Password for the first login (only used when the users table is empty) |
| `VAPID_PUBLIC_KEY` | **Required** | From `npx web-push generate-vapid-keys` |
| `VAPID_PRIVATE_KEY` | **Required** | From the same command. Keep secret |
| `VAPID_SUBJECT` | Recommended | Contact like `mailto:you@example.com` |
| `PUBLIC_BASE_URL` | Optional | Only used for links in webhook messages (auto-detected on Vercel) |
| `AUTH_USERNAME` | Optional | First login name. Default `admin` |
| `TZ_NAME` | Optional | Default `Asia/Kolkata` |
| `APP_NAME` | Optional | Default `DueNow` |
| `ORG_NAME`, `BRAND_LINE` | Optional | Organisation text shown in the header |
| `OUTLETS` | Optional | Comma list. Default `FA01A,PW01A,DL09A,LX01A,HX01A` |
| `SESSION_HOURS` | Optional | Login lasts this long. Default `12` |
| `WEBHOOK_URL` | Optional | Slack / Teams / Discord / Zapier URL |
| `LEAD_TIMES` | Optional | Minutes before deadline to alert. Default `240,60,15` |
| `OVERDUE_REPEAT_MINUTES` | Optional | Default `120` |
| `MAX_OVERDUE_REPEATS` | Optional | Default `8` |
| `MAX_ALERTS_PER_TICK` | Optional | Safety limit per scan. Default `40` |
| `HORIZON_DAYS` | Optional | Days ahead to create dated tasks. Default `21` |

Make a random secret:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

## Using the database you already have

Your Supabase tables are compatible, so your tasks and history carry over (old
ntfy settings are simply ignored). The app adds one new table,
`push_subscriptions`, by itself. Two things to know:

- **The old admin password stays.** `AUTH_PASSWORD` is only used when the
  `users` table is empty. To reset it, run `DELETE FROM users;` in Supabase →
  SQL Editor; the next request creates a new admin from `AUTH_PASSWORD`.
- Starting from a brand-new Supabase project also works: the app creates all
  tables itself.

## Changing tasks

The API supports it (`GET/POST /api/tasks`, `PUT/DELETE /api/tasks/ID`), and you
can also edit the `tasks` table directly in Supabase. The starter list is in
`lib/seed.js`.

## Tests

```bash
npm test
```

Checks the date rules, deadline states, sorting and alert stages (no database needed).
