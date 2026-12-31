# SurgeIQ Lab — Adaptive Cycling Training MVP

React + Django/DRF starter for an AI-assisted cycling training platform.

## What is included
- Athlete profile model, with an `athlete`/`coach` role
- Activities model
- Planned workouts/calendar model with structured, steps-based workout templates
- Coach/athlete relationships: a coach builds a roster, creates or reuses training
  plan templates, and assigns them onto an athlete's calendar as a hidden draft
  the coach can revise or delete before publishing it to the athlete
- Daily fitness/fatigue/readiness state
- Deterministic training recommendation engine
- AI-coach explanation surface
- Ride import from Strava, recent completed Wahoo workout summaries, and uploaded FIT files
- Send workouts to Garmin Connect (Training API), kept in step when a workout is moved, edited or deleted
- React athlete dashboard, routed with `react-router-dom`
- API-backed dashboard with demo fallback

## Strava Integration

SurgeIQ Lab includes Strava OAuth 2.0 integration and activity synchronization.

### Environment Variables
Configure the following environment variables in `.env` or Docker environment to connect your Strava API Application:
- `STRAVA_CLIENT_ID`: Your Strava Application Client ID
- `STRAVA_CLIENT_SECRET`: Your Strava Application Client Secret
- `STRAVA_REDIRECT_URI`: OAuth callback URL (default: `http://localhost:8000/api/strava/callback/`; production: `https://api.getsurgeiq.com/api/strava/callback/`). The production callbacks here use the API address [the launch plan](docs/production-launch.md) recommends; use your API host if it differs
- `STRAVA_WEBHOOK_VERIFY_TOKEN`: Verification token for Strava webhooks
- `STRAVA_WEBHOOK_SUBSCRIPTION_ID`: The number Strava returns when the webhook is registered. Until it is set, a deployed backend ignores every webhook event; a local one (`DJANGO_DEBUG=true`) reads them. Strava's address check works either way.
- `VITE_STRAVA_ENABLED` (frontend, at build time): whether the app offers Strava connect and import. A deployed build leaves it off unless it is `true`; local development has it on unless it is `false`. With it off, rides already imported stay readable and a connected rider can still disconnect. On the server, leave the Strava client id and secret unset as well, which refuses new connections. The public pages and policies follow it too.
- `VITE_GARMIN_ENABLED` / `VITE_WAHOO_ENABLED` (frontend, at build time): whether the app offers each connection and the public pages and policies describe it, by the same rule as `VITE_STRAVA_ENABLED`. With one off it is "not available yet", whatever keys the backend has; a rider already connected can still disconnect.
- `GARMIN_CLIENT_ID` / `GARMIN_CLIENT_SECRET`: Garmin Connect Developer Program consumer key and secret. "Send to Garmin Connect" stays hidden until both are set.
- `WAHOO_CLIENT_ID` / `WAHOO_CLIENT_SECRET`: Wahoo Cloud API app client id and secret. "Send to Wahoo" stays hidden until both are set.
- `WAHOO_REDIRECT_URI`: Wahoo OAuth callback, registered on the app in the Wahoo developer portal (default: `http://localhost:8000/api/wahoo/callback/`; production: `https://api.getsurgeiq.com/api/wahoo/callback/`)
- `GARMIN_REDIRECT_URI`: Garmin OAuth callback, registered in the Garmin developer portal (default: `http://localhost:8000/api/garmin/callback/`; production: `https://api.getsurgeiq.com/api/garmin/callback/`)

### Import your full Strava history

In Activities, choose **Import full Strava history** while connected to Strava. **Sync Strava** still checks the 30 most recent activities. Full history imports summaries for activities your Strava connection can access and reuses existing entries instead of creating duplicates. Use **Pause history import** to stop after the current page. Resume in the same signed-in browser session after a pause or a Strava rate limit.

### Direct ride import from Wahoo

