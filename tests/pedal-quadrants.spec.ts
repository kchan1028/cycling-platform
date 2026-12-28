// @covers frontend/src/components/PedalQuadrants.tsx
// @covers frontend/src/components/pedalQuadrants.css
// @covers frontend/src/utils/pedalQuadrants.ts
// @covers frontend/src/api/trends.ts
// @covers frontend/src/pages/TrainingAnalysis.tsx
// @covers frontend/src/pages/RideAnalysis.tsx
// @covers backend/training/services/pedal_quadrants.py
// @covers backend/training/views/season_analysis.py
import {expect, test, type Page, type Route} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import {emptyPowerProfile} from './support/emptyPowerProfile';

const TIMEZONE = 'America/Los_Angeles';
process.env.TZ = TIMEZONE;
test.use({locale: 'en-US', timezoneId: TIMEZONE});

const frontendDir = path.resolve(process.cwd(), 'frontend');
const signedInUser = {email: 'coach@example.com', username: 'coach', email_verified: true};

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

const analysis = {
 athlete_name: 'Ann Rider', today: '2026-12-17',
 power_model: {date: '2026-12-17', cp_watts: null, w_prime_joules: null, status: 'insufficient_efforts', efforts: []},
 power_history: [],
 load: {race_date: null, projected_form: null, power_rides: 0, estimated_rides: 0, days: []},
};

const base = {weeks: 4 as number | null, rides: 9, considered: 12, left_out: [{reason: 'waiting', count: 2}, {reason: 'no_power_or_cadence', count: 1}],
 rules: {cadence_days: 90, cadence_min_rides: 5, confirmed: false}};
// A made-up spread of riding: most time near 88 rpm at a light torque, some low-cadence climbing.
const cells = [55, 60, 65, 70, 75, 80, 85, 90, 95, 100].flatMap((rpm, row) => [4, 8, 12, 16, 20, 24, 28, 32, 36, 40].map((torque, column) =>
 [rpm, torque, Math.round(3000 * Math.exp(-((row - 6) ** 2) / 5 - ((column - 3) ** 2) / 5) + 500 * Math.exp(-((row - 2) ** 2) / 3 - ((column - 8) ** 2) / 4))]));
const shown = {
 ...base, status: 'shown', ftp: 250, usual_cadence: 88, threshold_torque: 27.1, seconds: 57_600, cadence_step: 5, torque_step: 4, cells,
 quadrants: [{key: 'high_torque_high_cadence', seconds: 2880, pct: 5}, {key: 'high_torque_low_cadence', seconds: 11_520, pct: 20},
  {key: 'low_torque_low_cadence', seconds: 20_160, pct: 35}, {key: 'low_torque_high_cadence', seconds: 23_040, pct: 40}],
};
const recordedRide = {
 id: 55, name: 'Hill repeats', started_at: '2026-12-10T17:00:00Z', sport_type: 'Ride', source: 'strava', strava_id: 987,
 duration_seconds: 3600, distance_km: 30, elevation_m: 400, avg_power: 180, avg_power_source: 'measured', normalized_power: 210,
 avg_hr: 140, avg_cadence: 78, training_load: 70, climbs_pending: false,
};
const timeline = {elapsed_seconds: 60, bucket_seconds: 1, series: {}, intervals: [], interval_note: null, workout_name: null, best_efforts: {}};

async function install(page: Page, role: 'coach' | 'athlete', onPedalling: (route: Route) => Promise<void>) {
 const paths: string[] = [];
 await page.route('http://localhost:8000/**', async route => {
  const url = new URL(route.request().url());
  const pathname = url.pathname;
  const json = (body: unknown, status = 200) => route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body)});
  if (pathname.endsWith('/pedalling/')) {
   paths.push(`${pathname}${url.search}`);
   await onPedalling(route);
   return;
  }
  if (pathname.endsWith('/activities/55/')) return json(recordedRide);
  if (pathname.endsWith('/timeline/')) return json(timeline);
  if (pathname.endsWith('/analysis/')) return json(analysis);
  if (pathname === '/api/auth/session/') return json({user: signedInUser, csrf_token: 'test'});
  if (pathname === '/api/dashboard/') return json({
   athlete: {id: role === 'coach' ? 3 : 7, name: 'Rider Lee', ftp: 250, weekly_hours: 8, role, timezone: TIMEZONE},
   state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
   recommendation: {workout: {name: 'Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
   upcoming: [], announcements: [],
  });
  if (pathname.endsWith('/goal/')) return json({goal: null, today: '2026-12-17'});
  if (pathname.endsWith('/goal/suggestion/')) return json({suggestion: null, reason: 'few_rides'});
  if (pathname.includes('/power-profile/')) return json(emptyPowerProfile);
  if (pathname === '/api/strava/status/') return json({connected: false});
  if (pathname === '/api/activities/' || pathname === '/api/workouts/') return json([]);
  return json({});
 });
 return paths;
}

