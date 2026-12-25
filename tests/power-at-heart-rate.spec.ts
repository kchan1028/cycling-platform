// @covers frontend/src/components/PowerAtHeartRate.tsx
// @covers frontend/src/components/powerAtHeartRate.css
// @covers frontend/src/utils/powerAtHeartRate.ts
// @covers frontend/src/api/trends.ts
// @covers frontend/src/pages/TrainingAnalysis.tsx
import {expect, test, type Page} from '@playwright/test';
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

const shell = (role: 'coach' | 'athlete') => ({
 athlete: {id: role === 'coach' ? 3 : 7, name: role === 'coach' ? 'Coach Kim' : 'Rider Lee', ftp: 250, weekly_hours: 8,
  primary_goal: 'Criterium', role, timezone: TIMEZONE},
 state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [], announcements: [],
});
const analysis = {
 athlete_name: 'Ann Rider', today: '2026-06-17',
 power_model: {date: '2026-06-17', cp_watts: null, w_prime_joules: null, status: 'insufficient_efforts', efforts: []},
 power_history: [],
 load: {race_date: null, projected_form: null, power_rides: 0, estimated_rides: 0, days: []},
};

const MONTHS = ['2025-07', '2025-08', '2025-09', '2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06'];
const series = (setting: 'outdoor' | 'indoor', bpm: number, watts: (number | null)[], change: object) => ({
 setting, bpm, low: bpm - 5, high: bpm + 4, change,
 months: MONTHS.map((month, index) => ({month, watts: watts[index], minutes: watts[index] === null ? index === 4 ? 12 : 0 : 64, rides: watts[index] === null ? index === 4 ? 1 : 0 : 3})),
});
const filled = {
 today: '2026-06-17', months: MONTHS, rides: 60, rule_confirmed: false,
 series: [
  series('outdoor', 130, [null, null, null, null, null, null, null, null, 170, 172, null, null], {status: 'flat', first: '2026-03', latest: '2026-04', pct: 1.2}),
  series('outdoor', 140, [195, 198, 201, 199, null, null, null, 204, 207, 211, 215, 218], {status: 'up', first: '2025-07', latest: '2026-06', pct: 11.8}),
  series('indoor', 140, [null, null, null, null, null, 184, 186, 188, null, null, null, null], {status: 'flat', first: '2025-12', latest: '2026-02', pct: 2.2}),
 ],
 left_out: {no_power_or_heart_rate: 14, waiting: 1, denied: 0, unavailable: 0, no_minutes: 2},
 rule: {warmup_minutes: 10, window_minutes: 3, max_coasting_seconds: 15, surge_share: 2, surge_seconds: 5, min_minutes: 20, min_rides: 2, change_pct: 5},
};

async function install(page: Page, role: 'coach' | 'athlete', reply: () => {status?: number; json: unknown}) {
 const paths: string[] = [];
 await page.route('http://localhost:8000/**', async route => {
  const url = new URL(route.request().url());
  const {pathname} = url;
  if (pathname.endsWith('/power-at-heart-rate/')) {
   paths.push(pathname + url.search);
   return route.fulfill(reply());
  }
  if (pathname.endsWith('/analysis/')) return route.fulfill({json: analysis});
  if (pathname === '/api/auth/session/') return route.fulfill({json: {user: signedInUser, csrf_token: 'test'}});
  if (pathname === '/api/dashboard/') return route.fulfill({json: shell(role)});
  if (pathname.includes('/goal/')) return route.fulfill({json: {goal: null, today: '2026-06-17', suggestion: null, goals: []}});
  if (pathname.includes('/power-profile/')) return route.fulfill({json: emptyPowerProfile});
  if (pathname === '/api/activities/' || pathname === '/api/workouts/') return route.fulfill({json: []});
  return route.fulfill({json: {}});
 });
 return paths;
}

test.beforeAll(async () => { await startVite(); });
test.afterAll(() => { devServer?.kill('SIGTERM'); });

