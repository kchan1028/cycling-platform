// @covers frontend/src/components/SeasonComparison.tsx
// @covers frontend/src/components/seasonComparison.css
// @covers frontend/src/utils/seasonComparison.ts
// @covers frontend/src/api/trends.ts
// @covers frontend/src/pages/TrainingAnalysis.tsx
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

const RULE = {power_days: 28, ef_days: 28, min_power_rides: 3, min_steady_rides: 2};
type Values = {hours: number | null; fitness: number | null; best_power: {'300': number | null; '1200': number | null}; ef: number | null};
const values = (over: Partial<Values> = {}): Values => ({
 hours: 6.5, fitness: 48, best_power: {'300': 300, '1200': null}, ef: 1.4, ...over,
});

// Monday 29 Dec 2025 through the week of 28 Dec 2026: every week that touches 2026. Week 24 is 15 Jun, the current week.
const yearStarts = Array.from({length: 53}, (_, index) => {
 const start = new Date(Date.parse('2025-12-29T00:00:00Z') + index * 7 * 86_400_000).toISOString().slice(0, 10);
 const last = new Date(Date.parse(`${start}T00:00:00Z`) - 52 * 7 * 86_400_000).toISOString().slice(0, 10);
 return {start, last};
});
const season = {
 today: '2026-06-17', season: 2026, current: 24, rides_from: '2024-01-02', load_from: '2024-01-02',
 weeks: yearStarts.map(({start, last}, index) => ({
  start, last_start: last,
  this: index > 24 ? null : values(index === 24
   ? {hours: 8.5, fitness: 61.6, best_power: {'300': 320, '1200': null}, ef: 1.42}
   : index === 10 ? {best_power: {'300': 333, '1200': null}}
   : index === 9 || index === 11 ? {best_power: {'300': null, '1200': null}} : {}),
  last: values(index === 24 ? {ef: 1.31} : {}),
 })),
 to_date: {
  this: {date: '2026-06-17', hours: 184.6, fitness: 61.6},
  last: {date: '2025-06-18', hours: 160.2, fitness: 54.7},
 },
 ef_setting: 'outdoor', rule_confirmed: false, rule: RULE,
};
const below = {...season, to_date: {
 this: {...season.to_date.this, fitness: 40},
 last: {...season.to_date.last, fitness: 50},
}};

const partialStarts = Array.from({length: 8}, (_, index) => {
 const start = new Date(Date.parse('2026-06-01T00:00:00Z') + index * 7 * 86_400_000).toISOString().slice(0, 10);
 const last = new Date(Date.parse(`${start}T00:00:00Z`) - 52 * 7 * 86_400_000).toISOString().slice(0, 10);
 return {start, last};
});
const partial = {
 today: '2026-06-17', season: 2026, current: 4, rides_from: '2025-06-23', load_from: '2025-05-20',
 weeks: partialStarts.map(({start, last}, index) => ({
  start, last_start: last,
  this: index > 4 ? null : {
   hours: index === 4 ? 4.5 : 4,
   fitness: index === 2 ? null : index === 4 ? 70 : 50,
   best_power: {'300': index === 0 ? 310 : index === 1 ? null : 280, '1200': null},
   ef: null,
  },
  last: {hours: 3, fitness: 40, best_power: {'300': 280, '1200': null}, ef: null},
 })),
 to_date: {
  this: {date: '2026-06-17', hours: null, fitness: 61.6},
  last: {date: '2025-06-18', hours: null, fitness: null},
 },
 ef_setting: 'indoor', rule_confirmed: true, rule: RULE,
};