test.beforeAll(async () => {
 await startVite();
});

test.afterAll(() => {
 devServer?.kill('SIGTERM');
});

test('splits the last weeks of pedalling into four, with every share in a table, on a 360 px phone @smoke', async ({page}) => {
 const paths = await install(page, 'athlete', route => route.fulfill({json: shown}));
 await page.setViewportSize({width: 360, height: 800});
 await page.goto(baseURL + '/performance/analysis');
 const panel = page.getByRole('region', {name: '40% of pedalling time was at low torque and high cadence'});
 await expect(panel).toContainText('doesn’t show what limits it');
 await expect(panel.getByRole('img')).toHaveAttribute('aria-label', /split at 27\.1 newton metres and 88 rpm\. High torque, high cadence: 5%\./);
 await expect(panel.getByRole('row')).toHaveCount(5);
 await expect(panel.getByRole('row', {name: /High torque, low cadence/}).getByRole('cell')).toHaveText(['20%', '3 h 12 min']);
 await expect(panel).toContainText('16 h 0 min of pedalling over 9 rides');
 await expect(panel).toContainText('Left out: not worked out yet (2), no measured power with cadence (1).');
 await panel.getByText('How this is worked out').click();
 await expect(panel).toContainText('Working estimate');
 expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

 await page.getByLabel('Ride type').selectOption('outdoor');
 await panel.getByLabel('Period').focus();
 await panel.getByLabel('Period').selectOption('12');
 await expect(panel).toBeVisible();
 await expect(panel.getByLabel('Period')).toBeFocused();
 await expect.poll(() => paths).toEqual(['/api/performance/pedalling/?weeks=4', '/api/performance/pedalling/?weeks=4&ride_type=outdoor',
  '/api/performance/pedalling/?weeks=12&ride_type=outdoor']);
});

test('a ride page shows that ride’s pedalling once its recording is read @smoke', async ({page}) => {
 const paths = await install(page, 'athlete', route => route.fulfill({json: {...shown, weeks: null, rides: 1, considered: 1, left_out: [], seconds: 3300}}));
 await page.goto(baseURL + '/activities/55');
 const panel = page.getByRole('region', {name: '40% of pedalling time was at low torque and high cadence'});
 await expect(panel).toContainText('55 min of pedalling');
 await expect(panel.getByLabel('Period')).toHaveCount(0);
 expect(paths).toEqual(['/api/performance/pedalling/?activity=55']);
});

test('a ride page says why a recording could not be read, and leaves the panel out without sensors', async ({page}) => {
 let reason = 'unavailable';
 const paths = await install(page, 'athlete', route => route.fulfill({json: {...base, weeks: null, rides: 0, considered: 1, status: 'no_pedalling', left_out: [{reason, count: 1}]}}));
 await page.goto(baseURL + '/activities/55');
 await expect(page.getByRole('region', {name: 'Torque and cadence can’t be shown'})).toContainText('This ride’s recording is no longer available');
 reason = 'no_power_or_cadence';
 const answered = page.waitForResponse(response => response.url().includes('/pedalling/'));
 await page.reload();
 await (await answered).finished();
 expect(paths.length).toBe(2);
 // Two frames, so the panel has drawn whatever the answer gives it.
 await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
 await expect(page.getByRole('heading', {name: 'Hill repeats'})).toBeVisible();
 await expect(page.getByText('Torque and cadence')).toHaveCount(0);
});

test('a coach is told what is missing, and a failed load can be tried again', async ({page}) => {
 let reply: unknown = {...base, status: 'no_ftp'};
 const paths = await install(page, 'coach', route => reply ? route.fulfill({json: reply}) : route.fulfill({status: 500, json: {detail: 'Server error'}}));
 await page.goto(baseURL + '/coaching/11/analysis');
 const empty = page.getByRole('region', {name: 'No confirmed FTP to split torque and cadence'});
 await expect(empty).toContainText('the athlete needs to confirm their FTP');
 await expect(empty.getByRole('img')).toHaveCount(0);
 expect(paths).toEqual(['/api/coach/athletes/11/pedalling/?weeks=4']);

 reply = null;
 await page.reload();
 await expect(page.getByText('Torque and cadence isn’t available right now.')).toBeVisible();
 reply = shown;
 await page.getByRole('button', {name: 'Reload torque and cadence'}).click();
 await expect(page.getByRole('region', {name: /^40% of pedalling time/})).toBeVisible();
});

