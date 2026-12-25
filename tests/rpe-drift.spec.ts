// @covers frontend/src/components/RpeDrift.tsx
// @covers frontend/src/components/rpeDrift.css
// @covers frontend/src/utils/rpeDrift.ts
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

const analysis = {
 athlete_name: 'Ann Rider', today: '2026-12-17',
 power_model: {date: '2026-12-17', cp_watts: null, w_prime_joules: null, status: 'insufficient_efforts', efforts: []},
 power_history: [],
 load: {race_date: null, projected_form: null, power_rides: 0, estimated_rides: 0, days: []},
};

const bands = [
 {key: 'easy', label: 'Easy', low: null, high: 0.65}, {key: 'steady', label: 'Steady', low: 0.65, high: 0.8},
 {key: 'hard', label: 'Hard', low: 0.8, high: 0.95}, {key: 'very_hard', label: 'Very hard', low: 0.95, high: null},
];

const ride = (id: number, date: string, rpe: number, intensity: number, band: string, rolling: number) =>
 ({id, name: `Ride ${id}`, date, rpe, intensity_factor: intensity, band, rolling_rpe: rolling});

const drift = {
 today: '2026-12-17', chart_days: 182, window_days: 21, baseline_days: 42, rise: 1, min_rides: 2, if_tolerance: 0.03,
 considered: 9, bands, rule_confirmed: false,
 how: 'Rides are grouped by it: easy under 0.65, steady 0.65 to 0.80.',
 rides: [
  ride(1, '2026-10-20', 4, 0.7, 'steady', 4), ride(2, '2026-11-05', 4, 0.71, 'steady', 4),
  ride(3, '2026-11-12', 7, 0.88, 'hard', 7), ride(4, '2026-12-02', 6, 0.7, 'steady', 6),
  ride(5, '2026-12-14', 7, 0.69, 'steady', 6.5),
 ],
 comparisons: [
  {band: 'easy', status: 'too_few', recent_rides: 0, baseline_rides: 0, recent_rpe: null, baseline_rpe: null, recent_if: null, baseline_if: null, change: null},
  {band: 'steady', status: 'harder', recent_rides: 2, baseline_rides: 2, recent_rpe: 6.5, baseline_rpe: 4, recent_if: 0.7, baseline_if: 0.71, change: 2.5},
  {band: 'hard', status: 'too_few', recent_rides: 0, baseline_rides: 1, recent_rpe: null, baseline_rpe: null, recent_if: null, baseline_if: null, change: null},
  {band: 'very_hard', status: 'too_few', recent_rides: 0, baseline_rides: 0, recent_rpe: null, baseline_rpe: null, recent_if: null, baseline_if: null, change: null},
 ],
 left_out: [{reason: 'no_rpe', count: 3}, {reason: 'estimated_power', count: 1}],
};

async function install(page: Page, role: 'coach' | 'athlete', onDrift: (route: Route) => Promise<void>) {
 const paths: string[] = [];
 await page.route('http://localhost:8000/**', async route => {
  const url = new URL(route.request().url());
  const pathname = url.pathname;
  const json = (body: unknown, status = 200) => route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body)});
  if (pathname.endsWith('/rpe-drift/')) {
   paths.push(`${pathname}${url.search}`);
   await onDrift(route);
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

test('names the intensity that feels harder, with a table for every value @smoke', async ({page}) => {
 const paths = await install(page, 'athlete', route => route.fulfill({json: drift}));
 await page.setViewportSize({width: 360, height: 800});
 await page.goto(baseURL + '/performance/analysis');

 const panel = page.getByRole('region', {name: 'Steady rides feel harder: RPE 6.5 in the last 3 weeks, 4.0 before'});
 await expect(panel).toBeVisible();
 await expect(panel).toContainText('can be a sign of fatigue building up or stress outside training, often before power drops');
 // The flagged band is shown first; its legend names the band and range in words, not by colour alone.
 const show = panel.getByLabel('Show');
 await expect(show).toHaveValue('steady');
 await expect(panel.getByRole('list', {name: 'Chart legend'}).getByRole('listitem')).toHaveText(['Steady (IF 0.65–0.80)']);
 await expect(panel.getByRole('img')).toHaveAttribute('aria-label', /Steady: 4 rides, average RPE 6\.5 on Dec 14\./);
 await show.selectOption('all');
 await expect(panel.getByRole('list', {name: 'Chart legend'}).getByRole('listitem')).toHaveText(['Steady (IF 0.65–0.80)', 'Hard (IF 0.80–0.95)']);

 const comparison = panel.getByRole('table', {name: 'Last 21 days against the 42 days before'});
 await expect(comparison.getByRole('rowheader')).toHaveText(['SteadyIF 0.65–0.80', 'HardIF 0.80–0.95']);
 await expect(comparison.getByRole('row').nth(1).getByRole('cell')).toHaveText(['6.52 rides', '4.02 rides', 'Clearly harder, up 2.5']);
 await expect(comparison.getByRole('row').nth(2).getByRole('cell').last()).toHaveText('Not compared: needs 2 rated rides in each period');

 await panel.getByText('Rated rides (5)').click();
 await expect(panel.getByRole('link', {name: 'Ride 5'})).toHaveAttribute('href', '/activities/5');
 await expect(panel).toContainText('4 of 9 rides in the last 26 weeks are left out: 3 with no RPE logged, 1 with power estimated, not measured.');
 await panel.getByText('How this is worked out').click();
 await expect(panel).toContainText('Working estimate');
 await expect(panel).toContainText('steady 0.65 to 0.80');
 // Nothing is wider than a 360 px screen.
 expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

 await page.getByLabel('Ride type').selectOption('indoor');
 await expect(page.getByRole('region', {name: /Steady rides feel harder/})).toBeVisible();
 expect(paths).toEqual(['/api/performance/rpe-drift/', '/api/performance/rpe-drift/?ride_type=indoor']);
});

test('a coach sees the athlete’s rides unlinked, and a failed load says so quietly @smoke', async ({page}) => {
 let fail = false;
 const paths = await install(page, 'coach', async route => {
  if (fail) await route.fulfill({status: 500, json: {detail: 'Server error'}});
  else await route.fulfill({json: {...drift, rides: [], comparisons: [], left_out: [], considered: 0}});
 });
 await page.goto(baseURL + '/coaching/11/analysis');
 const panel = page.getByRole('region', {name: 'No rides with an RPE, power and a confirmed FTP yet'});
 await expect(panel).toContainText('Rides rated for effort, with power and a confirmed FTP, fill this in.');
 await expect(panel.getByRole('link')).toHaveCount(0);
 expect(paths).toEqual(['/api/coach/athletes/11/rpe-drift/']);

 fail = true;
 await page.reload();
 await expect(page.getByRole('status').filter({hasText: 'How hard rides felt'})).toHaveText(
  'How hard rides felt against their intensity didn’t load. Reload the page to try again.');
 await expect(page.getByRole('heading', {name: 'Training Analysis'})).toBeVisible();
});