const noRides = {
 today: '2026-06-17', season: 2026, current: 0, rides_from: null, load_from: null,
 weeks: [
  {start: '2025-12-29', last_start: '2024-12-30', this: null, last: null},
  {start: '2026-01-05', last_start: '2025-01-06', this: null, last: null},
 ],
 to_date: {
  this: {date: '2026-06-17', hours: null, fitness: null},
  last: {date: '2025-06-18', hours: null, fitness: null},
 },
 ef_setting: 'outdoor', rule_confirmed: false, rule: RULE,
};
const settling = {
 ...noRides, current: 0, rides_from: '2026-06-01', load_from: '2026-05-20',
 weeks: noRides.weeks.map(week => ({...week, this: values(), last: values()})),
 to_date: {
  this: {date: '2026-06-17', hours: 12, fitness: null},
  last: {date: '2025-06-18', hours: 10, fitness: null},
 },
};

async function install(page: Page, role: 'coach' | 'athlete', onSeason: (route: Route) => Promise<void>) {
 const seasonPaths: string[] = [];
 await page.route('http://localhost:8000/**', async route => {
  const url = new URL(route.request().url());
  const pathname = url.pathname;
  const json = (body: unknown) => route.fulfill({contentType: 'application/json', body: JSON.stringify(body)});
  if (pathname.endsWith('/season-comparison/')) {
   seasonPaths.push(pathname + url.search);
   return onSeason(route);
  }
  if (pathname.endsWith('/analysis/')) return json(analysis);
  if (pathname === '/api/auth/session/') return json({user: signedInUser, csrf_token: 'test'});
  if (pathname === '/api/dashboard/') return json(shell(role));
  if (pathname.includes('/goal/')) return json({goal: null, today: '2026-06-17', suggestion: null, goals: []});
  if (pathname.includes('/power-profile/')) return json(emptyPowerProfile);
  if (pathname === '/api/activities/' || pathname === '/api/workouts/') return json([]);
  return json({});
 });
 return seasonPaths;
}

test.beforeAll(async () => { await startVite(); });
test.afterAll(() => { devServer?.kill('SIGTERM'); });

