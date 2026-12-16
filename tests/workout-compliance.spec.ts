// @covers frontend/src/sections/TrainingCalendar.tsx
// @covers frontend/src/components/week/SessionCard.tsx
// @covers frontend/src/utils/workoutCompliance.ts
// @covers frontend/src/styles.css
import {expect, test, type Locator, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import {emptyPowerProfile} from './support/emptyPowerProfile';

// Noon in Los Angeles on Wednesday 9 Dec 2026, so these cards sit in the week on screen.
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

type Compliance = {state: 'on_plan' | 'partly' | 'off_plan' | 'missed' | 'done'; reason: string} | null;

const ON: Compliance = {state: 'on_plan', reason: '62 of 60 planned minutes (103%); training load 50 of 49 planned (102%).'};
const PARTLY: Compliance = {state: 'partly', reason: '40 of 60 planned minutes (67%); training load 47 of 49 planned (96%).'};
const OFF: Compliance = {state: 'off_plan', reason: '60 of 60 planned minutes (100%); training load 110 of 49 planned (224%).'};
const MISSED: Compliance = {state: 'missed', reason: 'No ride was recorded for this workout.'};
const DONE: Compliance = {state: 'done', reason: 'Marked done, with no recorded ride to compare.'};
const GYM: Compliance = {state: 'on_plan', reason: '44 of 45 planned minutes (98%).'};

const BORDER = {
 on_plan: 'rgb(79, 209, 122)',
 partly: 'rgb(255, 184, 77)',
 off_plan: 'rgb(255, 112, 112)',
 missed: 'rgb(138, 148, 166)',
 done: 'rgb(142, 203, 255)',
};
const INK = {
 on_plan: 'rgb(156, 255, 120)',
 partly: 'rgb(255, 184, 77)',
 off_plan: 'rgb(255, 144, 144)',
 missed: 'rgb(199, 206, 219)',
 done: 'rgb(199, 206, 219)',
};
const LABEL = {on_plan: 'On plan', partly: 'Partly to plan', off_plan: 'Off plan', missed: 'Missed', done: 'Done'};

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

function workout(id: number, name: string, type: string, minutes: number, compliance: Compliance, status = 'planned') {
 return {
  id, name, workout_type: type, scheduled_date: DAY, duration_minutes: minutes,
  target_intensity: 0.7, status, notes: '', compliance,
 };
}

const calendarWorkouts = [
 workout(1, 'On plan ride', 'Endurance', 60, ON, 'completed'),
 workout(2, 'Partly ride', 'Endurance', 60, PARTLY, 'completed'),
 workout(3, 'Off plan ride', 'Endurance', 60, OFF, 'completed'),
 workout(4, 'Missed ride', 'Endurance', 60, MISSED),
 workout(5, 'Marked done ride', 'Endurance', 60, DONE, 'completed'),
 workout(6, 'Open ride', 'Endurance', 60, null),
 workout(7, 'Rest day', 'Rest', 0, null),
];

function calendarWorkout(page: Page, name: string) {
 return page.locator('article.calendar-workout', {has: page.locator('strong', {hasText: name})});
}

async function expectMarked(card: Locator, compliance: Exclude<Compliance, null>) {
 const line = `${LABEL[compliance.state]}: ${compliance.reason}`;
 await expect(card).toHaveClass(new RegExp(`compliance-${compliance.state}`));
 await expect(card.locator('.calendar-compliance')).toHaveText(line);
 await expect(card.locator('.calendar-compliance')).toHaveClass(new RegExp(`is-${compliance.state}`));
 await expect(card).toHaveCSS('border-left-color', BORDER[compliance.state]);
 await expect(card.locator('.calendar-compliance')).toHaveCSS('color', INK[compliance.state]);
}

async function expectUnmarked(card: Locator) {
 await expect(card).not.toHaveClass(/compliance-/);
 await expect(card.locator('.calendar-compliance')).toHaveCount(0);
}

async function stubAthlete(page: Page) {
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  const body = url.includes('/auth/session/') ? {user: signedInUser, csrf_token: 'test'}
   : url.includes('/workouts/') ? calendarWorkouts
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
  duration_minutes: 60,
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
  compliance: null,
  ...extra,
 };
}

