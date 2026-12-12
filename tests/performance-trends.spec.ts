// @covers frontend/src/components/CyclingSensorTrends.tsx
// @covers frontend/src/pages/PerformanceTrends.tsx
// @covers frontend/src/pages/performanceTrends.css
// @covers frontend/src/utils/comparisonPeriods.ts
// @covers frontend/src/utils/distance.ts
// @covers frontend/src/hooks/usePerformanceTrends.ts
// @covers frontend/src/api/trends.ts
// @covers frontend/src/routes/AppRoutes.tsx
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const TIMEZONE = 'America/Los_Angeles';
process.env.TZ = TIMEZONE;
const FIXED_NOW = new Date(2026, 11, 9, 12, 0, 0);
test.use({timezoneId: TIMEZONE});

const frontendDir = path.resolve(process.cwd(), 'frontend');
const signedInUser = {email: 'rider@example.com', username: 'rider', email_verified: true};
const dashboard = {
 athlete: {id: 7, name: 'Demo Athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete'},
 state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [],
 announcements: [],
};
const COMPARE = 'http://localhost:8000/api/performance/trends/compare/**';
const EXTREMES = 'http://localhost:8000/api/performance/trends/extremes/**';
const NO_HISTORY = 'At least two complete months or years are needed within the recorded history.';
const RANKED = 'Ranked by riding time between the first and last recorded rides. Import gaps can affect the ranking.';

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

function stats(overrides: Record<string, unknown> = {}) {
 return {
  days: 30, ride_count: 4, total_distance_km: 100, total_duration_hours: 6, total_training_load: 180,
  elevation_m: 400, rides_with_power: 3, best_5_min_watts: 310, best_20_min_watts: 270, ...overrides,
 };
}

async function stubApi(page: Page) {
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  const body = url.includes('/auth/session/') ? {user: signedInUser, csrf_token: 'test'}
   : url.includes('/activities/') ? [{id: 1, started_at: '2024-06-15T19:00:00Z', distance_km: 20}]
   : url.includes('/dashboard/') ? dashboard
   : url.includes('/workouts/') || url.includes('/training-plans/') || url.includes('/workout-templates/') ? []
   : url.includes('/strava/status/') ? {connected: false}
   : {};
  await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
 });
}

function metricRow(page: Page, label: string) {
 return page.getByRole('row').filter({has: page.getByRole('rowheader', {name: label, exact: true})});
}

async function openTrends(page: Page) {
 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/performance/trends');
 await expect(page.getByRole('heading', {name: 'Performance Trends'})).toBeVisible();
}

test.beforeAll(async () => {
 await startVite();
});

test.afterAll(() => {
 devServer?.kill('SIGTERM');
});

test('shows the two cycling periods in kilometers, with blanks where a metric is missing @smoke', async ({page}) => {
 let release = () => {};
 const gate = new Promise<void>(resolve => { release = resolve; });
 let hold = true;
 const queries: URLSearchParams[] = [];
 await stubApi(page);
 await page.route(COMPARE, async route => {
  queries.push(new URL(route.request().url()).searchParams);
  if (hold) await gate;
  const first = stats({best_20_min_watts: null});
  const second = stats({
   ride_count: 6, total_distance_km: 80.5, total_duration_hours: 4, total_training_load: 200,
   elevation_m: null, rides_with_power: 1, best_5_min_watts: 295,
  });
  await route.fulfill({json: {first, second}});
 });

 try {
  await page.clock.setFixedTime(FIXED_NOW);
  await page.goto(baseURL + '/performance/trends');
  await expect(page.getByRole('status')).toHaveText('Loading cycling comparison…');
  hold = false;
  release();

  const presets = page.getByRole('group', {name: 'Comparison preset'});
  await expect(presets.getByRole('button', {name: 'Last 30 days'})).toHaveAttribute('aria-pressed', 'true');
  await expect(presets.getByRole('button', {name: 'This week vs. last'})).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('columnheader', {name: /Last 30 days/})).toContainText('Nov 10, 2026 – Dec 9, 2026');
  await expect(page.getByRole('columnheader', {name: /Previous 30 days/})).toContainText('Oct 11, 2026 – Nov 9, 2026');
  await expect(metricRow(page, 'Rides').getByRole('cell')).toHaveText(['4', '6', '−2']);
  await expect(metricRow(page, 'Time').getByRole('cell')).toHaveText(['6 h', '4 h', '+2 h']);
  await expect(metricRow(page, 'Distance').getByRole('cell')).toHaveText(['100 km', '80.5 km', '+19.5 km']);
  await expect(metricRow(page, 'Elevation gain').getByRole('cell')).toHaveText(['400 m', '—', '—']);
  await expect(metricRow(page, 'Training load').getByRole('cell')).toHaveText(['180 TSS', '200 TSS', '−20 TSS']);
  await expect(metricRow(page, 'Rides with power').getByRole('cell')).toHaveText(['3', '1', '+2']);
  await expect(metricRow(page, 'Best 5-minute power').getByRole('cell')).toHaveText(['310 W', '295 W', '+15 W']);
  await expect(metricRow(page, 'Best 20-minute power').getByRole('cell')).toHaveText(['—', '270 W', '—']);
  await expect(page.getByRole('rowheader', {name: 'Average time per week'})).toHaveCount(0);
  await expect(page.getByText('Totals use imported rides. A dash means the metric wasn’t recorded.')).toBeVisible();
  expect(queries.at(-1)?.get('first_start')).toBe('2026-11-10');
  expect(queries.at(-1)?.get('first_end')).toBe('2026-12-09');
  expect(queries.at(-1)?.get('second_start')).toBe('2026-10-11');
  expect(queries.at(-1)?.get('second_end')).toBe('2026-11-09');
  expect(queries.at(-1)?.get('ride_type')).toBe('all');
  expect(queries.at(-1)?.get('timezone')).toBe(TIMEZONE);
 } finally {
  release();
 }
});

