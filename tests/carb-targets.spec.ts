// @covers frontend/src/sections/TrainingCalendar.tsx
// @covers frontend/src/components/week/SessionCard.tsx
// @covers frontend/src/types/types.ts
// @covers backend/training/services/fueling.py
// @covers backend/training/serializers/__init__.py
// @covers backend/training/services/coaching/persist.py
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import {emptyPowerProfile} from './support/emptyPowerProfile';

// Noon in Los Angeles on Wednesday 9 Dec 2026, so the week the cards sit in is "this week".
const FIXED_NOW = '2026-12-09T20:00:00.000Z';
const DAY = '2026-12-09';
test.use({timezoneId: 'America/Los_Angeles', locale: 'en-US'});

const frontendDir = path.resolve(process.cwd(), 'frontend');
const signedInUser = {email: 'rider@example.com', username: 'rider', email_verified: true};
const athleteDashboard = {
 athlete: {id: 7, name: 'Demo Athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete'},
 state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [],
 announcements: [],
};
const coachDashboard = {
 ...athleteDashboard,
 athlete: {id: 3, name: 'Coach Kim', ftp: 280, weekly_hours: 10, primary_goal: 'Coaching', role: 'coach'},
};

type Fueling = {per_hour: number; total: number} | null;

let devServer: ChildProcess | undefined;
let baseURL = '';

function freePort(): Promise<number> {
 return new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
   const address = server.address();
   if (!address || typeof address === 'string') {
    server.close();
    reject(new Error('Could not reserve a port for the dev server'));
    return;
   }
   const {port} = address;
   server.close(error => error ? reject(error) : resolve(port));
  });
 });
}

async function startVite(): Promise<void> {
 const port = await freePort();
 const url = `http://127.0.0.1:${port}`;
 let log = '';
 const child = spawn(process.execPath, [
  path.join(frontendDir, 'node_modules/vite/bin/vite.js'),
  '--host', '127.0.0.1',
  '--port', String(port),
  '--strictPort',
 ], {
  cwd: frontendDir,
  stdio: ['ignore', 'pipe', 'pipe'],
  env: {...process.env, BROWSER: 'none'},
 });
 child.stdout?.on('data', chunk => { log += chunk; });
 child.stderr?.on('data', chunk => { log += chunk; });
 try {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
   if (child.exitCode != null) throw new Error(`Vite exited early\n${log}`);
   try {
    const response = await fetch(url);
    if (response.ok) {
     devServer = child;
     baseURL = url;
     return;
    }
   } catch {
    // The server is not accepting connections yet.
   }
   await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error(`Vite did not start\n${log}`);
 } catch (error) {
  child.kill('SIGTERM');
  throw error;
 }
}

function workout(id: number, name: string, type: string, minutes: number, intensity: number, fueling: Fueling, status = 'planned') {
 return {
  id, name, workout_type: type, scheduled_date: DAY, duration_minutes: minutes,
  target_intensity: intensity, status, notes: '', fueling,
 };
}

// Same targets the fueling service returns for these rides.
const calendarWorkouts = [
 workout(1, 'Long endurance', 'Endurance', 180, 0.65, {per_hour: 75, total: 225}),
 workout(2, 'Steady hour', 'Endurance', 90, 0.65, {per_hour: 30, total: 45}),
 workout(3, 'Finished long ride', 'Endurance', 150, 0.65, {per_hour: 60, total: 150}, 'completed'),
 workout(4, 'Openers', 'Threshold', 55, 0.9, null),
 workout(5, 'Gym', 'Strength', 90, 0.7, null),
];

function calendarCard(page: Page, name: string, readOnly: boolean) {
 const tag = readOnly ? 'div.calendar-workout-open' : 'button.calendar-workout-open';
 return page.locator(tag, {has: page.locator('strong', {hasText: name})});
}

