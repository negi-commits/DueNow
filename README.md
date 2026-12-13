# Operations Tracker — Thirty Six Toyota

The daily operations sheet, made live. Every recurring task carries its own
deadline, a traffic light, and push alerts that escalate as the clock runs
down. Overdue work rises to the top of the board and stays there until
somebody closes it.

Runs on Windows, macOS, Linux, and deploys to Vercel. Works on any phone —
there is no app to install.

---

## What it does

| | |
|---|---|
| **Tracks every job** | All 21 rows of the operations sheet plus the handwritten follow-ups, each expanded into dated deadlines from its own recurrence rule |
| **Shows one priority** | Overdue first, ordered by how late; then 15 minutes out, then an hour, then the rest of today |
| **Turns green on completion** | One click or one tap, stamped with who closed it and when |
| **Carries work forward** | A missed task does not vanish at midnight — it stays at the top of tomorrow's board |
| **Alerts the phone** | Free push through ntfy.sh at 4h, 1h, 15min and past-due, each louder than the last |
| **Closes from the notification** | Done, Pending and Later buttons act straight from the notification shade |

---

## Signing in

First boot creates one account:

| | |
|---|---|
| Username | `admin` |
| Password | `toyota2026` |

**Change this before anyone else sees it.** Set `AUTH_USERNAME` and
`AUTH_PASSWORD` in `.env` *before the first run* — the account is created
once, from those values. The demo hint on the sign-in screen disappears by
itself once the password is no longer the shipped one.

Passwords are PBKDF2-SHA256 with a per-user salt. The session is a signed
cookie, so there is no session store to keep — which is what lets it run
unchanged on a serverless host. Set `SESSION_SECRET` explicitly on Vercel,
otherwise each instance signs with a different key and people get logged out
at random.

Two paths stay open without a session, and must:

- `/a/...` — the Done / Pending / Later links tapped from a notification.
  There is no browser session in a notification shade, so these carry their
  own per-task HMAC token instead.
- `/api/cron/scan` — called by the external scheduler, guarded by `CRON_SECRET`.

---

## Quick start

**Windows**
```
run.bat
```

**macOS / Linux**
```bash
./run.sh
```

Or by hand, from inside this folder:
```bash
pip install -r requirements.txt
python -m uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Then open **http://localhost:8000**. First launch creates the database, loads
the sheet, and generates three weeks of dated deadlines.

---

## Push notifications

Delivered through **ntfy.sh** — free, no signup, no API key, with apps for
Android, iOS, Windows, macOS, Linux and the browser.

1. **Gear icon** → enter a long, unguessable topic → **Save**.
2. On each phone, install **ntfy**, tap **+**, subscribe to that same topic.
3. In the ntfy app turn on **Settings → Instant delivery**, and set Android's
   battery setting for ntfy to **Unrestricted**. Without these two, alerts
   only appear when the app is opened.
4. Press **Critical** under *Send a test push* to confirm.

Anyone who knows the topic can read the alerts, so treat it like a password.

### The escalation ladder

| When | Urgency | On the phone |
|---|---|---|
| 4 hours before | MEDIUM | ordinary notification |
| 1 hour before | HIGH | pops up, longer vibration |
| 15 minutes before | CRITICAL | bypasses Do-Not-Disturb |
| Deadline passed | CRITICAL | repeated every 2h, up to 8 times |
| 09:00 daily | digest | the day's load plus anything carried over |

Tune it with `LEAD_TIMES`, `OVERDUE_REPEAT_MINUTES` and `MAX_OVERDUE_REPEATS`.

### Closing a job from the notification

Every push carries **✓ Done**, **○ Pending** and **⏰ Later**. *Later* pushes
the deadline out an hour and re-arms the whole ladder, so a job that is not
ready does not simply go quiet.

**No login is needed to tap them.** The link carries its own authorisation,
so the phone never sees the sign-in screen — tap the button, the board
updates, done.

**No configuration is needed either.** The app works out its own network
address on startup, including the port it is actually serving on, and points
the buttons there. Open **Settings → Notification buttons** and it says in
plain words where they point and whether they will work:

> **Done · Pending · Later will work** — buttons point at
> `http://192.168.1.50:8000` (detected automatically)

If it reports the buttons are switched off, the machine has no address a
phone could reach; type one into the field below it.

Two things still have to be true for a tap to land:

1. **The phone is on the same Wi-Fi** as the machine running this. Open the
   address shown in Settings in the phone's browser — if it does not load,
   the buttons will fail the same way. Deploy it (see below) and this stops
   mattering: the buttons then work from anywhere, on mobile data.
2. **Windows Firewall allows the port.** Once, from an Administrator
   PowerShell:
   ```powershell
   New-NetFirewallRule -DisplayName "OpsTracker" -Direction Inbound -LocalPort 8000 -Protocol TCP -Action Allow
   ```

`localhost` is never used as the address — to a phone that means the phone
itself, so the app refuses it rather than shipping buttons that cannot work.

Each button carries an HMAC token good for one action on one task, so the
push can travel through ntfy's servers without your API key. A leaked token
marks one task done and can do nothing else. Tapping twice is harmless.

---

## Recurrence types

`daily` · `weekdays` (Mon–Sat) · `alternate_day` · `weekly` (a given weekday) ·
`monthly_date` (e.g. the 7th, clamped on short months) · `monthly_week`
(e.g. the 2nd Monday) · `quarterly` · `adhoc`

Edit tasks in the UI, or in `app/seed.py` before the first run.

---

## Deploying

### A dealership PC
`run.bat`, then reach it from any phone on the same Wi-Fi at
`http://<pc-ip>:8000`. Open the port once, from an **Administrator**
PowerShell:
```powershell
New-NetFirewallRule -DisplayName "OpsTracker" -Direction Inbound -LocalPort 8000 -Protocol TCP -Action Allow
```
The scanner runs in-process every 60 seconds. Keep the window open.

### Vercel + Supabase (free)

1. **Supabase** → create a project → **Settings → Database → Connection
   string → URI**, replace `[YOUR-PASSWORD]`. Use the Session pooler on port
   5432. (The transaction pooler on 6543 also works; prepared statements are
   already disabled for it.)
2. **GitHub** → push this folder.
3. **Vercel** → import the repo, framework preset **Other**, and set:

| Variable | Value |
|---|---|
| `DATABASE_URL` | the Supabase connection string |
| `PUBLIC_BASE_URL` | `https://your-app.vercel.app` |
| `SESSION_SECRET` | a long random string |
| `ACTION_SECRET` | a long random string |
| `API_KEY` | a long random string |
| `CRON_SECRET` | a long random string |
| `NTFY_TOPIC` | your ntfy topic |
| `TZ_NAME` | `Asia/Kolkata` |

4. **The step people miss.** Vercel is serverless — the process is frozen
   between requests, so there is no timer to check deadlines, and Vercel's
   free cron fires only **once a day**. Without an external pinger,
   notifications never go out. Point one at:

```
https://your-app.vercel.app/api/cron/scan?secret=YOUR_CRON_SECRET
```

- <https://cron-job.org> — free, 1-minute intervals
- <https://uptimerobot.com> — free, 5-minute intervals

Extra calls are harmless: every alert is de-duplicated. The endpoint also
runs the 09:00 digest when a ping lands in that window.

SQLite cannot be used on Vercel — the filesystem is wiped between requests.
`DATABASE_URL` is required there.

---

## A photo on the sign-in screen

Drop a dealership photo at `web/static/img/showroom.jpg` (`.png` and `.webp`
also work) and the sign-in screen uses it behind a dark scrim. Nothing to
configure. See `web/static/img/README.txt`.

Use photographs the dealership owns. Toyota's corporate logo and brand
photography are licensed to Toyota, and images pulled off a website usually
belong to a photographer or to TKM rather than to the dealer.

---

## API

Write endpoints need `X-API-Key` once `API_KEY` is set. Interactive docs at `/docs`.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | status, counts, backend in use |
| GET | `/api/board?scope=today\|week\|month\|overdue\|open` | the live board, overdue first |
| GET | `/api/stats` | KPIs, 14-day trend, load by owner |
| POST | `/api/occurrences/{id}/complete` | mark green |
| POST | `/api/occurrences/{id}/reopen` | undo |
| POST | `/api/occurrences/{id}/status` | set status / progress / note |
| GET | `/api/occurrences/{id}` | one task with its history and alert log |
| GET/POST/PUT/DELETE | `/api/tasks` | manage the task catalogue |
| GET | `/api/notifications` | in-app alert feed |
| POST | `/api/notifications/test?urgency=5` | test push, attached to a real task |
| GET/POST | `/api/cron/scan?secret=…` | deadline scan, for an external scheduler |
| GET/POST | `/a/{done\|pending\|later}/{id}?t=…` | one-tap action from a notification |
| GET/PUT | `/api/settings` | notification config, no redeploy needed |
| POST | `/api/auth/login` · `/api/auth/logout` | sign in and out |

