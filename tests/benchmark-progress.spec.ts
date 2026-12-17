// @covers frontend/src/pages/Benchmarks.tsx
// @covers frontend/src/pages/benchmarks.css
// @covers frontend/src/components/BenchmarkChart.tsx
// @covers frontend/src/components/benchmarkChart.css
// @covers frontend/src/api/benchmarks.ts
// @covers frontend/src/utils/benchmarks.ts
// @covers frontend/src/routes/AppRoutes.tsx
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const TIMEZONE = 'America/Los_Angeles';
process.env.TZ = TIMEZONE;
test.use({locale: 'en-US', timezoneId: TIMEZONE});

const frontendDir = path.resolve(process.cwd(), 'frontend');
const signedInUser = {email: 'rider@example.com', username: 'rider', email_verified: true};
const dashboard = {
 athlete: {id: 7, name: 'Demo Athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete'},
 state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [], announcements: [],
};

// The Trends page's own comparison, so it renders around the Benchmarks link.
const comparison = {days: 30, ride_count: 4, total_distance_km: 100, total_duration_hours: 6, total_training_load: 180,
 elevation_m: 400, rides_with_power: 3, best_5_min_watts: 310, best_20_min_watts: 270};

const options = [
 {kind: 'climb', key: '4', name: '', distance_m: 2400, gain_m: 180, avg_grade: 7.5, attempts: 3, latest: '2026-12-01'},
 {kind: 'route', key: 'River loop', name: 'River loop', attempts: 2, latest: '2026-11-20'},
];
const attempt = (id: string, fields: Record<string, unknown>) => ({
 id, ride_id: 1, ride_name: 'Ride', date: '2026-05-01', seconds: 600, avg_power: 250, watts_per_kg: 3.5, avg_hr: 150,
 efficiency_factor: 1.67, indoor: false, partial: false, estimated_power: false, no_weight: false, hr_unread: null, ...fields,
});
const climb = {
 benchmark: {kind: 'climb', key: '4', name: '', distance_m: 2400, gain_m: 180, avg_grade: 7.5, ef_power: 'average', weight_confirmed: true},
 attempts: [
  attempt('climb-1', {ride_id: 11, ride_name: 'Spring hills', date: '2026-04-12', seconds: 540, avg_power: 280, watts_per_kg: 4.0, avg_hr: 160, efficiency_factor: 1.75}),
  attempt('climb-2', {ride_id: 12, ride_name: 'Summer climb', date: '2026-07-02', seconds: 600, avg_power: null, watts_per_kg: null, avg_hr: null, efficiency_factor: null}),
  attempt('climb-3', {ride_id: 13, ride_name: 'Autumn test', date: '2026-12-01', seconds: 570, avg_power: 262, watts_per_kg: 3.74, avg_hr: null, efficiency_factor: null, hr_unread: 'pending'}),
 ],
 best_id: 'climb-1', latest_id: 'climb-3',
};
const route = {
 benchmark: {kind: 'route', key: 'River loop', name: 'River loop', ef_power: 'normalized', weight_confirmed: true},
 attempts: [
  attempt('ride-21', {ride_id: 21, ride_name: 'Zwift loop', date: '2026-10-01', seconds: 3600, indoor: true, estimated_power: true}),
  attempt('ride-22', {ride_id: 22, ride_name: 'Short loop', date: '2026-11-20', seconds: 3000, partial: true}),
 ],
 best_id: 'ride-21', latest_id: 'ride-22',
};

let devServer: ChildProcess | undefined;
let baseURL = '';

function freePort(): Promise<number> {
 return new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
   const address = server.address();
   if (!address || typeof address === 'string') { server.close(); reject(new Error('No port')); return; }
   const {port} = address;
   server.close(error => error ? reject(error) : resolve(port));
  });
 });
}

async function startVite(): Promise<void> {
 const port = await freePort();
 const url = `http://127.0.0.1:${port}`;
 let log = '';
 const child = spawn(process.execPath, [path.join(frontendDir, 'node_modules/vite/bin/vite.js'),
  '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
 {cwd: frontendDir, stdio: ['ignore', 'pipe', 'pipe'], env: {...process.env, BROWSER: 'none'}});
 child.stdout?.on('data', chunk => { log += chunk; });
 child.stderr?.on('data', chunk => { log += chunk; });
 const deadline = Date.now() + 20_000;
 while (Date.now() < deadline) {
  if (child.exitCode != null) throw new Error(`Vite exited early\n${log}`);
  try {
   if ((await fetch(url)).ok) { devServer = child; baseURL = url; return; }
  } catch {
   // Not accepting connections yet.
  }
  await new Promise(resolve => setTimeout(resolve, 200));
 }
 child.kill('SIGTERM');
 throw new Error(`Vite did not start\n${log}`);
}

async function stub(page: Page, {fail = false} = {}) {
 const requested: string[] = [];
 await page.route('http://localhost:8000/**', async route => {
  const url = new URL(route.request().url());
  if (url.pathname === '/api/benchmarks/') {
   await route.fulfill(fail ? {status: 500, contentType: 'application/json', body: JSON.stringify({detail: 'Benchmarks could not load.'})}
    : {status: 200, contentType: 'application/json', body: JSON.stringify({benchmarks: options})});
   return;
  }
  if (url.pathname.startsWith('/api/benchmarks/')) {
   requested.push(`${url.pathname} ${url.searchParams.get('key')}`);
   await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(url.pathname.includes('/climb/') ? climb : route_)});
   return;
  }
  if (url.pathname.includes('/performance/trends/extremes/')) {
   await route.fulfill({status: 400, contentType: 'application/json', body: JSON.stringify({detail: 'Not enough history.'})});
   return;
  }
  const body = url.pathname.endsWith('/auth/session/') ? {user: signedInUser, csrf_token: 'test'}
   : url.pathname.includes('/performance/trends/compare/') ? {first: comparison, second: comparison}
   : url.pathname.includes('/activities/') ? []
   : url.pathname.includes('/dashboard/') ? dashboard
   : url.pathname.includes('/strava/status/') ? {connected: false}
   : {};
  await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
 });
 return requested;
}
const route_ = route;

