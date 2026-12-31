// @covers frontend/src/components/RepeatRideComparison.tsx
// @covers frontend/src/pages/RideAnalysis.tsx
// @covers frontend/src/pages/rideAnalysis.css
// @covers frontend/src/api/rideAnalysis.ts
// @covers frontend/src/components/SessionFeel.tsx
// @covers frontend/src/types/types.ts
// @covers frontend/src/utils/rideFormat.ts
import {expect, test, type Page, type Route} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const TIMEZONE = 'America/Los_Angeles';
process.env.TZ = TIMEZONE;
test.use({locale: 'en-US', timezoneId: TIMEZONE});

const frontendDir = path.resolve(process.cwd(), 'frontend');
const TUESDAY = '2026-12-08T16:00:00.000Z';
const MONDAY = '2026-12-01T16:00:00.000Z';
const dashboard = {
 athlete: {id: 7, name: 'Demo Athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete', timezone: TIMEZONE},
 state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [], announcements: [],
};

type ComparisonReply = {status: number; body: unknown; hold?: Promise<void>};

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

async function json(route: Route, status: number, body: unknown) {
 await route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body)});
}

function ride(id: number, name: string, started: string, extra: Record<string, unknown> = {}) {
 return {
  id, name, source: 'fit', sport_type: 'Ride', started_at: started, duration_seconds: 5400, distance_km: 40,
  avg_power: 210.4, avg_power_source: 'measured', normalized_power: 230, avg_hr: 148.6, avg_cadence: 88,
  training_load: 80, rpe: null, rider_comment: '', ...extra,
 };
}

// The ride page reads one activity; Today links here with a back path the comparison keeps.
async function install(page: Page, rides: Record<number, object>, listed: object[]) {
 const comparisonCalls: {label: unknown; csrf: string | undefined}[] = [];
 const feelCalls: {body: unknown; csrf: string | undefined}[] = [];
 let comparison: ComparisonReply | undefined;
 let feel: {rpe: number | null; rider_comment: string} | {status: number; body: unknown} | undefined;
 await page.route('http://localhost:8000/**', async route => {
  const request = route.request();
  const pathname = new URL(request.url()).pathname;
  if (pathname.endsWith('/auth/session/')) return json(route, 200, {user: {email: 'rider@example.com', username: 'rider', email_verified: true}, csrf_token: 'test'});
  const compared = pathname.match(/^\/api\/activities\/(\d+)\/comparison-route\/$/);
  if (compared) {
   expect(request.method()).toBe('PUT');
   const payload = request.postDataJSON() as {route_label: unknown};
   comparisonCalls.push({label: payload.route_label, csrf: request.headers()['x-csrftoken']});
   const reply = comparison;
   if (!reply) return json(route, 500, {detail: 'Unexpected route save.'});
   if (reply.hold) await reply.hold;
   return json(route, reply.status, reply.body);
  }
  const felt = pathname.match(/^\/api\/activities\/(\d+)\/feel\/$/);
  if (felt) {
   expect(request.method()).toBe('PUT');
   feelCalls.push({body: request.postDataJSON(), csrf: request.headers()['x-csrftoken']});
   if (!feel) return json(route, 500, {detail: 'Unexpected effort save.'});
   if ('status' in feel) return json(route, feel.status, feel.body);
   return json(route, 200, feel);
  }
  const one = pathname.match(/^\/api\/activities\/(\d+)\/$/);
  if (one) return json(route, rides[Number(one[1])] ? 200 : 404, rides[Number(one[1])] ?? {detail: 'Not found.'});
  if (pathname === '/api/activities/') return json(route, 200, listed);
  const body = pathname.includes('/dashboard/') ? dashboard
   : pathname.includes('/strava/status/') ? {connected: false}
   : pathname.includes('/workouts') || pathname.includes('/training-plans/') ? []
   : {};
  return json(route, 200, body);
 });
 return {
  comparisonCalls, feelCalls,
  saveComparison(reply: ComparisonReply) { comparison = reply; },
  saveFeel(reply: {rpe: number | null; rider_comment: string}) { feel = reply; },
 };
}