test('says which period has no cycling rides @smoke', async ({page}) => {
 await stubApi(page);
 await page.route(COMPARE, async route => {
  const rideType = new URL(route.request().url()).searchParams.get('ride_type');
  const empty = stats({ride_count: 0, rides_with_power: 0, elevation_m: null, best_5_min_watts: null, best_20_min_watts: null});
  const ridden = stats({ride_count: 2});
  if (rideType === 'outdoor') {
   await route.fulfill({json: {first: empty, second: ridden}});
   return;
  }
  if (rideType === 'indoor') {
   await route.fulfill({json: {first: ridden, second: empty}});
   return;
  }
  await route.fulfill({json: {first: empty, second: empty}});
 });
 await openTrends(page);
 await expect(page.getByRole('status')).toHaveText('No cycling rides recorded in either period.');
 await expect(metricRow(page, 'Rides').getByRole('cell')).toHaveText(['0', '0', '+0']);

 await page.getByLabel('Ride type').selectOption('outdoor');
 await expect(page.getByRole('status')).toHaveText('No cycling rides recorded in Last 30 days.');
 await page.getByLabel('Ride type').selectOption('indoor');
 await expect(page.getByRole('status')).toHaveText('No cycling rides recorded in Previous 30 days.');
});

test('loads the comparison again after it fails @smoke', async ({page}) => {
 let attempts = 0;
 await stubApi(page);
 await page.route(COMPARE, async route => {
  attempts += 1;
  if (attempts === 1) {
   await route.fulfill({status: 503, contentType: 'application/json', body: JSON.stringify({detail: 'Comparison is unavailable right now.'})});
   return;
  }
  await route.fulfill({json: {first: stats(), second: stats({ride_count: 5})}});
 });
 await openTrends(page);
 await expect(page.getByRole('alert')).toHaveText('Comparison is unavailable right now.');
 await expect(page.getByRole('table', {name: 'Cycling comparison'})).toHaveCount(0);
 await page.getByRole('button', {name: 'Try again'}).click();
 await expect(page.getByRole('table', {name: 'Cycling comparison'})).toBeVisible();
 await expect(page.getByRole('alert')).toHaveCount(0);
 await expect(metricRow(page, 'Rides').getByRole('cell').nth(2)).toHaveText('−1');
 expect(attempts).toBe(2);
});

test('shows weekly averages when the periods have different lengths @smoke', async ({page}) => {
 await stubApi(page);
 await page.route(COMPARE, async route => {
  const indoor = new URL(route.request().url()).searchParams.get('ride_type') === 'indoor';
  const first = stats(indoor ? {days: 31, total_duration_hours: 10, total_distance_km: 100} : {});
  const second = stats(indoor ? {days: 28, total_duration_hours: 8, total_distance_km: 70} : {});
  await route.fulfill({json: {first, second}});
 });
 await openTrends(page);
 await expect(page.getByRole('rowheader', {name: 'Average distance per week'})).toHaveCount(0);
 await page.getByLabel('Ride type').selectOption('indoor');
 await expect(metricRow(page, 'Average time per week').getByRole('cell')).toHaveText(['2.3 h', '2 h', '+0.3 h']);
 await expect(metricRow(page, 'Average distance per week').getByRole('cell')).toHaveText(['22.6 km', '17.5 km', '+5.1 km']);
});

