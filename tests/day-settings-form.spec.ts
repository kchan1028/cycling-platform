// @covers frontend/src/components/week/PlanInputs.tsx
// @covers frontend/src/components/week/weekFormat.ts
// @covers frontend/src/types/types.ts
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const frontendDir = path.resolve(process.cwd(), 'frontend');
const signedInUser = {email: 'rider@example.com', username: 'rider', email_verified: true};
const dashboard = {
 athlete: {id: 7, name: 'Demo Athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete'},
 state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [],
 announcements: [],
};

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const EITHER = ['either', 'either', 'either', 'either', 'either', 'either', 'either'];
const NO_LIMIT = [null, null, null, null, null, null, null];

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

function weekBody(preferences: Record<string, unknown> = {}) {
 return {
  week_start: '2026-12-07',
  week: {
   id: 1,
   week_start: '2026-12-07',
   week_end: '2026-12-13',
   objective: 'aerobic_base',
   reviewed: false,
   generated_at: '2026-12-07T15:00:00Z',
   analysis: {
    objective_label: 'Aerobic base',
    objective_reason: 'The week follows recent riding.',
    ftp_status: 'current',
    target_mode: 'power',
    assessments: {},
    snapshot: {last_8_weeks: [], last_7_days: []},
    observations: [],
    data_gaps: [],
    kept_scheduled: [],
    season: null,
   },
   coach_notes: {objective: 'Aerobic base', hardest: [], recovery: '', watch: [], change_triggers: []},
   load_checks: [],
   totals: {ride_minutes: 360, ride_days: 4, hard_sessions: 0, long_ride: null, strength_sessions: 0, strength_minutes: 0, completed: 0},
   days: WEEKDAYS.map((weekday, index) => ({
    date: `2026-12-${String(7 + index).padStart(2, '0')}`,
    weekday,
    sessions: [],
   })),
  },
  scheduled: [],
  suggestions: [],
  has_activities: true,
  preferences,
  race_date: null,
  ftp: null,
  profile_ftp: null,
  strava_ftp: null,
 };
}

async function openPlan(page: Page, preferences: Record<string, unknown> = {}) {
 const posted: {start?: string; preferences?: {day_hours?: (number | null)[]; day_kinds?: string[]; rest_days?: number[]; ride_days?: number[]}}[] = [];
 await page.unroute('http://localhost:8000/**');
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  const request = route.request();
  if (request.method() === 'POST' && url.includes('/training-week/generate/')) {
   posted.push(request.postDataJSON());
   await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(weekBody(preferences))});
   return;
  }
  const payload = url.includes('/auth/session/') ? {user: signedInUser, csrf_token: 'test'}
   : url.includes('/training-week/') ? weekBody(preferences)
   : url.includes('/activities/') ? []
   : url.includes('/dashboard/') ? dashboard
   : url.includes('/strava/status/') ? {connected: false}
   : {};
  await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(payload)});
 });
 await page.goto(baseURL + '/plan');
 await page.getByRole('button', {name: 'Rebuild', exact: true}).click();
 await expect(page.getByRole('heading', {name: 'Rebuild this week'})).toBeVisible();
 return posted;
}

function hoursOn(page: Page, day: string) {
 return page.getByRole('spinbutton', {name: `Hours on ${day}`});
}

function kindOn(page: Page, day: string) {
 return page.getByRole('combobox', {name: `Kind of day on ${day}`});
}

function dayOff(page: Page, day: string) {
 return page.getByRole('group', {name: /Days you can.t ride/}).getByRole('button', {name: day, exact: true});
}

test.beforeAll(async () => {
 await startVite();
});

test.afterAll(() => {
 devServer?.kill('SIGTERM');
});

