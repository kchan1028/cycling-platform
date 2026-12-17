// @covers frontend/src/pages/TrainingAnalysis.tsx
// @covers frontend/src/pages/trainingAnalysis.css
// @covers frontend/src/components/AnalysisLineChart.tsx
// @covers frontend/src/components/ThresholdTrend.tsx
// @covers frontend/src/utils/thresholdTrend.ts
// @covers frontend/src/components/analysisLineChart.css
// @covers frontend/src/components/RideTypeSelect.tsx
// @covers frontend/src/components/rideTypeSelect.css
// @covers frontend/src/pages/CoachAthleteCalendar.tsx
// @covers frontend/src/routes/AppRoutes.tsx
// @covers frontend/src/components/AerobicProgress.tsx
// @covers frontend/src/components/aerobicProgress.css
// @covers frontend/src/utils/aerobicProgress.ts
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

function shell(role: 'coach' | 'athlete', name: string) {
 return {
  athlete: {
   id: role === 'coach' ? 3 : 7, name, ftp: 250, weekly_hours: 8, primary_goal: 'Criterium',
   role, timezone: TIMEZONE,
  },
  state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
  recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
  upcoming: [],
  announcements: [],
 };
}

type AnalysisHandler = (route: Route) => Promise<void>;

async function install(page: Page, role: 'coach' | 'athlete', name: string, onAnalysis: AnalysisHandler) {
 const analysisPaths: string[] = [];
 const coached = {id: 11, name: 'Ann Rider', primary_goal: 'Criterium', ftp: 250, weekly_hours: 8};
 await page.route('http://localhost:8000/**', async route => {
  const url = new URL(route.request().url());
  const pathname = url.pathname;
  const json = (body: unknown, status = 200) => route.fulfill({
   status, contentType: 'application/json', body: JSON.stringify(body),
  });
  if (pathname.endsWith('/analysis/')) {
   analysisPaths.push(pathname);
   await onAnalysis(route);
   return;
  }
  if (pathname === '/api/auth/session/') return json({user: signedInUser, csrf_token: 'test'});
  if (pathname === '/api/dashboard/') return json(shell(role, name));
  if (pathname === '/api/coach/athletes/11/workouts/') return json({athlete: coached, workouts: [], events: []});
  if (pathname === '/api/coach/athletes/11/rides/') return json([]);
  if (pathname === '/api/coach/templates/') return json([]);
  if (pathname === '/api/goal/' || pathname === '/api/coach/athletes/11/goal/') return json({goal: null, today: '2026-12-11'});
  if (pathname === '/api/goal/suggestion/' || pathname === '/api/coach/athletes/11/goal/suggestion/') return json({suggestion: null, reason: 'few_rides'});
  if (pathname === '/api/goal/history/' || pathname === '/api/coach/athletes/11/goal/history/') return json({goals: [], reason: null});
  if (pathname === '/api/strava/status/') return json({connected: false});
  if (pathname === '/api/activities/' || pathname === '/api/workouts/') return json([]);
  if (pathname.includes('/power-profile/')) return json(emptyPowerProfile);
  return json({});
 });
 return analysisPaths;
}

test.beforeAll(async () => {
 await startVite();
});

test.afterAll(() => {
 devServer?.kill('SIGTERM');
});

