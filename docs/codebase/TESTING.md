# Testing

- **Backend:** `backend/training/tests/test_*.py`, Django test runner. CI uses
  SQLite (`DATABASE_URL=sqlite:///ci.sqlite3`, `DJANGO_DEBUG=true`,
  `DJANGO_SSL_REDIRECT=false`). One module:
  `python manage.py test training.tests.test_weekly_plan`. Test names follow the
  feature (`test_coach_*`, `test_ride_*`, `test_race_*`, `test_week_*`).
- **Frontend unit:** `frontend/src/tests/{auth,pages,public}/*.test.ts`, run by
  `tsx --test` (Node's test runner, not Vitest). They test `utils/` and
  `public/` calculators plus route rendering via `frontend/src/tests/renderRoutes.ts`.
- **E2E:** `tests/*.spec.ts`, Playwright at repo root (`playwright.config.ts`,
  chromium, not parallel). Each spec starts its own Vite dev server in
  `beforeAll`; many mock the API with `page.route`, others (named `*-api.spec.ts`
  and some flows) build a venv and run `manage.py runserver` against SQLite.
  `tests/support/week-boundary/` freezes Django's clock via `E2E_FROZEN_UTC`;
  `tests/support/strava-elevation/` stubs Strava.
- **CI:** `.github/workflows/ci.yml` runs backend tests, frontend typecheck and
  unit tests, and Playwright on every PR and on `main`. The browser tests run as two jobs, each with half of the spec files (`--shard`); the required `Playwright` check passes only when both do.
- **Shipping:** `AGENTS.md` routes finished changes through the agent-pipeline
  (local review + Playwright before merge).