async function stubAthlete(page: Page, workouts: unknown[]) {
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  const body = url.includes('/auth/session/') ? {user: signedInUser, csrf_token: 'test'}
   : url.includes('/workouts/') ? workouts
   : url.includes('/activities/') ? []
   : url.includes('/dashboard/') ? athleteDashboard
   : url.includes('/strava/status/') ? {connected: false}
   : url.includes('/training-plans/') || url.includes('/workout-templates/') || url.includes('/events/') ? []
   : {};
  await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
 });
}

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function planSession(id: number, dayIndex: number, title: string, extra: Record<string, unknown>) {
 return {
  id,
  date: `2026-12-${String(7 + dayIndex).padStart(2, '0')}`,
  title,
  workout_type: 'Endurance',
  session_type: 'endurance',
  duration_minutes: 90,
  hard: false,
  source: 'generated',
  purpose: '',
  why: '',
  guidance: {summary: 'Steady riding'},
  params: {},
  edited: false,
  original: null,
  structure: null,
  exportable: false,
  exercises: null,
  status: 'planned',
  fueling: null,
  completed: null,
  ...extra,
 };
}

const weekSessions = [
 planSession(1, 0, 'Long endurance', {
  duration_minutes: 180,
  fueling: {per_hour: 75, total: 225},
  structure: {steps: []},
 }),
 planSession(2, 1, 'Group ride', {
  duration_minutes: 90,
  source: 'manual',
  fueling: {per_hour: 30, total: 45},
 }),
 planSession(3, 2, 'Threshold repeats', {
  workout_type: 'Threshold',
  session_type: 'threshold',
  duration_minutes: 90,
  status: 'completed',
  fueling: {per_hour: 60, total: 90},
  completed: {name: 'Tempo', minutes: 100, difference_minutes: 10, avg_hr: 150, avg_watts: 210, distance_km: 40, strava_id: 9},
 }),
 planSession(4, 3, 'Openers', {
  workout_type: 'Threshold',
  session_type: 'threshold',
  duration_minutes: 55,
  fueling: null,
 }),
 planSession(5, 4, 'Missed endurance', {
  duration_minutes: 120,
  status: 'missed',
  fueling: {per_hour: 60, total: 120},
 }),
];

function trainingWeek() {
 return {
  week_start: '2026-12-07',
  week: {
   id: 1,
   week_start: '2026-12-07',
   week_end: '2026-12-13',
   objective: 'endurance',
   reviewed: false,
   generated_at: '2026-12-07T15:00:00Z',
   analysis: {
    objective_label: 'Endurance',
    objective_reason: 'The week is built around the rides already on the calendar.',
    ftp_status: 'current',
    target_mode: 'power',
    assessments: {},
    snapshot: {last_8_weeks: [], last_7_days: []},
    observations: [],
    data_gaps: [],
    kept_scheduled: [],
    season: null,
   },
   coach_notes: {objective: 'Endurance', hardest: [], recovery: '', watch: [], change_triggers: []},
   load_checks: [],
   totals: {ride_minutes: 360, ride_days: 4, hard_sessions: 1, long_ride: null, strength_sessions: 0, strength_minutes: 0, completed: 1},
   days: WEEKDAYS.map((weekday, index) => ({
    date: `2026-12-${String(7 + index).padStart(2, '0')}`,
    weekday,
    sessions: weekSessions.filter(session => session.date.endsWith(String(7 + index).padStart(2, '0'))),
   })),
  },
  scheduled: [],
  suggestions: [],
  has_activities: true,
  preferences: {},
 };
}

function sessionCard(page: Page, title: string) {
 return page.locator('.wk-session', {has: page.locator('h3', {hasText: title})});
}

test.beforeAll(async () => {
 await startVite();
});

test.afterAll(() => {
 devServer?.kill('SIGTERM');
});

test('calendar cards show the carbohydrate target without opening the workout @smoke', async ({page}) => {
 await stubAthlete(page, calendarWorkouts);
 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/calendar');
 await expect(page.getByRole('region', {name: 'Training calendar'})).toBeVisible();

 const longRide = calendarCard(page, 'Long endurance', false);
 await expect(longRide.locator('span')).toHaveText('180 min · 127 TSS · 75 g carbs/h (225 g)');
 const steady = calendarCard(page, 'Steady hour', false);
 await expect(steady.locator('span')).toHaveText('90 min · 63 TSS · 30 g carbs/h (45 g)');
 // A finished ride still carries the target on the card; the status is separate.
 const finished = calendarCard(page, 'Finished long ride', false);
 await expect(finished.locator('span')).toHaveText('150 min · 106 TSS · 60 g carbs/h (150 g)');
 await expect(finished.locator('xpath=..').getByRole('button', {name: 'Mark planned: Finished long ride'})).toHaveText('✓ Completed');

 const openers = calendarCard(page, 'Openers', false);
 await expect(openers.locator('span')).toHaveText('55 min · 74 TSS');
 await expect(openers).not.toContainText('carbs');
 const gym = calendarCard(page, 'Gym', false);
 await expect(gym.locator('span')).toHaveText('90 min · 0 TSS');
 await expect(gym).not.toContainText('carbs');

 // The target is on the card itself. Opening the workout is not required.
 await expect(page.locator('.modal, [role="dialog"]')).toHaveCount(0);
});