test('a ride page names no pedalling, an excluded sensor, a refused recording, and one still to be read', async ({page}) => {
 const empty = (reason: string) => ({...base, weeks: null, rides: 0, considered: 1, status: 'no_pedalling', left_out: [{reason, count: 1}]});
 let body: unknown = empty('never_pedalled');
 await install(page, 'athlete', route => route.fulfill({json: body}));
 await page.goto(baseURL + '/activities/55');
 const none = page.getByRole('region', {name: 'No pedalling was recorded'});
 await expect(none).toContainText('no pedalling on this ride');
 await expect(none.getByRole('img')).toHaveCount(0);
 await expect(none.getByLabel('Period')).toHaveCount(0);

 async function show(reason: string) {
  body = empty(reason);
  const answered = page.waitForResponse(response => response.url().includes('/pedalling/'));
  await page.reload();
  await (await answered).finished();
  return page.getByRole('region', {name: 'Torque and cadence can’t be shown'});
 }
 await expect(await show('sensor_excluded')).toContainText('Power or cadence was excluded from this ride in Sensor corrections');
 await expect(await show('denied')).toContainText('Reconnect Strava in your profile.');
 await expect(await show('waiting')).toContainText('hasn’t been read for torque and cadence yet');
});

test('rides still to be read come before ones without pedalling, and the other empty states keep the period menu', async ({page}) => {
 let body: unknown = {...base, status: 'no_pedalling', rides: 0, considered: 5,
  left_out: [{reason: 'never_pedalled', count: 3}, {reason: 'waiting', count: 2}]};
 await install(page, 'athlete', route => route.fulfill({json: body}));
 await page.goto(baseURL + '/performance/analysis');
 const unread = page.getByRole('region', {name: 'Torque and cadence can’t be shown'});
 await expect(unread).toContainText('Some of these rides’ recordings haven’t been read');
 await expect(unread).toContainText('Left out: no pedalling recorded (3), not worked out yet (2).');
 await expect(page.getByRole('heading', {name: 'No pedalling was recorded'})).toHaveCount(0);
 await expect(unread.getByLabel('Period')).toBeVisible();
 await expect(unread.getByRole('img')).toHaveCount(0);

 body = {...base, status: 'no_usual_cadence', rides: 2, considered: 2, left_out: []};
 let answered = page.waitForResponse(response => response.url().includes('/pedalling/'));
 await page.reload();
 await (await answered).finished();
 const few = page.getByRole('region', {name: 'Too few rides to know the usual cadence yet'});
 await expect(few).toContainText('at least 5 rides with power and cadence in the 90 days up to today');
 await expect(few.getByLabel('Period')).toBeVisible();

 body = {...base, status: 'no_ftp', rides: 9, considered: 9, left_out: []};
 answered = page.waitForResponse(response => response.url().includes('/pedalling/'));
 await page.reload();
 await (await answered).finished();
 const ftp = page.getByRole('region', {name: 'Confirm your FTP to split torque and cadence'});
 await expect(ftp).toContainText('Confirm your FTP in your profile.');
 await expect(ftp.getByLabel('Period')).toBeVisible();
});

test('an answer missing a quadrant is a failed load, and reloading a complete one draws the chart', async ({page}) => {
 let reply: unknown = {...shown, quadrants: shown.quadrants.slice(1)};
 await install(page, 'athlete', route => route.fulfill({json: reply}));
 await page.goto(baseURL + '/performance/analysis');
 const failed = page.getByRole('region', {name: 'Couldn’t load this chart'});
 await expect(failed.getByText('Torque and cadence isn’t available right now.')).toBeVisible();
 await expect(failed.getByRole('img')).toHaveCount(0);
 await expect(failed.getByLabel('Period')).toBeVisible();
 reply = shown;
 await page.getByRole('button', {name: 'Reload torque and cadence'}).click();
 await expect(page.getByRole('region', {name: /^40% of pedalling time/})).toBeVisible();
 await expect(page.getByLabel('Period')).toBeVisible();
});