test('a coach opens an athlete’s analysis from the calendar, with watts left unlinked @smoke', async ({page}) => {
 const analysis = {
  athlete_name: 'Ann Rider', today: '2026-12-11',
  power_model: {
   date: '2026-12-11', cp_watts: 255.4, w_prime_joules: 20000, status: 'estimated',
   efforts: [{seconds: 180, watts: 400.2, ride_id: 4}],
  },
  power_history: [],
  load: {
   race_date: '2026-12-20', projected_form: 8, power_rides: 3, estimated_rides: 0,
   days: [
    {date: '2026-12-11', fitness: 40, fatigue: 32, form: 8, projected: false},
    {date: '2026-12-12', fitness: 39, fatigue: 28, form: 11, projected: true},
   ],
  },
 };
 const paths = await install(page, 'coach', 'Coach Kim', route => route.fulfill({json: analysis}));
 await page.goto(baseURL + '/coaching/11');
 await expect(page.getByRole('heading', {name: "Ann Rider's Calendar"})).toBeVisible();
 await page.getByRole('link', {name: 'Training Analysis', exact: true}).click();

 await expect(page).toHaveURL(/\/coaching\/11\/analysis$/);
 await expect(page.getByRole('heading', {name: 'Training Analysis'})).toBeVisible();
 await expect(page.getByRole('main').getByText('Ann Rider', {exact: true})).toBeVisible();
 expect(paths).toEqual(['/api/coach/athletes/11/analysis/']);
 const load = page.getByRole('region', {name: 'Fitness, fatigue and form'});
 await expect(load.getByText('Goal race Dec 20 · Projected form 8')).toBeVisible();
 await expect(load.getByText('The shaded area uses published workouts. Unscheduled days count as rest. Race-day form is shown before the race.')).toBeVisible();
 await expect(load.getByText(/ride uses|rides use/)).toHaveCount(0);
 const model = page.getByRole('region', {name: 'Critical power and W′'});
 await expect(model.getByText('255 W', {exact: true})).toBeVisible();
 await expect(model.getByText('20.0 kJ', {exact: true})).toBeVisible();
 await expect(model.getByText('400 W', {exact: true})).toBeVisible();
 await expect(model.getByRole('link')).toHaveCount(0);
 await page.getByRole('link', {name: 'Athlete calendar'}).click();
 await expect(page.getByRole('heading', {name: "Ann Rider's Calendar"})).toBeVisible();
});

test('an athlete cannot open a coach analysis URL @smoke', async ({page}) => {
 const paths = await install(page, 'athlete', 'Rider Lee', route => route.fulfill({json: {}}));
 await page.goto(baseURL + '/coaching/11/analysis');
 await expect(page.locator('.athlete')).toContainText('Rider Lee');
 await expect(page.getByRole('heading', {name: 'Training Analysis'})).toHaveCount(0);
 expect(paths).toEqual([]);
});

test('a failed analysis can be loaded again, including an empty season @smoke', async ({page}) => {
 let release = () => {};
 const gate = new Promise<void>(resolve => { release = resolve; });
 let mode: 'hold' | 'fail' | 'empty' = 'hold';
 const empty = {
  athlete_name: 'Hidden Name', today: '2026-12-11',
  power_model: {date: '2026-12-11', cp_watts: null, w_prime_joules: null, status: 'insufficient_efforts', efforts: []},
  power_history: [],
  load: {race_date: null, projected_form: null, power_rides: 0, estimated_rides: 0, days: []},
 };
 const paths = await install(page, 'athlete', 'Rider Lee', async route => {
  if (mode === 'hold') await gate;
  if (mode === 'fail') {
   await route.fulfill({status: 403, json: {detail: 'Training data consent is required to view this analysis.'}});
   return;
  }
  await route.fulfill({json: empty});
 });

 const navigation = page.goto(baseURL + '/performance/analysis');
 await expect(page.getByRole('main').getByRole('status')).toHaveText('Loading training analysis…');
 mode = 'fail';
 release();
 await navigation;
 await expect(page.getByRole('alert')).toHaveText('Training data consent is required to view this analysis.');

 mode = 'empty';
 await page.getByRole('button', {name: 'Try again'}).click();
 await expect(page.getByRole('region', {name: 'Fitness, fatigue and form'})).toContainText('Import rides with training load to see your season here: connect Strava or upload FIT files');
 const model = page.getByRole('region', {name: 'Critical power and W′'});
 await expect(model).toContainText('Analyze rides with power from the last 90 days (a power meter or smart trainer, imported from Strava or FIT files). The fit needs at least three effort lengths between 3 and 20 minutes.');
 await expect(model.getByRole('heading', {level: 2})).toHaveText('Not enough hard efforts yet to fit critical power');
 await expect(model.getByRole('link')).toHaveCount(0);
 await expect(page.getByRole('slider')).toHaveCount(0);
 await expect(page.getByRole('main')).not.toContainText('Hidden Name');
 expect(paths).toEqual(['/api/performance/analysis/', '/api/performance/analysis/']);
});