Connect Wahoo from Activities and choose **Import Wahoo rides**. Reconnect if you previously connected for workout send, since ride import requires the additional `workouts_read` scope. Import scans up to 90 recent workout records and keeps completed cycling summaries. It skips known Wahoo IDs and rides already imported from Strava or FIT with a start within two minutes. If Strava later supplies a match for a Wahoo ride, SurgeIQ Lab keeps the ride and workout link and switches its summary to Strava. Wahoo only shares workouts recorded through supported Wahoo sources.

### API Endpoints
- `GET /api/strava/status/`: Get Strava connection status for the athlete
- `GET /api/strava/connect/`: Initiate Strava OAuth 2.0 connection flow
- `GET /api/strava/callback/`: OAuth redirect callback handler
- `POST /api/strava/sync/`: Sync recent activities and calculate TSS / training load
- `POST /api/strava/history/`: Import one history page and advance the current session’s checkpoint
- `GET/POST /api/strava/webhook/`: Real-time Strava activity webhook listener

## Coaching

An athlete registers with a role of **Athlete** or **Coach** (the registration
form on the frontend includes this choice). A coach account gets a **My
Athletes** area in the sidebar, split across two pages:

- **My Athletes** (`/coaching`) — add an athlete to your roster by username,
  view their calendar read-only, and assign one of your training plan
  templates onto their calendar for a chosen week.
- **Training Plan Templates** (`/coaching/templates`) — browse the built-in
  templates plus any you've created, and build your own from scratch (one or
  more sessions, each with a day offset, title, category, duration, and
  intensity).

Assigning a plan creates the athlete's workouts as **drafts**: they're written
to the athlete's calendar immediately but stay invisible to the athlete (they
won't appear in their calendar, dashboard, exports, or bike-computer sync)
until the coach reviews the week and clicks **Publish**. While a plan is still
in draft, the coach can delete any individual workout they don't want before
publishing the rest.

### Coach API Endpoints
- `GET/POST /api/coach/athletes/`: list or add a coached athlete (by username)
- `DELETE /api/coach/athletes/<id>/`: remove an athlete from the coach's roster
- `GET /api/coach/athletes/<id>/workouts/`: read-only view of a coached athlete's calendar
- `DELETE /api/coach/athletes/<id>/workouts/<workout_id>/`: remove a single draft workout before it's published
- `POST /api/coach/athletes/<id>/assign-plan/`: apply a template onto the athlete's calendar as drafts, for a given `week_start`
- `POST /api/coach/athletes/<id>/publish-drafts/`: make all of that athlete's drafted workouts visible to them
- `GET/POST /api/coach/templates/`: list the coach's own templates (plus built-ins), or create a new one
- `DELETE /api/coach/templates/<id>/`: delete a coach-authored template

### Demo coach login
Run `python manage.py seed_demo_coach` to create a `demo_coach` account
(password `DemoCoach2024!`) already linked as coach to the existing `demo`
athlete, useful for trying the coaching flow without registering a second
account by hand.

## Events & Announcements

A calendar `Event` (a race, run, or club meetup) is distinct from a training
`Workout` and can carry an optional external link (registration page, club
site, route, etc.), shown on the calendar as "View link". There are three
ways one gets onto a calendar:

- **Personal** — any athlete or coach adds one to their own calendar from the
  Calendar page's **Add Event** button.
- **Coach assigned** — a coach adds one directly onto a coached athlete's
  calendar from that athlete's Coach View page.
- **Announcement** — an **admin** account broadcasts one to every athlete
  whose profile **Home location** (set on their own Profile page) matches
  the announcement's target location (case-insensitive, exact match).

The `admin` role can't be self-registered — it's only ever granted by editing
an existing athlete's role to Admin in Django admin (`/admin/`), or via the
demo seed command below.

### Event API Endpoints
- `GET/POST /api/events/`: the current athlete's own events (personal +
  assigned + matching announcements), or add a personal one
