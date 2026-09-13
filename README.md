# SurgeIQ Lab — Adaptive Cycling Training MVP

React + Django/DRF starter for an AI-assisted cycling training platform.

## What is included
- Athlete profile model
- Activities model
- Planned workouts/calendar model
- Daily fitness/fatigue/readiness state
- Deterministic training recommendation engine
- AI-coach explanation surface
- FIT upload endpoint placeholder
- React athlete dashboard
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
4. Add real calendar CRUD and structured workout steps.
5. Implement rolling acute/chronic load calculations.
6. Integrate Garmin/Strava/Wahoo where their APIs and terms permit.
7. Add LLM explanations only after deterministic recommendation logic.
8. Add coach mode and manual override.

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

The frontend uses React with TypeScript. The entry point is
`frontend/src/main.tsx`; shared API and component data types are in
`frontend/src/types.ts`. Components use `.tsx`, and utilities/tests use `.ts`.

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

HTTP handlers remain in `training/views.py` and `training/challenges.py`.
Request validation, including `ChallengeInput`, lives in `training/serializers.py`.
Services accept domain objects and dates and return data, without depending on
HTTP requests or DRF responses.
