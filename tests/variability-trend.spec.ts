// @covers frontend/src/components/VariabilityTrend.tsx
// @covers frontend/src/components/variabilityTrend.css
// @covers frontend/src/utils/variability.ts
// @covers frontend/src/pages/TrainingAnalysis.tsx
// @covers backend/training/services/variability.py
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

const ride = (id: number, date: string, kind: string, vi: number, typical: number | null = null) =>
 ({id, name: `Ride ${id}`, date, kind, vi, avg_power: 160, normalized_power: Math.round(160 * vi), typical});

const trend = {
 today: '2026-12-17', typical_rides: 10, considered: 30, rule_confirmed: false,
 how: 'A ride counts as endurance when its normalized power is 55% to 80% of the FTP.',
 rides: [
  ride(1, '2026-01-20', 'outdoor', 1.12), ride(2, '2026-03-05', 'outdoor', 1.84, 1.14), ride(3, '2026-04-12', 'race', 1.25),
  ride(4, '2026-08-02', 'indoor', 1.05), ride(5, '2026-12-14', 'outdoor', 1.21, 1.2),
 ],
 settings: {
  outdoor: {rides: 24, typical: 1.16, status: 'less_even', recent: 1.2, before: 1.14, since: '2026-10-03'},
  indoor: {rides: 1, typical: 1.05, status: 'too_few', recent: null, before: null, since: null},
 },
 races: {rides: 1, typical: 1.25},
 left_out: [{reason: 'no_power', count: 3}, {reason: 'easy', count: 1}],
};

async function install(page: Page, role: 'coach' | 'athlete', onTrend: (route: Route) => Promise<void>) {
 const paths: string[] = [];
 await page.route('http://localhost:8000/**', async route => {
  const url = new URL(route.request().url());
  const pathname = url.pathname;
  const json = (body: unknown, status = 200) => route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body)});
  if (pathname.endsWith('/variability/')) {
   paths.push(`${pathname}${url.search}`);
   await onTrend(route);
   return;
  }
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

test('charts how evenly the rider rides, with races apart and every ride in a table @smoke', async ({page}) => {
 const paths = await install(page, 'athlete', route => route.fulfill({json: trend}));
 await page.setViewportSize({width: 360, height: 800});
 await page.goto(baseURL + '/performance/analysis');

 const panel = page.getByRole('region', {name: 'Outdoor endurance rides are less even lately: Variability Index 1.20, 1.14 before'});
 await expect(panel).toBeVisible();
 await expect(panel).toContainText('Hills, traffic and group riding raise it too');
 await expect(panel).toContainText('Outdoor: 1.20 over the last 10 rides (since Oct 3), 1.14 over the 14 before.');
 await expect(panel).toContainText('Indoor: typically 1.05 over 1 ride. A comparison needs 20.');
 await expect(panel).toContainText('Races: typically 1.25 over 1 race, at any intensity and not part of the comparison.');
 await expect(panel.getByRole('list', {name: 'Chart legend'}).getByRole('listitem'))
  .toHaveText(['Outdoor: each ride, and the median of the last 10', 'Indoor', 'Race']);
 await expect(panel.getByRole('img')).toHaveAttribute('aria-label', /Outdoor: 3 rides, from 1\.12 to 1\.84\. Indoor: 1 ride, .* Race: 1 ride,/);
 await expect(panel).toContainText('1 ride above 1.50 is drawn at the top edge.');

 await panel.getByText('Rides on the chart (5)').click();
 await expect(panel.getByRole('row').nth(1).getByRole('cell')).toHaveText(['Ride 5Dec 14 · Outdoor', '1.21', '194 W', '160 W']);
 await expect(panel.getByRole('link', {name: 'Ride 3'})).toHaveAttribute('href', '/activities/3');
 await expect(panel).toContainText('4 of 30 rides in the last 12 months are left out: 3 with no power recorded, 1 easier than endurance.');
 await panel.getByText('How this is worked out').click();
 await expect(panel).toContainText('Working estimate');
 await expect(panel).toContainText('55% to 80% of the FTP');
 // Nothing is wider than a 360 px screen.
 expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

 await page.getByLabel('Ride type').selectOption('indoor');
 await expect.poll(() => paths).toEqual(['/api/performance/variability/', '/api/performance/variability/?ride_type=indoor']);
});

