// @covers frontend/src/components/week/SessionCard.tsx
// @covers frontend/src/sections/TrainingCalendar.tsx
// @covers frontend/src/components/RuleNote.tsx
// @covers frontend/src/styles.css
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const FIXED_NOW = '2026-12-16T20:00:00.000Z';
test.use({timezoneId: 'America/Los_Angeles', locale: 'en-US'});

const frontendDir = path.resolve(process.cwd(), 'frontend');
const signedInUser = {email: 'rider@example.com', username: 'rider', email_verified: true};
const dashboard = {
 athlete: {id: 7, name: 'Demo Athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete'},
 state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [],
 announcements: [],
};
const ESTIMATE = 'Working estimate: the app’s own values, not a published standard.';
const AIMED = 'Aimed at your limiter: your 1 min power (anaerobic capacity) is 84 against your own average of 100.';
const HOW = 'Your weakest is 1 min at 84. Each limiter has its own session: 1 min, Anaerobic. This is a Progressive overload week.';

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
  '--host', '127.0.0.1', '--port', String(port), '--strictPort',
 ], {cwd: frontendDir, stdio: ['ignore', 'pipe', 'pipe'], env: {...process.env, BROWSER: 'none'}});
 child.stdout?.on('data', chunk => { log += chunk; });
 child.stderr?.on('data', chunk => { log += chunk; });
 const deadline = Date.now() + 20_000;
 while (Date.now() < deadline) {
  if (child.exitCode != null) throw new Error(`Vite exited early\n${log}`);
  try {
   const response = await fetch(url);
   if (response.ok) { devServer = child; baseURL = url; return; }
  } catch { /* not accepting connections yet */ }
  await new Promise(resolve => setTimeout(resolve, 200));
 }
 child.kill('SIGTERM');
 throw new Error(`Vite did not start\n${log}`);
}

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function planSession(dayIndex: number, title: string, extra: Record<string, unknown>) {
 return {
  id: dayIndex + 1,
  date: `2026-12-${String(7 + dayIndex).padStart(2, '0')}`,
  title,
  workout_type: 'VO2max',
  session_type: 'vo2',
  duration_minutes: 60,
  hard: true,
  source: 'generated',
  purpose: 'Raise the limiter',
  why: 'Midweek hard session',
  guidance: {summary: 'Hard repeats'},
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

const aimed = planSession(2, 'Limiter session', {limiter: AIMED, limiter_how: HOW, limiter_confirmed: false});
const confirmed = planSession(3, 'Confirmed limiter', {limiter: AIMED, limiter_how: HOW, limiter_confirmed: true});
const older = planSession(4, 'Older limiter', {limiter: AIMED});
const plain = planSession(5, 'Endurance ride', {workout_type: 'Endurance', session_type: 'endurance', hard: false});

function trainingWeek() {
 return {
  week_start: '2026-12-07',
  week: {
   id: 1, week_start: '2026-12-07', week_end: '2026-12-13',
   objective: 'progressive_overload', reviewed: false, generated_at: '2026-12-07T15:00:00Z',
   analysis: {
    objective_label: 'Progressive overload',
    objective_reason: 'The week leans toward the limiter.',
    ftp_status: 'current', target_mode: 'power', assessments: {},
    snapshot: {last_8_weeks: [], last_7_days: []}, observations: [], data_gaps: [], kept_scheduled: [], season: null,
   },
   coach_notes: {objective: 'Progressive overload', hardest: [], recovery: '', watch: [], change_triggers: []},
   load_checks: [],
   totals: {ride_minutes: 240, ride_days: 4, hard_sessions: 3, long_ride: null, strength_sessions: 0, strength_minutes: 0, completed: 0},
   days: WEEKDAYS.map((weekday, index) => ({
    date: `2026-12-${String(7 + index).padStart(2, '0')}`,
    weekday,
    sessions: [aimed, confirmed, older, plain].filter(session => session.date.endsWith(String(7 + index).padStart(2, '0'))),
   })),
  },
  scheduled: [], suggestions: [], has_activities: true, preferences: {},
 };
}

function calendarWorkout(name: string, date: string, plan: Record<string, unknown> | null) {
 return {
  id: name.length, name, workout_type: 'VO2max', scheduled_date: date, duration_minutes: 60,
  target_intensity: 0.9, status: 'planned', notes: '', compliance: null, plan,
 };
}

const calendarWorkouts = [
 calendarWorkout('Limiter session', '2026-12-16', {limiter: AIMED, limiter_how: HOW, limiter_confirmed: false}),
 calendarWorkout('Confirmed limiter', '2026-12-17', {limiter: AIMED, limiter_how: HOW, limiter_confirmed: true}),
 calendarWorkout('Older limiter', '2026-12-18', {limiter: AIMED}),
 calendarWorkout('Endurance ride', '2026-12-19', null),
];

async function install(page: Page) {
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  const body = url.includes('/auth/session/') ? {user: signedInUser, csrf_token: 'test'}
   : url.includes('/training-week/') ? trainingWeek()
   : url.includes('/workouts/') ? calendarWorkouts
   : url.includes('/dashboard/') ? dashboard
   : url.includes('/strava/status/') ? {connected: false}
   : url.includes('/activities/') || url.includes('/events/') || url.includes('/training-plans/') || url.includes('/workout-templates/') ? []
   : {};
  await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
 });
}