- `DELETE /api/events/<id>/`: remove an event you created
- `POST /api/coach/athletes/<id>/events/`: a coach adds an event directly to a coached athlete's calendar
- `GET/POST /api/admin/announcements/`: admin-only — list or broadcast an announcement
- `DELETE /api/admin/announcements/<id>/`: admin-only — remove an announcement

### Demo admin login
For local use only: the password is public. In production use `create_first_admin`
([Initializing a new environment](#initializing-a-new-environment)). Run `python manage.py seed_demo_admin` to create a `demo_admin` account
(password `DemoAdmin2024!`) for trying the announcement flow without manually
promoting an account in Django admin.

## Going live

[docs/production-launch.md](docs/production-launch.md) is the plan for launching accounts: the decisions still open,
the steps in order, and how to go back.

## Database

The application uses **Supabase PostgreSQL** in production and a local PostgreSQL
container in development. SQLite is no longer supported. Supabase is used only as
managed Postgres: Django's ORM and migrations own the schema, and Django's own
session auth is unchanged. No Supabase SDK is used.

### Environment variables
| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Postgres connection string (required; Django refuses to start without it) |
| `DJANGO_DEBUG` | `true` for local development only; leave unset/`false` in production |

Copy `.env.example` to `.env` (git-ignored) for local overrides. In production,
set these as secrets in the hosting platform, never in the repo.

### Getting the Supabase connection string
Supabase dashboard → your project → **Connect** → **Session pooler**. Use the URI,
substitute the database password, and append `?sslmode=require`:
```
postgresql://postgres.<PROJECT-REF>:<DB-PASSWORD>@<POOLER-HOST>:5432/postgres?sslmode=require
```
Why session pooler: the backend is a long-running Django process, so it doesn't
need transaction pooling (that's for serverless). Supabase's direct connection is
IPv6-only unless you buy the IPv4 add-on, and Docker and most hosts are IPv4. The
session pooler works over IPv4 and supports everything Django does. If your host
has IPv6 or the add-on, the direct connection
(`db.<PROJECT-REF>.supabase.co:5432`) also works.

### Security model
All database access goes through the trusted Django backend. The browser only
calls the Django API and never receives database credentials. Django connects as
the `postgres` role, which bypasses Row Level Security, so RLS policies are not
what protects this data. Supabase's auto-generated Data API (PostgREST) could
still expose tables in the `public` schema to anyone holding the project's anon
key. In the Supabase dashboard, turn off the Data API, or remove `public` from
its exposed schemas. Don't hand out the anon or service-role keys; this app
doesn't need them.

### Initializing a new environment
```bash
DATABASE_URL=... python manage.py migrate          # creates schema + seeded workout templates
DATABASE_URL=... python manage.py create_first_admin --email you@example.com --name "Your name"  # asks for a password
# Local only: demo accounts with public passwords
DATABASE_URL=... DJANGO_DEBUG=true python manage.py seed_demo_coach
DATABASE_URL=... DJANGO_DEBUG=true python manage.py seed_demo_admin
DATABASE_URL=... DJANGO_DEBUG=true python manage.py seed_test_users  # test_coach_N / test_athlete_N; --coaches 2 --athletes 6
```

### Local development
`docker compose up --build` starts Postgres 17 (`db` service, data in the
`pgdata` volume) and the backend, which runs migrations on start. To run Django
outside Docker against that database:
```bash
export DATABASE_URL=postgres://postgres:postgres@localhost:5432/cycling_ai
export DJANGO_DEBUG=true
```

### Scheduled jobs
The background jobs run from a scheduler process beside the app: `python manage.py run_scheduler`, the
`scheduler` service in `docker-compose.yml` (same image and settings as `backend`). It runs each job with
`--execute`, one at a time, on this schedule. The schedule lives only in `JOBS` in
`backend/training/services/scheduler.py`; times are UTC.

| Job | When | What it does |
|---|---|---|
| `analyse_new_rides --execute` | Every 5 minutes | Best efforts and climbs of Strava rides the webhook queued |
| `send_message_push --execute` | Every minute | Delivers queued browser alerts; off until the Web Push keys are set |
| `send_workout_reminders --execute` | Hourly | Morning and evening workout reminders in each rider's time zone |
| `send_weekly_summaries --execute` | Hourly | Sunday-evening weekly summaries in each rider's time zone |
| `send_coach_email --execute` | Daily at 13:00 | The daily coach email (early morning in the Americas) |
| `send_bike_service_reminders --execute` | Daily at 15:00 | Bike service reminders |
| `send_goal_notices --execute` | Daily at 15:00 | Goal progress notices |
| `purge_inactive_accounts --execute` | Daily at 10:00 | Retention: old accounts, sessions and invite requests ([retention](docs/compliance/retention.md)) |

Each run is saved with its start, end, outcome, the command's report (its counts) and any error, and kept for
30 days. Each command runs in its own process and is stopped after 20 minutes, so a hung job can't hold up the
others. A job never runs twice at once, even with two schedulers. A slot missed while the scheduler was
stopped runs once when it's back, and each command catches up on what it missed without emailing a notice
twice. If a run is killed as an email is leaving, that one email may be lost; the 30-day warning before an account is
deleted is sent again instead. When a run fails, or a job hasn't started 15 minutes after its slot, the scheduler emails
`OWNER_EMAIL` once, and not again until that job succeeds; an email that can't be sent is tried again on every
pass until it goes. Admin accounts see each job's last success, last
failure, whether it's overdue and the latest runs under **Background jobs** (`/admin/jobs`). If the scheduler
itself is down, it can't email: the outside checks in [Monitoring](#monitoring) notice instead, and the page
shows the jobs as overdue.

Admin accounts confirm the analysis rules under **Analysis rules** (`/admin/rules`); see
[docs/analysis-rules.md](docs/analysis-rules.md#how-the-owner-confirms-a-rule).

Every job sends real email and browser alerts, so the service only starts when asked:
```bash
docker compose --profile scheduler up -d     # local only, beside the backend
docker compose logs -f scheduler
python manage.py run_scheduler --once        # one pass of the due jobs, then exit
```
`docker-compose.yml` is for local use: it runs in debug mode with a known database password. Locally emails print to the
scheduler's log, and `docker compose stop scheduler` lets a running job finish first.

In production run `python manage.py run_scheduler` as its own process from the backend image, with the backend's settings
plus `OWNER_EMAIL` ([launch plan](docs/production-launch.md), step 3). Run one per database (a second is safe, but does
nothing useful) and give it as long as the host allows to stop, so a running job can finish.

### Monitoring
Three things tell the owner when the app or its jobs stop working. Each is off until its setting is set, so local
runs, tests and CI are unchanged. The scheduler's own failure emails ([Scheduled jobs](#scheduled-jobs)) work
alongside them.

| Setting | Where | What it does |
|---|---|---|
| `SENTRY_DSN` | backend `.env` (backend and scheduler) | Reports backend errors, including errors in the scheduler and its jobs, to Sentry |
| `SENTRY_ENVIRONMENT` | backend `.env` | Optional label on those reports, e.g. `production` |
| `VITE_SENTRY_DSN` | `frontend/.env`, at build time | Reports errors in the signed-in app to Sentry; the public pages never load the SDK |
| `VITE_SENTRY_ENVIRONMENT` | `frontend/.env`, at build time | Optional label on those reports |
| `HEARTBEAT_URL` | backend `.env` (scheduler) | Pinged by the scheduler after each pass, at most once a minute, with a 5-second timeout |

**Error reports (Sentry).** Create a Sentry project for the backend (Python/Django) and one for the browser (React),
and set their DSNs as above (the browser DSN is public by design). Sentry emails the owner about each new issue and
when a resolved one comes back. A report carries the error's type, the stack trace (file, function and line), the
logger's name, the URL pattern or page path and the HTTP method. Before it leaves,
`backend/core/error_reporting.py:scrub_event` and `frontend/src/utils/errorScrub.ts:scrubEvent` drop the error's
message and any log message (either can quote whatever the code held), source lines, local variables, request
bodies, headers, cookies, query strings, the user, breadcrumbs (earlier log lines, SQL, clicks and requests) and
extra data, and take tokens, secrets, emails, URL query strings and share-link and calendar-feed secrets out of
paths and stack-frame file names. So no ride data, message, health check-in or Strava, Wahoo or Garmin token is
sent. Keep the two scrubbers alike when changing either.

**Health endpoint.** `GET /api/health/` needs no account, is rate-limited to 30 a minute per address and says only:

- `200 {"status": "ok", "scheduler": "ok"}`: the API answers and the scheduler has started, finished or marked alive a
  run in the last 10 minutes (`scheduler.is_alive`; a job that is always on runs every 5 minutes).
- `503 {"status": "down", "scheduler": "stale"}`: the scheduler has stopped (or never ran on this database).
- `503 {"status": "down", "database": "down"}`: the database can't be read (the rate limit, kept in the database, is
  skipped then). If the API itself is down, the request fails.

**Outside checks.** Nothing inside the app can report that the app is down, so two services outside it watch:

1. An uptime monitor (any provider, e.g. UptimeRobot or Better Stack) requests `https://<api-host>/api/health/`
   every 5 minutes and alerts on anything but a 200. That covers the API, the database and the scheduler.
2. A dead-man's-switch check (any provider, e.g. healthchecks.io or Cronitor) gives a ping URL; set it as
   `HEARTBEAT_URL`. Set its period to 1 minute and its grace to 30 minutes, since one job may run for up to
   20 minutes between pings. It alerts when the pings stop, even if the API can't be reached.

Point both at `OWNER_EMAIL`'s address. These services email once when a check goes down and once when it
recovers, which is the "once per incident" the owner asked for. A ping that fails is logged and never stops the
scheduler. Don't use a GitHub Actions schedule for either check: this repo's Actions billing can block it.

### Analysing a rider's older rides
A ride's best efforts come from its second-by-second Strava data, which the app
fetches only when the rider opens the ride or compares periods in Trends. Until
the older rides are analysed, ride highlights say "best since" a date instead of
"all-time best". To analyse them all, newest first:
```bash
python manage.py backfill_best_efforts --email rider@example.com
```
It waits 10 seconds between rides (`--interval`, at least 9) and stops after
900, to stay under Strava's default read limits (100 requests per 15 minutes,
1,000 a day). Only one run goes at a time, since the limits are shared by the
whole app. It stops early on a rate limit. Run it again to continue; it resumes where it left off. If
Strava keeps failing on the same rides, it stops and names a date: pass it as
`--before YYYY-MM-DD` to carry on with older rides (the failed ones stay queued).

Once every ride is analysed, the same command fetches analysed rides from the last
24 weeks once more for their power and heart-rate zone records, which the ride
page and the weekly time in each zone on Performance Trends use. It does this only for rides analysed before those records
existed, keeps their saved efforts, and fetches each ride once. In the same pass it
fetches analysed rides from the last year that have no saved hard efforts and time
at threshold (Lab's repeatability card), once each, and again any worked out
without critical power once the rider has one for that date. A run with
`--before` refreshes only rides from before that day. A ride Strava refuses is tried
again after the rider reconnects Strava. The same refresh works out the aerobic
decoupling of analysed rides from the last year that are long enough to be a steady
ride and were analysed before decoupling was saved, for the aerobic progress chart
on Training Analysis. Each is fetched once. It also works out the average temperature
and altitude, and the time at each pedal torque and cadence, of analysed rides with
power from the last year saved without them.

The same pass works out the interval result (time below, within and above each
target) of analysed rides from the last year that completed a structured workout
and have no up-to-date result: saved before results were worked out at analysis,
or since changed (the workout, FTP, heart-rate zones or sensor exclusions). A ride
already listed above gets it from the same fetch; any other is fetched once, or
read from its kept FIT file with no Strava request. A start the rider set on the
ride page is kept. Block review and Lab's Interval execution card read these
results.

Last, it scans outdoor rides for climbs (the Climbs page under Performance Trends):
each ride once, from its kept FIT file when there is one (no Strava request) or
its Strava distance, elevation and GPS streams. New rides are scanned on the next
run, and a ride is scanned again after a power correction. A ride Strava refuses
is held back until the rider reconnects Strava.

### Migrating existing SQLite data (optional)
`backend/db.sqlite3` currently holds only demo/dev data. Don't load it into
production unless you mean to. To copy it into a Postgres database anyway:
```bash
cd backend
# 1. Export from SQLite (dj-database-url accepts sqlite:// URLs for this one-off step):
DATABASE_URL=sqlite:///db.sqlite3 python manage.py dumpdata --natural-foreign --natural-primary \
  -e contenttypes -e auth.permission -e sessions --indent 2 > sqlite-export.json
# 2. Create the schema in the target database:
DATABASE_URL=... python manage.py migrate
# 3. Import (primary keys and foreign keys are kept), then fix the ID sequences:
DATABASE_URL=... python manage.py loaddata sqlite-export.json
DATABASE_URL=... python manage.py sqlsequencereset auth training | DATABASE_URL=... python manage.py dbshell
```
Afterwards, check row counts per table against SQLite. Delete
`sqlite-export.json` when done: it contains password hashes and Strava tokens.

## Bike computer export

Every workout, plan item and legacy workout goes through one normalization
layer (`training/services/workout_structure.py`) into a **canonical structured
workout**: warmup, work, recovery, rest and cooldown steps plus repeat blocks.
Each step has a time, distance or open duration, a target (%FTP, watts, bpm,
% max HR, or a power/HR zone) and an optional cadence range. The step chart
in the workout modal and every exporter read this same data.

- **Download .FIT** (`?format=fit`, `workouts/export-fit/?start&end`,
  `training-plans/<id>/export-fit/`) writes FIT **Workout** files with
  Garmin's official `garmin-fit-sdk`. Power stays %FTP, so the device applies
  the rider's own FTP. To load one on a Garmin Edge, copy it to
  `Garmin/NewFiles` over USB. FIT Workout files carry no date, so zips name
  files by date or plan day.
- **Existing workouts**: a workout uses its stored `structure` if it has one,
  otherwise its notes, but only when every line parses (e.g.
  `4x: 5 min 105-110% / 3 min 50-60%`). Otherwise it shows *Needs workout
  details*; nothing is guessed. New workouts built in the step builder, and
  plans applied from templates, store `structure`.
- **Garmin Connect** direct sync (Training API) is offered once
  `GARMIN_CLIENT_ID`/`GARMIN_CLIENT_SECRET` are set; see
  `training/services/garmin.py`. A sent workout follows later moves, edits and
  deletes; failures mark it out of date and removals are queued and retried.
- **Wahoo** direct sync (Cloud API) is offered once
  `WAHOO_CLIENT_ID`/`WAHOO_CLIENT_SECRET` are set; see
  `training/services/wahoo.py`. The canonical workout becomes a plan.json
  (version 1.0.0) scheduled on its date; resending replaces it and deleting the
  workout removes it. Unlike Garmin, later edits aren't followed automatically:
  send again after editing.

## Public site

The public pages (home, training and cycling hubs, guides, tools, athletes and
coaches pages, about/contact/privacy/terms) live in `frontend/src/public/`,
separate from the signed-in app. `src/public/site.ts` is the single registry of
public URLs and their titles, descriptions, breadcrumbs and dates. It drives the
page `<head>`, the JSON-LD structured data, the sitemap and pre-rendering.

- **Routing:** path-based (`BrowserRouter`). Public pages render outside the
  auth gate. App screens and the sign-in screen set `noindex`.
- **Build:** `npm run build` builds the client, then an SSR bundle, then runs
  `scripts/prerender.mjs`. That writes static HTML for every public page, plus
  `dist/sitemap.xml`, `dist/robots.txt`, `dist/404.html` and `dist/app.html`.
- **Hosting:** serve the static files as they are. A site without accounts sets
  **`404.html`** as the host's error document (on S3, the bucket's website
  setting; deploys don't change it). Once accounts are on, use **`app.html`** as
  the SPA fallback for app paths, so they are never served with public page
  content or indexed.
- **Environment:** set these in `frontend/.env` (see the "Public site" section of the root `.env.example`):
  `SITE_URL`/`VITE_SITE_URL` (required for correct canonical and sitemap URLs)
  and `VITE_CONTACT_EMAIL`. Leave the `VITE_ADSENSE_*` variables unset until
  ads are intended; ad slots and the privacy policy's advertising section
  only appear when they are set.
- **Brand assets:** `python3 scripts/generate-brand-assets.py <Archivo.ttf>`
  regenerates the favicons, the Apple touch icon and `og-default.png` (it needs
  Pillow).

## Backend

### Running with Docker (Recommended)
```bash
docker compose up --build
```

### Running Locally
Requires a Postgres database (see [Database](#database)).
```bash
cd backend
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
export DATABASE_URL=postgres://postgres:postgres@localhost:5432/cycling_ai
export DJANGO_DEBUG=true
python manage.py migrate
python manage.py runserver
```
Backend runs at `http://localhost:8000`.

## Frontend
```bash
cd frontend
npm install
npm run dev
```
Vite normally runs at `http://localhost:5173`.

## Important next steps
1. Calculate NP, IF, training load, power curve and zone distribution.
2. Add account recovery and email verification.
3. Implement rolling acute/chronic load calculations.
4. Keep Wahoo copies in step with edits, as Garmin's are.
5. Add LLM explanations only after deterministic recommendation logic.
6. Give a coach visibility into an athlete's readiness/load state, not just their calendar.

The recommendation engine intentionally does not ask an LLM to decide safe training load. The model should explain or contextualize deterministic training rules, not invent physiology calculations.

## Login and personal Strava connections

Open the frontend and choose **Create an account**, or log in with an existing
email and password (see "Invite-only accounts" below for who may sign up). In **Activities**, select **Connect Strava** and
authorize access. The connection and imported rides belong to that signed-in
account. Logging out keeps the Strava connection saved for your next login.

Authentication uses Django sessions and CSRF protection. All training endpoints
require login; the Strava webhook remains public for provider delivery. The
frontend obtains its CSRF token from `GET /api/auth/session/` and sends it with
mutating requests. `POST /api/auth/session/` accepts `action` values `login`,
`register`, and `logout`, with username/password for login and registration.

Run `python manage.py migrate` after updating. Existing athlete records are
preserved without an owner; they are never automatically assigned to the first
person who registers. To retain a previous profile and its Strava connection, an
administrator must explicitly assign its `user` in the Django shell before that
user first signs in (each user can own only one athlete profile).

For local development, consistently use `localhost` for both frontend and backend.
Set backend `FRONTEND_URL` if the frontend runs somewhere other than
`http://localhost:5173`; it controls the allowed CORS/CSRF origin and OAuth return
URL. Set frontend `VITE_API_BASE_URL` to change the API base URL (default
`http://localhost:8000/api`). Strava authorization requires configured application
credentials and does not accept mock authorization codes.

Verification: `python manage.py test training` and `cd frontend && npm run build`.

### Invite-only accounts

Sign-up is open only to emails on the owner's invite list while `ACCOUNTS_INVITE_ONLY` is on. It defaults to
on when `DJANGO_DEBUG` is off, so a deployed backend never opens sign-up by accident, and to off in DEBUG, so
local development and the tests can sign up freely; set `ACCOUNTS_INVITE_ONLY=true` to try the gate locally.
The email must match an unused invite (case-insensitive) and the sign-up must carry the signed token from the
link the owner emailed (`/signup?invite=<token>`, valid 30 days), so knowing an invited address isn't enough;
signing up uses the invite and still sends the verification email. Any value other than `true` or `false`
stops the backend starting. Existing accounts sign in as before. Someone without an invite who tries to sign up gets
the request-an-invite form instead of an error, and the public `/accounts/` page has the same form
(`POST /api/public/invite-request/`: email, optional note, a hidden field for bots, 5 requests an hour per
client IP; the answer is the same whether or not the email was already listed).

An admin account manages the list at `/admin/invites` in the app (`GET/POST /api/admin/invites/`,
`DELETE /api/admin/invites/<id>/`, `POST /api/admin/invites/<id>/email/`,
`DELETE /api/admin/invite-requests/<id>/`): add an invite by email, invite a rider from the request list in
one step (the request is then deleted), dismiss a request, remove an unused invite, and email the sign-up link
(`FRONTEND_URL/signup?invite=<token>`) to an invited rider. Nothing is emailed unless the owner presses that
button, and an invited rider can't sign up until it has been sent.

The deployed frontend offers sign-in, sign-up and the request form only when it is built with
`VITE_API_BASE_URL` (or opened on localhost). A build without it keeps the public site tools-only, so turning
accounts on for the production host is a matter of building the frontend with the production API's URL.

## Frontend TypeScript

The frontend uses React with TypeScript, routed with `react-router-dom`
(`BrowserRouter`, path-based). `frontend/src/main.tsx` is bootstrap-only — it
mounts `src/routes/RootRoutes.tsx`, which serves the public pages and, behind the
auth gate (`src/auth/`), `App.tsx`. `App.tsx` wires up the signed-in route table
(`src/routes/AppRoutes.tsx`) and the app shell. Shared API and component data
types live in `frontend/src/types/types.ts`. Components use `.tsx`, and
utilities/tests use `.ts`.

The codebase follows these folder conventions:
- `pages/` — one entry per route (e.g. `Today.tsx`, `Calendar.tsx`, `Coaching.tsx`).
- `sections/` — a page-owned sub-component too large to inline (e.g. `TrainingCalendar.tsx`).
- `components/` (and `components/layout/`) — pieces reused across pages, or shell chrome like the sidebar and footer.
- `hooks/` — stateful React logic (e.g. `useWorkouts.ts`, `useWorkoutScheduler.ts`).
- `api/` — thin data-fetching wrappers around `apiFetch`/`API_BASE`.
- `utils/` — small stateless helpers (e.g. `calendarDates.ts`).

From `frontend/`:
- `npm run dev` starts Vite.
- `npm run typecheck` checks TypeScript without generating files.
- `npm test` runs the TypeScript date and calendar render tests.
- `npm run build` type-checks first, then creates the production bundle.

The initial migration uses non-strict TypeScript settings for compatibility with
the existing frontend. Shared models and component props have explicit types;
full strict-mode enforcement is not enabled.

## Backend services

`backend/training/services/` holds application logic:

- `training.py`: training load calculations and recommendations (formerly `engine.py`).
- `category.py`: estimated performance categories.
- `gamification.py`: XP, levels, and badges.
- `challenges.py`: event creation, registration, and leaderboard scoring.
- `strava.py`: Strava authorization helpers and activity synchronization.

HTTP handlers live under `training/views/` (`__init__.py` for core
athlete/activity/workout endpoints, `challenges.py`, `workout_templates.py`,
and `coach.py` for the coaching endpoints). Request validation lives under
`training/serializers/` the same way. Services accept domain objects and dates
and return data, without depending on HTTP requests or DRF responses.

Management commands live in `training/management/commands/`, including
`seed_demo_coach` (see **Coaching** above).
