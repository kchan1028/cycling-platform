// @covers frontend/src/components/WeeklyZoneTime.tsx
// @covers frontend/src/components/chartTextures.tsx
// @covers frontend/src/components/weeklyIntensity.css
// @covers frontend/src/api/trends.ts
// @covers frontend/src/pages/PerformanceTrends.tsx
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
const comparison = {days: 30, ride_count: 4, total_distance_km: 100, total_duration_hours: 6, total_training_load: 180,
 elevation_m: 400, rides_with_power: 3, best_5_min_watts: 310, best_20_min_watts: 270};

const HOUR = 3600;
const starts = Array.from({length: 12}, (_, i) => new Date(Date.UTC(2026, 8, 28 + i * 7)).toISOString().slice(0, 10));
// A steady week: 6 h endurance, 15 min tempo, 15 min threshold, 45 min VO2max. Six weeks ago, a tempo-heavy week.
const steady = [0, 6 * HOUR, 900, 900, 2700, 0];
const tempo = [0, 3 * HOUR, 3 * HOUR, 0, 0, 0];
const zoneTime = (weeks = 12) => ({
 today: '2026-12-16', rides: 41, weeks: starts,
 rule_confirmed: false,
 rule: {polarized_index: 2, middle_floor: 0.01, min_hours: 3,
  bands: {power: {low: [0, 1], middle: [2, 3], high: [4, 5]}, heart_rate: {low: [0, 1], middle: [2], high: [3, 4]}}},
 power: {
  zones: ['Z1 Recovery', 'Z2 Endurance', 'Z3 Tempo', 'Z4 Threshold', 'Z5 VO2max', 'Z6 Anaerobic'],
  rides: 38, left_out: {no_power: 2, not_analysed: 1},
  weeks: starts.map((_, i) => i === 5 ? tempo : steady),
  periods: [
   {weeks: 4, seconds: [0, 86400, 3600, 3600, 10800, 0], pct: [0, 82.8, 3.4, 3.4, 10.3, 0], zone3_pct: 3.4,
    polarization: {index: 2.09, polarized: true, low_pct: 82.8, middle_pct: 6.9, high_pct: 10.3}},
   {weeks: 8, seconds: [0, 162000, 17100, 6300, 18900, 0], pct: [0, 79.3, 8.4, 3.1, 9.3, 0], zone3_pct: 8.4,
    polarization: {index: 1.81, polarized: false, low_pct: 79.3, middle_pct: 11.5, high_pct: 9.3}},
   {weeks, seconds: [0, 248400, 20700, 9900, 29700, 0], pct: [0, 80.5, 6.7, 3.2, 9.6, 0], zone3_pct: 6.7,
    polarization: {index: 1.87, polarized: false, low_pct: 80.5, middle_pct: 9.9, high_pct: 9.6}},
  ],
 },
 heart_rate: {
  zones: ['Z1', 'Z2', 'Z3', 'Z4', 'Z5'], rides: 40, left_out: {no_heart_rate: 1},
  weeks: starts.map(() => [HOUR, 5 * HOUR, HOUR, 900, 0]),
  periods: [4, 8, weeks].map(length => ({weeks: length, seconds: [length * HOUR, 5 * length * HOUR, length * HOUR, length * 900, 0],
   pct: [13.8, 69, 13.8, 3.4, 0], zone3_pct: 13.8,
   polarization: {index: 1.31, polarized: false, low_pct: 82.8, middle_pct: 13.8, high_pct: 3.4}})),
 },
});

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

async function stub(page: Page, answer: (weeks: number) => {status: number; body: unknown}) {
 const requested: number[] = [];
 await page.route('http://localhost:8000/**', async route => {
  const url = new URL(route.request().url());
  if (url.pathname.includes('/performance/weekly-zone-time/')) {
   const weeks = Number(url.searchParams.get('weeks'));
   requested.push(weeks);
   const {status, body} = answer(weeks);
   await route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body)});
   return;
  }
  if (url.pathname.includes('/performance/trends/extremes/')) {
   await route.fulfill({status: 400, contentType: 'application/json', body: JSON.stringify({detail: 'Not enough history.'})});
   return;
  }
  const body = url.pathname.includes('/auth/session/') ? {user: signedInUser, csrf_token: 'test'}
   : url.pathname.includes('/performance/trends/compare/') ? {first: comparison, second: comparison}
   : url.pathname.includes('/activities/') ? []
   : url.pathname.includes('/dashboard/') ? dashboard
   : url.pathname.includes('/strava/status/') ? {connected: false}
   : {};
  await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
 });
 return requested;
}