test.beforeAll(async () => { await startVite(); });
test.afterAll(() => { devServer?.kill('SIGTERM'); });

test('compares earlier rides of the same workout, then the same route @smoke', async ({page}) => {
 const monday = {
  id: 40, name: 'Monday tempo', started_at: MONDAY, duration_seconds: 3661,
  avg_power: 181.2, avg_power_source: 'estimated', avg_hr: 137, rpe: 6,
 };
 const blank = {
  id: 39, name: 'No sensors', started_at: '2026-11-20T16:00:00.000Z', duration_seconds: 90,
  avg_power: null, avg_hr: null, rpe: null,
 };
 const current = ride(41, 'Tuesday tempo', TUESDAY, {
  rpe: 7,
  repeat_sessions: {
   workout: {name: 'Tempo-intervals-repeated-on-the-same-course-every-week', count: 8, recent: [monday, blank]},
   route: {
    name: 'Echo-Loop-out-and-back-through-the-canyon-road', count: 2,
    recent: [{id: 38, name: 'Old echo', started_at: '2026-11-15T16:00:00.000Z', duration_seconds: 3000, avg_power: 50, avg_hr: 120, rpe: 4}],
   },
   route_options: ['Echo-Loop-out-and-back-through-the-canyon-road', 'Hill loop'],
  },
 });
 await install(page, {
  41: current,
  40: ride(40, 'Monday tempo', MONDAY, {duration_seconds: 3661, avg_power: 181.2, avg_power_source: 'estimated', avg_hr: 137, rpe: 6}),
 }, [current]);

 await page.goto(baseURL + '/today');
 await page.getByRole('link', {name: 'Tuesday tempo'}).click();
 await expect(page).toHaveURL(/\/activities\/41$/);
 const analysis = page.locator('.ride-analysis-page');
 await expect(analysis.getByRole('link', {name: 'Today'})).toBeVisible();

 const repeats = page.getByRole('region', {name: 'Repeat comparisons'});
 await expect(repeats.getByRole('button', {name: 'Same workout'})).toHaveAttribute('aria-pressed', 'true');
 await expect(repeats.getByRole('button', {name: 'Same route'})).toHaveAttribute('aria-pressed', 'false');
 await expect(repeats.getByRole('heading', {level: 3})).toHaveText('Tempo-intervals-repeated-on-the-same-course-every-week');
 await expect(repeats.getByText('8 rides including this one.')).toBeVisible();
 await expect(repeats.getByText('Showing the 2 most recent earlier rides.')).toBeVisible();

 const workout = repeats.getByRole('table', {name: 'Rides with this workout'});
 const thisRide = workout.getByRole('row').filter({has: page.getByRole('rowheader', {name: /This ride/})});
 await expect(thisRide.getByRole('rowheader')).toContainText('Dec 8, 2026');
 await expect(thisRide.getByRole('rowheader')).toContainText('1:30:00 moving');
 await expect(thisRide.getByRole('cell').nth(0)).toContainText('210 W');
 await expect(thisRide.getByRole('cell').nth(0)).toContainText('Measured');
 await expect(thisRide.getByRole('cell').nth(1)).toHaveText('149 bpm');
 await expect(thisRide.getByRole('cell').nth(2)).toHaveText('7/10');
 const earlier = workout.getByRole('row').filter({has: page.getByRole('link', {name: 'Monday tempo'})});
 await expect(earlier.getByRole('rowheader')).toContainText('Dec 1, 2026');
 await expect(earlier.getByRole('rowheader')).toContainText('1:01:01 moving');
 await expect(earlier.getByRole('cell').nth(0)).toContainText('181 W');
 await expect(earlier.getByRole('cell').nth(0)).toContainText('Estimated');
 await expect(earlier.getByRole('cell').nth(1)).toHaveText('137 bpm');
 await expect(earlier.getByRole('cell').nth(2)).toHaveText('6/10');
 const missing = workout.getByRole('row').filter({has: page.getByRole('link', {name: 'No sensors'})});
 await expect(missing.getByRole('rowheader')).toContainText('1:30 moving');
 await expect(missing.getByRole('cell').nth(0)).toHaveText('—');
 await expect(missing.getByRole('cell').nth(1)).toHaveText('—');
 await expect(missing.getByRole('cell').nth(2)).toHaveText('—');

 await repeats.getByRole('button', {name: 'Same route'}).click();
 await expect(repeats.getByRole('button', {name: 'Same route'})).toHaveAttribute('aria-pressed', 'true');
 await expect(repeats.getByRole('heading', {level: 3})).toHaveText('Echo-Loop-out-and-back-through-the-canyon-road');
 await expect(repeats.getByText('2 rides including this one.')).toBeVisible();
 await expect(repeats.getByText(/most recent earlier rides/)).toHaveCount(0);
 const routeTable = repeats.getByRole('table', {name: 'Rides on this route'});
 const unknown = routeTable.getByRole('row').filter({has: page.getByRole('link', {name: 'Old echo'})});
 await expect(unknown.getByRole('cell').nth(0)).toContainText('50 W');
 await expect(unknown.getByRole('cell').nth(0)).toContainText('Source unknown');
 await expect(repeats.getByLabel('Change route name')).toHaveValue('Echo-Loop-out-and-back-through-the-canyon-road');
 await expect(repeats.getByText('Use the same route name on each ride you’d like to compare.')).toBeVisible();
 const routeOptions = repeats.locator('#ride-repeat-route-options option');
 await expect(routeOptions).toHaveCount(2);
 await expect(routeOptions.nth(0)).toHaveAttribute('value', 'Echo-Loop-out-and-back-through-the-canyon-road');
 await expect(routeOptions.nth(1)).toHaveAttribute('value', 'Hill loop');
 await expect(repeats.getByRole('button', {name: 'Save route'})).toBeDisabled();

 await page.setViewportSize({width: 360, height: 800});
 expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

 await repeats.getByRole('button', {name: 'Same workout'}).click();
 await repeats.getByRole('link', {name: 'Monday tempo'}).click();
 await expect(page).toHaveURL(/\/activities\/40$/);
 await expect(page.getByRole('heading', {name: 'Monday tempo', level: 1})).toBeVisible();
 await expect(page.getByRole('region', {name: 'Repeat comparisons'})).toHaveCount(0);
 await expect(page.locator('.ride-analysis-page').getByRole('link', {name: 'Today'})).toBeVisible();
});