test('a rider sees watts at the same heart rate by month and picks another heart rate, on a phone @smoke', async ({page}) => {
 await page.setViewportSize({width: 360, height: 800});
 const paths = await install(page, 'athlete', () => ({json: filled}));
 await page.goto(baseURL + '/performance/analysis');
 const panel = page.locator('.heart-rate-power');
 await expect(panel.getByRole('heading', {name: 'At 140 bpm outdoors, power went up from 195 W in July 2025 to 218 W in June 2026'})).toBeVisible();
 const chart = panel.getByRole('img', {name: /^Average watts at 135 to 144 bpm by month/});
 // The outdoor line breaks over the three months without a value.
 const line = await chart.locator('path[stroke="#9cff78"]').getAttribute('d');
 expect(line!.match(/M/g)).toHaveLength(2);
 await expect(chart.locator('circle')).toHaveCount(9);
 await expect(chart.locator('rect')).toHaveCount(3);
 await expect(panel.getByText('At 140 bpm indoors, power is about the same: 184 W in December 2025, 188 W in February 2026.')).toBeVisible();

 await panel.getByText('Show every month').click();
 const table = panel.getByRole('table', {name: 'Average watts at 135 to 144 bpm'});
 await expect(table.locator('tbody tr')).toHaveCount(12);
 await expect(table.getByRole('row', {name: /^June 2026/}).locator('td')).toHaveText([/^218 W\s*64 min, 3 rides$/, '—']);
 await expect(table.getByRole('row', {name: /^November 2025/}).locator('td').first()).toHaveText(/^Too little\s*12 min, 1 ride$/);
 await panel.getByText('Rides left out').click();
 await expect(panel.getByText('14 rides without measured power and heart rate.')).toBeVisible();
 expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

 await panel.getByLabel('Heart rate').selectOption({label: '130 bpm'});
 await expect(panel.getByRole('heading', {name: 'At 130 bpm outdoors, power is about the same: 170 W in March 2026, 172 W in April 2026'})).toBeVisible();
 await expect(panel.getByRole('list', {name: 'Chart key'}).getByRole('listitem')).toHaveText(['Outdoor']);

 await page.getByRole('combobox', {name: 'Ride type'}).selectOption('indoor');
 await expect.poll(() => paths.at(-1)).toBe('/api/performance/power-at-heart-rate/?ride_type=indoor');
});

test('a coach sees the athlete\'s chart, a failed load can be retried, and an empty year says what is needed', async ({page}) => {
 let reply: {status?: number; json: unknown} = {status: 500, json: {detail: 'down'}};
 const paths = await install(page, 'coach', () => reply);
 await page.goto(baseURL + '/coaching/7/analysis');
 const panel = page.locator('.heart-rate-power');
 await expect(panel.getByRole('heading', {name: 'Couldn’t load this chart'})).toBeVisible();
 expect(paths[0]).toBe('/api/coach/athletes/7/power-at-heart-rate/');
 reply = {json: {...filled, series: [], left_out: {...filled.left_out, waiting: 0}}};
 await panel.getByRole('button', {name: 'Reload power at the same heart rate'}).click();
 await expect(panel.getByRole('heading', {name: 'Not enough riding with power and heart rate yet'})).toBeVisible();
 await expect(panel.getByText(/at least 20 minutes\s+at a similar heart rate, over 2 rides in one month/)).toBeVisible();
 await expect(panel.getByRole('img')).toHaveCount(0);
});

test('both markers show in a month with the same watts indoors and outdoors', async ({page}) => {
 const only = (setting: 'outdoor' | 'indoor') => series(setting, 140, MONTHS.map((_, index) => index === 6 ? 200 : null),
  {status: 'too_few', first: '2026-01', latest: null, pct: null});
 await install(page, 'athlete', () => ({json: {...filled, series: [only('outdoor'), only('indoor')]}}));
 await page.goto(baseURL + '/performance/analysis');
 const chart = page.locator('.heart-rate-power-chart');
 await chart.scrollIntoViewIfNeeded();
 const [circle, square] = [(await chart.locator('circle').boundingBox())!, (await chart.locator('rect').boundingBox())!];
 // The circle is on top, and the square is wide enough to show all round it.
 const top = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.tagName, [circle.x + circle.width / 2, circle.y + circle.height / 2]);
 expect(top).toBe('circle');
 expect(square.x).toBeLessThan(circle.x);
 expect(square.x + square.width).toBeGreaterThan(circle.x + circle.width);
});