test.beforeAll(async () => { await startVite(); });
test.afterAll(() => { devServer?.kill('SIGTERM'); });

test('Trends shows weekly power and heart-rate zone time with the Zone 3 share and polarization @smoke', async ({page}) => {
 const requested = await stub(page, weeks => ({status: 200, body: zoneTime(weeks)}));
 await page.goto(baseURL + '/performance/trends');
 const region = page.getByRole('region', {name: '3% of your power time in Zone 3 over the last 4 weeks'});
 await expect(region).toBeVisible();
 await expect(region.getByText('Polarized: index 2.09, above 2.00.')).toBeVisible();

 // The outer region is named by its title, which changes with the period, so the sections are found on the page.
 const power = page.getByRole('region', {name: 'Power zones'});
 await expect(power.getByText('38 rides counted. Left out: 2 without power, 1 not analysed yet.')).toBeVisible();
 const legend = power.getByRole('list', {name: 'Power zones legend'}).getByRole('listitem');
 await expect(legend).toHaveText(['Z1 Recovery', 'Z2 Endurance', 'Z3 Tempo', 'Z4 Threshold', 'Z5 VO2max', 'Z6 Anaerobic']);
 // Zones differ by texture as well as colour.
 const backgrounds = await legend.locator('span').evaluateAll(nodes => nodes.map(node => getComputedStyle(node).backgroundImage));
 expect(new Set(backgrounds).size).toBe(6);
 // Every bar carries its total as text, and each week names its zone time.
 const chart = power.getByRole('img', {name: 'Hours in each power zone, week by week'});
 await expect(chart.locator('.zone-total')).toHaveCount(12);
 await expect(chart.locator('.zone-total').nth(5)).toHaveText('6');
 await expect(power.getByLabel('Week of Nov 2: 6 h, Z2 Endurance 3 h, Z3 Tempo 3 h')).toHaveCount(1);
 await expect(power.getByText('83% · 24 h')).toBeVisible();
 await expect(power.getByText(/Zone 3 \(tempo\): 3% of zoned time\. Polarization index 2\.09, polarized: 83% low \(Z1–Z2\), 7% middle \(Z3–Z4\), 10% high \(Z5–Z6\)\./)).toBeVisible();

 const heart = page.getByRole('region', {name: 'Heart-rate zones'});
 await expect(heart.getByText('40 rides counted. Left out: 1 without heart rate.')).toBeVisible();
 await expect(heart.getByRole('list', {name: 'Heart-rate zones legend'}).getByRole('listitem')).toHaveCount(5);
 await expect(heart.getByText(/Zone 3 \(tempo\): 14% of zoned time/)).toBeVisible();

 // A longer period changes the split, the title and the index without a new request.
 await region.getByRole('button', {name: 'Last 8 weeks'}).click();
 await expect(page.getByRole('heading', {name: '8% of your power time in Zone 3 over the last 8 weeks'})).toBeVisible();
 await expect(page.getByText('Not polarized: index 1.81.')).toBeVisible();
 expect(requested).toEqual([12]);

 await power.getByText('Show the numbers').click();
 await expect(power.getByRole('row', {name: /This week/}).getByRole('cell')).toHaveText(['0 min', '6 h', '15 min', '15 min', '45 min', '0 min', '7.3 h']);

 const section = page.locator('.trends-intensity');
 await section.getByText('How this is worked out').click();
 await expect(section.getByText('Working estimate: the app’s own values, not a published standard.')).toBeVisible();
 await expect(section.getByText(/your power time was 79.3% low, 11.5% middle and 9.3% high, so the index is 1.81/)).toBeVisible();
});

test('the rider can show up to 24 weeks', async ({page}) => {
 const requested = await stub(page, weeks => ({status: 200, body: {...zoneTime(weeks), weeks: Array.from({length: weeks}, (_, i) => new Date(Date.UTC(2026, 6, 6 + i * 7)).toISOString().slice(0, 10)),
  power: {...zoneTime(weeks).power, weeks: Array.from({length: weeks}, () => steady)},
  heart_rate: {...zoneTime(weeks).heart_rate, weeks: Array.from({length: weeks}, () => [HOUR, 0, 0, 0, 0])}}}));
 await page.goto(baseURL + '/performance/trends');
 await page.getByLabel('Weeks shown').selectOption('24');
 await expect(page.getByRole('button', {name: 'Last 24 weeks'})).toBeVisible();
 await expect(page.getByRole('img', {name: 'Hours in each power zone, week by week'}).locator('.zone-total')).toHaveCount(24);
 expect(requested).toEqual([12, 24]);
});