test('saves a route name onto the ride and can remove it @smoke', async ({page}) => {
 const initial = {
  workout: {name: 'Tempo intervals', count: 1, recent: []},
  route: null,
  route_options: ['Hill loop'],
 };
 const saved = {
  workout: initial.workout,
  route: {
   name: 'Echo Loop', count: 2,
   recent: [{id: 40, name: 'Monday tempo', started_at: MONDAY, duration_seconds: 3600, avg_power: 180, avg_power_source: 'measured', avg_hr: 140, rpe: 5}],
  },
  route_options: ['Echo Loop', 'Hill loop'],
 };
 const cleared = {workout: initial.workout, route: null, route_options: ['Hill loop']};
 const current = ride(41, 'Tuesday tempo', TUESDAY, {repeat_sessions: initial});
 const api = await install(page, {41: current}, [current]);
 let releaseHold: () => void = () => {};
 const hold = new Promise<void>(resolve => { releaseHold = resolve; });
 api.saveComparison({status: 200, body: saved, hold});

 await page.goto(baseURL + '/activities/41');
 const repeats = page.getByRole('region', {name: 'Repeat comparisons'});
 await repeats.getByRole('button', {name: 'Same route'}).click();
 await expect(repeats.getByRole('table')).toHaveCount(0);
 const name = repeats.getByLabel('Route name');
 await expect(name).toHaveAttribute('maxlength', '80');
 await expect(repeats.getByRole('button', {name: 'Save route'})).toBeDisabled();
 await name.fill('   ');
 await expect(repeats.getByRole('button', {name: 'Save route'})).toBeDisabled();
 await name.fill('  Echo Loop  ');
 await expect(repeats.getByRole('button', {name: 'Remove route'})).toHaveCount(0);

 const saving = page.getByRole('button', {name: 'Saving…'});
 await repeats.getByRole('button', {name: 'Save route'}).click();
 await expect(saving).toBeDisabled();
 await expect(name).toBeDisabled();
 releaseHold();
 await expect(repeats.getByRole('status')).toHaveText('Route saved.');
 expect(api.comparisonCalls).toEqual([{label: '  Echo Loop  ', csrf: 'test'}]);
 await expect(repeats.getByLabel('Change route name')).toHaveValue('Echo Loop');
 await expect(repeats.getByRole('button', {name: 'Save route'})).toBeDisabled();
 await expect(repeats.getByRole('table', {name: 'Rides on this route'}).getByRole('link', {name: 'Monday tempo'})).toBeVisible();
 const savedOptions = repeats.locator('#ride-repeat-route-options option');
 await expect(savedOptions).toHaveCount(2);
 await expect(savedOptions.nth(0)).toHaveAttribute('value', 'Echo Loop');
 await expect(savedOptions.nth(1)).toHaveAttribute('value', 'Hill loop');

 await repeats.getByLabel('Change route name').fill('Echo Loop 2');
 await expect(repeats.getByRole('button', {name: 'Save route'})).toBeEnabled();
 await repeats.getByLabel('Change route name').fill('Echo Loop');
 await expect(repeats.getByRole('button', {name: 'Save route'})).toBeDisabled();

 api.saveComparison({status: 200, body: cleared});
 await repeats.getByRole('button', {name: 'Remove route'}).click();
 await expect(repeats.getByRole('status')).toHaveText('Route removed from this ride.');
 expect(api.comparisonCalls[1]).toEqual({label: '', csrf: 'test'});
 await expect(repeats.getByRole('table')).toHaveCount(0);
 await expect(repeats.getByLabel('Route name')).toHaveValue('');
 await expect(repeats.getByRole('button', {name: 'Remove route'})).toHaveCount(0);
 await repeats.getByRole('button', {name: 'Same workout'}).click();
 await expect(repeats.getByRole('heading', {level: 3})).toHaveText('Tempo intervals');
});

