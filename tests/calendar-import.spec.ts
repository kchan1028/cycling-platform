// @covers frontend/src/components/workout/CalendarImport.tsx
// @covers frontend/src/pages/Calendar.tsx
// @covers frontend/src/api/workouts.ts
// @covers frontend/src/pages/workoutLibrary.css
import {expect, test, type Page, type Request} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const TIMEZONE = 'America/Los_Angeles';
const FIXED_NOW = new Date(2026, 11, 9, 12, 0, 0);
test.use({timezoneId: TIMEZONE, locale: 'en-US'});

const frontendDir = path.resolve(process.cwd(), 'frontend');
const signedInUser = {email: 'rider@example.com', username: 'rider', email_verified: true};
const dashboard = {
 athlete: {id: 7, name: 'Demo Athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete', timezone: TIMEZONE},
 state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [],
 announcements: [],
};

const CSV = [
 'scheduled_date,name,workout_type,duration_minutes',
 '2026-01-15,Long ride,Endurance,120',
 '2026-01-16,Bad row,Endurance,',
].join('\n') + '\n';
const SKIPPED = 'Use whole minutes for duration.';
const FILE_ERROR = 'The calendar CSV could not be read near row 2.';

type Upload = {body: string; csrf: string | undefined; contentType: string; method: string; path: string};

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

function rawBody(request: Request): string {
 const buffer = request.postDataBuffer();
 if (!buffer) throw new Error('Calendar import had no body');
 return buffer.toString('latin1');
}

function plannedRide() {
 return {
  id: 41,
  scheduled_date: '2026-01-15',
  name: 'Long ride',
  workout_type: 'Endurance',
  duration_minutes: 120,
  target_intensity: 0.7,
  status: 'planned',
  notes: 'Easy, seated',
 };
}

async function stubCalendar(page: Page, onImport: (index: number) => Promise<{status: number; json: unknown}>) {
 const workouts: ReturnType<typeof plannedRide>[] = [];
 const uploads: Upload[] = [];
 let workoutGets = 0;
 let dashboardGets = 0;
 await page.route('http://localhost:8000/**', async route => {
  const request = route.request();
  const url = request.url();
  if (url.includes('/calendar/import/')) {
   const index = uploads.length;
   uploads.push({
    body: rawBody(request),
    csrf: request.headers()['x-csrftoken'],
    contentType: request.headers()['content-type'] ?? '',
    method: request.method(),
    path: new URL(url).pathname,
   });
   const reply = await onImport(index);
   await route.fulfill({status: reply.status, contentType: 'application/json', body: JSON.stringify(reply.json)});
   return;
  }
  if (new URL(url).pathname.endsWith('/workouts/')) {
   workoutGets += 1;
   await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(workouts)});
   return;
  }
  if (url.includes('/dashboard/')) {
   dashboardGets += 1;
   await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(dashboard)});
   return;
  }
  const body = url.includes('/auth/session/') ? {user: signedInUser, csrf_token: 'test'}
   : url.includes('/activities/') || url.includes('/workouts/') ? []
   : url.includes('/training-plans/') || url.includes('/workout-templates/') ? []
   : url.includes('/strava/status/') ? {connected: false}
   : url.includes('/account/timezones/') ? ['UTC', TIMEZONE]
   : {};
  await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
 });
 return {workouts, uploads, workoutGets: () => workoutGets, dashboardGets: () => dashboardGets};
}

async function openCalendar(page: Page) {
 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/calendar');
 const calendar = page.getByRole('region', {name: 'Training calendar'});
 await expect(calendar).toBeVisible();
 return calendar;
}

test.beforeAll(async () => {
 await startVite();
});

test.afterAll(() => {
 devServer?.kill('SIGTERM');
});