test('a planned week session shows its fuel line, and a finished or missed one does not @smoke', async ({page}) => {
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  const body = url.includes('/auth/session/') ? {user: signedInUser, csrf_token: 'test'}
   : url.includes('/training-week/') ? trainingWeek()
   : url.includes('/activities/') ? []
   : url.includes('/dashboard/') ? athleteDashboard
   : url.includes('/strava/status/') ? {connected: false}
   : {};
  await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
 });
 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/plan');

 const longRide = sessionCard(page, 'Long endurance');
 await expect(longRide.getByText('Fuel: 75 g carbohydrate an hour, about 225 g in all')).toBeVisible();
 await expect(longRide.locator('.wk-panel')).toHaveCount(0);
 await expect(longRide.getByRole('button', {name: 'View workout'})).toHaveAttribute('aria-expanded', 'false');

 const groupRide = sessionCard(page, 'Group ride');
 await expect(groupRide.getByText('Your workout')).toBeVisible();
 await expect(groupRide.getByText('Fuel: 30 g carbohydrate an hour, about 45 g in all')).toBeVisible();

 const done = sessionCard(page, 'Threshold repeats');
 await expect(done.getByText('Done')).toBeVisible();
 await expect(done.getByText('Completed: Tempo · 1h 40m (+10 min vs plan) · 150 bpm avg · 210 W avg')).toBeVisible();
 await expect(done.locator('.wk-line', {hasText: 'Fuel:'})).toHaveCount(0);

 const openers = sessionCard(page, 'Openers');
 await expect(openers.locator('.wk-line').first()).toHaveText('55m · Steady riding');
 await expect(openers.locator('.wk-line', {hasText: 'Fuel:'})).toHaveCount(0);

 const missed = sessionCard(page, 'Missed endurance');
 await expect(missed.getByText('Not recorded')).toBeVisible();
 await expect(missed.locator('.wk-line', {hasText: 'Fuel:'})).toHaveCount(0);
});

test('a coach sees the same carbohydrate target on a read-only calendar card @smoke', async ({page}) => {
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  const athlete = {id: 11, name: 'Ann', role: 'athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium'};
  const body = url.includes('/power-profile/') ? emptyPowerProfile
   : url.includes('/auth/session/') ? {user: {email: 'coach@example.com', username: 'coach', email_verified: true}, csrf_token: 'test'}
   : url.includes('/coach/athletes/11/workouts/') ? {athlete, workouts: calendarWorkouts, events: []}
   : url.includes('/coach/athletes/11/rides/') ? []
   : url.includes('/coach/templates/') || url.includes('/coach/athletes/') ? []
   : url.includes('/dashboard/') ? coachDashboard
   : url.includes('/activities/') ? []
   : url.includes('/strava/status/') ? {connected: false}
   : {};
  await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
 });
 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/coaching/11');
 await expect(page.getByRole('heading', {name: "Ann's Calendar"})).toBeVisible();
 await expect(page.getByRole('region', {name: 'Training calendar'})).toBeVisible();

 const longRide = calendarCard(page, 'Long endurance', true);
 await expect(longRide.locator('span')).toHaveText('180 min · 127 TSS · 75 g carbs/h (225 g)');
 await expect(longRide.locator('xpath=..').locator('.calendar-status')).toHaveText('○ Planned');
 const openers = calendarCard(page, 'Openers', true);
 await expect(openers.locator('span')).toHaveText('55 min · 74 TSS');
 await expect(openers).not.toContainText('carbs');
 await expect(page.locator('button.calendar-workout-open')).toHaveCount(0);
});