test('a coach sees the athlete’s rides unlinked, and a failed load says so quietly @smoke', async ({page}) => {
 let reply: unknown = trend;
 const paths = await install(page, 'coach', route => reply ? route.fulfill({json: reply}) : route.fulfill({status: 500, json: {detail: 'Server error'}}));
 await page.goto(baseURL + '/coaching/11/analysis');
 const panel = page.getByRole('region', {name: /Outdoor endurance rides are less even lately/});
 await panel.getByText('Rides on the chart (5)').click();
 await expect(panel).toContainText('Ride 5');
 await expect(panel.getByRole('link')).toHaveCount(0);
 expect(paths).toEqual(['/api/coach/athletes/11/variability/']);

 reply = {...trend, rides: [], races: {rides: 0, typical: null}, left_out: [], considered: 0,
  settings: {outdoor: {rides: 0, typical: null, status: 'too_few', recent: null, before: null, since: null}}};
 await page.reload();
 const empty = page.getByRole('region', {name: 'No endurance rides with power and a confirmed FTP yet'});
 await expect(empty).toContainText('Endurance rides with a power meter and a confirmed FTP fill this in.');
 await expect(empty.getByRole('link')).toHaveCount(0);

 reply = null;
 await page.reload();
 await expect(page.getByRole('status').filter({hasText: 'didn’t load'}).filter({hasText: 'evenly'}))
  .toHaveText('How evenly rides were ridden didn’t load. Reload the page to try again.');
 await expect(page.getByRole('heading', {name: 'Training Analysis'})).toBeVisible();
});

test('a median line is named only once its points fall on two days, and a confirmed rule drops the estimate @smoke', async ({page}) => {
 const uneven = {
  ...trend, rule_confirmed: true, considered: 9,
  how: 'The line is the median of the last 10 rides, indoor and outdoor apart.',
  rides: [
   ride(1, '2026-06-01', 'outdoor', 1.11, 1.1),
   ride(3, '2026-07-01', 'indoor', 1.04, 1.04), ride(4, '2026-08-01', 'indoor', 1.06, 1.05),
  ],
  settings: {
   outdoor: {rides: 22, typical: 1.11, status: 'more_even', recent: 1.08, before: 1.14, since: '2026-06-01'},
   indoor: {rides: 2, typical: 1.05, status: 'too_few', recent: null, before: null, since: null},
  },
  races: {rides: 0, typical: null},
  left_out: [{reason: 'estimated_power', count: 2}, {reason: 'no_ftp', count: 1}, {reason: 'hard', count: 4}],
 };
 await install(page, 'athlete', route => route.fulfill({json: uneven}));
 await page.goto(baseURL + '/performance/analysis');

 const panel = page.getByRole('region', {name: 'Outdoor endurance rides are more even lately: Variability Index 1.08, 1.14 before'});
 await expect(panel).toContainText('Outdoor: 1.08 over the last 10 rides (since Jun 1), 1.14 over the 12 before.');
 await expect(panel).toContainText('Indoor: typically 1.05 over 2 rides. A comparison needs 20.');
 await expect(panel).toContainText('7 of 9 rides in the last 12 months are left out: 2 with power estimated, not measured, 1 with no confirmed FTP, 4 harder than endurance.');

 const legend = panel.getByRole('list', {name: 'Chart legend'}).getByRole('listitem');
 await expect(legend).toHaveText(['Outdoor', 'Indoor: each ride, and the median of the last 10']);
 await expect(legend.nth(0).locator('line')).toHaveCount(0);
 await expect(legend.nth(1).locator('line')).toHaveCount(1);
 const chart = panel.locator('svg.variability-trend-chart');
 await expect(chart.locator('path[stroke="#9cff78"]')).toHaveCount(0);
 await expect(chart.locator('path[stroke="#8ecbff"]')).toHaveAttribute('d', /^M\d+\.\d,\d+\.\d L\d+\.\d,\d+\.\d$/);

 await panel.getByText('How this is worked out').click();
 await expect(panel).toContainText('The line is the median of the last 10 rides, indoor and outdoor apart.');
 await expect(panel.getByText('Working estimate')).toHaveCount(0);
});