test('a rider compares this season with last season by week, on a phone @smoke', async ({page}) => {
 await page.setViewportSize({width: 360, height: 800});
 let release = () => {};
 const gate = new Promise<void>(resolve => { release = resolve; });
 let held = true;
 const paths = await install(page, 'athlete', async route => {
  const type = new URL(route.request().url()).searchParams.get('ride_type');
  if (held && !type) await gate;
  await route.fulfill({json: type === 'outdoor' ? below : season});
 });
 await page.goto(baseURL + '/performance/analysis');
 await expect(page.getByRole('status').filter({hasText: 'Loading this season and last…'})).toBeVisible();
 held = false;
 release();

 const panel = page.getByRole('region', {name: 'Fitness is 62, 7 above this point last season'});
 await expect(panel.getByText('This season and last', {exact: true})).toBeVisible();
 await expect(panel.getByText('You’ve ridden 185 h so far this season, against 160 h by the same point last season.')).toBeVisible();
 await expect(panel.locator('.season-compare-note')).toHaveCount(0);
 await expect(panel.getByRole('list', {name: 'Chart key'}).getByRole('listitem')).toHaveText(['This season (2026)', 'Last season (2025)']);
 const key = panel.getByRole('list', {name: 'Chart key'});
 await expect(key.locator('line[stroke-dasharray="4 3"]')).toHaveCount(1);
 await expect(key.locator('line:not([stroke-dasharray])')).toHaveCount(1);

 const chart = panel.getByRole('img', {name: 'This season and last season by week; the table under the chart lists every value'});
 await expect(chart.locator('path[stroke="#8ecbff"]')).toHaveCount(4);
 await expect(chart.locator('path[stroke="#a3aebf"][stroke-dasharray="4 3"]')).toHaveCount(4);
 await expect(chart.locator('circle')).toHaveCount(1);
 await expect(chart.locator('circle')).toHaveAttribute('fill', '#8ecbff');
 await expect(chart.locator('text').filter({hasText: 'Too few rides in either season'})).toHaveCount(1);
 const axis = await chart.locator('text.season-compare-axis').allTextContents();
 for (const month of ['Jan', 'Apr', 'Jul', 'Oct']) expect(axis).toContain(month);

 const detail = panel.getByRole('table', {name: 'This week so far, beside the week of Jun 16, 2025'});
 await expect(detail.getByRole('row', {name: 'Fitness'})).toHaveText('Fitness6248');
 await expect(detail.getByRole('row', {name: 'Riding hours a week'})).toHaveText('Riding hours a week8.5 h6.5 h');
 await expect(detail.getByRole('row', {name: 'Best 5 min'})).toHaveText('Best 5 min (W)320 W300 W');
 await expect(detail.getByRole('row', {name: 'Best 20 min'})).toHaveText('Best 20 min (W)——');
 await expect(detail.getByRole('row', {name: 'Efficiency Factor'})).toHaveText('Efficiency Factor1.421.31');
 await expect(panel.getByRole('slider', {name: 'Week to compare'})).toHaveAttribute('aria-valuetext', 'This week');

 await panel.getByText('Show every week').click();
 const table = panel.getByRole('table', {name: 'This season and last season by week'});
 await expect(table.locator('tbody tr')).toHaveCount(53);
 const scroller = panel.locator('.season-compare-scroll');
 expect(await scroller.evaluate(element => element.scrollWidth)).toBeGreaterThan(await scroller.evaluate(element => element.clientWidth));
 await expect(table.locator('tbody tr').filter({hasText: 'This week'}).locator('td')).toHaveText([
  '62', '48', '8.5 h', '6.5 h', '320 W', '300 W', '—', '—', '1.42', '1.31',
 ]);
 await expect(table.locator('tbody tr').filter({has: page.getByRole('rowheader', {name: 'Dec 29', exact: true})}).locator('td')).toHaveText([
  '48', '48', '6.5 h', '6.5 h', '300 W', '300 W', '—', '—', '1.40', '1.40',
 ]);
 expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

 const slider = panel.getByRole('slider', {name: 'Week to compare'});
 await slider.fill('0');
 await expect(slider).toHaveAttribute('aria-valuetext', 'Week of Dec 29');
 await expect(panel.getByRole('table', {name: 'Week of Dec 29, beside the week of Dec 30, 2024'})).toBeVisible();
 const box = await chart.boundingBox();
 await chart.click({position: {x: box!.width - 2, y: box!.height / 2}});
 await expect(slider).toHaveAttribute('aria-valuetext', 'Week of Dec 28');
 await expect(panel.getByRole('table', {name: 'Week of Dec 28, beside the week of Dec 29, 2025'}).getByRole('row', {name: 'Fitness'})).toHaveText('Fitness—48');

 await panel.getByText('How this is worked out').click();
 await expect(panel.getByText('Working estimate: the app’s own values, not a published standard.')).toBeVisible();
 await expect(panel.getByText(/A season is a calendar year/)).toBeVisible();
 await expect(panel.getByText(/Season totals start on 1 January/)).toBeVisible();
 await expect(panel.getByText(/both count only up to today’s weekday/)).toBeVisible();
 await expect(panel.getByText(/highest measured in the 28 days up to the end of the week, and needs 3 rides/)).toBeVisible();
 await expect(panel.getByText(/averages steady outdoor rides over 28 days, and needs 2/)).toBeVisible();
 expect(paths).toEqual(['/api/performance/season-comparison/']);

 await page.getByLabel('Ride type').selectOption('outdoor');
 await expect(page.getByRole('region', {name: 'Fitness is 40, 10 below this point last season'})).toBeVisible();
 await expect.poll(() => paths).toContain('/api/performance/season-comparison/?ride_type=outdoor');
});

