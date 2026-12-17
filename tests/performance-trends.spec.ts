// @covers frontend/src/components/CyclingBestEfforts.tsx
// @covers frontend/src/components/RecentPowerCurve.tsx
// @covers frontend/src/components/recentPowerCurve.css
// @covers frontend/src/components/AnalysisLineChart.tsx
// @covers frontend/src/pages/RideAnalysis.tsx
// @covers frontend/src/pages/Performance.tsx
// @covers frontend/src/components/cyclingBestEfforts.css
// @covers frontend/src/components/CyclingSensorTrends.tsx
// @covers frontend/src/components/CyclingDataCoverage.tsx
// @covers frontend/src/pages/PerformanceTrends.tsx
// @covers frontend/src/pages/TrainingAnalysis.tsx
// @covers frontend/src/pages/trainingAnalysis.css
// @covers frontend/src/components/AnalysisLineChart.tsx
// @covers frontend/src/pages/performanceTrends.css
// @covers frontend/src/utils/comparisonPeriods.ts
// @covers frontend/src/utils/distance.ts
// @covers frontend/src/hooks/usePerformanceTrends.ts
// @covers frontend/src/api/trends.ts
// @covers frontend/src/api/performance.ts
// @covers frontend/src/utils/chartFindings.ts
// @covers frontend/src/components/RideTypeSelect.tsx
// @covers frontend/src/routes/AppRoutes.tsx
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import {emptyPowerProfile} from './support/emptyPowerProfile';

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

// The weekly zone chart above the comparison, loaded so its own status never mixes with the comparison's.
const zoneSeries = (zones: number) => ({zones: Array.from({length: zones}, (_, i) => `Z${i + 1}`), rides: 0, left_out: {},
 weeks: Array.from({length: 12}, () => Array(zones).fill(0)),
 periods: [4, 8, 12].map(weeks => ({weeks, seconds: Array(zones).fill(0), pct: [], zone3_pct: null, polarization: null}))});
const weeklyZoneTime = {today: '2024-06-15', rides: 0, weeks: Array.from({length: 12}, (_, i) => `2024-03-${String(25 + i).padStart(2, '0')}`),
 rule_confirmed: false, rule: {polarized_index: 2, middle_floor: 0.01, min_hours: 3,
  bands: {power: {low: [0, 1], middle: [2, 3], high: [4, 5]}, heart_rate: {low: [0, 1], middle: [2], high: [3, 4]}}},
 power: zoneSeries(6), heart_rate: zoneSeries(5)};