test('an athlete with nothing to chart is sent to confirm an FTP', async ({page}) => {
 const empty = {
  ...trend, rides: [], considered: 0, left_out: [], races: {rides: 0, typical: null},
  settings: {outdoor: {rides: 0, typical: null, status: 'too_few', recent: null, before: null, since: null}},
 };
 await install(page, 'athlete', route => route.fulfill({json: empty}));
 await page.goto(baseURL + '/performance/analysis');
 const panel = page.getByRole('region', {name: 'No endurance rides with power and a confirmed FTP yet'});
 await expect(panel.getByRole('link', {name: 'confirmed FTP'})).toHaveAttribute('href', '/profile');
 await expect(panel).toContainText('Endurance rides with a power meter and a confirmed FTP fill this in.');
});

test('medians that all fall on one day draw no line, in the legend or on the chart', async ({page}) => {
 const sameDay = {...trend, rides: [ride(1, '2026-11-02', 'outdoor', 1.1), ride(2, '2026-12-14', 'outdoor', 1.1, 1.1), ride(3, '2026-12-14', 'outdoor', 1.3, 1.2)]};
 let reply = trend;
 await install(page, 'athlete', route => route.fulfill({json: reply}));
 await page.goto(baseURL + '/performance/analysis');
 const panel = page.getByRole('region', {name: /Outdoor endurance rides are less even lately/});
 await expect(panel.getByRole('img')).toBeVisible();
 await expect(panel.locator('.variability-trend-line')).toHaveCount(1);
 reply = sameDay;
 await page.reload();
 await expect(panel.getByRole('list', {name: 'Chart legend'}).getByRole('listitem')).toHaveText(['Outdoor']);
 await expect(panel.locator('.variability-trend-line')).toHaveCount(0);
});

test('a steady comparison says about the same, and names rides clipped by the axis @smoke', async ({page}) => {
 const steady = {
  ...trend,
  rides: [
   ride(1, '2026-06-01', 'outdoor', 1.12, 1.16), ride(2, '2026-09-01', 'outdoor', 1.18, 1.16),
   ride(4, '2026-11-01', 'outdoor', 1.84), ride(5, '2026-11-20', 'outdoor', 1.62),
  ],
  settings: {
   outdoor: {rides: 24, typical: 1.16, status: 'same', recent: 1.16, before: 1.13, since: '2026-09-01'},
   indoor: {rides: 0, typical: null, status: 'too_few', recent: null, before: null, since: null},
  },
  races: {rides: 0, typical: null},
  left_out: [{reason: 'no_power', count: 1}],
  considered: 5,
 };
 await install(page, 'athlete', route => route.fulfill({json: steady}));
 await page.goto(baseURL + '/performance/analysis');

 const panel = page.getByRole('region', {name: 'Outdoor endurance rides are about as even as before: Variability Index 1.16, 1.13 before'});
 await expect(panel).toContainText('Outdoor: 1.16 over the last 10 rides (since Sep 1), 1.13 over the 14 before.');
 await expect(panel).toContainText('Indoor: no endurance rides in the last 12 months.');
 await expect(panel).toContainText('2 rides above 1.50 are drawn at the top edge.');
 await expect(panel).toContainText('1 of 5 rides in the last 12 months is left out: 1 with no power recorded.');
 await expect(panel.getByRole('list', {name: 'Chart legend'}).getByRole('listitem'))
  .toHaveText(['Outdoor: each ride, and the median of the last 10']);
 await expect(panel.locator('.variability-trend-line')).toHaveCount(1);
 await expect(panel.locator('svg.variability-trend-chart').locator('path[stroke="#9cff78"]')).toHaveCount(1);
});