test('shows a poor fit, estimated load, and a race that has no projection yet', async ({page}) => {
 const analysis = {
  athlete_name: 'Hidden Name', today: '2026-12-11',
  power_model: {
   date: '2026-12-11', cp_watts: null, w_prime_joules: null, status: 'poor_fit',
   efforts: [{seconds: 300, watts: 310, ride_id: 9}],
  },
  power_history: [],
  threshold_trend: {
   months: [
    {date: '2026-10-31', cp_watts: 248, w_prime_joules: 15000, status: 'estimated', efforts: 4, ftp: 250, wkg: 3.57},
    {date: '2026-11-30', cp_watts: null, w_prime_joules: 15200, status: 'insufficient_efforts', efforts: 0, ftp: null, wkg: null},
    {date: '2026-12-11', cp_watts: null, w_prime_joules: null, status: 'poor_fit', efforts: 1, ftp: null, wkg: null},
   ],
   ftp_changes: [], wkg_change: null, a_race: null, goal: null,
  },
  load: {
   race_date: '2026-12-20', projected_form: null, power_rides: 1, estimated_rides: 2,
   days: [{date: '2026-12-11', fitness: 12.5, fatigue: 18, form: -5.5, projected: false}],
  },
 };
 await install(page, 'athlete', 'Rider Lee', route => route.fulfill({json: analysis}));
 await page.goto(baseURL + '/performance/analysis');

 const load = page.getByRole('region', {name: 'Fitness, fatigue and form'});
 await expect(load.getByText('December 11, 2026')).toBeVisible();
 await expect(load.getByText('(projected)')).toHaveCount(0);
 await expect(load.getByText('Goal race Dec 20')).toBeVisible();
 await expect(load.getByText(/Projected form/)).toHaveCount(0);
 await expect(load.getByText('12.5', {exact: true})).toBeVisible();
 await expect(load.getByText('-5.5', {exact: true})).toBeVisible();
 await expect(load.getByText('2 rides use load estimated from heart rate, perceived effort, or duration.')).toBeVisible();
 await expect(load.getByText('Fitness tracks training load over a longer period (42 days). Fatigue reacts faster (7 days). Form is fitness minus fatigue.')).toBeVisible();
 await expect(load.getByText(/strength session/)).toHaveCount(0);
 await expect(load.getByText('Schedule workouts before your goal race to see a projection.')).toBeVisible();
 await expect(load.getByText(/published workouts/)).toHaveCount(0);
 await expect(load.getByRole('slider')).toHaveCount(0);
 await expect(load.locator('canvas')).toHaveAttribute('aria-hidden', 'true');
 await expect(load.locator('canvas')).not.toHaveClass(/analysis-line-chart-interactive/);
 await expect(load.getByRole('status', {name: 'Selected day load sources'})).toContainText('Load sources unavailable');

 const model = page.getByRole('region', {name: 'Critical power and W′'});
 await expect(model).toContainText('Recent efforts do not form a reliable power curve. Analyzed rides with hard efforts of different lengths can improve the fit.');
 await expect(model.getByRole('heading', {level: 2})).toHaveText('Recent efforts don’t give a reliable critical power fit');
 await expect(model).toContainText('Estimates use the best recorded averages from the last 90 days. Easy rides alone can underestimate your capacity.');
 await expect(model.getByRole('link', {name: '310 W'})).toHaveAttribute('href', '/activities/9');

 const trend = page.getByRole('region', {name: 'Threshold and capacity over the season'});
 await expect(trend.getByRole('heading', {level: 2})).toHaveText('Critical power 248 W in October, the only month with a reliable fit');
 await expect(trend.getByTestId('threshold-trend-chart').getByText('CP 248')).toContainText('in Oct');
 await expect(trend).toContainText('No reliable critical power fit (hatched): November (no hard efforts); December (efforts don’t fit a reliable curve).');
 await trend.getByText('Values by month').click();
 const table = trend.getByRole('table');
 await expect(table.getByRole('rowheader')).toHaveText(['Today', 'Nov', 'Oct']);
 await expect(table.getByRole('cell')).toHaveText([
  'No fit: efforts don’t fit a reliable curve', '—', '—', '—',
  'No fit: no hard efforts', '15.2 kJ', '—', '—',
  '248 W', '15.0 kJ', '250 W', '3.57',
 ]);
 await expect(page.getByRole('main')).not.toContainText('Hidden Name');
 await expect(page.getByRole('main').getByRole('link', {name: 'Performance Trends'})).toHaveAttribute('href', '/performance/trends');
});