---

## Before anyone outside sees it

1. Change `AUTH_PASSWORD` from the shipped `toyota2026`.
2. Set `SESSION_SECRET` and `ACTION_SECRET` explicitly.
3. Set a long random `API_KEY` and `NTFY_TOPIC`.
4. Keep `.env` out of git (`.gitignore` already does this).

There is one admin account and no per-user roles yet. Add more in the `users`
table, hashing passwords with `app.auth.hash_password`.

---

## Tests

```bash
python tests.py
```

28 checks over recurrence rules, deadline states, priority ordering, alert
staging and de-duplication. They run against whichever backend is
configured — set `DATABASE_URL` first to exercise the Supabase path.

---

## Layout

```
api/index.py          Vercel entry point
app/
  config.py           settings, all env-overridable
  db.py               dual backend (SQLite / Supabase Postgres)
  engine.py           recurrence, deadline states, urgency, priority
  notifier.py         ntfy / webhook / in-app dispatch, de-duplicated
  scheduler.py        the 60-second heartbeat and the daily digest
  actions.py          HMAC tokens for the notification buttons
  auth.py             password hashing and the signed session cookie
  seed.py             the operations sheet as data
  main.py             REST API, pages, static hosting
web/                  sign-in screen and the board (no build step)
supabase_schema.sql   the Postgres schema, for reference
tests.py              self-contained checks
```

## Deploying to Vercel

Your Supabase project is already created and the tables are in place:

| | |
|---|---|
| Project | `thirty-six-toyota-ops` |
| Reference | `rllqwyledgghnjcrpnol` |
| Region | Mumbai (ap-south-1) |
| Tables | tasks, occurrences, notifications, activity, users, settings |
| Row Level Security | on |

### 1. Get the connection string

In Supabase: **Project Settings → Database → Connection string → Transaction
pooler**. Copy it and put your database password where it says
`[YOUR-PASSWORD]`. It ends in **:6543**, not 5432 — the pooler port is the one
that works on serverless.

If you never set a password, use **Reset database password** on that page.

### 2. Push to GitHub

```bash
git init
git add .
git commit -m "Operations tracker"
git branch -M main
git remote add origin https://github.com/<you>/toyota-ops-tracker.git
git push -u origin main
```

`.gitignore` already excludes `.env` and the local database. Check `git status`
before the first push and make sure neither appears.

### 3. Import into Vercel

New Project → import the repo → Deploy. `vercel.json` already routes
everything into the app.

### 4. Set the environment variables

In Vercel → Settings → Environment Variables:

| Name | Value |
|---|---|
| `DATABASE_URL` | the pooler string from step 1 |
| `SERVERLESS` | `1` |
| `SESSION_SECRET` | a long random string |
| `ACTION_SECRET` | a different long random string |
| `AUTH_PASSWORD` | **change it from the shipped default** |
| `PUBLIC_BASE_URL` | `https://<your-app>.vercel.app` |
| `CRON_SECRET` | a long random string |
| `NTFY_TOPIC` | your topic |

Generate the secrets with:

```bash
python -c "import secrets; print(secrets.token_urlsafe(32))"
```

Redeploy after saving them.

`PUBLIC_BASE_URL` is what makes the notification buttons work from anywhere —
the phone no longer needs to reach your PC, so no Wi-Fi, firewall or hotspot
address is involved.

### 5. Keep the deadline scanner running

Serverless has no background scheduler, so nothing wakes up on its own. The app
exposes a scan endpoint instead:

```
https://<your-app>.vercel.app/api/cron/scan?key=<CRON_SECRET>
```

Vercel's free plan only fires cron once a day, which is no good for deadlines.
Use **cron-job.org** (free): add that URL, set it to run every 5 minutes, done.
Without this, alerts never fire.

### 6. First run

Sign in, open Settings, confirm **Notification buttons** shows green with your
Vercel address, then send a Critical test push and tap Done on your phone.
