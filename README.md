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
- FIT upload endpoint placeholder
- React athlete dashboard, routed with `react-router-dom`
- API-backed dashboard with demo fallback

## Strava Integration

SurgeIQ Lab includes Strava OAuth 2.0 integration and activity synchronization.

### Environment Variables
Configure the following environment variables in `.env` or Docker environment to connect your Strava API Application:
- `STRAVA_CLIENT_ID`: Your Strava Application Client ID
- `STRAVA_CLIENT_SECRET`: Your Strava Application Client Secret
- `STRAVA_REDIRECT_URI`: OAuth callback URL (default: `http://localhost:8000/api/strava/callback/`)
- `STRAVA_WEBHOOK_VERIFY_TOKEN`: Verification token for Strava webhooks

### API Endpoints
- `GET /api/strava/status/`: Get Strava connection status for the athlete
- `GET /api/strava/connect/`: Initiate Strava OAuth 2.0 connection flow
- `GET /api/strava/callback/`: OAuth redirect callback handler
- `POST /api/strava/sync/`: Sync activities and calculate TSS / training load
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

## Backend

### Running with Docker (Recommended)
```bash
docker compose up --build
```

### Running Locally
```bash
cd backend
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python manage.py makemigrations training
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
1. Parse FIT files with `fitparse` or Garmin FIT SDK.
2. Calculate NP, IF, training load, power curve and zone distribution.
3. Add account recovery and email verification.
4. Implement rolling acute/chronic load calculations.
5. Integrate Garmin/Strava/Wahoo where their APIs and terms permit.
6. Add LLM explanations only after deterministic recommendation logic.
7. Give a coach visibility into an athlete's readiness/load state, not just their calendar.

The recommendation engine intentionally does not ask an LLM to decide safe training load. The model should explain or contextualize deterministic training rules, not invent physiology calculations.

## Login and personal Strava connections

Open the frontend and choose **Create an account**, or log in with an existing
Django username and password. In **Activities**, select **Connect Strava** and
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

## Frontend TypeScript

The frontend uses React with TypeScript, routed with `react-router-dom`
(`HashRouter`). `frontend/src/main.tsx` is bootstrap-only — it just mounts
`App.tsx`, which wires up authentication (`src/auth/`), the route table
(`src/routes/AppRoutes.tsx`), and the app shell. Shared API and component data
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
