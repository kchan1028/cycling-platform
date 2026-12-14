// @covers frontend/src/pages/TrainingAnalysis.tsx
// @covers frontend/src/pages/trainingAnalysis.css
// @covers frontend/src/components/AnalysisLineChart.tsx
// @covers frontend/src/pages/CoachAthleteCalendar.tsx
// @covers frontend/src/routes/AppRoutes.tsx
import {expect, test, type Page, type Route} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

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
  if (pathname === '/api/strava/status/') return json({connected: false});
  if (pathname === '/api/activities/' || pathname === '/api/workouts/') return json([]);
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
  power_history: [
   {date: '2026-11-30', cp_watts: null, w_prime_joules: 15000, status: 'estimated', efforts: []},
   {date: '2026-12-11', cp_watts: null, w_prime_joules: null, status: 'poor_fit', efforts: []},
  ],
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

 const model = page.getByRole('region', {name: 'Critical power and W′'});
 await expect(model).toContainText('Recent efforts do not form a reliable power curve. Analyzed rides with hard efforts of different lengths can improve the fit.');
 await expect(model.getByRole('heading', {level: 2})).toHaveText('Recent efforts don’t give a reliable critical power fit');
 await expect(model).toContainText('Estimates use the best recorded averages from the last 90 days. Easy rides alone can underestimate your capacity.');
 await expect(model.getByRole('link', {name: '310 W'})).toHaveAttribute('href', '/activities/9');
 await model.getByText('Power estimates by month').click();
 const table = model.getByRole('table');
 await expect(table.getByRole('rowheader')).toHaveText(['Dec 11', 'Nov 30']);
 await expect(table.getByRole('cell')).toHaveText(['—', '—', '—', '15.0 kJ']);
 await expect(page.getByRole('main')).not.toContainText('Hidden Name');
 await expect(page.getByRole('main').getByRole('link', {name: 'Performance Trends'})).toHaveAttribute('href', '/performance/trends');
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