test('saved weekday hours and kinds show, and a rebuild sends decimal edits @smoke', async ({page}) => {
 const posted = await openPlan(page, {
  ride_days: [1, 3],
  day_hours: [null, 1, null, null, null, 4, null],
  day_kinds: ['either', 'hard', 'either', 'easy', 'either', 'either', 'either'],
 });
 const days = page.getByRole('group', {name: 'Your days'});
 await expect(days.getByRole('columnheader', {name: 'Day', exact: true})).toBeVisible();
 await expect(days.getByRole('columnheader', {name: 'Hours', exact: true})).toBeVisible();
 await expect(days.getByRole('columnheader', {name: 'Kind of day', exact: true})).toBeVisible();
 await expect(days.getByText(/Hard days get the week/)).toBeVisible();
 await expect(days.getByText(/Leave hours empty for no limit/)).toBeVisible();
 for (const name of DAY_NAMES) await expect(days.getByRole('rowheader', {name, exact: true})).toBeVisible();

 await expect(hoursOn(page, 'Mon')).toHaveValue('');
 await expect(hoursOn(page, 'Mon')).toHaveAttribute('placeholder', 'Any');
 await expect(hoursOn(page, 'Tue')).toHaveValue('1');
 await expect(hoursOn(page, 'Sat')).toHaveValue('4');
 await expect(kindOn(page, 'Tue')).toHaveValue('hard');
 await expect(kindOn(page, 'Thu')).toHaveValue('easy');
 await expect(kindOn(page, 'Mon')).toHaveValue('either');

 await hoursOn(page, 'Tue').fill('1.25');
 await hoursOn(page, 'Sat').fill('');
 await hoursOn(page, 'Sun').fill('12');
 await kindOn(page, 'Mon').selectOption('hard');
 await kindOn(page, 'Wed').selectOption('easy');
 await kindOn(page, 'Thu').selectOption('either');
 await expect(hoursOn(page, 'Tue')).toHaveValue('1.25');
 await expect(page.getByRole('button', {name: 'Rebuild week'})).toBeEnabled();
 await page.getByRole('button', {name: 'Rebuild week'}).click();
 await expect(page.getByRole('heading', {name: 'Rebuild this week'})).toBeHidden();
 expect(posted).toHaveLength(1);
 expect(posted[0]).toMatchObject({
  start: '2026-12-07',
  preferences: {
   day_hours: [null, 1.25, null, null, null, null, 12],
   day_kinds: ['hard', 'hard', 'easy', 'either', 'either', 'either', 'either'],
   rest_days: [],
   ride_days: [1, 3],
  },
 });
});