const weekSessions = [
 planSession(1, 0, 'On plan ride', {status: 'completed', compliance: ON}),
 planSession(2, 1, 'Partly ride', {status: 'completed', compliance: PARTLY}),
 planSession(3, 2, 'Off plan ride', {status: 'completed', compliance: OFF}),
 planSession(4, 3, 'Missed ride', {status: 'missed', compliance: MISSED}),
 planSession(5, 4, 'Marked done ride', {status: 'completed', compliance: DONE}),
 planSession(6, 5, 'Open ride', {compliance: null}),
 planSession(7, 6, 'Gym', {
  workout_type: 'Strength', session_type: 'strength', duration_minutes: 45, status: 'completed', compliance: GYM,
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
   totals: {ride_minutes: 360, ride_days: 5, hard_sessions: 0, long_ride: null, strength_sessions: 1, strength_minutes: 45, completed: 4},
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

test('calendar colours a past workout from the server judgement and leaves an open one unmarked @smoke', async ({page}) => {
 await stubAthlete(page);
 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/calendar');
 await expect(page.getByRole('region', {name: 'Training calendar'})).toBeVisible();

 await expectMarked(calendarWorkout(page, 'On plan ride'), ON!);
 await expectMarked(calendarWorkout(page, 'Partly ride'), PARTLY!);
 await expectMarked(calendarWorkout(page, 'Off plan ride'), OFF!);
 await expectMarked(calendarWorkout(page, 'Missed ride'), MISSED!);
 await expectMarked(calendarWorkout(page, 'Marked done ride'), DONE!);
 await expectUnmarked(calendarWorkout(page, 'Open ride'));
 await expectUnmarked(calendarWorkout(page, 'Rest day'));

 // The line is on the card. Opening the workout is not required.
 await expect(page.locator('.modal, [role="dialog"]')).toHaveCount(0);
});

test('a week session shows on, partly and off plan, and keeps missed and done to their own status @smoke', async ({page}) => {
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

 const onPlan = sessionCard(page, 'On plan ride');
 await expect(onPlan.locator('.wk-tag.compliance-on_plan')).toHaveText('On plan');
 await expect(onPlan.locator('.wk-tag.compliance-on_plan')).toHaveCSS('color', INK.on_plan);
 await expect(onPlan.getByText(`On plan: ${ON!.reason}`)).toBeVisible();

 const partly = sessionCard(page, 'Partly ride');
 await expect(partly.locator('.wk-tag.compliance-partly')).toHaveText('Partly to plan');
 await expect(partly.locator('.wk-tag.compliance-partly')).toHaveCSS('color', INK.partly);
 await expect(partly.getByText(`Partly to plan: ${PARTLY!.reason}`)).toBeVisible();

 const off = sessionCard(page, 'Off plan ride');
 await expect(off.locator('.wk-tag.compliance-off_plan')).toHaveText('Off plan');
 await expect(off.locator('.wk-tag.compliance-off_plan')).toHaveCSS('color', INK.off_plan);
 await expect(off.locator('.wk-tag.is-done')).toHaveText('Done');
 await expect(off.getByText(`Off plan: ${OFF!.reason}`)).toBeVisible();

 // Missed and marked-done keep the status tag. The compliance sentence is not repeated on the card.
 const missed = sessionCard(page, 'Missed ride');
 await expect(missed.locator('.wk-tag.is-missed')).toHaveText('Not recorded');
 await expect(missed.locator('.wk-tag.compliance-missed')).toHaveCount(0);
 await expect(missed.getByText(MISSED!.reason)).toHaveCount(0);

 const marked = sessionCard(page, 'Marked done ride');
 await expect(marked.locator('.wk-tag.is-done')).toHaveText('Done');
 await expect(marked.locator('.wk-tag.compliance-done')).toHaveCount(0);
 await expect(marked.getByText(DONE!.reason)).toHaveCount(0);

 const open = sessionCard(page, 'Open ride');
 await expect(open.locator('.wk-tag[class*="compliance-"]')).toHaveCount(0);
 await expect(open.getByText('planned minutes')).toHaveCount(0);

 // Strength is shown from the server sentence, which compares time only.
 const gym = sessionCard(page, 'Gym');
 await expect(gym.locator('.wk-tag.compliance-on_plan')).toHaveText('On plan');
 await expect(gym.getByText(`On plan: ${GYM!.reason}`)).toBeVisible();
 await expect(gym.getByText('training load')).toHaveCount(0);
});

test('a coach sees the same compliance colours on a read-only calendar @smoke', async ({page}) => {
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  const athlete = {id: 11, name: 'Ann', role: 'athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium'};
  const body = url.includes('/power-profile/') ? emptyPowerProfile
   : url.includes('/auth/session/') ? {user: {email: 'coach@example.com', username: 'coach', email_verified: true}, csrf_token: 'test'}
   : url.includes('/coach/athletes/11/workouts/') ? {athlete, workouts: calendarWorkouts, events: []}
   : url.includes('/coach/athletes/11/rides/') ? []
   : url.includes('/coach/templates/') || url.includes('/coach/athletes/') ? []
   : url.includes('/dashboard/') ? {
    ...athleteDashboard,
    athlete: {id: 3, name: 'Coach Kim', ftp: 280, weekly_hours: 10, primary_goal: 'Coaching', role: 'coach'},
   }
   : url.includes('/activities/') ? []
   : url.includes('/strava/status/') ? {connected: false}
   : {};
  await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
 });
 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/coaching/11');
 await expect(page.getByRole('heading', {name: "Ann's Calendar"})).toBeVisible();

 await expectMarked(calendarWorkout(page, 'On plan ride'), ON!);
 await expectMarked(calendarWorkout(page, 'Partly ride'), PARTLY!);
 await expectMarked(calendarWorkout(page, 'Off plan ride'), OFF!);
 await expectMarked(calendarWorkout(page, 'Missed ride'), MISSED!);
 await expectMarked(calendarWorkout(page, 'Marked done ride'), DONE!);
 await expectUnmarked(calendarWorkout(page, 'Open ride'));
 await expect(page.locator('button.calendar-workout-open')).toHaveCount(0);
});