test('a drop and a lone month are named, and the working is shown as an estimate', async ({page}) => {
 const down = series('outdoor', 140, [220, 218, 210, 205, null, null, null, 200, 198, 195, 192, 190],
  {status: 'down', first: '2025-07', latest: '2026-06', pct: -13.6});
 const only = series('indoor', 150, MONTHS.map((_, index) => index === 11 ? 160 : null),
  {status: 'too_few', first: '2026-06', latest: null, pct: null});
 await install(page, 'athlete', () => ({json: {...filled, series: [down, only]}}));
 await page.goto(baseURL + '/performance/analysis');
 const panel = page.locator('.heart-rate-power');
 await expect(panel.getByRole('heading', {name: 'At 140 bpm outdoors, power went down from 220 W in July 2025 to 190 W in June 2026'})).toBeVisible();

 await panel.getByLabel('Heart rate').selectOption({label: '150 bpm'});
 await expect(panel.getByRole('heading', {name: 'At 150 bpm indoors: 160 W in June 2026, the only month with enough riding so far'})).toBeVisible();
 const chart = panel.getByRole('img', {name: /^Average watts at 145 to 154 bpm by month/});
 await expect(chart.locator('rect')).toHaveCount(1);
 expect(await chart.locator('path').getAttribute('stroke-dasharray')).toMatch(/^7[\s,]5$/);

 await panel.getByText('How this is worked out').click();
 await expect(panel.getByText(/Working estimate: the app.s own values, not a published standard/)).toBeVisible();
 await expect(panel.getByText(/first 10 minutes/)).toBeVisible();
 await expect(panel.getByText(/average power of 3 minutes/)).toBeVisible();
 await expect(panel.getByText(/15 seconds of coasting/)).toBeVisible();
 await expect(panel.getByText(/surge of 5 seconds or more/)).toBeVisible();
 await expect(panel.getByText(/above 2 times/)).toBeVisible();
 await expect(panel.getByText(/under 5%/)).toBeVisible();
});

test('rides still to work out, and the other reasons a ride was left out, are named', async ({page}) => {
 const empty = {...filled, series: [], rides: 0, rule_confirmed: true, left_out: {
  no_power_or_heart_rate: 0, waiting: 1, denied: 1, unavailable: 2, no_minutes: 3,
 }};
 await install(page, 'athlete', () => ({json: empty}));
 await page.goto(baseURL + '/performance/analysis');
 const panel = page.locator('.heart-rate-power');
 await expect(panel.getByRole('heading', {name: 'Older rides still need their watts at each heart rate worked out'})).toBeVisible();
 await expect(panel.getByRole('img')).toHaveCount(0);
 await panel.getByText('Rides left out').click();
 await expect(panel.getByText('Open a ride to add it now.')).toBeVisible();
 await expect(panel.getByText('3 rides with no steady enough minutes after the warm-up.')).toBeVisible();
 await expect(panel.getByText('Reconnecting Strava lets the app try again.')).toBeVisible();
 await expect(panel.getByText(/2 rides whose recording can.t be used/)).toBeVisible();
 await expect(panel.getByText(/without measured power/)).toHaveCount(0);
 await panel.getByText('How this is worked out').click();
 await expect(panel.getByText(/Working estimate: the app.s own values/)).toHaveCount(0);
 await expect(panel.getByText(/first 10 minutes/)).toBeVisible();
});

test('a reply the chart cannot read can be retried, and a new ride type clears the heart rate that was picked', async ({page}) => {
 let reply: {status?: number; json: unknown} = {json: {today: '2026-06-17'}};
 const paths = await install(page, 'athlete', () => reply);
 await page.goto(baseURL + '/performance/analysis');
 const panel = page.locator('.heart-rate-power');
 await expect(panel.getByRole('heading', {name: 'Couldn’t load this chart'})).toBeVisible();
 reply = {json: filled};
 await panel.getByRole('button', {name: 'Reload power at the same heart rate'}).click();
 await expect(panel.getByRole('heading', {name: /At 140 bpm outdoors, power went up/})).toBeVisible();
 await panel.getByLabel('Heart rate').selectOption({label: '130 bpm'});
 await expect(panel.getByRole('heading', {name: /At 130 bpm outdoors/})).toBeVisible();
 await page.getByRole('combobox', {name: 'Ride type'}).selectOption('indoor');
 await expect(panel.getByLabel('Heart rate')).toHaveValue('140');
 await expect(panel.getByRole('heading', {name: /At 140 bpm outdoors, power went up/})).toBeVisible();
 await expect.poll(() => paths.at(-1)).toBe('/api/performance/power-at-heart-rate/?ride_type=indoor');
});