test.beforeAll(async () => { await startVite(); });
test.afterAll(() => { devServer?.kill('SIGTERM'); });

test('the most ridden benchmark opens with its finding, points that link to rides and a table @smoke', async ({page}) => {
 const requested = await stub(page);
 await page.goto(baseURL + '/performance/benchmarks');
 await expect(page.getByRole('heading', {name: 'Latest 9:30, 0:30 slower than your best'})).toBeVisible();
 expect(requested).toEqual(['/api/benchmarks/climb/ 4']);
 const chart = page.locator('.benchmark-chart');
 await expect(chart.getByRole('link')).toHaveCount(3);
 await expect(chart.getByRole('link', {name: /Apr 12, 2026, Spring hills: 9:00\. Best/})).toHaveAttribute('href', '/activities/11');
 await expect(chart.getByRole('link', {name: /Autumn test: 9:30\. Latest/})).toBeVisible();
 await expect(chart.locator('.benchmark-tag')).toHaveText(['Best', 'Latest']);

 await page.getByRole('button', {name: 'Heart rate'}).click();
 await expect(chart.getByRole('link')).toHaveCount(1);
 await expect(chart.getByText('Not charted: 1 attempt, no heart rate for most of the climb (Jul 2, 2026)')).toBeVisible();
 await expect(chart.getByText('Not charted: 1 attempt, heart rate not read yet (Dec 1, 2026)')).toBeVisible();

 const table = page.getByRole('table');
 await expect(table.getByRole('row')).toHaveCount(4);
 await expect(table.getByRole('row').nth(1)).toContainText('Autumn test');
 await expect(table.getByRole('row').nth(1)).toContainText('Heart rate not read yet');
 await expect(table.getByRole('row').nth(2)).toContainText('No power for most of the climb');
});

test('picking a route shows indoor, partial and estimated attempts', async ({page}) => {
 const requested = await stub(page);
 await page.goto(baseURL + '/performance/benchmarks');
 await page.getByLabel('Benchmark').selectOption({label: 'River loop · 2 rides'});
 await expect(page).toHaveURL(/kind=route&key=River\+loop/);
 await expect(page.getByRole('heading', {name: 'Your latest attempt was partial. Your best is 1:00:00'})).toBeVisible();
 expect(requested.at(-1)).toBe('/api/benchmarks/route/ River loop');
 await expect(page.getByText(/Efficiency Factor is normalized power/)).toBeVisible();
 await expect(page.getByRole('row').nth(2)).toContainText('Best, Indoor, Estimated power');
 await expect(page.getByRole('row').nth(1)).toContainText('Latest, Partial');
});

test('a ride opened from a benchmark links back to it', async ({page}) => {
 await stub(page);
 await page.route('http://localhost:8000/api/activities/11/', route => route.fulfill({json: {
  id: 11, name: 'Spring hills', sport_type: 'Ride', started_at: '2026-04-12T16:00:00Z', duration_seconds: 7200, distance_km: 60,
  elevation_m: 900, normalized_power: null, avg_power: null, avg_hr: null, avg_cadence: null, training_load: 0, description: '',
  source: 'fit', strava_id: null, coach_feedback: []}}));
 await page.goto(baseURL + '/performance/benchmarks?kind=climb&key=4');
 await page.locator('.benchmark-chart').getByRole('link', {name: /Spring hills/}).click();
 await expect(page.getByRole('heading', {name: 'Spring hills', level: 1})).toBeVisible();
 await page.getByRole('link', {name: 'Benchmarks'}).click();
 await expect(page).toHaveURL(/\/performance\/benchmarks\?kind=climb&key=4$/);
});

test('the page fits a 360 px phone and is linked from Trends', async ({page}) => {
 await page.setViewportSize({width: 360, height: 780});
 await stub(page);
 await page.goto(baseURL + '/performance/benchmarks');
 await expect(page.locator('.benchmark-point')).toHaveCount(3);
 expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
 await page.goto(baseURL + '/performance/trends');
 await page.getByRole('link', {name: 'Benchmarks'}).click();
 await expect(page).toHaveURL(/\/performance\/benchmarks$/);
});

test('a failed load says so and can be retried', async ({page}) => {
 await stub(page, {fail: true});
 await page.goto(baseURL + '/performance/benchmarks');
 await expect(page.getByRole('alert')).toHaveText('Benchmarks could not load.');
 await expect(page.getByRole('button', {name: 'Try again'})).toBeVisible();
});
