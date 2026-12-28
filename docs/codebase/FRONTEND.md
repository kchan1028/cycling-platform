# Frontend (`frontend/src/`)

- **Bootstrap.** `main.tsx` (`BrowserRouter`) → `routes/RootRoutes.tsx`.
  `entry-server.tsx` renders public pages with `StaticRouter` for
  `frontend/scripts/prerender.mjs`.
- **Feature flags.** `features.ts`: `EVENTS_ENABLED`, `CHALLENGES_ENABLED`,
  `AI_COACH_ENABLED` (all off), `accountsEnabled()` (localhost, or a build with `VITE_API_BASE_URL`).
- **Auth.** `auth/auth.tsx` (`AuthGate`, session, CSRF), `auth/AccountLinks.tsx`.
- **App shell.** `App.tsx` → `components/layout/AppShell.tsx`, `Sidebar.tsx`;
  routes in `routes/AppRoutes.tsx` (coach-only and admin-only routes are gated by
  `athlete.role`). The `/coaching` route group gives other accounts a coach-account message and a link to This Week.
  Any other address shows `pages/PageNotFound.tsx` inside the shell (the public 404 is separate, below).
- **Error reporting.** `App.tsx` calls `errorReporting.ts:startErrorReporting`, which loads the Sentry SDK as its
  own chunk only when `VITE_SENTRY_DSN` is set at build time (public pages never load it); reports pass through
  `utils/errorScrub.ts:scrubEvent` (README, "Monitoring").
- **Shared types.** `types/types.ts`.

## Screens (`pages/`)