function seasonTrend() {
 const ends = ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31', '2026-06-30', '2026-07-31',
  '2026-08-31', '2026-09-30', '2026-10-31', '2026-11-30', '2026-12-11'];
 return {
  months: ends.map((date, index) => {
   const gap = index === 3 || index === 4;
   return {date, status: gap ? (index === 3 ? 'insufficient_efforts' : 'poor_fit') : 'estimated', efforts: gap ? (index === 3 ? 0 : 4) : 4,
    cp_watts: gap ? null : 262 + index, w_prime_joules: gap ? null : 19500 + index * 30,
    ftp: index < 6 ? 250 : 265, wkg: index < 6 ? 3.57 : 3.9};
  }),
  ftp_changes: [{date: '2026-07-04', from: 250, to: 265}],
  wkg_change: {since: '2026-01-31', from: 3.57, to: 3.9, watts_part: 0.21, weight_part: 0.12, driver: 'both'},
  a_race: {date: '2027-02-14', title: 'Valley Classic'},
  goal: {metric: 'wkg', target: 4.1, target_date: '2027-03-31'},
 };
}

function trendAnalysis(name: string) {
 return {
  athlete_name: name, today: '2026-12-11',
  power_model: {date: '2026-12-11', cp_watts: 273, w_prime_joules: 19830, status: 'estimated', efforts: []},
  power_history: [],
  load: {race_date: null, projected_form: null, power_rides: 0, estimated_rides: 0, days: []},
  threshold_trend: seasonTrend(),
 };
}

test('charts critical power, FTP, W/kg and W′ over the season, readable on a phone @smoke', async ({page}) => {
 await page.setViewportSize({width: 360, height: 820});
 await install(page, 'athlete', 'Rider Lee', route => route.fulfill({json: trendAnalysis('Rider Lee')}));
 await page.goto(baseURL + '/performance/analysis');

 const trend = page.getByRole('region', {name: 'Threshold and capacity over the season'});
 await expect(trend.getByRole('heading', {level: 2})).toHaveText('Critical power up 11 W since January; W′ flat');
 await expect(trend.getByRole('list', {name: 'Lines'}).getByRole('listitem')).toHaveText(['Critical power', 'FTP as set', 'W/kg', 'W′']);
 await expect(trend).toContainText('W/kg up 0.33 since January (3.57 to 3.90), from more watts and lower weight.');
 await expect(trend).toContainText('FTP changes (diamonds): 4 Jul, 250 to 265 W.');
 await expect(trend).toContainText('No reliable critical power fit (hatched): April (no hard efforts); May (efforts don’t fit a reliable curve).');
 await expect(trend).toContainText('Next A race, Valley Classic: 14 Feb.');
 await expect(trend).toContainText('Goal (ringed): W/kg 4.10 by 31 Mar.');

 const chart = trend.getByTestId('threshold-trend-chart');
 await expect(chart).toHaveAttribute('aria-hidden', 'true');
 for (const series of ['cp', 'ftp', 'wkg', 'wPrime']) await expect(chart.locator(`[data-series="${series}"] polyline`).first()).toBeAttached();
 // CP and W′ break at the two months without a fit: one labelled band in each of their panels.
 await expect(chart.locator('[data-series="cp"] polyline')).toHaveCount(2);
 await expect(chart.locator('[data-gap="2026-04-30 2026-05-31"]')).toHaveCount(2);
 await expect(chart.locator('[data-gap="2026-04-30 2026-05-31"]').first()).toContainText(/no ?fit/);
 await expect(chart.locator('[data-ftp-change="2026-07-04"]')).toHaveCount(1);
 await expect(chart.locator('[data-goal]')).toHaveCount(1);
 await expect(chart.getByText('A race, goal', {exact: true})).toBeAttached();
 await expect(chart.getByText('CP 273', {exact: true})).toBeAttached();
 await expect(chart.getByText('FTP 265', {exact: true})).toBeAttached();
 const box = await chart.boundingBox();
 expect(box!.width).toBeLessThanOrEqual(330);
 expect(box!.width).toBeGreaterThanOrEqual(270);
 expect(await page.getByRole('main').evaluate(element => element.scrollWidth - element.clientWidth)).toBe(0);

 await trend.getByText('Values by month').click();
 const table = trend.getByRole('table');
 await expect(table.getByRole('row').nth(1)).toHaveText(['Today', '273 W', '19.8 kJ', '265 W', '3.90'].join(''));
 await expect(table.getByRole('cell', {name: 'No fit: efforts don’t fit a reliable curve'})).toBeVisible();
});