test('races still chart when no endurance ride qualifies', async ({page}) => {
 const racesOnly = {
  ...trend,
  rides: [ride(3, '2026-04-12', 'race', 1.25)],
  settings: {
   outdoor: {rides: 0, typical: null, status: 'too_few', recent: null, before: null, since: null},
   indoor: {rides: 0, typical: null, status: 'too_few', recent: null, before: null, since: null},
  },
  races: {rides: 1, typical: 1.25},
  left_out: [{reason: 'no_ftp', count: 1}],
  considered: 2,
 };
 await install(page, 'athlete', route => route.fulfill({json: racesOnly}));
 await page.goto(baseURL + '/performance/analysis');

 const panel = page.getByRole('region', {name: 'No endurance rides with power and a confirmed FTP yet'});
 await expect(panel).toContainText('Outdoor: no endurance rides in the last 12 months.');
 await expect(panel).toContainText('Indoor: no endurance rides in the last 12 months.');
 await expect(panel).toContainText('Races: typically 1.25 over 1 race, at any intensity and not part of the comparison.');
 await expect(panel).toContainText('1 of 2 rides in the last 12 months is left out: 1 with no confirmed FTP.');
 await expect(panel.getByRole('list', {name: 'Chart legend'}).getByRole('listitem')).toHaveText(['Race']);
 await expect(panel.locator('.variability-trend-line')).toHaveCount(0);
 await expect(panel.getByRole('link', {name: 'confirmed FTP'})).toHaveCount(0);
 await panel.getByText('Rides on the chart (1)').click();
 await expect(panel.getByRole('link', {name: 'Ride 3'})).toHaveAttribute('href', '/activities/3');
 await expect(panel.getByRole('row').nth(1)).toContainText('Apr 12 · Race');
});

test('the chart follows the ride type, and a short history gives the typical index @smoke', async ({page}) => {
 const indoor = {
  ...trend,
  rides: [ride(8, '2026-11-01', 'indoor', 1.06, 1.05), ride(9, '2026-12-01', 'indoor', 1.04, 1.05)],
  settings: {indoor: {rides: 2, typical: 1.05, status: 'too_few', recent: null, before: null, since: null}},
  races: {rides: 0, typical: null},
  left_out: [],
  considered: 2,
 };
 await install(page, 'athlete', route => {
  const indoorOnly = new URL(route.request().url()).searchParams.get('ride_type') === 'indoor';
  return route.fulfill({json: indoorOnly ? indoor : trend});
 });
 await page.goto(baseURL + '/performance/analysis');
 await expect(page.getByRole('region', {name: /Outdoor endurance rides are less even lately/})).toBeVisible();

 await page.getByLabel('Ride type').selectOption('indoor');
 const panel = page.getByRole('region', {name: 'Indoor endurance rides: typical Variability Index 1.05'});
 await expect(panel).toContainText('Indoor: typically 1.05 over 2 rides. A comparison needs 20.');
 await expect(panel.locator('.variability-trend-summary')).not.toContainText('Outdoor');
 await expect(panel.getByRole('list', {name: 'Chart legend'}).getByRole('listitem'))
  .toHaveText(['Indoor: each ride, and the median of the last 10']);
 const chart = panel.locator('svg.variability-trend-chart');
 await expect(chart.locator('path[stroke="#8ecbff"]')).toHaveCount(1);
 await expect(chart.locator('path[stroke="#9cff78"]')).toHaveCount(0);
});