test('picks months, separates a shared year, and explains the busiest-period shortcut', async ({page}) => {
 const compareQueries: URLSearchParams[] = [];
 const extremeQueries: URLSearchParams[] = [];
 await stubApi(page);
 await page.route(COMPARE, async route => {
  compareQueries.push(new URL(route.request().url()).searchParams);
  await route.fulfill({json: {first: stats(), second: stats()}});
 });
 await page.route(EXTREMES, async route => {
  const query = new URL(route.request().url()).searchParams;
  extremeQueries.push(query);
  if (query.get('scale') === 'year') {
   await route.fulfill({status: 400, contentType: 'application/json', body: JSON.stringify({detail: 'Choose a valid time zone.'})});
   return;
  }
  if (query.get('ride_type') === 'outdoor') {
   await route.fulfill({json: {periods: {first: {year: 2024, month: 5}, second: {year: 2025, month: 0}}}});
   return;
  }
  await route.fulfill({json: {periods: null}});
 });
 await openTrends(page);
 await page.getByRole('button', {name: 'Pick periods'}).click();
 const shortcut = page.getByRole('button', {name: 'Busiest vs. quietest'});
 const firstPeriod = page.getByRole('group', {name: 'First period'});
 const secondPeriod = page.getByRole('group', {name: 'Second period'});
 await expect(shortcut).toBeDisabled();
 await expect(page.getByText(NO_HISTORY)).toBeVisible();
 await expect(firstPeriod.getByLabel('Year').locator('option')).toHaveText(['2026', '2025', '2024']);
 await expect(firstPeriod.getByLabel('Month')).toHaveValue('11');
 await expect(secondPeriod.getByLabel('Month')).toHaveValue('10');
 await expect.poll(() => compareQueries.at(-1)?.get('first_end')).toBe('2026-12-31');
 expect(compareQueries.at(-1)?.get('second_start')).toBe('2026-11-01');
 expect(extremeQueries.at(-1)?.get('scale')).toBe('month');
 expect(extremeQueries.at(-1)?.get('timezone')).toBe(TIMEZONE);

 await firstPeriod.getByLabel('Month').selectOption('1');
 await expect.poll(() => compareQueries.at(-1)?.get('first_start')).toBe('2026-02-01');
 expect(compareQueries.at(-1)?.get('first_end')).toBe('2026-02-28');

 await page.getByLabel('Period length').selectOption('year');
 await expect(firstPeriod.getByLabel('Month')).toHaveCount(0);
 await expect.poll(() => compareQueries.at(-1)?.get('second_end')).toBe('2025-12-31');
 expect(compareQueries.at(-1)?.get('first_start')).toBe('2026-01-01');
 await expect(page.getByText('Choose a valid time zone.')).toBeVisible();
 await expect(page.getByText(NO_HISTORY)).toHaveCount(0);
 await expect(shortcut).toBeDisabled();
 expect(extremeQueries.at(-1)?.get('scale')).toBe('year');

 await page.getByLabel('Period length').selectOption('month');
 await firstPeriod.getByLabel('Year').selectOption('2024');
 await secondPeriod.getByLabel('Year').selectOption('2024');
 await page.getByLabel('Period length').selectOption('year');
 await expect.poll(() => compareQueries.at(-1)?.get('first_end')).toBe('2024-12-31');
 expect(compareQueries.at(-1)?.get('second_end')).toBe('2025-12-31');

 await page.getByLabel('Period length').selectOption('month');
 await page.getByLabel('Ride type').selectOption('outdoor');
 await expect(shortcut).toBeEnabled();
 await expect(page.getByText(RANKED)).toBeVisible();
 expect(extremeQueries.at(-1)?.get('ride_type')).toBe('outdoor');
 expect(extremeQueries.at(-1)?.get('scale')).toBe('month');
});

test('compares heart rate, power and cadence with coverage and selectable trend details', async ({page}) => {
 await stubApi(page);
 const sensor = (average: number | null, rides: number) => ({average, rides, buckets: [{average, rides}]});
 await page.route(COMPARE, route => route.fulfill({json: {
  sensor_interval: 'week',
  first: stats({sensors: {heart_rate: sensor(142, 3), power: sensor(204, 2), cadence: sensor(91, 1)}}),
  second: stats({sensors: {heart_rate: sensor(145, 4), power: sensor(null, 0), cadence: sensor(88, 3)}}),
 }}));
 await page.setViewportSize({width: 320, height: 780});
 await openTrends(page);
 const sensors = page.getByRole('region', {name: 'Cycling sensor trends'});
 const heartRate = sensors.getByRole('button', {name: 'Heart rate', exact: true});
 await expect(heartRate).toHaveAttribute('aria-pressed', 'true');
 await expect(heartRate.getByText('142 bpm')).toBeVisible();
 await expect(heartRate.getByText('3 of 4 rides')).toBeVisible();

 await sensors.getByRole('button', {name: 'Power', exact: true}).click();
 await expect(sensors.getByRole('heading', {name: 'Power by week'})).toBeVisible();
 await sensors.getByText('Show week values').click();
 const table = sensors.getByRole('table');
 await expect(table.getByText('204 W')).toBeVisible();
 await expect(table.getByText('Nov 10 – Nov 16')).toBeVisible();
 await expect(table.getByText('—', {exact: true})).toBeVisible();

 await sensors.getByRole('button', {name: 'Cadence', exact: true}).click();
 await expect(sensors.getByRole('heading', {name: 'Cadence by week'})).toBeVisible();
 await expect(table.getByText('91 rpm')).toBeVisible();
 await expect(table.getByText('88 rpm')).toBeVisible();
 expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

 await page.getByRole('button', {name: 'This week vs. last'}).click();
 await expect(sensors.getByRole('button', {name: 'Cadence', exact: true})).toHaveAttribute('aria-pressed', 'true');
});