function sessionCard(page: Page, title: string) {
 return page.locator('.wk-session', {has: page.locator('h3', {hasText: title})});
}

function calendarCard(page: Page, name: string) {
 return page.locator('article.calendar-workout', {has: page.locator('strong', {hasText: name})});
}

test.beforeAll(async () => { await startVite(); });
test.afterAll(() => { devServer?.kill('SIGTERM'); });

test('a limiter session and its calendar card say how they were chosen @smoke', async ({page}) => {
 await page.setViewportSize({width: 390, height: 800});
 await install(page);
 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/plan');
 const aimedCard = sessionCard(page, 'Limiter session');
 await expect(aimedCard.getByText(AIMED)).toBeVisible({timeout: 15_000});
 const note = aimedCard.locator('details.rule-note');
 await expect(note.getByText(HOW)).toBeHidden();
 await note.locator('summary').click();
 await expect(note).toHaveJSProperty('open', true);
 await expect(note.getByText(HOW)).toBeVisible();
 await expect(note.locator('.rule-note-estimate')).toHaveText(ESTIMATE);
 await expect(note.locator('.rule-note-estimate')).toHaveCSS('color', 'rgb(255, 184, 77)');
 expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);

 const confirmedCard = sessionCard(page, 'Confirmed limiter');
 await confirmedCard.locator('summary').click();
 await expect(confirmedCard.getByText(HOW)).toBeVisible();
 await expect(confirmedCard.locator('.rule-note-estimate')).toHaveCount(0);
 await expect(sessionCard(page, 'Older limiter').locator('details.rule-note')).toHaveCount(0);
 await expect(sessionCard(page, 'Older limiter')).toContainText(AIMED);
 await expect(sessionCard(page, 'Endurance ride').locator('details.rule-note')).toHaveCount(0);

 await page.goto(baseURL + '/calendar');
 await expect(page.getByRole('region', {name: 'Training calendar'})).toBeVisible();
 const calendarAimed = calendarCard(page, 'Limiter session');
 await expect(calendarAimed.locator('.calendar-limiter').first()).toHaveText(AIMED);
 const calendarNote = calendarAimed.locator('details.rule-note');
 await expect(calendarNote.getByText(HOW)).toBeHidden();
 await calendarNote.locator('summary').click();
 await expect(calendarNote.getByText(HOW)).toBeVisible();
 await expect(calendarNote.locator('.rule-note-estimate')).toHaveText(ESTIMATE);
 await expect(page.locator('.modal, [role="dialog"]')).toHaveCount(0);

 const calendarConfirmed = calendarCard(page, 'Confirmed limiter');
 await calendarConfirmed.locator('summary').click();
 await expect(calendarConfirmed.getByText(HOW)).toBeVisible();
 await expect(calendarConfirmed.locator('.rule-note-estimate')).toHaveCount(0);
 await expect(calendarCard(page, 'Older limiter').locator('details.rule-note')).toHaveCount(0);
 await expect(calendarCard(page, 'Older limiter')).toContainText(AIMED);
 await expect(calendarCard(page, 'Endurance ride').locator('.calendar-limiter')).toHaveCount(0);
 expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
});