test('no rides says what would fill the chart', async ({page}) => {
 await stub(page, () => ({status: 200, body: {...zoneTime(), rides: 0}}));
 await page.goto(baseURL + '/performance/trends');
 await expect(page.getByRole('heading', {name: 'No rides in the last 12 weeks'})).toBeVisible();
 await expect(page.getByText(/Import rides from Strava or upload FIT files/)).toBeVisible();
 await expect(page.getByRole('region', {name: 'Power zones'})).toHaveCount(0);
});

test('a failed load is a status message and the rest of Trends still loads', async ({page}) => {
 await stub(page, () => ({status: 403, body: {detail: 'Turn on training data consent in My profile to see your time in each zone.'}}));
 await page.goto(baseURL + '/performance/trends');
 await expect(page.getByRole('status').filter({hasText: 'Turn on training data consent in My profile to see your time in each zone.'})).toBeVisible();
 await expect(page.getByRole('heading', {name: 'Performance Trends'})).toBeVisible();
});

test('the charts fit a 360 px phone without sideways scrolling', async ({page}) => {
 await page.setViewportSize({width: 360, height: 780});
 await stub(page, weeks => ({status: 200, body: zoneTime(weeks)}));
 await page.goto(baseURL + '/performance/trends');
 const chart = page.getByRole('img', {name: 'Hours in each power zone, week by week'});
 await expect(chart).toBeVisible();
 const box = await chart.boundingBox();
 expect(box && box.x + box.width).toBeLessThanOrEqual(360);
 expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test('heart rate alone with other than five zones names why there is no index', async ({page}) => {
 const base = zoneTime();
 const empty = {...base.power, rides: 0, left_out: {no_power: 41}, weeks: starts.map(() => [0, 0, 0, 0, 0, 0]),
  periods: base.power.periods.map(period => ({...period, seconds: [0, 0, 0, 0, 0, 0], pct: [], zone3_pct: null, polarization: null}))};
 const twoZones = {...base.heart_rate, zones: ['Z1', 'Z2'], weeks: starts.map(() => [3 * HOUR, HOUR]),
  periods: [4, 8, 12].map(length => ({weeks: length, seconds: [3 * length * HOUR, length * HOUR], pct: [75, 25], zone3_pct: null, polarization: null}))};
 await stub(page, () => ({status: 200, body: {...base, power: empty, heart_rate: twoZones}}));
 await page.goto(baseURL + '/performance/trends');
 await expect(page.getByRole('heading', {name: '16 h of heart-rate zone time over the last 4 weeks'})).toBeVisible();
 await expect(page.getByText('No polarization index: it needs 5 heart-rate zones and you have 2.').first()).toBeVisible();
 await expect(page.getByText(/Zone 3 \(tempo\)/)).toHaveCount(0);
});

test('with no saved heart-rate zones, Trends links to Profile to add a threshold @smoke', async ({page}) => {
 const base = zoneTime();
 await stub(page, () => ({status: 200, body: {...base, heart_rate: {
  ...base.heart_rate, zones: [], rides: 12, left_out: {no_zones: 12},
  weeks: starts.map(() => []),
  periods: base.heart_rate.periods.map(period => ({...period, seconds: [], pct: [], zone3_pct: null, polarization: null})),
 }}}));
 await page.goto(baseURL + '/performance/trends');
 const heart = page.getByRole('region', {name: 'Heart-rate zones'});
 await expect(heart.getByText('12 rides counted. Left out: 12 with no heart-rate zones for their day.')).toBeVisible();
 await expect(heart.getByText('No heart-rate zones are saved, so heart-rate time can’t be zoned.')).toBeVisible();
 await expect(heart.getByRole('link', {name: 'Add your threshold heart rate in Profile'})).toHaveAttribute('href', '/profile');
 await expect(heart.getByRole('list', {name: 'Heart-rate zones legend'})).toHaveCount(0);
 await expect(page.getByRole('region', {name: 'Power zones'})).toBeVisible();
});

test('after a failed load the rider can pick another range and the chart loads', async ({page}) => {
 let fail = true;
 await stub(page, weeks => fail ? {status: 500, body: {detail: 'Time in each zone isn’t available right now.'}} : {status: 200, body: zoneTime(weeks)});
 await page.goto(baseURL + '/performance/trends');
 await expect(page.getByRole('status').filter({hasText: 'Time in each zone isn’t available right now.'})).toBeVisible();
 fail = false;
 await page.getByLabel('Weeks shown').selectOption('16');
 await expect(page.getByRole('button', {name: 'Last 16 weeks'})).toBeVisible();
});