| Route | Page | Main pieces |
|---|---|---|
| `/today` | `Today.tsx` | `components/DailyCheckIn.tsx`, `SessionFeel.tsx`, `BikeServiceCard.tsx` (links to the part in Profile) |
| Training consistency on `/performance/analysis` | `TrainingAnalysis.tsx` | `TrainingConsistency.tsx` (12-month heatmap and weekly ramp chart, `utils/trainingConsistency.ts`) |
| `/plan` | `WeeklyPlan.tsx` | `components/week/` (plan inputs, season plan, FTP, availability, block review, `WeekSuggestions.tsx` for rider and coach review) |
| `/calendar` | `Calendar.tsx` | `sections/TrainingCalendar.tsx`, `components/workout/`, `PlanPreviewDialog.tsx` (try moves, skips and shortenings over four weeks and compare load, fitness, fatigue and form; also on `WeeklyPlan.tsx`; `api/planPreview.ts`, `utils/planPreview.ts`), `WorkoutBlockDialog.tsx` (move or copy a date range; also on `CoachAthleteCalendar.tsx`; `api/workoutBlocks.ts`, `utils/workoutBlock.ts`) |
| `/performance/benchmarks` | `Benchmarks.tsx` | `components/BenchmarkChart.tsx`, `utils/benchmarks.ts` |
| `/activities`, `/activities/:rideId` | `Activities.tsx`, `RideAnalysis.tsx` | `components/Ride*.tsx`, `DuplicateReview.tsx` |
| `/performance`, `/progression`, `/performance/trends`, `/performance/analysis`, `/performance/recap`, `/performance/climbs` | `Performance.tsx`, `PerformanceTrends.tsx`, `TrainingAnalysis.tsx`, `MonthlyRecap.tsx`, `Climbs.tsx` | `sections/TrainingProgress.tsx`, `CyclingBestEfforts.tsx`, `PowerProfile.tsx` (+ `utils/powerProfile.ts`; holds the limiter-training switch and `CoachExplanationNote.tsx`, the coach's note on the limiter; the goal panel shows the goal note the same way), `DurabilityTrend.tsx` (power after work, averages, ride links, last-45-days marking and the monthly retention line; + `utils/durabilityTrend.ts`), `WeeklyZoneTime.tsx` (Trends: weekly power and heart-rate zone time, zone split and polarization; textures from `chartTextures.tsx`, shared with `WeeklyIntensity.tsx` on This Week); Training Analysis: `ThresholdTrend.tsx` (+ `utils/thresholdTrend.ts`: heading, W/kg sentence, gap reasons), `AerobicProgress.tsx` (+ `utils/aerobicProgress.ts`; svg charts, ride table as text alternative), `BlockResponse.tsx` (+ `utils/blockResponse.ts`; one weekly timeline, its own fetch with a `role="status"` failure, week table as text alternative) |
| `/profile` | `Profile.tsx` | `HeartRateZoneField.tsx` (threshold heart rate and the zones in use; `backend/training/services/rider_heart_rate_zones.py`), `NotificationsPanel.tsx` (`#notifications`, every email and browser notification switch; `hooks/useBrowserAlerts.ts`), `BikesPanel.tsx`, `DeviceConnection.tsx`, `PrivacyPanel.tsx`, `PersonalAccessPanel.tsx` |
| RPE drift on `/performance/analysis` | `TrainingAnalysis.tsx` | `RpeDrift.tsx` and `utils/rpeDrift.ts` (loads the panel from `rpe-drift/`) |
| Variability Index on `/performance/analysis` | `TrainingAnalysis.tsx` | `VariabilityTrend.tsx` and `utils/variability.ts` (loads the panel from `variability/`) |
| Environment card on `/lab` | `Lab.tsx` | `EnvironmentComparison.tsx` and `utils/environment.ts` (loads from `environment/`); `RideScatter.tsx` (one linked dot per ride, shared with `FuelingFade.tsx`) |
| Drag test on a ride's page and `/lab` | `RideAnalysis.tsx`, `Lab.tsx` | `RideDragTest.tsx` (names the position on each pair), `Aerodynamics.tsx` (Lab's card), `DragPositions.tsx` (the table both use), `dragTest.css`; `utils/dragTest.ts` (wording), `api/dragTest.ts` (loads from `activities/<id>/drag-test/` and `performance/drag-tests/`) |
| Torque and cadence on `/performance/analysis` and `/activities/:rideId` | `TrainingAnalysis.tsx`, `RideAnalysis.tsx` | `PedalQuadrants.tsx` and `utils/pedalQuadrants.ts` (loads from `pedalling/`) |
| `/messages` | `Messages.tsx` | `RideConversation.tsx` (notification settings live in Profile) |
| `/coaching`, `/coaching/templates`, `/coaching/:athleteId`, `/coaching/:athleteId/rides/:rideId`, `/coaching/:athleteId/climbs` | `Coaching.tsx`, `CoachingTemplates.tsx`, `CoachAthleteCalendar.tsx`, `Climbs.tsx` (coach view) | `FollowUpQueue.tsx` (follow-up items by athlete, mark reviewed or reopen; check-in items link to the roster's `#roster-athlete-<id>`), `CoachRoster.tsx`, `BulkAssignPlan.tsx`, `TeamReport.tsx` (plan completion, recent workout quality, goal status and power profile type, linking to `/coaching/:athleteId#goal` and `#power-profile`), `CoachRideFeedback.tsx`, `AthleteProfilePanel.tsx` (offers the power profile's limiters), `PowerProfile.tsx` |
| `/lab`, `/learn`, `/learn/:slug` | `Lab.tsx`, `Learn.tsx`, `LearnGuide.tsx` | Lab's race demands card is `components/RiderProfileComparison.tsx` (also on `CoachAthleteCalendar.tsx`); its Recovery/readiness card is `components/Recovery.tsx` (`RecoveryPanel` on `CoachAthleteCalendar.tsx`); `pages/learn/guideContent.ts`; steps from `hooks/useGuideProgress.ts` (goal, notification and power profile steps from `/api/guides/setup/`, rechecked on `SETUP_CHANGED` from `GoalProgress` and `NotificationsPanel`); | `/lab`, `/learn`, `/learn/:slug` | `Lab.tsx`, `Learn.tsx`, `LearnGuide.tsx` | `IntervalExecution.tsx` (the Interval execution card; `utils/intervalExecution.ts` for its title), `SeasonChart.tsx` (one dot per ride over the season, shared with `Repeatability.tsx`), `Repeatability.tsx` (the repeatability card's charts and ride table; | `/lab`, `/learn`, `/learn/:slug` | `Lab.tsx`, `Learn.tsx`, `LearnGuide.tsx` | `Repeatability.tsx` (the repeatability card's charts and ride table; `RepeatabilityPanel` on `CoachAthleteCalendar.tsx`; `utils/repeatability.ts` for the titles), `pages/learn/guideContent.ts` |; | `/lab`, `/learn`, `/learn/:slug` | `Lab.tsx`, `Learn.tsx`, `LearnGuide.tsx` | Lab's Fueling card: `components/FuelingFade.tsx`, `utils/fuelingFade.ts` |

## Data access

`api/index.ts:apiFetch` (CSRF header, 403 → `session-expired`,
`ApiRequestError` with status). One file per area in `api/`; stateful wrappers in
`hooks/` (`useWorkouts.ts`, `useWorkoutScheduler.ts`, `useStrava.ts`,
`usePerformance*.ts`, `useDashboard.ts`). `useDashboard` and `useWorkouts` return a
`LoadStatus`; a failed load shows `components/LoadError.tsx`, never stand-in data. Once loaded, data stays on screen and a warning
(`DashboardWarning`, `components/DashboardProblem.tsx`) shows until a refresh works.
`routes/AppRoutes.tsx` holds `/today`, `/coaching` and `/admin/*` until the dashboard is ready.
See `tests/load-failures.spec.ts`.

Use `components/AsyncButton.tsx` for actions that return a promise. It disables
only the button that started the action until the promise settles. Guard form
submissions in the submit handler too, since Enter can submit a form.
For buttons that manage their own loading state, use `components/BusyButton.tsx`
with a boolean `aria-busy`. Keep the action label unchanged during the request.
The spinner shrinks on narrow buttons so the label stays visible and the button
keeps its size. See `tests/async-action-lock.spec.ts`,
`tests/inline-button-spinner.spec.ts` and `tests/busy-button-size.spec.ts`.

`api/requestActivity.ts:trackRequest` drives `components/RequestIndicator.tsx`
after 400 ms. Background requests such as message polling and read receipts
skip the indicator. See `tests/slow-request-indicator.spec.ts`.

Write full dates with `utils/calendarDates.ts:formatDay` ("Dec 16, 2026"). A page whose API can refuse for
missing consent shows `components/LoadProblem.tsx`, which links to `/profile#data-privacy` instead of offering a retry.
See `tests/interface-basics.spec.ts`.

## Public site (`public/`)

`public/site.ts` is the single registry of public URLs, titles, descriptions,
breadcrumbs and dates; it drives `<head>` (`public/seo.ts`), JSON-LD, the
sitemap and prerendering. `NOT_FOUND` there is the 404 page (`pages/NotFound.tsx`,
prerendered as 404.html in the build output), shown for unknown paths when accounts are off.
Routes in `public/routes.tsx`; pages in
`public/pages/` (`guides/`, `tools/`, hubs, trust pages); calculators are plain
`.ts` modules beside them (`criticalPower.ts`, `normalizedPower.ts`, …) with
charts in `*Charts.tsx`. The homepage opens with `pages/HomePage.tsx` and
`StatsDemo.tsx`. Build env: `SITE_URL`/`VITE_SITE_URL`,
`VITE_CONTACT_EMAIL`, `VITE_ADSENSE_*`, set in a frontend .env file (template:
the "Public site" section of the root `.env.example`). Wording about Strava import, policies included, follows
`VITE_STRAVA_ENABLED` (`features.ts`; `tests/public/stravaWording.test.ts` renders every page both ways).
Garmin and Wahoo, in the app and on the public pages, follow `VITE_GARMIN_ENABLED` and `VITE_WAHOO_ENABLED` (`DEVICE_SYNC` in `public/site.ts`, `OFFERED` in `components/providers.ts`;
`tests/public/policyWording.test.ts`). Static assets (favicons,
OG image, the push service worker `message-notifications.js`) are in `frontend/public/`.