test('imports a calendar CSV onto its dates and lists the rows it skipped @smoke', async ({page}) => {
 let release = () => {};
 const hold = new Promise<void>(resolve => { release = resolve; });
 let held = true;
 const api = await stubCalendar(page, async () => {
  if (held) {
   held = false;
   await hold;
  }
  api.workouts.push(plannedRide());
  return {status: 200, json: {
   imported_count: 1,
   first_date: '2026-01-15',
   skipped: [{row: 3, reason: SKIPPED}],
  }};
 });

 const calendar = await openCalendar(page);
 await expect.poll(() => api.workoutGets()).toBeGreaterThan(0);
 await expect.poll(() => api.dashboardGets()).toBeGreaterThan(0);
 const workoutsBefore = api.workoutGets();
 const dashboardBefore = api.dashboardGets();
 const toggle = page.getByRole('button', {name: 'Import calendar', exact: true});
 await expect(toggle).toHaveAttribute('aria-expanded', 'false');
 await expect(toggle).toHaveAttribute('aria-controls', 'calendar-import');
 await expect(page.getByRole('region', {name: 'Import calendar workouts'})).toHaveCount(0);

 await toggle.click();
 const panel = page.getByRole('region', {name: 'Import calendar workouts'});
 await expect(toggle).toHaveAttribute('aria-expanded', 'true');
 await expect(panel.getByRole('heading', {name: 'Import calendar workouts'})).toBeVisible();
 await expect(panel.getByRole('heading', {name: 'Import calendar workouts'})).toHaveCSS('margin-top', '0px');
 await expect(panel).toContainText('TrainingPeaks Workout Summary CSV');
 await expect(panel).toContainText('scheduled_date');
 await expect(panel).toContainText('duration_minutes');
 await expect(panel).toContainText('YYYY-MM-DD');
 const input = panel.getByLabel('Calendar CSV file');
 const submit = panel.getByRole('button', {name: 'Import workouts'});
 await expect(input).toBeEnabled();
 await expect(input).toHaveAttribute('accept', '.csv');
 await expect(input).not.toHaveAttribute('multiple');
 await expect(input).toHaveValue('');
 await expect(submit).toBeDisabled();
 await expect(panel.getByRole('status')).toBeEmpty();
 await expect(panel.getByRole('list', {name: 'Skipped calendar rows'})).toHaveCount(0);

 await toggle.click();
 await expect(panel).toHaveCount(0);
 await expect(toggle).toHaveAttribute('aria-expanded', 'false');
 await toggle.click();

 await page.getByRole('button', {name: 'Month', exact: true}).click();
 await expect(calendar.getByRole('heading')).toHaveText('December 2026');
 await input.setInputFiles({name: 'plan.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV)});
 await expect(submit).toBeEnabled();
 await submit.click();
 await expect(panel.getByRole('button', {name: 'Import workouts', exact: true})).toBeDisabled();
 await expect(input).toBeDisabled();
 await expect(panel.getByRole('alert')).toHaveCount(0);
 release();

 await expect(panel.getByRole('status')).toHaveText('1 imported, 1 skipped.');
 const skipped = panel.getByRole('list', {name: 'Skipped calendar rows'});
 await expect(skipped).toHaveText(`Row 3 · ${SKIPPED}`);
 await expect(skipped).toHaveCSS('overflow-wrap', 'anywhere');
 await expect(skipped).toHaveCSS('max-height', '192px');
 await expect(input).toBeEnabled();
 await expect(input).toHaveValue('');
 await expect(panel.getByRole('button', {name: 'Import workouts'})).toBeDisabled();
 await expect(calendar.getByRole('heading')).toHaveText('January 2026');
 const day = calendar.getByRole('region', {name: 'Thursday, January 15, 2026'});
 await expect(day.getByRole('button', {name: 'Endurance Long ride 120 min'})).toBeVisible();
 await expect.poll(() => api.workoutGets()).toBe(workoutsBefore + 1);
 await expect.poll(() => api.dashboardGets()).toBe(dashboardBefore + 1);

 expect(api.uploads).toHaveLength(1);
 expect(api.uploads[0].csrf).toBe('test');
 expect(api.uploads[0]).toMatchObject({method: 'POST', path: '/api/calendar/import/'});
 expect(api.uploads[0].contentType).toContain('multipart/form-data');
 expect(api.uploads[0].contentType).not.toContain('application/json');
 expect(api.uploads[0].body).toContain('name="file"');
 expect(api.uploads[0].body).toContain('filename="plan.csv"');
 expect(api.uploads[0].body).toContain('2026-01-15,Long ride,Endurance,120');
 expect(api.uploads[0].body).not.toContain('name="files"');
});

test('a failed import shows the error, and a file that adds nothing leaves the month in place', async ({page}) => {
 let calls = 0;
 const api = await stubCalendar(page, async () => {
  calls += 1;
  if (calls === 1) {
   api.workouts.push(plannedRide());
   return {status: 200, json: {imported_count: 1, first_date: '2026-01-15', skipped: [{row: 3, reason: SKIPPED}]}};
  }
  if (calls === 2) return {status: 400, json: {detail: FILE_ERROR}};
  return {status: 200, json: {imported_count: 0, first_date: null, skipped: [{row: 2, reason: 'An identical workout is already on your calendar.'}]}};
 });

 const calendar = await openCalendar(page);
 await page.getByRole('button', {name: 'Import calendar', exact: true}).click();
 const panel = page.getByRole('region', {name: 'Import calendar workouts'});
 await page.getByRole('button', {name: 'Month', exact: true}).click();
 await panel.getByLabel('Calendar CSV file').setInputFiles({name: 'plan.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV)});
 await panel.getByRole('button', {name: 'Import workouts'}).click();
 await expect(calendar.getByRole('heading')).toHaveText('January 2026');
 await expect(panel.getByRole('status')).toHaveText('1 imported, 1 skipped.');
 await expect.poll(() => api.workoutGets()).toBeGreaterThan(0);
 const workoutsAfterImport = api.workoutGets();
 const dashboardAfterImport = api.dashboardGets();

 await panel.getByLabel('Calendar CSV file').setInputFiles({name: 'broken.csv', mimeType: 'text/csv', buffer: Buffer.from('scheduled_date,name\n"unterminated')});
 await panel.getByRole('button', {name: 'Import workouts'}).click();
 await expect(panel.getByRole('alert')).toHaveText(FILE_ERROR);
 await expect(panel.getByRole('status')).toBeEmpty();
 await expect(panel.getByRole('list', {name: 'Skipped calendar rows'})).toHaveCount(0);
 await expect(calendar.getByRole('heading')).toHaveText('January 2026');
 await expect(calendar.getByRole('region', {name: 'Thursday, January 15, 2026'}).getByRole('button', {name: 'Endurance Long ride 120 min'})).toBeVisible();
 await expect(panel.getByLabel('Calendar CSV file')).toBeEnabled();
 expect(api.workoutGets()).toBe(workoutsAfterImport);
 expect(api.dashboardGets()).toBe(dashboardAfterImport);

 await panel.getByLabel('Calendar CSV file').setInputFiles({name: 'again.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV)});
 await panel.getByRole('button', {name: 'Import workouts'}).click();
 await expect(panel.getByRole('status')).toHaveText('0 imported, 1 skipped.');
 await expect(panel.getByRole('list', {name: 'Skipped calendar rows'})).toHaveText('Row 2 · An identical workout is already on your calendar.');
 await expect(panel.getByRole('alert')).toHaveCount(0);
 await expect(calendar.getByRole('heading')).toHaveText('January 2026');
 expect(api.workoutGets()).toBe(workoutsAfterImport);
 expect(api.dashboardGets()).toBe(dashboardAfterImport);
 expect(api.uploads).toHaveLength(3);
 expect(api.uploads[1].body).toContain('filename="broken.csv"');
 expect(api.uploads[2].body).toContain('filename="again.csv"');
 expect(api.uploads[2].path).toBe('/api/calendar/import/');
});