test('a coach reloads the season comparison after a bad response @smoke', async ({page}) => {
 let bad = true;
 const paths = await install(page, 'coach', route => bad
  ? route.fulfill({json: {}})
  : route.fulfill({json: season}));
 await page.goto(baseURL + '/coaching/11/analysis');
 const failed = page.getByRole('region', {name: 'Couldn’t load this chart'}).filter({hasText: 'season comparison'});
 await expect(failed.getByRole('status')).toHaveText('The season comparison isn’t available right now.');
 await expect(failed.getByRole('button', {name: 'Reload season comparison'})).toBeVisible();
 bad = false;
 await failed.getByRole('button', {name: 'Reload season comparison'}).click();
 const panel = page.getByRole('region', {name: 'Fitness is 62, 7 above this point last season'});
 await expect(panel.getByRole('slider', {name: 'Week to compare'})).toBeVisible();
 await expect(panel.getByRole('link')).toHaveCount(0);
 await expect(panel).not.toContainText('Ann Rider');
 expect(paths).toEqual([
  '/api/coach/athletes/11/season-comparison/',
  '/api/coach/athletes/11/season-comparison/',
 ]);
});

test('a short history leaves gaps, and a tap picks the week', async ({page}) => {
 await install(page, 'athlete', route => route.fulfill({json: partial}));
 await page.goto(baseURL + '/performance/analysis');
 const panel = page.getByRole('region', {name: 'Fitness is 62; your training doesn’t go back far enough to compare it with this point last season'});
 await expect(panel.getByText(/ridden/)).toHaveCount(0);
 await expect(panel.locator('.season-compare-note')).toHaveText([
  'Your rides here start on Jun 23, 2025, so riding hours, power and Efficiency Factor are blank before then.',
  'Fitness reads low until about Jul 1, 2025, six weeks after your first recorded training.',
 ]);
 const chart = panel.getByRole('img', {name: /This season and last season by week/});
 await expect(chart.locator('text').filter({hasText: 'Too few rides in either season'})).toHaveCount(2);
 await expect(chart.locator('circle')).toHaveCount(1);
 await expect(chart.locator('path[stroke="#8ecbff"]')).toHaveCount(3);
 await expect(chart.locator('path[stroke-dasharray="4 3"]')).toHaveCount(3);
 const detail = panel.getByRole('table', {name: /This week so far/});
 await expect(detail.getByRole('row', {name: 'Fitness'})).toHaveText('Fitness7040');
 await expect(detail.getByRole('row', {name: 'Efficiency Factor'})).toHaveText('Efficiency Factor——');
 const box = await chart.boundingBox();
 await chart.click({position: {x: box!.width - 2, y: box!.height / 2}});
 await expect(panel.getByRole('slider', {name: 'Week to compare'})).toHaveAttribute('aria-valuetext', 'Week of Jul 20');
 const picked = panel.getByRole('table', {name: 'Week of Jul 20, beside the week of Jul 21, 2025'});
 await expect(picked.getByRole('row', {name: 'Riding hours a week'})).toHaveText('Riding hours a week—3 h');
 await expect(picked.getByRole('row', {name: 'Best 5 min'})).toHaveText('Best 5 min (W)—280 W');
 await panel.getByText('How this is worked out').click();
 await expect(panel.getByText('Working estimate')).toHaveCount(0);
 await expect(panel.getByText(/averages steady indoor rides over 28 days, and needs 2/)).toBeVisible();
});