test('keeps the typed route name when saving it fails', async ({page}) => {
 const initial = {workout: null, route: null, route_options: []};
 const current = ride(41, 'Tuesday tempo', TUESDAY, {repeat_sessions: initial});
 const api = await install(page, {41: current}, [current]);
 api.saveComparison({status: 400, body: {detail: 'Choose a cycling activity.'}});

 await page.goto(baseURL + '/activities/41');
 const repeats = page.getByRole('region', {name: 'Repeat comparisons'});
 await expect(repeats.getByRole('button', {name: 'Same route'})).toHaveAttribute('aria-pressed', 'true');
 await repeats.getByRole('button', {name: 'Same workout'}).click();
 await expect(repeats.getByText('Link a workout to this ride from the Training Calendar to compare it with earlier sessions.')).toBeVisible();
 await expect(repeats.getByRole('table')).toHaveCount(0);
 await repeats.getByRole('button', {name: 'Same route'}).click();
 await repeats.getByLabel('Route name').fill('Echo Loop');
 await repeats.getByRole('button', {name: 'Save route'}).click();
 await expect(repeats.getByRole('alert')).toHaveText('Choose a cycling activity.');
 await expect(repeats.getByLabel('Route name')).toHaveValue('Echo Loop');
 await expect(repeats.getByRole('button', {name: 'Save route'})).toBeEnabled();
 await expect(repeats.getByRole('status')).toHaveCount(0);
 expect(api.comparisonCalls).toEqual([{label: 'Echo Loop', csrf: 'test'}]);
});