test('hours outside 0.5 to 12 block the rebuild, and a bad value on a day off does not @smoke', async ({page}) => {
 const posted = await openPlan(page);
 const rebuild = page.getByRole('button', {name: 'Rebuild week'});
 const wednesday = hoursOn(page, 'Wed');
 const alert = page.getByRole('group', {name: 'Your days'}).getByRole('alert');
 for (const name of DAY_NAMES) {
  await expect(hoursOn(page, name)).toHaveValue('');
  await expect(kindOn(page, name)).toHaveValue('either');
 }

 await wednesday.fill('0.25');
 await expect(wednesday).toHaveAttribute('aria-invalid', 'true');
 await expect(alert).toHaveText('Hours for a day go from 0.5 to 12, or leave it empty.');
 await expect(rebuild).toBeDisabled();

 await wednesday.fill('');
 await expect(wednesday).toHaveAttribute('aria-invalid', 'false');
 await expect(alert).toHaveCount(0);
 await expect(rebuild).toBeEnabled();

 for (const bad of ['0', '13', '12.01']) {
  await wednesday.fill(bad);
  await expect(wednesday).toHaveAttribute('aria-invalid', 'true');
  await expect(rebuild).toBeDisabled();
 }
 for (const ok of ['0.5', '2.25', '12']) {
  await wednesday.fill(ok);
  await expect(wednesday).toHaveAttribute('aria-invalid', 'false');
  await expect(alert).toHaveCount(0);
  await expect(rebuild).toBeEnabled();
 }

 // A valid limit on a day off is still sent. An invalid one is sent as no limit and does not block.
 await hoursOn(page, 'Tue').fill('1.5');
 await kindOn(page, 'Tue').selectOption('easy');
 await dayOff(page, 'Tue').click();
 await wednesday.fill('0.2');
 await expect(rebuild).toBeDisabled();
 await dayOff(page, 'Wed').click();
 await expect(wednesday).toBeDisabled();
 await expect(wednesday).toHaveValue('0.2');
 await expect(wednesday).toHaveAttribute('aria-invalid', 'false');
 await expect(kindOn(page, 'Wed')).toBeDisabled();
 await expect(hoursOn(page, 'Tue')).toBeDisabled();
 await expect(alert).toHaveCount(0);
 await expect(rebuild).toBeEnabled();

 await dayOff(page, 'Wed').click();
 await expect(wednesday).toBeEnabled();
 await expect(rebuild).toBeDisabled();
 await dayOff(page, 'Wed').click();
 await expect(rebuild).toBeEnabled();
 await rebuild.click();
 await expect(page.getByRole('heading', {name: 'Rebuild this week'})).toBeHidden();
 expect(posted[0]).toMatchObject({
  preferences: {
   day_hours: [null, 1.5, null, null, null, null, null],
   day_kinds: ['either', 'easy', 'either', 'either', 'either', 'either', 'either'],
   rest_days: [1, 2],
  },
 });

 // The same bad value, already saved on a day off, does not block when the form opens.
 const saved = await openPlan(page, {rest_days: [2], day_hours: [null, null, 0.2, null, null, null, null]});
 await expect(hoursOn(page, 'Wed')).toBeDisabled();
 await expect(hoursOn(page, 'Wed')).toHaveValue('0.2');
 await expect(page.getByRole('button', {name: 'Rebuild week'})).toBeEnabled();
 await expect(page.getByRole('group', {name: 'Your days'}).getByRole('alert')).toHaveCount(0);
 await page.getByRole('button', {name: 'Rebuild week'}).click();
 await expect(page.getByRole('heading', {name: 'Rebuild this week'})).toBeHidden();
 expect(saved[0]).toMatchObject({
  preferences: {day_hours: NO_LIMIT, day_kinds: EITHER, rest_days: [2]},
 });
});

test('a short or odd save falls back to no limit and either', async ({page}) => {
 const mixed = await openPlan(page, {
  day_hours: [1, '2', null, null, null, null, 0.5],
  day_kinds: ['hard', 'nope', 'easy', 'either', 'either', 'either', 'either'],
 });
 await expect(hoursOn(page, 'Mon')).toHaveValue('1');
 await expect(hoursOn(page, 'Tue')).toHaveValue('');
 await expect(hoursOn(page, 'Sun')).toHaveValue('0.5');
 await expect(kindOn(page, 'Mon')).toHaveValue('hard');
 await expect(kindOn(page, 'Tue')).toHaveValue('either');
 await expect(kindOn(page, 'Wed')).toHaveValue('easy');
 await page.getByRole('button', {name: 'Rebuild week'}).click();
 await expect(page.getByRole('heading', {name: 'Rebuild this week'})).toBeHidden();
 expect(mixed[0]).toMatchObject({
  preferences: {
   day_hours: [1, null, null, null, null, null, 0.5],
   day_kinds: ['hard', 'either', 'easy', 'either', 'either', 'either', 'either'],
  },
 });

 const short = await openPlan(page, {day_hours: [4, 5], day_kinds: ['hard']});
 for (const name of DAY_NAMES) {
  await expect(hoursOn(page, name)).toHaveValue('');
  await expect(kindOn(page, name)).toHaveValue('either');
 }
 await page.getByRole('button', {name: 'Rebuild week'}).click();
 await expect(page.getByRole('heading', {name: 'Rebuild this week'})).toBeHidden();
 expect(short[0]).toMatchObject({
  preferences: {day_hours: NO_LIMIT, day_kinds: EITHER},
 });
});