test('no rides yet hides the chart, and six weeks of training are named before a comparison', async ({page}) => {
 const paths = await install(page, 'athlete', route => {
  const type = new URL(route.request().url()).searchParams.get('ride_type');
  return route.fulfill({json: type === 'indoor' ? settling : noRides});
 });
 await page.goto(baseURL + '/performance/analysis');
 const empty = page.getByRole('region', {name: 'No rides to compare yet'});
 await expect(empty.getByRole('slider')).toHaveCount(0);
 await expect(empty.getByRole('img')).toHaveCount(0);
 await expect(empty.getByRole('list', {name: 'Chart key'})).toHaveCount(0);
 await expect(empty.getByText(/ridden/)).toHaveCount(0);
 await empty.getByText('How this is worked out').click();
 await expect(empty.getByText(/Season totals start on 1 January/)).toBeVisible();

 await page.getByLabel('Ride type').selectOption('indoor');
 const waiting = page.getByRole('region', {name: 'Fitness needs six weeks of training before seasons can be compared'});
 await expect(waiting).toBeVisible();
 await expect(waiting.getByRole('img', {name: /This season and last season by week/})).toBeVisible();
 await expect(waiting.getByText('You’ve ridden 12 h so far this season, against 10 h by the same point last season.')).toBeVisible();
 await expect.poll(() => paths).toContain('/api/performance/season-comparison/?ride_type=indoor');
});

test('an impossible date or a non-numeric week is not drawn, and equal fitness is named', async ({page}) => {
 let mode: 'date' | 'number' | 'same' = 'date';
 await install(page, 'athlete', route => {
  if (mode === 'number') {
   const weeks = season.weeks.map((week, index) => index === 0 && week.this
    ? {...week, this: {...week.this, hours: '3' as unknown as number}} : week);
   return route.fulfill({json: {...season, weeks}});
  }
  if (mode === 'same') return route.fulfill({json: {...season, to_date: {
   this: {...season.to_date.this, fitness: 55},
   last: {...season.to_date.last, fitness: 54.6},
  }}});
  return route.fulfill({json: {...season, today: '2026-02-30'}});
 });
 await page.goto(baseURL + '/performance/analysis');
 const failed = page.getByRole('region', {name: 'Couldn’t load this chart'}).filter({hasText: 'season comparison'});
 await expect(failed.getByRole('status')).toHaveText('The season comparison isn’t available right now.');
 await expect(failed.getByRole('img')).toHaveCount(0);
 await expect(failed.getByRole('slider')).toHaveCount(0);

 mode = 'number';
 await failed.getByRole('button', {name: 'Reload season comparison'}).click();
 await expect(failed.getByRole('status')).toHaveText('The season comparison isn’t available right now.');
 await expect(page.getByRole('img', {name: /This season and last season by week/})).toHaveCount(0);

 mode = 'same';
 await failed.getByRole('button', {name: 'Reload season comparison'}).click();
 const panel = page.getByRole('region', {name: 'Fitness is 55, the same as at this point last season'});
 await expect(panel.getByText('You’ve ridden 185 h so far this season, against 160 h by the same point last season.')).toBeVisible();
 await expect(panel.getByRole('slider', {name: 'Week to compare'})).toBeVisible();
});

test('a first ride on 7 January still compares hours, and 8 January explains the gap', async ({page}) => {
 await install(page, 'athlete', route => {
  const type = new URL(route.request().url()).searchParams.get('ride_type');
  if (type === 'outdoor') return route.fulfill({json: {...season, rides_from: '2025-01-08', to_date: {
   this: {...season.to_date.this, hours: null},
   last: {...season.to_date.last, hours: null},
  }}});
  return route.fulfill({json: {...season, rides_from: '2025-01-07'}});
 });
 await page.goto(baseURL + '/performance/analysis');
 const compared = page.getByRole('region', {name: 'Fitness is 62, 7 above this point last season'});
 await expect(compared.locator('.season-compare-note')).toHaveCount(0);
 await expect(compared.getByText('You’ve ridden 185 h so far this season, against 160 h by the same point last season.')).toBeVisible();

 await page.getByLabel('Ride type').selectOption('outdoor');
 const explained = page.getByRole('region', {name: 'Fitness is 62, 7 above this point last season'});
 await expect(explained.getByText(/ridden/)).toHaveCount(0);
 await expect(explained.locator('.season-compare-note')).toHaveText([
  'Your rides here start on Jan 8, 2025, so riding hours, power and Efficiency Factor are blank before then.',
 ]);
});