test('a route with only this ride can be named, and a missing power source stays unknown', async ({page}) => {
 const current = ride(41, 'Tuesday tempo', TUESDAY, {
  avg_power: 100, avg_power_source: undefined, rpe: null, avg_hr: null,
  repeat_sessions: {
   workout: null,
   route: {name: 'Solo loop', count: 1, recent: []},
   route_options: ['Solo loop'],
  },
 });
 await install(page, {41: current}, [current]);
 await page.goto(baseURL + '/activities/41');
 const repeats = page.getByRole('region', {name: 'Repeat comparisons'});
 await expect(repeats.getByRole('heading', {level: 3})).toHaveText('Solo loop');
 await expect(repeats.getByText('1 ride including this one.')).toBeVisible();
 await expect(repeats.getByText(/most recent earlier rides/)).toHaveCount(0);
 const table = repeats.getByRole('table', {name: 'Rides on this route'});
 await expect(table.getByRole('link')).toHaveCount(0);
 const thisRide = table.getByRole('row').filter({has: page.getByRole('rowheader', {name: /This ride/})});
 await expect(thisRide.getByRole('cell').nth(0)).toContainText('100 W');
 await expect(thisRide.getByRole('cell').nth(0)).toContainText('Source unknown');
 await expect(thisRide.getByRole('cell').nth(1)).toHaveText('—');
 await expect(thisRide.getByRole('cell').nth(2)).toHaveText('—');
});

test('saving how the ride felt updates this ride’s effort in the comparison @smoke', async ({page}) => {
 const current = ride(41, 'Tuesday tempo', TUESDAY, {
  rpe: null,
  repeat_sessions: {
   workout: {
    name: 'Tempo intervals', count: 2,
    recent: [{id: 40, name: 'Monday tempo', started_at: MONDAY, duration_seconds: 3600, avg_power: 180, avg_power_source: 'measured', avg_hr: 140, rpe: 6}],
   },
   route: null, route_options: [],
  },
 });
 const api = await install(page, {41: current}, [current]);
 api.saveFeel({rpe: 8, rider_comment: ''});
 await page.goto(baseURL + '/activities/41');
 const table = page.getByRole('table', {name: 'Rides with this workout'});
 const thisRide = table.getByRole('row').filter({has: page.getByRole('rowheader', {name: /This ride/})});
 await expect(thisRide.getByRole('cell').nth(2)).toHaveText('—');

 const feel = page.getByRole('region', {name: 'How did it feel?'});
 await feel.getByRole('radio', {name: '8, very hard'}).check();
 await feel.getByRole('button', {name: 'Save', exact: true}).click();
 await expect(page.getByText('Saved.', {exact: true})).toBeVisible();
 await expect(thisRide.getByRole('cell').nth(2)).toHaveText('8/10');
 await expect(table.getByRole('row').filter({has: page.getByRole('link', {name: 'Monday tempo'})}).getByRole('cell').nth(2)).toHaveText('6/10');
 expect(api.feelCalls).toEqual([{body: {rpe: 8, comment: ''}, csrf: 'test'}]);

 api.saveFeel({rpe: null, rider_comment: ''});
 await feel.getByRole('button', {name: 'Clear rating'}).click();
 await feel.getByRole('button', {name: 'Save', exact: true}).click();
 await expect(thisRide.getByRole('cell').nth(2)).toHaveText('—');
 expect(api.feelCalls[1].body).toEqual({rpe: null, comment: ''});
});

test('shows the Edge 540 recorder, unknown power source, and saved 1:30 lap @smoke', async ({page}) => {
 const current = ride(41, 'Tuesday tempo', TUESDAY, {
  avg_power_source: 'unknown',
  import_context: {device_name: 'Edge 540', lap_starts: [0, 90]},
 });
 await install(page, {41: current}, [current]);
 await page.goto(baseURL + '/activities/41');
 const analysis = page.locator('.ride-analysis-page');
 await expect(analysis.getByRole('heading', {name: 'Tuesday tempo', level: 1})).toBeVisible();
 await expect(analysis.locator('.ride-import-context').filter({hasText: 'Recorded with'})).toHaveText('Recorded with Edge 540');
 const averagePower = analysis.locator('.ride-analysis-stats div').filter({hasText: 'Average power'});
 await expect(averagePower.locator('small')).toHaveText('Source unknown');
 const laps = analysis.locator('.ride-import-laps');
 await laps.getByText('Recorded laps (2)').click();
 await expect(laps.locator('time[datetime="PT90S"]')).toBeVisible();
 await expect(laps.locator('time[datetime="PT90S"]')).toHaveText('1:30');
});