test('a coach sees the same season chart on the athlete’s analysis', async ({page}) => {
 const paths = await install(page, 'coach', 'Coach Kim', route => route.fulfill({json: trendAnalysis('Ann Rider')}));
 await page.goto(baseURL + '/coaching/11/analysis');
 const trend = page.getByRole('region', {name: 'Threshold and capacity over the season'});
 await expect(trend.getByRole('heading', {level: 2})).toHaveText('Critical power up 11 W since January; W′ flat');
 await expect(trend).toContainText('Goal (ringed): W/kg 4.10 by 31 Mar.');
 expect(paths).toEqual(['/api/coach/athletes/11/analysis/']);
});

test('a season that includes strength names how many sessions counted @smoke', async ({page}) => {
 let sessions = 1;
 const analysis = {
  athlete_name: 'Hidden Name', today: '2026-12-11',
  power_model: {date: '2026-12-11', cp_watts: null, w_prime_joules: null, status: 'insufficient_efforts', efforts: []},
  power_history: [],
  load: {
   race_date: null, projected_form: null, power_rides: 1, estimated_rides: 0,
   get strength_sessions() { return sessions; },
   days: [{date: '2026-12-11', fitness: 3.5, fatigue: 21.1, form: -17.5, projected: false}],
  },
 };
 await install(page, 'athlete', 'Rider Lee', route => route.fulfill({json: analysis}));
 await page.goto(baseURL + '/performance/analysis');

 const load = page.getByRole('region', {name: 'Fitness, fatigue and form'});
 const note = (count: number) => `Includes ${count} strength ${count === 1 ? 'session' : 'sessions'} this season, counted as time at a moderate effort (about 42 an hour).`;
 await expect(load.getByText('3.5', {exact: true})).toBeVisible();
 await expect(load.getByText('21.1', {exact: true})).toBeVisible();
 await expect(load.getByText('-17.5', {exact: true})).toBeVisible();
 await expect(load.getByText(note(1))).toBeVisible();

 sessions = 2;
 await page.reload();
 await expect(load.getByText(note(2))).toBeVisible();
 await expect(load.getByText(note(1))).toHaveCount(0);

 sessions = 0;
 await page.reload();
 await expect(load.getByText('3.5', {exact: true})).toBeVisible();
 await expect(load.getByText(/strength session/)).toHaveCount(0);
});

const SEASON_DAYS = [
 {date: '2026-12-09', fitness: 30, fatigue: 20, form: 10, projected: false, load_sources: {measured_power: 70, rpe: 12.5}},
 {date: '2026-12-10', fitness: 31, fatigue: 22, form: 9, projected: false, load_sources: {}},
 {date: '2026-12-11', fitness: 32, fatigue: 40, form: -8, projected: false, load_sources: {
  heart_rate: 55, estimated_power: 20.5, unknown_power: 10, duration: 5, strength: 42,
 }},
 {date: '2026-12-12', fitness: 33, fatigue: 28, form: 5, projected: false},
 {date: '2026-12-13', fitness: 34, fatigue: 24, form: 10, projected: true, load_sources: {planned: 80}},
];

function seasonAnalysis(rideType: string | null) {
 if (rideType === 'indoor') {
  return {
   athlete_name: 'Ann Rider', today: '2026-12-11',
   power_model: {
    date: '2026-12-11', cp_watts: 260, w_prime_joules: 18000, status: 'estimated',
    efforts: [{seconds: 180, watts: 400, ride_id: 4}],
   },
   power_history: [],
   load: {
    race_date: null, projected_form: null, power_rides: 1, estimated_rides: 0, strength_sessions: 0,
    days: [{date: '2026-12-11', fitness: 18, fatigue: 12, form: 6, projected: false, load_sources: {measured_power: 80}}],
   },
  };
 }
 if (rideType === 'outdoor') {
  return {
   athlete_name: 'Ann Rider', today: '2026-12-11',
   power_model: {
    date: '2026-12-11', cp_watts: 220, w_prime_joules: 16000, status: 'estimated',
    efforts: [{seconds: 300, watts: 280, ride_id: 8}],
   },
   power_history: [],
   load: {
    race_date: null, projected_form: null, power_rides: 0, estimated_rides: 1, strength_sessions: 0,
    days: [{date: '2026-12-11', fitness: 9, fatigue: 14, form: -5, projected: false, load_sources: {rpe: 49}}],
   },
  };
 }
 return {
  athlete_name: 'Hidden Name', today: '2026-12-11',
  power_model: {date: '2026-12-11', cp_watts: null, w_prime_joules: null, status: 'insufficient_efforts', efforts: []},
  power_history: [],
  load: {
   race_date: null, projected_form: null, power_rides: 2, estimated_rides: 1, strength_sessions: 1,
   days: SEASON_DAYS,
  },
 };
}