async function stubApi(page: Page) {
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  const body = url.includes('/power-profile/') ? emptyPowerProfile
   : url.includes('/performance/weekly-zone-time/') ? weeklyZoneTime
   : url.includes('/auth/session/') ? {user: signedInUser, csrf_token: 'test'}
   : url.endsWith('/recorded-intervals/') ? []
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

test('shows sensor and saved effort coverage with a missing power baseline on a phone @smoke', async ({page}) => {
 await page.setViewportSize({width: 360, height: 820});
 await page.clock.setFixedTime(FIXED_NOW);
 await stubApi(page);
 const sensor = (rides: number) => ({average: null, rides, buckets: []});
 const efforts = (power_rides: number) => ({
  records: {power: {}, cadence: {}, distance: {}}, power_rides, analyzed: 0, pending: 0, next_ride_ids: [],
 });
 await page.route(COMPARE, route => route.fulfill({json: {
  first: stats({ride_count: 4, sensors: {power: sensor(3), cadence: sensor(2), heart_rate: sensor(3)},
   efforts: efforts(1), rides_with_paired_power_hr: 2}),
  second: stats({ride_count: 6, sensors: {power: sensor(6), cadence: sensor(4), heart_rate: sensor(1)},
   efforts: efforts(0), rides_with_paired_power_hr: 1}),
 }}));
 await page.goto(baseURL + '/performance/trends');
 const coverage = page.getByRole('region', {name: 'Ride data coverage'});
 await expect(coverage.getByRole('row', {name: /Power summary/}).getByRole('cell')).toHaveText(['3 of 4', '6 of 6']);
 await expect(coverage.getByRole('row', {name: /Heart-rate summary/}).getByRole('cell')).toHaveText(['3 of 4', '1 of 6']);
 await expect(coverage.getByRole('row', {name: /Cadence summary/}).getByRole('cell')).toHaveText(['2 of 4', '4 of 6']);
 await expect(coverage.getByRole('row', {name: /Saved power efforts/}).getByRole('cell')).toHaveText(['1 of 4', '0 of 6']);
 await expect(coverage.getByRole('row', {name: /Normalized power and heart rate/}).getByRole('cell')).toHaveText(['2 of 4', '1 of 6']);
 await expect(coverage.getByText(/No saved power efforts in Previous 30 days/)).toBeVisible();
 await expect(coverage.getByText(/Neither period has saved power efforts/)).toHaveCount(0);
 await expect(coverage.getByText('Power summaries can include estimates. Saved power efforts come from analyzed recordings or bests reported by the import source.')).toBeVisible();
 await expect(coverage.getByRole('table', {name: 'Average power by source'})).toHaveCount(0);
 await expect(coverage.getByText('Unknown means the import did not identify how average power was obtained. Each ride counts once.')).toHaveCount(0);
 const secondBar = await coverage.locator('.coverage-second .coverage-track > div').first().evaluate(element => getComputedStyle(element).backgroundImage);
 const firstBar = await coverage.locator('.coverage-first .coverage-track > div').first().evaluate(element => getComputedStyle(element).backgroundImage);
 expect(secondBar).toContain('repeating-linear-gradient');
 expect(firstBar).toBe('none');
 expect(await coverage.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
});

test('separates measured, estimated and unknown power averages on a phone @smoke', async ({page}) => {
 await page.setViewportSize({width: 360, height: 820});
 await page.clock.setFixedTime(FIXED_NOW);
 await stubApi(page);
 const sensor = (rides: number) => ({average: null, rides, buckets: []});
 await page.route(COMPARE, route => route.fulfill({json: {
  first: stats({ride_count: 4, sensors: {power: sensor(4), heart_rate: sensor(2)}, power_by_source: {
   measured: {average: 240, rides: 2}, estimated: {average: 0, rides: 1}, unknown: {average: 190, rides: 1},
  }}),
  second: stats({ride_count: 6, sensors: {power: sensor(2), heart_rate: sensor(1)}, power_by_source: {
   measured: {average: null, rides: 0}, estimated: {average: 125, rides: 1}, unknown: {average: 175, rides: 3},
  }}),
 }}));
 await page.goto(baseURL + '/performance/trends');
 const coverage = page.getByRole('region', {name: 'Ride data coverage'});
 const table = coverage.getByRole('table', {name: 'Average power by source'});
 await expect(table.getByRole('columnheader', {name: 'Last 30 days'})).toBeVisible();
 await expect(table.getByRole('columnheader', {name: 'Previous 30 days'})).toBeVisible();
 await expect(coverage.getByRole('row', {name: /Power summary/}).getByRole('cell')).toHaveText(['4 of 4', '2 of 6']);
 await expect(coverage.getByRole('row', {name: /Heart-rate summary/}).getByRole('cell')).toHaveText(['2 of 4', '1 of 6']);
 await expect(coverage.getByText('Power summaries can include estimates. Saved power efforts come from analyzed recordings or bests reported by the import source.')).toBeVisible();
 for (const [name, firstWatts, firstRides, secondWatts, secondRides] of [
  ['Measured power', '240 W', '2 rides', '—', '0 rides'],
  ['Estimated power', '0 W', '1 ride', '125 W', '1 ride'],
  ['Unknown power source', '190 W', '1 ride', '175 W', '3 rides'],
 ]) {
  const cells = table.getByRole('row', {name: new RegExp(name)}).getByRole('cell');
  await expect(cells).toHaveCount(2);
  await expect(cells.nth(0).getByText(firstWatts, {exact: true})).toBeVisible();
  await expect(cells.nth(0).getByText(firstRides, {exact: true})).toBeVisible();
  await expect(cells.nth(1).getByText(secondWatts, {exact: true})).toBeVisible();
  await expect(cells.nth(1).getByText(secondRides, {exact: true})).toBeVisible();
 }
 await expect(page.getByText('Unknown means the import did not identify how average power was obtained. Each ride counts once.')).toBeVisible();
 const measured = table.getByRole('row', {name: /Measured power/}).getByRole('cell').nth(0);
 const wattsBox = (await measured.locator('span').boundingBox())!;
 const countBox = (await measured.locator('small').boundingBox())!;
 expect(countBox.y).toBeGreaterThanOrEqual(wattsBox.y + wattsBox.height - 1);
 await expect(measured.locator('small')).toHaveCSS('color', 'rgb(190, 200, 216)');
 await expect(page.locator('.cycling-power-sources')).toHaveCSS('margin-top', '12px');
 expect(await table.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
});

test.describe('power source formatting', () => {
 test.use({locale: 'en-US'});

 test('rounds each source average to one decimal and leaves an unlabeled source blank @smoke', async ({page}) => {
  await page.setViewportSize({width: 360, height: 820});
  await page.clock.setFixedTime(FIXED_NOW);
  await stubApi(page);
  await page.route(COMPARE, route => route.fulfill({json: {
   first: stats({power_by_source: {
    measured: {average: 240.26, rides: 2},
    estimated: {average: 1199.94, rides: 1},
    unknown: {average: 190.04, rides: 12},
   }}),
   second: stats({power_by_source: {
    measured: {average: null, rides: 0},
    unknown: {average: 10, rides: 2},
   }}),
  }}));
  await page.goto(baseURL + '/performance/trends');
  const table = page.getByRole('table', {name: 'Average power by source'});
  const cells = (name: string) => table.getByRole('row', {name: new RegExp(name)}).getByRole('cell');
  await expect(cells('Measured power').nth(0).getByText('240.3 W', {exact: true})).toBeVisible();
  await expect(cells('Measured power').nth(0).getByText('2 rides', {exact: true})).toBeVisible();
  await expect(cells('Estimated power').nth(0).getByText('1,199.9 W', {exact: true})).toBeVisible();
  await expect(cells('Estimated power').nth(0).getByText('1 ride', {exact: true})).toBeVisible();
  await expect(cells('Unknown power source').nth(0).getByText('190 W', {exact: true})).toBeVisible();
  await expect(cells('Unknown power source').nth(0).getByText('12 rides', {exact: true})).toBeVisible();
  const unlabeled = cells('Estimated power').nth(1);
  await expect(unlabeled.getByText('—', {exact: true})).toBeVisible();
  await expect(unlabeled.locator('small')).toHaveCount(0);
  await expect(cells('Measured power').nth(1).getByText('—', {exact: true})).toBeVisible();
  await expect(cells('Measured power').nth(1).getByText('0 rides', {exact: true})).toBeVisible();
  await expect(cells('Unknown power source').nth(1).getByText('10 W', {exact: true})).toBeVisible();
  expect(await table.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
 });
});

test('says when neither period has saved power efforts and leaves an unreported count blank', async ({page}) => {
 await page.clock.setFixedTime(FIXED_NOW);
 await stubApi(page);
 const sensor = (rides: number) => ({average: null, rides, buckets: []});
 const efforts = (power_rides: number) => ({
  records: {power: {}, cadence: {}, distance: {}}, power_rides, analyzed: 0, pending: 0, next_ride_ids: [],
 });
 await page.route(COMPARE, route => route.fulfill({json: {
  first: stats({ride_count: 3, sensors: {power: sensor(2), heart_rate: sensor(1)},
   efforts: efforts(0), rides_with_paired_power_hr: 0}),
  second: stats({ride_count: 0, sensors: {power: sensor(0)}, efforts: efforts(0)}),
 }}));
 await page.goto(baseURL + '/performance/trends');
 const coverage = page.getByRole('region', {name: 'Ride data coverage'});
 await expect(coverage.getByRole('table', {name: 'Rides contributing to each metric'})).toBeVisible();
 await expect(coverage.getByText('Neither period has saved power efforts to compare.')).toBeVisible();
 await expect(coverage.getByText(/no baseline/)).toHaveCount(0);
 await expect(coverage.getByRole('row', {name: /Power summary/}).getByRole('cell')).toHaveText(['2 of 3', '0 of 0']);
 await expect(coverage.getByRole('row', {name: /Saved power efforts/}).getByRole('cell')).toHaveText(['0 of 3', '0 of 0']);
 await expect(coverage.getByRole('row', {name: /Heart-rate summary/}).getByRole('cell')).toHaveText(['1 of 3', '—']);
 await expect(coverage.getByRole('row', {name: /Normalized power and heart rate/}).getByRole('cell')).toHaveText(['0 of 3', '—']);
 await expect(coverage.getByRole('row', {name: /Cadence summary/})).toHaveCount(0);
 await expect(coverage.locator('.coverage-second .coverage-track')).toHaveCount(0);
 await expect(coverage.locator('.coverage-first .coverage-track')).toHaveCount(4);
});

test('names the earlier period when it has no saved power efforts to compare', async ({page}) => {
 await page.clock.setFixedTime(FIXED_NOW);
 await stubApi(page);
 const efforts = (power_rides: number) => ({
  records: {power: {}, cadence: {}, distance: {}}, power_rides, analyzed: 0, pending: 0, next_ride_ids: [],
 });
 await page.route(COMPARE, route => route.fulfill({json: {
  first: stats({ride_count: 2, efforts: efforts(0)}),
  second: stats({ride_count: 5, efforts: efforts(3)}),
 }}));
 await page.goto(baseURL + '/performance/trends');
 const coverage = page.getByRole('region', {name: 'Ride data coverage'});
 await expect(coverage.getByText(/No saved power efforts in Last 30 days/)).toBeVisible();
 await expect(coverage.getByText(/Neither period has saved power efforts/)).toHaveCount(0);
 await expect(coverage.getByRole('row', {name: /Saved power efforts/}).getByRole('cell')).toHaveText(['0 of 2', '3 of 5']);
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
  await expect(page.getByRole('region', {name: 'Ride data coverage'})).toHaveCount(0);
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
 await expect(page.getByLabel('Ride type').locator('option')).toHaveText(['All cycling', 'Indoor rides', 'Outdoor rides']);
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
 const periodLength = page.getByLabel('Period length');
 const firstYear = firstPeriod.getByLabel('Year');
 const secondYear = secondPeriod.getByLabel('Year');
 const desktop = await Promise.all([periodLength.boundingBox(), firstYear.boundingBox(), secondYear.boundingBox()]);
 expect(Math.abs(desktop[0]!.y - desktop[1]!.y)).toBeLessThanOrEqual(1);
 expect(Math.abs(desktop[1]!.y - desktop[2]!.y)).toBeLessThanOrEqual(1);
 expect(desktop[1]!.width).toBeCloseTo(desktop[2]!.width, 0);
 const viewport = page.viewportSize()!;
 await page.setViewportSize({width: 320, height: 800});
 const mobile = await Promise.all([periodLength.boundingBox(), firstYear.boundingBox(), secondYear.boundingBox()]);
 expect(mobile[0]!.y + mobile[0]!.height).toBeLessThan(mobile[1]!.y);
 expect(Math.abs(mobile[1]!.y - mobile[2]!.y)).toBeLessThanOrEqual(1);
 expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
 await page.setViewportSize(viewport);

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

test('places each month beside its year, and hides the year name on a whole-year period @smoke', async ({page}) => {
 await stubApi(page);
 await page.route(COMPARE, route => route.fulfill({json: {first: stats(), second: stats()}}));
 await page.route(EXTREMES, route => route.fulfill({json: {periods: null}}));
 await openTrends(page);
 const preset = page.getByRole('group', {name: 'Comparison preset'}).getByRole('button', {name: 'Pick periods'});
 const rideType = page.getByLabel('Ride type');
 const presetBox = (await preset.boundingBox())!;
 const rideTypeBox = (await rideType.boundingBox())!;
 expect(presetBox.height).toBeGreaterThanOrEqual(42);
 expect(Math.abs((presetBox.y + presetBox.height) - (rideTypeBox.y + rideTypeBox.height))).toBeLessThanOrEqual(1);

 await preset.click();
 const firstPeriod = page.getByRole('group', {name: 'First period'});
 const secondPeriod = page.getByRole('group', {name: 'Second period'});
 const periodLength = page.getByLabel('Period length');
 const firstMonth = firstPeriod.getByLabel('Month');
 const firstYear = firstPeriod.getByLabel('Year');
 const secondMonth = secondPeriod.getByLabel('Month');
 const secondYear = secondPeriod.getByLabel('Year');
 const yearName = await firstPeriod.getByText('Year', {exact: true}).boundingBox();
 expect(yearName!.width).toBeGreaterThan(10);
 expect(yearName!.height).toBeGreaterThan(8);

 const desktop = await Promise.all([
  periodLength.boundingBox(), firstMonth.boundingBox(), firstYear.boundingBox(),
  secondMonth.boundingBox(), secondYear.boundingBox(),
 ]);
 expect(Math.abs(desktop[1]!.y - desktop[2]!.y)).toBeLessThanOrEqual(1);
 expect(Math.abs(desktop[3]!.y - desktop[4]!.y)).toBeLessThanOrEqual(1);
 expect(desktop[1]!.width).toBeGreaterThan(desktop[2]!.width);
 expect(desktop[3]!.width).toBeGreaterThan(desktop[4]!.width);
 expect(Math.abs(desktop[1]!.y - desktop[3]!.y)).toBeLessThanOrEqual(1);
 expect(Math.abs(desktop[0]!.y - desktop[1]!.y)).toBeLessThanOrEqual(1);
 expect(desktop[1]!.x + desktop[1]!.width).toBeLessThanOrEqual(desktop[2]!.x);
 expect(desktop[3]!.x + desktop[3]!.width).toBeLessThanOrEqual(desktop[4]!.x);

 const shortcut = page.getByRole('button', {name: 'Busiest vs. quietest'});
 const shortcutBox = (await shortcut.boundingBox())!;
 expect(shortcutBox.y).toBeGreaterThan(desktop[1]!.y + desktop[1]!.height);
 expect(shortcutBox.x).toBeLessThanOrEqual(desktop[1]!.x + 1);

 const viewport = page.viewportSize()!;
 await page.setViewportSize({width: 320, height: 800});
 const mobile = await Promise.all([
  periodLength.boundingBox(), firstMonth.boundingBox(), firstYear.boundingBox(),
  secondMonth.boundingBox(), secondYear.boundingBox(), shortcut.boundingBox(),
 ]);
 expect(mobile[0]!.y + mobile[0]!.height).toBeLessThan(mobile[1]!.y);
 expect(mobile[1]!.y + mobile[1]!.height).toBeLessThan(mobile[2]!.y);
 expect(mobile[3]!.y + mobile[3]!.height).toBeLessThan(mobile[4]!.y);
 expect(Math.abs(mobile[1]!.y - mobile[3]!.y)).toBeLessThanOrEqual(1);
 expect(mobile[5]!.y).toBeGreaterThan(mobile[2]!.y + mobile[2]!.height);
 expect(mobile[5]!.y).toBeGreaterThan(mobile[4]!.y + mobile[4]!.height);
 const panel = (await page.locator('.comparison-custom').boundingBox())!;
 const toolbar = (await page.locator('.comparison-toolbar').boundingBox())!;
 expect(panel.x).toBeGreaterThanOrEqual(0);
 expect(toolbar.x).toBeGreaterThanOrEqual(0);
 expect(panel.x + panel.width).toBeLessThanOrEqual(320);
 expect(toolbar.x + toolbar.width).toBeLessThanOrEqual(320);
 for (const box of mobile) {
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(320);
 }
 await page.setViewportSize(viewport);

 await periodLength.selectOption('year');
 await expect(firstPeriod.getByLabel('Month')).toHaveCount(0);
 const clipped = (await firstPeriod.getByText('Year', {exact: true}).boundingBox())!;
 expect(clipped.width).toBeLessThanOrEqual(1);
 expect(clipped.height).toBeLessThanOrEqual(1);
 await expect(firstYear).toBeVisible();
 await expect(secondYear).toBeVisible();
});

test('compares heart rate, power and cadence with coverage and selectable trend details @smoke', async ({page}) => {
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

test('says when neither period has sensor samples, and keeps averages hidden until the interval arrives @smoke', async ({page}) => {
 await stubApi(page);
 const sample = (average: number, rides: number) => ({average, rides, buckets: [{average, rides}]});
 await page.route(COMPARE, route => {
  const week = new URL(route.request().url()).searchParams.get('first_start') === '2026-12-07';
  if (!week) {
   return route.fulfill({json: {first: stats(), second: stats()}});
  }
  return route.fulfill({json: {
   first: stats({sensors: {heart_rate: sample(150, 2), power: sample(200, 1), cadence: sample(90, 1)}}),
   second: stats({sensors: {heart_rate: sample(140, 1), power: sample(180, 1), cadence: sample(85, 1)}}),
  }});
 });
 await openTrends(page);
 await expect(page.getByText('Compare your cycling volume, heart rate, power, and cadence across two periods.')).toBeVisible();
 const sensors = page.getByRole('region', {name: 'Cycling sensor trends'});
 const heartRate = sensors.getByRole('button', {name: 'Heart rate', exact: true});
 await expect(sensors.locator('.sensor-legend')).toContainText('Last 30 days');
 await expect(sensors.locator('.sensor-legend')).toContainText('Previous 30 days');
 await expect(heartRate).toHaveAttribute('aria-pressed', 'true');
 await expect(heartRate.getByText('—', {exact: true})).toHaveCount(2);
 await expect(heartRate.getByText('0 of 4 rides')).toHaveCount(2);
 await expect(sensors.getByRole('heading', {name: 'Heart rate', exact: true})).toBeVisible();
 await expect(sensors.getByText('No heart rate data in either period.')).toBeVisible();
 await expect(sensors.locator('.sensor-chart')).toHaveCount(0);
 await expect(sensors.getByText('Each ride with a recorded average counts once. More easy rides can lower average power or heart rate. Use Efficiency Factor to compare similar sessions. Power can include estimates.')).toBeVisible();

 await sensors.getByRole('button', {name: 'Power', exact: true}).click();
 await expect(sensors.getByText('No power data in either period.')).toBeVisible();
 await page.getByRole('button', {name: 'This week vs. last'}).click();
 await expect(heartRate.getByText('150 bpm')).toBeVisible();
 await expect(heartRate.getByText('140 bpm')).toBeVisible();
 await expect(sensors.getByRole('button', {name: 'Power', exact: true})).toHaveAttribute('aria-pressed', 'true');
 await expect(sensors.getByRole('heading', {name: 'Power', exact: true})).toBeVisible();
 await expect(sensors.getByText('No power data in either period.')).toBeVisible();
 await expect(sensors.locator('.sensor-chart')).toHaveCount(0);
});

test('labels each day and month, draws zero power, and leaves a missing average blank', async ({page}) => {
 await stubApi(page);
 const point = (average: number | null, rides: number) => ({average, rides});
 const day = {
  sensor_interval: 'day',
  first: stats({sensors: {
   heart_rate: {average: 148.26, rides: 2, buckets: [point(148.26, 1), point(null, 0), point(140, 1)]},
   power: {average: 0, rides: 1, buckets: [point(0, 1), point(null, 0)]},
   cadence: {average: null, rides: 0, buckets: [point(null, 0)]},
  }}),
  second: stats({sensors: {
   heart_rate: {average: 130, rides: 2, buckets: [point(130, 2)]},
   power: {average: null, rides: 0, buckets: []},
   cadence: {average: 88.5, rides: 1, buckets: [point(88.5, 1)]},
  }}),
 };
 const monthPoint = (average: number) => point(average, 4);
 const month = {
  sensor_interval: 'month',
  first: stats({sensors: {
   heart_rate: {average: 151, rides: 4, buckets: [monthPoint(151), point(null, 0)]},
   power: {average: 200, rides: 4, buckets: [monthPoint(200), point(null, 0)]},
   cadence: {average: 90, rides: 4, buckets: [monthPoint(90), point(null, 0)]},
  }}),
  second: stats({ride_count: 3, sensors: {
   heart_rate: {average: 149, rides: 3, buckets: [point(149, 3), point(null, 0)]},
   power: {average: 190, rides: 3, buckets: [point(190, 3), point(null, 0)]},
   cadence: {average: 85, rides: 3, buckets: [point(85, 3), point(null, 0)]},
  }}),
 };
 await page.route(COMPARE, route => {
  const start = new URL(route.request().url()).searchParams.get('first_start');
  return route.fulfill({json: start === '2026-12-01' ? month : day});
 });
 await openTrends(page);
 const sensors = page.getByRole('region', {name: 'Cycling sensor trends'});
 const heartRate = sensors.getByRole('button', {name: 'Heart rate', exact: true});
 await expect(heartRate.getByText('148.3 bpm')).toBeVisible();
 await expect(heartRate.getByText('130 bpm')).toBeVisible();
 await expect(sensors.getByRole('button', {name: 'Cadence', exact: true}).getByText('88.5 rpm')).toBeVisible();
 await expect(sensors.getByRole('heading', {name: 'Heart rate by day'})).toBeVisible();
 await expect(sensors.locator('.sensor-axis span')).toHaveText(['150 bpm', '0']);
 await expect(sensors.locator('.sensor-bin small')).toHaveText(['1', '2', '3']);
 const heartBars = sensors.locator('.sensor-bin').first().locator('.sensor-bin-bars > div');
 await expect(heartBars).toHaveCount(2);
 const firstHeight = await heartBars.nth(0).locator('span').evaluate(node => Number.parseFloat(node.style.height));
 const secondHeight = await heartBars.nth(1).locator('span').evaluate(node => Number.parseFloat(node.style.height));
 expect(firstHeight).toBeCloseTo(148.26 / 150 * 100, 3);
 expect(secondHeight).toBeCloseTo(130 / 150 * 100, 3);
 await expect(heartBars.nth(0).locator('span')).toHaveCSS('background-image', 'none');
 await expect(heartBars.nth(1).locator('span')).toHaveCSS('background-image', /repeating-linear-gradient/);
 await expect(heartBars.nth(1).locator('span')).toHaveCSS('box-shadow', /inset/);
 const legendMark = async (period: string) => sensors.locator(`.sensor-legend .sensor-${period}`).evaluate(node => getComputedStyle(node, '::before').backgroundImage);
 expect(await legendMark('first')).not.toContain('repeating-linear-gradient');
 expect(await legendMark('second')).toContain('repeating-linear-gradient');
 await expect(sensors.locator('.sensor-bin').nth(1).locator('span')).toHaveCount(0);

 await sensors.getByText('Show day values').click();
 const table = sensors.getByRole('table');
 const dayRow = (name: string) => table.getByRole('row').filter({has: page.getByRole('rowheader', {name, exact: true})});
 await expect(table.getByRole('columnheader', {name: 'Day', exact: true})).toBeVisible();
 await expect(dayRow('1').getByRole('cell').nth(0)).toContainText('Nov 10');
 await expect(dayRow('1').getByRole('cell').nth(0)).toContainText('148.3 bpm');
 await expect(dayRow('1').getByRole('cell').nth(0)).toContainText('1 ride');
 await expect(dayRow('1').getByRole('cell').nth(1)).toContainText('Oct 11');
 await expect(dayRow('1').getByRole('cell').nth(1)).toContainText('2 rides');
 await expect(dayRow('2').getByRole('cell').nth(1)).toContainText('Oct 12');
 await expect(dayRow('2').getByRole('cell').nth(1)).toContainText('—');
 await expect(dayRow('3').getByRole('cell').nth(0)).toContainText('Nov 12');
 await expect(dayRow('3').getByRole('cell').nth(0)).toContainText('140 bpm');

 const power = sensors.getByRole('button', {name: 'Power', exact: true});
 await power.click();
 await expect(power.getByText('0 W', {exact: true})).toBeVisible();
 await expect(power.getByText('—', {exact: true})).toBeVisible();
 await expect(power.getByText('0 of 4 rides')).toBeVisible();
 await expect(sensors.getByRole('heading', {name: 'Power by day'})).toBeVisible();
 await expect(sensors.locator('.sensor-axis span')).toHaveText(['10 W', '0']);
 const powerBars = sensors.locator('.sensor-bin').first().locator('.sensor-bin-bars > div');
 await expect(powerBars.nth(0).locator('span')).toHaveAttribute('style', /height:\s*0%/);
 await expect(powerBars.nth(1).locator('span')).toHaveCount(0);
 await expect(dayRow('1').getByRole('cell').nth(0)).toContainText('0 W');
 await expect(dayRow('1').getByRole('cell').nth(0)).toContainText('1 ride');

 await page.getByRole('button', {name: 'This month vs. last'}).click();
 await expect(power).toHaveAttribute('aria-pressed', 'true');
 await expect(sensors.getByRole('heading', {name: 'Power by month'})).toBeVisible();
 await heartRate.click();
 await expect(sensors.getByRole('heading', {name: 'Heart rate by month'})).toBeVisible();
 await expect(sensors.locator('.sensor-axis span')).toHaveText(['160 bpm', '0']);
 await sensors.getByText('Show month values').click();
 const months = sensors.getByRole('table');
 await expect(months.getByRole('columnheader', {name: 'Month', exact: true})).toBeVisible();
 const firstMonth = months.getByRole('row').filter({has: page.getByRole('rowheader', {name: '1', exact: true})});
 const overflow = months.getByRole('row').filter({has: page.getByRole('rowheader', {name: '2', exact: true})});
 await expect(firstMonth.getByRole('cell').nth(0)).toContainText('Dec 1 – Dec 9');
 await expect(firstMonth.getByRole('cell').nth(0)).toContainText('151 bpm');
 await expect(firstMonth.getByRole('cell').nth(1)).toContainText('Nov 1 – Nov 9');
 await expect(firstMonth.getByRole('cell').nth(1)).toContainText('149 bpm');
 await expect(firstMonth.getByRole('cell').nth(1)).toContainText('3 rides');
 await expect(overflow.getByRole('cell').nth(0)).toContainText('—');
 await expect(overflow.getByRole('cell').nth(0)).not.toContainText('Jan');
 await expect(overflow.getByRole('cell').nth(1)).toContainText('—');
 await expect(overflow.getByRole('cell').nth(1)).not.toContainText('Dec');
});

test('analyzes a batch for best efforts and compares distance and speed on mobile @smoke', async ({page}) => {
 let analyzed = false;
 const ride = {value: 400, offset_seconds: 40, ride_name: 'River loop', ride_date: '2026-12-02'};
 const records = {power: {'15': ride}, cadence: {'15': {...ride, value: 105}}, distance: {'15': {...ride, value: 240}}};
 await stubApi(page);
 await page.route(COMPARE, route => route.fulfill({json: {
  first: stats({efforts: {records: analyzed ? records : {power: {}, cadence: {}, distance: {}},
   analyzed: Number(analyzed), pending: Number(!analyzed), next_ride_ids: analyzed ? [] : [121]}}),
  second: stats({efforts: {records: {power: {}, cadence: {}, distance: {}}, analyzed: 0, pending: 0, next_ride_ids: []}}),
 }}));
 await page.route('http://localhost:8000/api/activities/121/best-efforts/', route => {
  expect(route.request().method()).toBe('POST');
  analyzed = true;
  return route.fulfill({json: {has_efforts: true}});
 });
 await page.setViewportSize({width: 320, height: 800});
 await openTrends(page);
 const panel = page.getByRole('region', {name: 'Best efforts'});
 await expect(panel.getByText('0 of 4 rides analyzed from samples').first()).toBeVisible();
 await panel.getByRole('button', {name: 'Analyze 1 Strava ride'}).click();
 await expect(panel.getByRole('table', {name: 'Best power by duration'}).getByText('400 W', {exact: true})).toBeVisible();
 await expect(panel.getByText('River loop')).toBeVisible();
 await expect(panel.getByText('1 of 4 rides analyzed from samples')).toBeVisible();
 await panel.getByRole('button', {name: 'Cadence', exact: true}).click();
 await expect(panel.getByText('105 rpm', {exact: true})).toBeVisible();
 await panel.getByRole('button', {name: 'Distance', exact: true}).click();
 await expect(panel.getByText('0.24 km', {exact: true})).toBeVisible();
 await panel.getByRole('button', {name: 'Speed', exact: true}).click();
 const table = panel.getByRole('table', {name: 'Best speed by duration'});
 await expect(table.getByText('57.6 km/h', {exact: true})).toBeVisible();
 await expect(table.getByText('—', {exact: true})).toBeVisible();
 expect((await panel.boundingBox())!.width).toBeLessThanOrEqual(320);
});

const EMPTY_EFFORTS = {power: {}, cadence: {}, distance: {}};

function effort(value: number, ride_name: string, ride_date: string) {
 return {value, offset_seconds: 0, ride_name, ride_date};
}

test('compares best efforts for both periods and says when a metric has none @smoke', async ({page}) => {
 const firstRecords = {
  power: {
   '15': effort(400, 'Hill repeats', '2026-11-20'),
   '3600': effort(200, '', '2026-11-15'),
  },
  cadence: {},
  distance: {},
 };
 const secondRecords = {
  power: {
   '15': effort(200, 'Recovery spin', '2026-10-20'),
   '300': effort(100, 'Chase', '2026-10-21'),
  },
  cadence: {},
  distance: {},
 };
 await stubApi(page);
 await page.route(COMPARE, route => route.fulfill({json: {
  first: stats({efforts: {records: firstRecords, analyzed: 3, pending: 0, next_ride_ids: []}}),
  second: stats({ride_count: 6, efforts: {
   records: secondRecords, analyzed: 1, pending: 6, next_ride_ids: [1, 2, 3, 4, 5],
  }}),
 }}));
 await openTrends(page);
 const panel = page.getByRole('region', {name: 'Best efforts'});
 const metrics = panel.getByRole('group', {name: 'Best effort metric'});
 await expect(metrics.getByRole('button')).toHaveText(['Power', 'Cadence', 'Distance', 'Speed']);
 await expect(metrics.getByRole('button', {name: 'Power', exact: true})).toHaveAttribute('aria-pressed', 'true');
 await expect(panel.getByText('Compares the best continuous effort at each duration. Distance and speed use the same recorded window.')).toBeVisible();
 await expect(panel.getByText('3 of 4 rides analyzed from samples')).toBeVisible();
 await expect(panel.getByText('1 of 6 rides analyzed from samples')).toBeVisible();
 await expect(panel.getByRole('button', {name: /Analyze/})).toHaveCount(1);
 await expect(panel.getByRole('button', {name: 'Analyze 5 Strava rides'})).toBeEnabled();

 const table = panel.getByRole('table', {name: 'Best power by duration'});
 await expect(table.getByRole('rowheader')).toHaveText(['15 s', '5 min', '1 h']);
 const row = (label: string) => table.getByRole('row').filter({has: page.getByRole('rowheader', {name: label, exact: true})});
 const shortest = row('15 s');
 await expect(shortest.getByRole('cell').nth(0)).toContainText('400 W');
 await expect(shortest.getByRole('cell').nth(0)).toContainText('Hill repeats');
 await expect(shortest.getByRole('cell').nth(0)).toContainText('Nov 20, 2026');
 await expect(shortest.getByRole('cell').nth(1)).toContainText('200 W');
 await expect(shortest.getByRole('cell').nth(1)).toContainText('Recovery spin');
 await expect(shortest.getByRole('cell').nth(1)).toContainText('Oct 20, 2026');
 await expect(shortest.locator('.effort-meter i').nth(0)).toHaveAttribute('style', /width:\s*100%/);
 await expect(shortest.locator('.effort-meter i').nth(1)).toHaveAttribute('style', /width:\s*50%/);
 await expect(row('5 min').getByRole('cell').nth(0)).toHaveText('—');
 await expect(row('5 min').getByRole('cell').nth(1)).toContainText('100 W');
 await expect(row('5 min').locator('.effort-meter i')).toHaveAttribute('style', /width:\s*25%/);
 const hour = row('1 h');
 await expect(hour.getByRole('cell').nth(0)).toContainText('200 W');
 await expect(hour.getByRole('cell').nth(0)).toContainText('Cycling ride');
 await expect(hour.getByRole('cell').nth(0)).toContainText('Nov 15, 2026');
 await expect(hour.getByRole('cell').nth(1)).toHaveText('—');

 await metrics.getByRole('button', {name: 'Cadence', exact: true}).click();
 await expect(metrics.getByRole('button', {name: 'Cadence', exact: true})).toHaveAttribute('aria-pressed', 'true');
 await expect(panel.getByRole('table')).toHaveCount(0);
 await expect(panel.getByText('No cadence efforts available in these periods. Analyze Strava rides or import original FIT activity files.')).toBeVisible();
 await expect(panel.getByRole('button', {name: 'Analyze 5 Strava rides'})).toBeVisible();
});

test('hides best efforts until a period has them, and starts the next comparison on power', async ({page}) => {
 await stubApi(page);
 await page.route(COMPARE, route => {
  const rideType = new URL(route.request().url()).searchParams.get('ride_type');
  if (rideType === 'indoor') return route.fulfill({json: {first: stats(), second: stats()}});
  const records = {power: {'60': effort(250, 'Tempo', '2026-12-01')}, cadence: {}, distance: {}};
  return route.fulfill({json: {
   first: stats({efforts: {records, analyzed: 1, pending: 0, next_ride_ids: []}}),
   second: stats({efforts: {records: EMPTY_EFFORTS, analyzed: 0, pending: 0, next_ride_ids: []}}),
  }});
 });
 await openTrends(page);
 const panel = page.getByRole('region', {name: 'Best efforts'});
 await expect(panel.getByText('0 of 4 rides analyzed from samples')).toBeVisible();
 await expect(panel.getByRole('button', {name: /Analyze/})).toHaveCount(0);
 await expect(panel.getByRole('table', {name: 'Best power by duration'}).getByRole('rowheader')).toHaveText('1 min');
 await panel.getByRole('button', {name: 'Speed', exact: true}).click();
 await expect(panel.getByRole('button', {name: 'Speed', exact: true})).toHaveAttribute('aria-pressed', 'true');

 await page.getByLabel('Ride type').selectOption('indoor');
 await expect(page.getByRole('region', {name: 'Best efforts'})).toHaveCount(0);
 await expect(page.getByRole('table', {name: 'Cycling comparison'})).toBeVisible();

 await page.getByLabel('Ride type').selectOption('all');
 await expect(panel.getByRole('button', {name: 'Power', exact: true})).toHaveAttribute('aria-pressed', 'true');
 await expect(panel.getByRole('button', {name: 'Speed', exact: true})).toHaveAttribute('aria-pressed', 'false');
});

test('keeps finished rides when a later Strava analysis fails, then analyzes what is left', async ({page}) => {
 let phase: 'initial' | 'partial' | 'done' = 'initial';
 const posted: string[] = [];
 let release = () => {};
 const gate = new Promise<void>(resolve => { release = resolve; });
 const records = {power: {'15': effort(400, 'River loop', '2026-12-02')}, cadence: {}, distance: {}};
 await stubApi(page);
 await page.route(COMPARE, route => {
  const efforts = phase === 'initial'
   ? {records: EMPTY_EFFORTS, analyzed: 0, pending: 2, next_ride_ids: [11, 12]}
   : phase === 'partial'
    ? {records, analyzed: 1, pending: 1, next_ride_ids: [11, 12]}
    : {records, analyzed: 2, pending: 0, next_ride_ids: []};
  return route.fulfill({json: {
   first: stats({efforts: {records: EMPTY_EFFORTS, analyzed: 0, pending: 0, next_ride_ids: []}}),
   second: stats({efforts}),
  }});
 });
 await page.route(/\/api\/activities\/(\d+)\/best-efforts\/$/, async route => {
  const id = route.request().url().match(/activities\/(\d+)/)?.[1] ?? '';
  posted.push(id);
  expect(route.request().method()).toBe('POST');
  expect(route.request().headers()['x-csrftoken']).toBe('test');
  const attempt = posted.filter(ride => ride === id).length;
  if (id === '11') {
   expect(attempt).toBe(1);
   await gate;
   phase = 'partial';
   return route.fulfill({json: {has_efforts: true}});
  }
  if (attempt === 1) {
   return route.fulfill({status: 403, contentType: 'application/json', json: {detail: 'Turn on training data consent in My profile first.'}});
  }
  phase = 'done';
  return route.fulfill({json: {has_efforts: true}});
 });

 try {
  await openTrends(page);
  const panel = page.getByRole('region', {name: 'Best efforts'});
  await expect(panel.getByText('No power efforts available in these periods. Analyze Strava rides or import original FIT activity files.')).toBeVisible();
  const batch = panel.getByRole('button', {name: 'Analyze 2 Strava rides'});
  await batch.click();
  await expect(panel.getByRole('status')).toHaveText('Analyzing ride 1 of 2…');
  await expect(batch).toBeDisabled();
  await expect.poll(() => posted.slice()).toEqual(['11']);
  release();

  await expect(panel.getByRole('alert')).toHaveText('Turn on training data consent in My profile first.');
  await expect(panel.getByRole('status')).toHaveCount(0);
  const table = panel.getByRole('table', {name: 'Best power by duration'});
  await expect(table.getByRole('cell').nth(0)).toHaveText('—');
  await expect(table.getByRole('cell').nth(1)).toContainText('400 W');
  await expect(panel.getByText('1 of 4 rides analyzed from samples')).toBeVisible();
  await expect.poll(() => posted.slice()).toEqual(['11', '12']);

  await panel.getByRole('button', {name: 'Analyze 1 Strava ride'}).click();
  await expect(panel.getByRole('alert')).toHaveCount(0);
  await expect(panel.getByRole('status')).toHaveText('Analyzed 1 ride.');
  await expect(panel.getByRole('button', {name: /Analyze/})).toHaveCount(0);
  await expect(panel.getByText('2 of 4 rides analyzed from samples')).toBeVisible();
  expect(posted).toEqual(['11', '12', '12']);
 } finally {
  release();
 }
});

test('leaves best efforts unchanged when Strava analysis fails', async ({page}) => {
 let compares = 0;
 await stubApi(page);
 await page.route(COMPARE, route => {
  compares += 1;
  return route.fulfill({json: {
   first: stats({efforts: {records: EMPTY_EFFORTS, analyzed: 0, pending: 1, next_ride_ids: [9]}}),
   second: stats({efforts: {records: EMPTY_EFFORTS, analyzed: 0, pending: 0, next_ride_ids: []}}),
  }});
 });
 await page.route('http://localhost:8000/api/activities/9/best-efforts/', route => {
  expect(route.request().method()).toBe('POST');
  return route.fulfill({status: 400, contentType: 'application/json', json: {detail: 'Choose an imported Strava cycling activity.'}});
 });
 await openTrends(page);
 const panel = page.getByRole('region', {name: 'Best efforts'});
 await panel.getByRole('button', {name: 'Analyze 1 Strava ride'}).click();
 await expect(panel.getByRole('alert')).toHaveText('Choose an imported Strava cycling activity.');
 await expect(panel.getByRole('status')).toHaveCount(0);
 await expect(panel.getByText('0 of 4 rides analyzed from samples').first()).toBeVisible();
 await expect(panel.getByText('No power efforts available in these periods. Analyze Strava rides or import original FIT activity files.')).toBeVisible();
 await expect(panel.getByRole('button', {name: 'Analyze 1 Strava ride'})).toBeEnabled();
 expect(compares).toBe(1);
});

test('counts deleted, removed, refused, and unreadable rides apart from analyzed ones', async ({page}) => {
 const posted: string[] = [];
 await stubApi(page);
 await page.route(COMPARE, route => route.fulfill({json: {
  first: stats({efforts: {records: EMPTY_EFFORTS, analyzed: 0, pending: 7, denied: 2, next_ride_ids: [1, 2, 3, 4, 5, 6, 7]}}),
  second: stats({efforts: {records: EMPTY_EFFORTS, analyzed: 0, pending: 0, next_ride_ids: []}}),
 }}));
 await page.route(/\/api\/activities\/(\d+)\/best-efforts\/$/, route => {
  const id = route.request().url().match(/activities\/(\d+)/)?.[1] ?? '';
  posted.push(id);
  if (id === '1') return route.fulfill({status: 404, contentType: 'application/json', json: {detail: 'Not found.'}});
  if (id === '4') return route.fulfill({status: 502, contentType: 'application/json', json: {detail: 'Could not read ride streams.'}});
  return route.fulfill({json: {has_efforts: id > '4', unavailable: id === '2', denied: id === '3'}});
 });
 await openTrends(page);
 const panel = page.getByRole('region', {name: 'Best efforts'});
 await expect(panel.getByText('2 not shared by Strava. Reconnect Strava to try them again.')).toBeVisible();
 await panel.getByRole('button', {name: 'Analyze 5 Strava rides'}).click();
 await expect(panel.getByRole('status')).toHaveText('Analyzed 1 ride. 2 no longer available. 1 not shared by Strava. 1 could not be read from Strava.');
 await expect(panel.getByRole('alert')).toHaveCount(0);
 expect(posted).toEqual(['1', '2', '3', '4', '5']);
 // The ride Strava failed on is set aside for this visit, so the next batch moves on.
 await panel.getByRole('button', {name: 'Analyze 2 Strava rides'}).click();
 await expect.poll(() => posted.slice(5)).toEqual(['6', '7']);
});

test('shows best distance and speed in miles', async ({page}) => {
 const records = {power: {}, cadence: {}, distance: {'15': effort(240, 'River loop', '2026-12-02')}};
 await stubApi(page);
 await page.route('http://localhost:8000/api/dashboard/', route => route.fulfill({
  json: {...dashboard, athlete: {...dashboard.athlete, distance_unit: 'mi'}},
 }));
 await page.route(COMPARE, route => route.fulfill({json: {
  first: stats({efforts: {records, analyzed: 2, pending: 0, next_ride_ids: []}}),
  second: stats({efforts: {records: EMPTY_EFFORTS, analyzed: 0, pending: 0, next_ride_ids: []}}),
 }}));
 await openTrends(page);
 const panel = page.getByRole('region', {name: 'Best efforts'});
 await panel.getByRole('button', {name: 'Distance', exact: true}).click();
 await expect(panel.getByRole('table', {name: 'Best distance by duration'}).getByText('0.15 mi', {exact: true})).toBeVisible();
 await panel.getByRole('button', {name: 'Speed', exact: true}).click();
 const table = panel.getByRole('table', {name: 'Best speed by duration'});
 await expect(table.getByText('35.8 mph', {exact: true})).toBeVisible();
 await expect(table.getByText('—', {exact: true})).toBeVisible();
 await expect(table.getByRole('rowheader')).toHaveText('15 s');
});

test('opens training analysis from Trends and explores race-day form on a phone @smoke', async ({page}) => {
 await page.setViewportSize({width: 360, height: 820});
 await stubApi(page);
 await page.route(COMPARE, route => route.fulfill({json: {first: stats(), second: stats()}}));
 const model = {date: '2026-12-09', cp_watts: 240, w_prime_joules: 18000, status: 'estimated',
  efforts: [{seconds: 300, watts: 300, ride_id: 8}]};
 await page.route('http://localhost:8000/api/performance/analysis/', route => route.fulfill({json: {
  athlete_name: 'Demo Athlete', today: model.date, power_model: model,
  power_history: [{...model, date: '2026-11-30', cp_watts: 231}, model],
  threshold_trend: {months: [
   {date: '2026-11-30', status: 'estimated', efforts: 4, cp_watts: 231, w_prime_joules: 18000, ftp: 230, wkg: 3.29},
   {date: model.date, status: 'estimated', efforts: 4, cp_watts: 240, w_prime_joules: 18000, ftp: 230, wkg: 3.29},
  ], ftp_changes: [], wkg_change: null, a_race: null, goal: null},
  load: {race_date: '2026-12-10', projected_form: 3.2, power_rides: 8, estimated_rides: 1,
   days: [{date: model.date, fitness: 20, fatigue: 23, form: -3, projected: false},
    {date: '2026-12-10', fitness: 19.5, fatigue: 16.3, form: 3.2, projected: true}]},
 }}));

 await openTrends(page);
 await page.getByRole('link', {name: 'Training Analysis'}).click();
 await expect(page.getByRole('heading', {name: 'Training Analysis'})).toBeVisible();
 const load = page.getByRole('region', {name: 'Fitness, fatigue and form'});
 await expect(load.getByText('Goal race Dec 10 · Projected form 3.2')).toBeVisible();
 await load.getByRole('slider').press('End');
 await expect(load.getByText('December 10, 2026 (projected)')).toBeVisible();
 const modelPanel = page.getByRole('region', {name: 'Critical power and W′'});
 await expect(modelPanel.getByRole('definition').filter({hasText: '240 W'})).toBeVisible();
 await expect(modelPanel.getByRole('definition').filter({hasText: '18.0 kJ'})).toBeVisible();
 await expect(modelPanel.getByRole('link', {name: '300 W'})).toHaveAttribute('href', '/activities/8');
 const trendPanel = page.getByRole('region', {name: 'Threshold and capacity over the season'});
 await expect(trendPanel.getByRole('heading', {level: 2})).toHaveText('Critical power up 9 W since November; W′ flat');
 await trendPanel.getByText('Values by month').click();
 await expect(trendPanel.getByRole('cell', {name: '231 W'})).toBeVisible();
 expect(await page.getByRole('main').evaluate(element => element.scrollWidth - element.clientWidth)).toBe(0);
});

test('compares two non-overlapping 90-day windows and opens the rides behind each curve point @smoke', async ({page}) => {
 await page.setViewportSize({width: 360, height: 820});
 await stubApi(page);
 const first = {
  '5': {...effort(520, 'Track sprint', '2026-10-02'), ride_id: 91},
  '300': {...effort(295, 'Hill repeats', '2026-11-02'), ride_id: 92},
  '1200': {...effort(230, 'Sunday tempo', '2026-11-27'), ride_id: 93},
  '3600': {...effort(200, 'New duration', '2026-11-30'), ride_id: 94},
 };
 const second = {
  '5': {...effort(520, 'Old sprint', '2026-08-01'), ride_id: 95},
  '300': {...effort(280, 'Summer climb', '2026-08-02'), ride_id: 96},
  '1200': {...effort(240, 'Old tempo', '2026-08-03'), ride_id: 97},
 };
 await page.route(COMPARE, route => {
  const query = new URL(route.request().url()).searchParams;
  const comparing90 = query.get('first_start') === '2026-09-11';
  if (comparing90) {
   expect(Object.fromEntries(query)).toMatchObject({
    first_start: '2026-09-11', first_end: '2026-12-09',
    second_start: '2026-06-13', second_end: '2026-09-10',
   });
  }
  const withPower = (power: typeof first | typeof second) => stats({
   days: 90, efforts: {records: {...EMPTY_EFFORTS, power}, analyzed: 3, pending: 0, next_ride_ids: []},
  });
  return route.fulfill({json: comparing90 ? {first: withPower(first), second: withPower(second)} : {first: stats(), second: stats()}});
 });
 await page.route('http://localhost:8000/api/activities/93/', route => route.fulfill({json: {
  id: 93, name: 'Sunday tempo', started_at: FIXED_NOW.toISOString(), source: 'fit', duration_seconds: 3600,
  distance_km: 35, training_load: 70,
 }}));

 await openTrends(page);
 await page.getByRole('button', {name: '90-day power curve'}).click();
 await expect(page).toHaveURL(/period=power-90$/);
 const chart = page.locator('.recent-power-curve');
 const slider = chart.getByRole('slider');
 await expect(slider).toHaveAttribute('aria-valuetext', '5 min');
 await expect(chart.getByText('+15 W', {exact: true})).toBeVisible();
 await expect(chart.getByText('New 180-day best', {exact: true})).toBeVisible();

 await slider.press('ArrowRight');
 await expect(slider).toHaveAttribute('aria-valuetext', '20 min');
 await expect(chart.getByText('-10 W', {exact: true})).toBeVisible();
 await expect(chart.getByText('New 180-day best', {exact: true})).toHaveCount(0);

 const table = page.getByRole('table', {name: 'Best power by duration'});
 await expect(table.getByText('New 180-day best', {exact: true})).toHaveCount(1);
 const noBaseline = table.getByRole('row').filter({has: page.getByRole('rowheader', {name: '1 h', exact: true})});
 await expect(noBaseline.getByText('—', {exact: true})).toBeVisible();
 await expect(table.getByRole('link', {name: 'Summer climb'})).toHaveAttribute('href', '/activities/96');

 expect(await page.getByRole('main').evaluate(element => element.scrollWidth - element.clientWidth)).toBe(0);
 await chart.getByRole('link', {name: 'Sunday tempo'}).click();
 await expect(page.getByRole('heading', {name: 'Sunday tempo'})).toBeVisible();
 await page.getByRole('link', {name: '90-day power curve'}).click();
 await expect(page.getByRole('button', {name: '90-day power curve'})).toHaveAttribute('aria-pressed', 'true');
 await expect(chart.getByText('+15 W', {exact: true})).toBeVisible();
});

test('opens the 90-day curve from Performance and keeps it off the other presets @smoke', async ({page}) => {
 await page.clock.setFixedTime(FIXED_NOW);
 await stubApi(page);
 await page.route('http://localhost:8000/api/performance/', route => route.fulfill({json: {
  athlete: dashboard.athlete, w_kg: null, power_curve_window_days: 90,
  power_curve_rides: {in_window: 0, with_power: 0}, power_curve: [], power_zones: [], peak_performances: [],
  training_load: {ctl: 0, atl: 0, tsb: 0},
  hr_vs_power: {efficiency_factor: null, avg_hr: null, avg_np: null, rides: 0},
  cadence: {avg_rpm: null, rides: 0}, durability: {rides_analysed: 0, levels: []},
 }}));
 const power = {'300': {...effort(300, 'Tempo', '2026-12-01'), ride_id: 7}};
 await page.route(COMPARE, route => route.fulfill({json: {
  first: stats({efforts: {records: {...EMPTY_EFFORTS, power}, analyzed: 1, pending: 0, next_ride_ids: []}}),
  second: stats({efforts: {records: {...EMPTY_EFFORTS, power}, analyzed: 1, pending: 0, next_ride_ids: []}}),
 }}));

 await page.goto(baseURL + '/performance');
 const link = page.getByRole('link', {name: 'Compare the last 90 days'});
 await expect(link).toHaveAttribute('href', '/performance/trends?period=power-90');
 await link.click();
 await expect(page).toHaveURL(/\/performance\/trends\?period=power-90$/);
 await expect(page.getByRole('button', {name: '90-day power curve'})).toHaveAttribute('aria-pressed', 'true');
 const curveName = page.locator('.recent-power-curve .chart-kind');
 const curveFinding = page.locator('.recent-power-curve').getByRole('heading', {level: 3});
 await expect(curveName).toBeVisible();
 await expect(curveName).toHaveText('90-day power curve');
 await expect(curveFinding).toBeVisible();
 await expect(curveFinding).toContainText(/^Your 5 min power /);

 await page.reload();
 await expect(page.getByRole('button', {name: '90-day power curve'})).toHaveAttribute('aria-pressed', 'true');
 await expect(page.locator('.recent-power-curve')).toBeVisible();

 await page.getByRole('button', {name: 'Last 30 days'}).click();
 await expect(page).not.toHaveURL(/period=/);
 await expect(page.getByRole('button', {name: 'Last 30 days'})).toHaveAttribute('aria-pressed', 'true');
 await expect(page.locator('.recent-power-curve')).toHaveCount(0);

 const weekQuery = page.waitForRequest(request => request.url().includes('first_start=2026-12-07'));
 await page.getByRole('button', {name: 'This week vs. last'}).click();
 const week = new URL((await weekQuery).url()).searchParams;
 expect(week.get('first_end')).toBe('2026-12-09');
 expect(week.get('second_start')).toBe('2026-11-30');
 expect(week.get('second_end')).toBe('2026-12-02');
 await expect(page).toHaveURL(/period=week$/);
 await expect(page.locator('.recent-power-curve')).toHaveCount(0);

 await page.goto(baseURL + '/performance/trends?period=season');
 await expect(page.getByRole('button', {name: 'Last 30 days'})).toHaveAttribute('aria-pressed', 'true');
 await expect(page.getByRole('button', {name: '90-day power curve'})).toHaveAttribute('aria-pressed', 'false');
 await expect(page.locator('.recent-power-curve')).toHaveCount(0);
 await expect(page.getByRole('table', {name: 'Cycling comparison'}).getByRole('columnheader', {name: /Last 30 days/})).toContainText('Nov 10, 2026 – Dec 9, 2026');
});

test('shows a 90-day gain only when the recent effort is higher, and chooses a duration on the curve', async ({page}) => {
 await page.clock.setFixedTime(FIXED_NOW);
 await stubApi(page);
 await page.route(COMPARE, route => {
  const indoor = new URL(route.request().url()).searchParams.get('ride_type') === 'indoor';
  const firstPower = indoor
   ? {'1200': {...effort(199.2, 'Trainer', '2026-12-01'), ride_id: 41}}
   : {
     '60': effort(250.25, '', '2026-11-01'),
     '300': {...effort(310.5, 'Hill repeats', '2026-11-20'), ride_id: 42},
    };
  const secondPower = indoor ? {} : {'60': {...effort(250.25, 'Old spin', '2026-08-01'), ride_id: 40}};
  const cadence = indoor ? {} : {'60': effort(90.25, 'Spin', '2026-11-01')};
  const efforts = (power: Record<string, unknown>) => ({
   records: {power, cadence, distance: {}}, analyzed: 1, pending: 0, next_ride_ids: [],
  });
  return route.fulfill({json: {
   first: stats({days: 90, efforts: efforts(firstPower)}),
   second: stats({days: 90, efforts: efforts(secondPower)}),
  }});
 });

 await page.goto(baseURL + '/performance/trends?period=power-90');
 await expect(page.getByRole('heading', {name: 'Performance Trends'})).toBeVisible();
 const chart = page.locator('.recent-power-curve');
 await expect(chart.locator('canvas')).toHaveCSS('cursor', 'crosshair');
 await expect(chart.getByRole('slider')).toHaveAttribute('aria-valuetext', '5 min');
 const latest = chart.getByRole('region', {name: 'Last 90 days'});
 const previous = chart.getByRole('region', {name: 'Previous 90 days'});
 await expect(latest).toContainText('Sep 11');
 await expect(latest).toContainText('Dec 9, 2026');
 await expect(latest.getByText('310.5 W', {exact: true})).toBeVisible();
 await expect(latest.getByRole('link', {name: 'Hill repeats'})).toHaveAttribute('href', '/activities/42');
 await expect(previous).toContainText('Jun 13');
 await expect(previous).toContainText('Sep 10, 2026');
 await expect(previous.getByText('—', {exact: true})).toBeVisible();
 await expect(chart.locator('.power-curve-delta')).toHaveCount(0);
 await expect(chart.getByText('New 180-day best')).toHaveCount(0);

 // Just short of the log-scale midpoint: a linear axis would keep 5 min.
 const fraction = (Math.log(60) / Math.log(7200) + Math.log(300) / Math.log(7200)) / 2 - 0.01;
 const canvas = chart.locator('canvas');
 const box = await canvas.boundingBox();
 if (!box) throw new Error('power curve canvas is not visible');
 await canvas.click({position: {x: 38 + fraction * (box.width - 38 - 12), y: box.height / 2}});
 await expect(chart.getByRole('slider')).toHaveAttribute('aria-valuetext', '1 min');
 await expect(chart.getByText('0 W', {exact: true})).toBeVisible();
 await expect(chart.getByText('New 180-day best')).toHaveCount(0);
 await expect(latest.getByText('250.25 W', {exact: true})).toBeVisible();
 await expect(latest.getByRole('link')).toHaveCount(0);
 await expect(latest).toContainText('Cycling ride');
 await expect(previous.getByRole('link', {name: 'Old spin'})).toHaveAttribute('href', '/activities/40');

 const table = page.getByRole('table', {name: 'Best power by duration'});
 const minute = table.getByRole('row').filter({has: page.getByRole('rowheader', {name: '1 min', exact: true})});
 await expect(minute.getByRole('cell').nth(0)).toContainText('250.25 W');
 await expect(minute.getByRole('cell').nth(0).getByRole('link')).toHaveCount(0);
 await expect(minute.getByRole('link')).toHaveCount(1);
 await expect(table.getByText('New 180-day best')).toHaveCount(0);

 const metrics = page.getByRole('group', {name: 'Best effort metric'});
 await metrics.getByRole('button', {name: 'Cadence', exact: true}).click();
 await expect(page.locator('.recent-power-curve')).toHaveCount(0);
 await expect(page.getByRole('table', {name: 'Best cadence by duration'}).getByText('90.3 rpm', {exact: true})).toHaveCount(2);
 await metrics.getByRole('button', {name: 'Power', exact: true}).click();
 await expect(page.locator('.recent-power-curve')).toBeVisible();

 await page.getByLabel('Ride type').selectOption('indoor');
 const indoorChart = page.locator('.recent-power-curve');
 await expect(indoorChart.getByText('One period has no saved power efforts. Ride with a power meter or smart trainer, or import rides from Strava or FIT files, then analyze them to compare both periods.')).toBeVisible();
 await expect(indoorChart.getByRole('slider')).toHaveCount(0);
 await expect(indoorChart.getByText('20 min effort', {exact: true})).toBeVisible();
 await expect(indoorChart.getByText('199.2 W', {exact: true})).toBeVisible();
 await expect(indoorChart.locator('.power-curve-delta')).toHaveCount(0);
 await expect(indoorChart.getByRole('region', {name: 'Previous 90 days'}).getByText('—', {exact: true})).toBeVisible();
});

test('compares Efficiency Factor to two decimals and leaves unpaired rides blank @smoke', async ({page}) => {
 await page.setViewportSize({width: 360, height: 820});
 await stubApi(page);
 const point = (average: number | null, rides: number) => ({average, rides});
 await page.route(COMPARE, route => {
  const week = new URL(route.request().url()).searchParams.get('first_start') === '2026-12-07';
  if (week) {
   return route.fulfill({json: {
    sensor_interval: 'week',
    first: stats({sensors: {efficiency_factor: {average: null, rides: 0, buckets: []}}}),
    second: stats({sensors: {efficiency_factor: {average: null, rides: 0, buckets: []}}}),
   }});
  }
  return route.fulfill({json: {
   sensor_interval: 'week',
   first: stats({sensors: {efficiency_factor: {average: 1.754, rides: 2, buckets: [point(1.754, 2), point(null, 0)]}}}),
   second: stats({sensors: {efficiency_factor: {average: 1.5, rides: 1, buckets: [point(1.5, 1), point(null, 0)]}}}),
  }});
 });

 await openTrends(page);
 const sensors = page.getByRole('region', {name: 'Cycling sensor trends'});
 const efficiency = sensors.getByRole('button', {name: 'Efficiency Factor', exact: true});
 await expect(efficiency.getByText('1.75 W/bpm')).toBeVisible();
 await expect(efficiency.getByText('1.5 W/bpm')).toBeVisible();
 await expect(efficiency.getByText('2 of 4 rides')).toBeVisible();
 const buttons = await sensors.getByRole('group', {name: 'Sensor metric'}).getByRole('button').evaluateAll(nodes =>
  nodes.map(node => {
   const box = node.getBoundingClientRect();
   return {x: box.x, y: box.y, right: box.right};
  }));
 expect(buttons).toHaveLength(4);
 for (let index = 1; index < buttons.length; index += 1) {
  expect(buttons[index]!.y).toBeGreaterThan(buttons[index - 1]!.y + 20);
 }
 for (const button of buttons) {
  expect(button.x).toBeGreaterThanOrEqual(0);
  expect(button.right).toBeLessThanOrEqual(360);
 }

 await efficiency.click();
 await expect(efficiency).toHaveAttribute('aria-pressed', 'true');
 await expect(sensors.getByRole('heading', {level: 2})).toHaveText(
  'Average efficiency factor 1.75 W/bpm in Last 30 days, 0.25 W/bpm higher than Previous 30 days');
 await expect(sensors.locator('.sensor-axis span')).toHaveText(['2 W/bpm', '0']);
 const firstBar = sensors.locator('.sensor-bin').first().locator('.sensor-bin-bars > div').first().locator('span');
 expect(await firstBar.evaluate(node => Number.parseFloat((node as HTMLElement).style.height))).toBeCloseTo(1.754 / 2 * 100, 3);
 await expect(sensors.locator('.sensor-bin').nth(1).locator('.sensor-bin-bars > div').first().locator('span')).toHaveCount(0);
 await expect(sensors.getByText('Each ride with both normalized power and average heart rate counts once. Compare rides of similar intensity and duration.')).toBeVisible();
 await sensors.getByText('Show week values').click();
 const row = (name: string) => sensors.getByRole('table').getByRole('row').filter({has: page.getByRole('rowheader', {name, exact: true})});
 await expect(row('1').getByRole('cell').nth(0)).toContainText('Nov 10 – Nov 16');
 await expect(row('1').getByRole('cell').nth(0)).toContainText('1.75 W/bpm');
 await expect(row('1').getByRole('cell').nth(0)).toContainText('2 rides');
 await expect(row('1').getByRole('cell').nth(1)).toContainText('1.5 W/bpm');
 await expect(row('1').getByRole('cell').nth(1)).toContainText('1 ride');
 await expect(row('2').getByRole('cell').nth(0)).toContainText('—');
 await expect(row('2').getByRole('cell').nth(0)).not.toContainText('ride');

 await page.getByRole('button', {name: 'This week vs. last'}).click();
 await expect(efficiency).toHaveAttribute('aria-pressed', 'true');
 await expect(sensors.getByRole('heading', {name: 'No efficiency factor data in either period', exact: true})).toBeVisible();
 await expect(sensors.getByText('No efficiency factor data in either period. Record normalized power and heart rate on the same ride, or import rides from Strava or FIT files.')).toBeVisible();
 await expect(sensors.locator('.sensor-chart')).toHaveCount(0);
 await sensors.getByRole('button', {name: 'Power', exact: true}).click();
 await expect(sensors.getByText('Each ride with both normalized power and average heart rate counts once. Compare rides of similar intensity and duration.')).toHaveCount(0);
 await expect(sensors.getByText('Each ride with a recorded average counts once. More easy rides can lower average power or heart rate. Use Efficiency Factor to compare similar sessions. Power can include estimates.')).toBeVisible();

 await page.setViewportSize({width: 900, height: 820});
 const wide = await sensors.getByRole('group', {name: 'Sensor metric'}).getByRole('button').evaluateAll(nodes =>
  nodes.map(node => {
   const box = node.getBoundingClientRect();
   return {x: box.x, y: box.y};
  }));
 expect(wide).toHaveLength(4);
 expect(Math.abs(wide[0]!.y - wide[1]!.y)).toBeLessThanOrEqual(1);
 expect(wide[1]!.x).toBeGreaterThan(wide[0]!.x + 40);
 expect(wide[2]!.y).toBeGreaterThan(wide[0]!.y + 20);
 expect(Math.abs(wide[2]!.y - wide[3]!.y)).toBeLessThanOrEqual(1);
});

function performanceMetrics(partial: Record<string, unknown>) {
 return {
  athlete: dashboard.athlete,
  w_kg: null,
  power_curve_window_days: 90,
  power_curve_rides: {in_window: 4, with_power: 2},
  power_curve: [],
  power_zones: [],
  peak_performances: [],
  training_load: {ctl: 68, atl: 78, tsb: -10},
  hr_vs_power: {efficiency_factor: 1.4, avg_hr: 150, avg_np: 210, rides: 3},
  cadence: {avg_rpm: null, rides: 0},
  durability: {rides_analysed: 0, levels: []},
  period_comparison: {
   days: 28,
   efficiency: {current: {value: 1.4, rides: 2}, previous: {value: 1.4, rides: 2}},
   cadence: {current: {value: null, rides: 0}, previous: {value: null, rides: 0}},
   form: {current: -10, previous: -4},
  },
  ...partial,
 };
}

test('filters performance by indoor and outdoor rides and retries a failed load @smoke', async ({page}) => {
 await stubApi(page);
 const calls: string[] = [];
 let failAll = true;
 let holdIndoor = false;
 let releaseIndoor = () => {};
 let indoorGate = Promise.resolve();
 let failIndoor = false;
 const curve = (watts: number, ride: string) => ([
  {duration: '5 min', seconds: 300, label: 'VO2max', watts, w_kg: null, ride, date: 'Dec 1'},
  {duration: '20 min', seconds: 1200, label: 'Threshold', watts: watts - 40, w_kg: null, ride, date: 'Dec 1'},
 ]);
 const durability = (retention: number) => ({
  rides_analysed: 1,
  levels: [{kj: 1000, efforts: [{duration: '5 min', seconds: 300, watts: 300, fresh_watts: 340, retention_pct: retention, ride: 'Trainer', date: 'Dec 1'}]}],
 });
 const all = performanceMetrics({power_curve: curve(300, 'Road')});
 const indoor = performanceMetrics({
  power_curve_rides: {in_window: 1, with_power: 1},
  power_curve: curve(351, 'Trainer'),
  hr_vs_power: {efficiency_factor: 1.6, avg_hr: 150, avg_np: 240, rides: 1},
  durability: durability(89),
  period_comparison: {
   days: 28,
   efficiency: {current: {value: 1.6, rides: 1}, previous: {value: 1.4, rides: 2}},
   cadence: {current: {value: null, rides: 0}, previous: {value: null, rides: 0}},
   form: {current: -10, previous: -4},
  },
 });
 const outdoor = performanceMetrics({
  power_curve_rides: {in_window: 1, with_power: 1},
  power_curve: curve(276, 'Road'),
  hr_vs_power: {efficiency_factor: 1.25, avg_hr: 160, avg_np: 200, rides: 1},
  durability: durability(70),
  period_comparison: {
   days: 28,
   efficiency: {current: {value: 1.25, rides: 1}, previous: {value: 1.4, rides: 2}},
   cadence: {current: {value: null, rides: 0}, previous: {value: null, rides: 0}},
   form: {current: -10, previous: -4},
  },
 });
 await page.route((url: URL) => url.pathname === '/api/performance/', async route => {
  const rideType = new URL(route.request().url()).searchParams.get('ride_type') ?? 'all';
  calls.push(rideType);
  if (rideType === 'all' && failAll) return route.fulfill({status: 503, json: {detail: 'Try later'}});
  if (rideType === 'indoor' && holdIndoor) await indoorGate;
  if (rideType === 'indoor' && failIndoor) return route.fulfill({status: 503, json: {detail: 'Try later'}});
  const body = rideType === 'indoor' ? indoor : rideType === 'outdoor' ? outdoor : all;
  return route.fulfill({json: body});
 });

 await page.goto(baseURL + '/performance');
 await expect(page.getByRole('heading', {name: 'Performance Metrics'})).toBeVisible();
 await expect(page.getByRole('alert')).toHaveText('Could not load performance metrics.');
 failAll = false;
 await page.getByRole('button', {name: 'Try again'}).click();
 const rideType = page.getByLabel('Ride type');
 await expect(rideType.locator('option')).toHaveText(['All cycling', 'Indoor', 'Outdoor']);
 await expect(rideType).toHaveValue('all');
 await expect(page.getByRole('heading', {name: 'Your 20 min best is 260 W'})).toBeVisible();
 await expect(page.getByRole('heading', {name: 'Your efficiency factor is 1.4, level with the previous 28 days'})).toBeVisible();
 await expect(page.getByText('PMC Metrics · All activities')).toBeVisible();
 await expect(page.getByText('Fitness 68 · Fatigue 78')).toBeVisible();
 await expect(page.getByText('Form is down 6 on 28 days ago')).toBeVisible();
 expect(calls).toEqual(['all', 'all']);

 let release = () => {};
 indoorGate = new Promise<void>(resolve => { release = resolve; });
 holdIndoor = true;
 await rideType.selectOption('indoor');
 await expect(page.getByRole('status')).toHaveText('Loading performance metrics…');
 await expect(page.getByText('Your 20 min best is 260 W')).toHaveCount(0);
 holdIndoor = false;
 release();
 await expect(page.getByRole('heading', {name: 'Your 20 min best is 311 W'})).toBeVisible();
 await expect(page.getByText('1 of 1 rides in the last 90 days have saved power efforts.')).toBeVisible();
 await expect(page.getByRole('heading', {name: 'Your efficiency factor is 1.6, up 0.2 on the previous 28 days'})).toBeVisible();
 await expect(page.getByText('Last 28 days: 1.6 (1 ride). The 28 days before: 1.4 (2 rides).')).toBeVisible();
 await expect(page.getByRole('heading', {name: '89% of your 5 min best after 1,000 kJ'})).toBeVisible();
 await expect(page.getByText('PMC Metrics · All activities')).toBeVisible();
 await expect(page.getByText('Form is down 6 on 28 days ago')).toBeVisible();
 expect(calls.at(-1)).toBe('indoor');

 await rideType.selectOption('outdoor');
 await expect(page.getByRole('heading', {name: 'Your 20 min best is 236 W'})).toBeVisible();
 await expect(page.getByRole('heading', {name: 'Your efficiency factor is 1.25, down 0.15 on the previous 28 days'})).toBeVisible();
 await expect(page.getByRole('heading', {name: '70% of your 5 min best after 1,000 kJ'})).toBeVisible();
 expect(calls.at(-1)).toBe('outdoor');

 const beforeAll = calls.length;
 await rideType.selectOption('all');
 await expect(page.getByRole('heading', {name: 'Your 20 min best is 260 W'})).toBeVisible();
 await expect(page.getByText('2 of 4 rides in the last 90 days have saved power efforts.')).toBeVisible();
 expect(calls).toHaveLength(beforeAll);

 failIndoor = true;
 await rideType.selectOption('indoor');
 await expect(page.getByRole('alert')).toHaveText('Could not load performance metrics.');
 await expect(page.getByText('Your 20 min best is 260 W')).toHaveCount(0);
 failIndoor = false;
 await page.getByRole('button', {name: 'Try again'}).click();
 await expect(page.getByRole('heading', {name: 'Your 20 min best is 311 W'})).toBeVisible();
 expect(calls.filter(type => type === 'indoor')).toHaveLength(3);
});