test('filters season load by ride type and names that day’s sources from the chart @smoke', async ({page}) => {
 const queries: string[] = [];
 let releaseIndoor = () => {};
 let indoorGate = Promise.resolve();
 await install(page, 'athlete', 'Rider Lee', async route => {
  const url = new URL(route.request().url());
  queries.push(`${url.pathname}${url.search}`);
  const rideType = url.searchParams.get('ride_type');
  if (rideType === 'indoor') await indoorGate;
  await route.fulfill({json: seasonAnalysis(rideType)});
 });
 await page.goto(baseURL + '/performance/analysis');

 const load = page.getByRole('region', {name: 'Fitness, fatigue and form'});
 const power = page.getByRole('region', {name: 'Critical power and W′'});
 const sources = load.getByRole('status', {name: 'Selected day load sources'});
 const slider = load.getByRole('slider', {name: 'Explore by date'});
 const canvas = load.locator('canvas');
 const rideType = page.getByLabel('Ride type');
 await expect(rideType.locator('option')).toHaveText(['All cycling', 'Indoor', 'Outdoor']);
 await expect(rideType).toHaveValue('all');
 await expect(page.getByText('Season load shows recorded rides of the selected type.')).toHaveCount(0);
 expect(queries).toEqual(['/api/performance/analysis/']);
 await expect(slider).toHaveAttribute('aria-valuetext', 'December 11, 2026');
 await expect(sources.getByRole('listitem')).toHaveText([
  'Heart rate estimate · 55',
  'Estimated power · 20.5',
  'Power with unknown source · 10',
  'Duration estimate · 5',
  'Strength training · 42',
 ]);
 await expect(load.getByText('1 ride uses load estimated from heart rate, perceived effort, or duration.')).toBeVisible();
 await expect(load.getByText('Includes 1 strength session this season, counted as time at a moderate effort (about 42 an hour).')).toBeVisible();
 await expect(canvas).toHaveClass(/analysis-line-chart-interactive/);
 await expect(canvas).toHaveCSS('cursor', 'crosshair');

 await canvas.scrollIntoViewIfNeeded();
 const box = (await canvas.boundingBox())!;
 const xAt = (index: number) => 38 + (index / 4) * (box.width - 38 - 12);
 await canvas.click({position: {x: xAt(0), y: box.height / 2}});
 await expect(slider).toHaveAttribute('aria-valuetext', 'December 9, 2026');
 await expect(sources.getByRole('listitem')).toHaveText([
  'Measured power · 70',
  'Perceived effort (RPE) estimate · 12.5',
 ]);
 await canvas.click({button: 'right', position: {x: xAt(4), y: box.height / 2}});
 await expect(slider).toHaveAttribute('aria-valuetext', 'December 9, 2026');

 await slider.focus();
 await slider.press('ArrowRight');
 await expect(slider).toHaveAttribute('aria-valuetext', 'December 10, 2026');
 await expect(sources.getByText('No new load')).toBeVisible();
 await expect(sources.getByRole('listitem')).toHaveCount(0);
 await slider.press('ArrowRight');
 await slider.press('ArrowRight');
 await expect(slider).toHaveAttribute('aria-valuetext', 'December 12, 2026');
 await expect(sources.getByText('Load sources unavailable')).toBeVisible();

 await page.mouse.move(box.x + xAt(0), box.y + box.height / 2);
 await page.mouse.down();
 await expect(slider).toHaveAttribute('aria-valuetext', 'December 9, 2026');
 await page.mouse.move(box.x + xAt(4), box.y + box.height / 2);
 await expect(slider).toHaveAttribute('aria-valuetext', 'December 13, 2026');
 await page.mouse.up();
 await expect(load.getByText('December 13, 2026 (projected)')).toBeVisible();
 await expect(sources.getByRole('listitem')).toHaveText(['Planned workouts · 80']);

 let release = () => {};
 indoorGate = new Promise<void>(resolve => { release = resolve; });
 releaseIndoor = release;
 await rideType.selectOption('indoor');
 await expect(page.getByRole('status').filter({hasText: 'Loading training analysis…'})).toBeVisible();
 releaseIndoor();
 await expect(power.getByRole('definition').first()).toHaveText('260 W');
 await expect(page.getByText('Season load shows recorded rides of the selected type. Select All cycling to see strength sessions and planned load.')).toBeVisible();
 await expect(sources.getByRole('listitem')).toHaveText(['Measured power · 80']);
 await expect(load.getByRole('slider')).toHaveCount(0);
 await expect(load.locator('canvas')).not.toHaveClass(/analysis-line-chart-interactive/);
 await expect(load.getByText(/strength session/)).toHaveCount(0);
 await expect(load.getByText(/ride uses|rides use/)).toHaveCount(0);
 expect(queries.at(-1)).toBe('/api/performance/analysis/?ride_type=indoor');

 await rideType.selectOption('outdoor');
 await expect(power.getByRole('definition').first()).toHaveText('220 W');
 await expect(sources.getByRole('listitem')).toHaveText(['Perceived effort (RPE) estimate · 49']);
 expect(queries.at(-1)).toBe('/api/performance/analysis/?ride_type=outdoor');

 await rideType.selectOption('all');
 await expect(slider).toHaveAttribute('aria-valuetext', 'December 11, 2026');
 await expect(page.getByText('Season load shows recorded rides of the selected type.')).toHaveCount(0);
 expect(queries.at(-1)).toBe('/api/performance/analysis/');

 await page.setViewportSize({width: 360, height: 800});
 await expect(slider).toBeVisible();
 const fitted = await Promise.all([canvas, slider, sources, rideType].map(async locator => locator.boundingBox()));
 for (const fittedBox of fitted) {
  expect(fittedBox!.x).toBeGreaterThanOrEqual(0);
  expect(fittedBox!.x + fittedBox!.width).toBeLessThanOrEqual(360);
 }

 await page.setViewportSize({width: 1280, height: 720});
 await page.unrouteAll({behavior: 'ignoreErrors'});
 const coachQueries: string[] = [];
 await install(page, 'coach', 'Coach Kim', async route => {
  const url = new URL(route.request().url());
  coachQueries.push(`${url.pathname}${url.search}`);
  await route.fulfill({json: seasonAnalysis(url.searchParams.get('ride_type'))});
 });
 await page.goto(baseURL + '/coaching/11/analysis');
 await expect(page.getByRole('heading', {name: 'Training Analysis'})).toBeVisible();
 await page.getByLabel('Ride type').selectOption('outdoor');
 await expect(page.getByRole('region', {name: 'Critical power and W′'}).getByText('220 W', {exact: true})).toBeVisible();
 expect(coachQueries.at(-1)).toBe('/api/coach/athletes/11/analysis/?ride_type=outdoor');
});

const aerobicProgress = {
 window_days: 365, rolling_days: 28, decoupling_good_pct: 5, considered: 9, rule_confirmed: false,
 how: 'A ride counts when power and heart rate were both measured and it has at least 45 minutes of riding.',
 trends: {
  outdoor: {status: 'up', rides: 6, since: '2026-09-02', first: 1.21, latest: 1.31, change_pct: 8.3},
  indoor: {status: 'too_few', rides: 1, needed: 6, needed_days: 56},
 },
 rides: [
  {id: 21, name: 'Valley loop', date: '2026-09-02', indoor: false, ef: 1.2, rolling_ef: 1.2, decoupling: 6.1, decoupling_status: 'measured'},
  {id: 22, name: 'River road', date: '2026-09-20', indoor: false, ef: 1.22, rolling_ef: 1.21, decoupling: null, decoupling_status: 'short'},
  {id: 23, name: 'Trainer endurance', date: '2026-10-05', indoor: true, ef: 1.05, rolling_ef: 1.05, decoupling: 7.5, decoupling_status: 'measured'},
  {id: 24, name: 'Coast ride', date: '2026-10-15', indoor: false, ef: 1.26, rolling_ef: 1.26, decoupling: null, decoupling_status: 'pending'},
  {id: 25, name: 'Hill reps base', date: '2026-11-01', indoor: false, ef: 1.28, rolling_ef: 1.27, decoupling: 4.0, decoupling_status: 'measured'},
  {id: 26, name: 'Long Sunday ride with a very long name that has to wrap on a phone', date: '2026-11-20', indoor: false, ef: 1.3, rolling_ef: 1.29, decoupling: null, decoupling_status: 'none'},
  {id: 27, name: 'Lakes', date: '2026-12-08', indoor: false, ef: 1.32, rolling_ef: 1.31, decoupling: 2.9, decoupling_status: 'measured'},
 ],
 left_out: [
  {reason: 'hard', count: 1, rides: [{id: 31, name: 'Crit race', date: '2026-12-06'}]},
  {reason: 'short', count: 1, rides: [{id: 32, name: 'Commute', date: '2026-12-02'}]},
 ],
};

const withAerobic = {
 athlete_name: 'Rider Lee', today: '2026-12-11',
 power_model: {date: '2026-12-11', cp_watts: null, w_prime_joules: null, status: 'insufficient_efforts', efforts: []},
 power_history: [],
 load: {race_date: null, projected_form: null, power_rides: 0, estimated_rides: 0, days: []},
 aerobic_progress: aerobicProgress,
};

test('aerobic progress titles the trend, keeps indoor apart and lists every ride as text, at phone width @smoke', async ({page}) => {
 await page.setViewportSize({width: 360, height: 800});
 await install(page, 'athlete', 'Rider Lee', route => route.fulfill({json: withAerobic}));
 await page.goto(baseURL + '/performance/analysis');
 const panel = page.getByRole('region', {name: 'Outdoor: more power at the same heart rate since September'});
 await expect(panel).toBeVisible();
 await expect(panel.getByText('7 of 9 rides in the last 12 months count as steady endurance rides.', {exact: false})).toBeVisible();
 await expect(panel.getByText('Outdoor: Efficiency Factor 1.21 → 1.31 (+8.3%), first and latest 28-day averages, from 6 steady rides.')).toBeVisible();
 await expect(panel.getByText('Indoor: 1 steady ride. A trend needs 6 at least 56 days apart.')).toBeVisible();
 await expect(panel.getByRole('img', {name: /^Efficiency Factor by ride\. Outdoor: 6 steady rides/})).toBeVisible();
 await expect(panel.getByRole('img', {name: /^Decoupling by long steady ride: .*Reference line at 5%\.$/})).toBeVisible();
 await expect(panel.getByText('Working estimate', {exact: false})).toBeHidden();

 await panel.getByText('Steady rides (7)').click();
 const lakes = panel.getByRole('row', {name: /Lakes/});
 await expect(lakes.getByRole('cell')).toHaveText(['LakesDec 8 · Outdoor', '1.32', '1.31', '2.9%']);
 await expect(panel.getByRole('row', {name: /Coast ride/}).getByRole('cell').last()).toHaveText('Not worked out yet');
 await expect(panel.getByRole('row', {name: /River road/}).getByRole('cell').last()).toHaveText('Under an hour');
 await expect(panel.getByRole('link', {name: 'Lakes'})).toHaveAttribute('href', '/activities/27');

 await panel.getByText('Left out (2 rides)').click();
 await expect(panel.getByRole('heading', {name: 'Too hard for a steady ride (1)'})).toBeVisible();
 await expect(panel.getByRole('link', {name: 'Crit race'})).toHaveAttribute('href', '/activities/31');
 await panel.getByText('How this is worked out').click();
 await expect(panel.getByText('Working estimate', {exact: false})).toBeVisible();
 await expect(panel.getByText(aerobicProgress.how)).toBeVisible();
 // Nothing sticks out sideways at 360 px.
 const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
 expect(overflow).toBeLessThanOrEqual(0);
});

test('a coach sees the athlete’s aerobic progress with rides left unlinked', async ({page}) => {
 await install(page, 'coach', 'Coach Kim', route => route.fulfill({json: {...withAerobic, athlete_name: 'Ann Rider'}}));
 await page.goto(baseURL + '/coaching/11/analysis');
 const panel = page.getByRole('region', {name: 'Outdoor: more power at the same heart rate since September'});
 await panel.getByText('Steady rides (7)').click();
 await expect(panel.getByRole('row', {name: /Lakes/})).toBeVisible();
 await expect(panel.getByRole('link')).toHaveCount(0);
});

