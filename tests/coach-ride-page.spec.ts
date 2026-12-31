// @covers frontend/src/pages/RideAnalysis.tsx
// @covers frontend/src/api/rideAnalysis.ts
// @covers frontend/src/components/CoachRideFeedback.tsx
// @covers frontend/src/components/CoachRoster.tsx
// @covers frontend/src/routes/AppRoutes.tsx
// @covers frontend/src/components/RideHighlights.tsx
// @covers frontend/src/components/RideTimeInZones.tsx
// @covers backend/training/views/coach_rides.py
// @covers frontend/src/components/RideComparison.tsx
// @covers backend/training/services/ride_comparison.py
import {expect, test, type Page, type Route} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import {emptyPowerProfile} from './support/emptyPowerProfile';

const TIMEZONE = 'America/Los_Angeles';
process.env.TZ = TIMEZONE;
test.use({locale: 'en-US', timezoneId: TIMEZONE});

const frontendDir = path.resolve(process.cwd(), 'frontend');
const MON = '2026-12-07T16:30:00.000Z';
const coachDashboard = {
 athlete: {id: 3, name: 'Coach Kim', ftp: 280, weekly_hours: 10, primary_goal: 'Coaching', role: 'coach'},
 state: {readiness: 80, acute_load: 70, chronic_load: 65, form: 5},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [], announcements: [],
};
const feedback = [{id: 5, coach_id: 3, coach_name: 'Coach Kim', body: 'Keep the cadence up.', created_at: MON, updated_at: MON}];
const rideDetail = (id: number, name: string, extra: Record<string, unknown> = {}) => ({
 id, name, sport_type: 'Ride', started_at: MON, duration_seconds: 5400, distance_km: 42.2, elevation_m: 300,
 normalized_power: 210, avg_power: 180, avg_hr: 140, avg_cadence: 88, training_load: 80, description: '',
 source: 'strava', strava_id: 9001, coach_feedback: feedback, ...extra,
});
const timeline = {elapsed_seconds: 60, bucket_seconds: 1, series: {}, intervals: [], interval_note: null,
 workout_name: null, best_efforts: {}};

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

// Records every API call so a test can prove the page used only the coach endpoints.
async function installCoach(page: Page, rides: Record<number, ReturnType<typeof rideDetail>>, consent = true,
 timelines: Record<number, object> = {}) {
 const calls: string[] = [];
 await page.route('http://localhost:8000/**', async route => {
  const request = route.request();
  const pathname = new URL(request.url()).pathname;
  calls.push(`${request.method()} ${pathname}`);
  if (pathname.endsWith('/auth/session/')) return json(route, 200, {user: {email: 'coach@example.com', username: 'coach', email_verified: true}, csrf_token: 'test'});
  const one = pathname.match(/^\/api\/coach\/athletes\/11\/rides\/(\d+)\/(timeline\/)?$/);
  if (one) return one[2] ? json(route, 200, timelines[Number(one[1])] ?? timeline) : json(route, 200, rides[Number(one[1])]);
  if (pathname === '/api/coach/athletes/11/rides/') {
   return json(route, 200, [{id: 21, name: 'Tempo', sport_type: 'Ride', started_at: MON, duration_seconds: 5400, distance_km: 42.2,
    avg_power: 180, normalized_power: 210, training_load: 80, feedback, has_page: consent}]);
  }
  if (pathname === '/api/coach/athletes/11/workouts/') {
   return json(route, 200, {athlete: {id: 11, name: 'Ann', role: 'athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium'}, workouts: [], events: []});
  }
  if (pathname.startsWith('/api/coach/roster/')) {
   return json(route, 200, {week_start: '2026-12-07', week_end: '2026-12-13', athletes: [{
    athlete: {id: 11, name: 'Ann', label: 'Ann'},
    sessions: [
     {id: 1, date: '2026-12-07', name: 'Tempo', workout_type: 'Tempo', duration_minutes: 90, status: 'completed', from_coach: true, changes: [], ride_id: 21},
     {id: 2, date: '2026-12-08', name: 'Hills', workout_type: 'Threshold', duration_minutes: 60, status: 'missed', from_coach: true, changes: [], ride_id: null},
    ],
    totals: {completed: 1, missed: 1, planned: 0, drafts: 0, changed: 0},
   }]});
  }
  if (pathname === '/api/coach/athletes/') return json(route, 200, [{id: 11, name: 'Ann', primary_goal: 'Criterium', ftp: 250, weekly_hours: 8}]);
  if (pathname.includes('/power-profile/')) return json(route, 200, emptyPowerProfile);
  const body = pathname.startsWith('/api/coach/') || pathname.includes('/activities/') ? []
   : pathname.includes('/dashboard/') ? coachDashboard
   : pathname.includes('/strava/status/') ? {connected: false}
   : {};
  return json(route, 200, body);
 });
 return calls;
}

test.beforeAll(async () => { await startVite(); });
test.afterAll(() => { devServer?.kill('SIGTERM'); });

test('a coach opens an athlete’s ride from the feedback list, read-only @smoke', async ({page}) => {
 const calls = await installCoach(page, {21: rideDetail(21, 'Tempo')});
 await page.goto(baseURL + '/coaching/11');
 const region = page.getByRole('region', {name: 'Recent rides'});
 await region.locator('summary', {hasText: 'Tempo'}).click();
 await region.getByRole('link', {name: 'Open ride page for Tempo'}).click();

 await expect(page).toHaveURL(/\/coaching\/11\/rides\/21$/);
 await expect(page.getByRole('heading', {name: 'Tempo', level: 1})).toBeVisible();
 await expect(page.getByText('210 W')).toBeVisible();
 await expect(page.getByText('No sensor samples were recorded for the timeline.')).toBeVisible();
 await expect(page.getByRole('region', {name: 'Coach feedback'}).getByText('Keep the cadence up.')).toBeVisible();
 await expect(page.getByText('Load route and timeline from a FIT file')).toHaveCount(0);
 // This athlete hasn't shared route maps, so the timeline has no route and there is no map panel.
 await expect(page.getByRole('heading', {name: 'Route map'})).toHaveCount(0);
 await expect(page.getByRole('region', {name: 'Interactive ride route'})).toHaveCount(0);
 await expect(page.getByRole('button', {name: 'Street map'})).toHaveCount(0);
 await expect(page.getByRole('button', {name: 'Fit route'})).toHaveCount(0);
 await expect(page.getByText('No GPS route is available for this recording.')).toHaveCount(0);
 await expect(page.getByText('No planned workout is linked to this ride.')).toBeVisible();
 expect(calls).toContain('POST /api/coach/athletes/11/rides/21/timeline/');
 expect(calls.filter(call => call.includes('/api/activities/21'))).toEqual([]);

 await page.getByRole('link', {name: 'Athlete calendar'}).click();
 await expect(page).toHaveURL(/\/coaching\/11$/);
});

test('a missing critical power fit links a coach to the athlete’s training analysis @smoke', async ({page}) => {
 await installCoach(page, {21: rideDetail(21, 'Tempo', {is_race: true})}, true, {21: {
  ...timeline, series: {power: [{average: 210, low: 210, high: 210}]},
  w_prime_balance: null, w_prime_balance_reason: 'no_cp_fit',
 }});
 await page.goto(baseURL + '/coaching/11/rides/21');
 await expect(page.getByText(/W′ balance needs a critical power estimate fitted from hard efforts/)).toBeVisible();
 await expect(page.getByRole('link', {name: 'Training analysis'})).toHaveAttribute('href', '/coaching/11/analysis');
 await expect(page.getByText('No W′ balance for this ride: it needs power from a power meter or smart trainer.')).toHaveCount(0);
 await expect(page.getByText('Recorded power did not go above critical power, so no W′ was used.')).toHaveCount(0);
 await expect(page.getByRole('region', {name: 'Estimated W′ balance'})).toHaveCount(0);
});

test('a coach sees the route map only when the athlete shared it @smoke', async ({page}) => {
 // The server includes the route in the coach's timeline only when the athlete opted in.
 const route = [[[37.87, -122.27], [37.871, -122.271], [37.872, -122.272]]];
 const calls = await installCoach(page, {21: rideDetail(21, 'Tempo')}, true, {
  21: {
   elapsed_seconds: 60, bucket_seconds: 1,
   series: {power: [{average: 200, low: 180, high: 220}]},
   intervals: [], interval_note: null, workout_name: null, best_efforts: {},
   route,
  },
 });
 await page.goto(baseURL + '/coaching/11/rides/21');
 await expect(page.getByRole('heading', {name: 'Tempo', level: 1})).toBeVisible();
 await expect(page.getByRole('slider', {name: 'Elapsed time'})).toHaveAttribute('max', '60');
 await expect(page.getByRole('heading', {name: 'Route map'})).toBeVisible();
 await expect(page.getByRole('region', {name: 'Interactive ride route'})).toBeVisible();
 expect(calls).toContain('POST /api/coach/athletes/11/rides/21/timeline/');
 expect(calls.filter(call => call.includes('/api/activities/21'))).toEqual([]);
});

test('the roster links a completed session to its ride and back to the roster', async ({page}) => {
 await installCoach(page, {21: rideDetail(21, 'Tempo')});
 await page.goto(baseURL + '/coaching');
 const ann = page.getByRole('article', {name: 'Ann'});
 await expect(ann.getByRole('link', {name: 'Hills'})).toHaveCount(0);
 await ann.getByRole('link', {name: 'Tempo'}).click();
 await expect(page.getByRole('heading', {name: 'Tempo', level: 1})).toBeVisible();
 await page.getByRole('link', {name: 'Coaching'}).first().click();
 await expect(page).toHaveURL(/\/coaching$/);
});

test('a FIT ride whose file wasn’t kept says how the athlete can offer its timeline', async ({page}) => {
 const calls = await installCoach(page, {24: rideDetail(24, 'Uploaded ride', {source: 'fit', strava_id: null, coach_feedback: [], has_recording: false})});
 await page.goto(baseURL + '/coaching/11/rides/24');
 await expect(page.getByRole('heading', {name: 'Uploaded ride', level: 1})).toBeVisible();
 await expect(page.getByText(/This ride has no recording you can open\. The athlete can load its FIT file .* and keep it with the ride/)).toBeVisible();
 await expect(page.getByLabel('Original FIT recording')).toHaveCount(0);
 await expect(page.getByRole('button', {name: 'Load Strava timeline'})).toHaveCount(0);
 expect(calls.some(call => call.endsWith('/timeline/'))).toBe(false);
});

test('a coach opens the timeline of a FIT ride whose file the athlete kept', async ({page}) => {
 const calls = await installCoach(page, {24: rideDetail(24, 'Uploaded ride', {source: 'fit', strava_id: null, coach_feedback: [], has_recording: true})},
  true, {24: {...timeline, elapsed_seconds: 60, bucket_seconds: 1, series: {power: [{average: 200, low: 180, high: 220}]}}});
 await page.goto(baseURL + '/coaching/11/rides/24');
 await expect(page.getByRole('slider', {name: 'Elapsed time'})).toHaveAttribute('max', '60');
 await expect(page.getByText('Analysis from the athlete’s FIT file')).toBeVisible();
 await expect(page.getByText('This ride has no recording you can open.')).toHaveCount(0);
 // Read-only: the file itself, its name and a way to load another stay with the athlete.
 for (const name of ['Download', 'Remove', 'Keep this FIT file with the ride', 'Load Strava timeline', 'Use Strava instead']) {
  await expect(page.getByRole('button', {name})).toHaveCount(0);
 }
 await expect(page.getByLabel('Original FIT recording')).toHaveCount(0);
 expect(calls).toContain('POST /api/coach/athletes/11/rides/24/timeline/');
 expect(calls.filter(call => call.includes('/api/activities/24'))).toEqual([]);
});

test('a kept FIT file opens before Strava, and the coach can switch @smoke', async ({page}) => {
 const calls = await installCoach(page, {24: rideDetail(24, 'Tempo with file', {
  has_recording: true,
  saved_recording: {filename: 'secret-home-loop.fit', sha256: 'abc', size_bytes: 4096, created_at: MON},
 })});
 const bodies: string[] = [];
 const fit = {...timeline, elapsed_seconds: 60, bucket_seconds: 1, series: {power: [{average: 200, low: 180, high: 220}]}};
 const streams = {...timeline, elapsed_seconds: 90, bucket_seconds: 1, series: {power: [{average: 300, low: 280, high: 320}]}};
 await page.route('http://localhost:8000/api/coach/athletes/11/rides/24/timeline/', async route => {
  const body = route.request().postData() ?? '';
  bodies.push(body);
  await json(route, 200, body.includes('strava') ? streams : fit);
 });
 await page.goto(baseURL + '/coaching/11/rides/24');
 await expect(page.getByRole('slider', {name: 'Elapsed time'})).toHaveAttribute('max', '60');
 await expect(page.getByText('Analysis from the athlete’s FIT file')).toBeVisible();
 await expect(page.getByText('secret-home-loop.fit')).toHaveCount(0);
 await expect(page.getByText('Saved FIT file:')).toHaveCount(0);
 await expect(page.getByRole('button', {name: 'Use Strava instead'})).toBeVisible();
 await expect(page.getByRole('button', {name: 'Use saved FIT file'})).toHaveCount(0);
 await expect(page.getByRole('button', {name: 'Load FIT timeline'})).toHaveCount(0);
 for (const name of ['Download', 'Remove', 'Keep this FIT file with the ride']) {
  await expect(page.getByRole('button', {name})).toHaveCount(0);
 }
 await expect(page.getByLabel('Original FIT recording')).toHaveCount(0);
 expect(bodies).toHaveLength(1);
 expect(bodies[0]).toMatch(/name="source"\r\n\r\nsaved\r\n/);
 expect(bodies[0]).not.toContain('filename=');

 await page.getByRole('button', {name: 'Use Strava instead'}).click();
 await expect(page.getByRole('slider', {name: 'Elapsed time'})).toHaveAttribute('max', '90');
 await expect(page.getByText('Analysis from Strava streams')).toBeVisible();
 await expect(page.getByText('Analysis from the athlete’s FIT file')).toHaveCount(0);
 expect(bodies[1]).toContain('name="source"');
 expect(bodies[1]).toContain('strava');
 expect(bodies[1]).not.toContain('filename=');

 await page.getByRole('button', {name: 'Use saved FIT file'}).click();
 await expect(page.getByRole('slider', {name: 'Elapsed time'})).toHaveAttribute('max', '60');
 await expect(page.getByText('Analysis from the athlete’s FIT file')).toBeVisible();
 expect(bodies).toHaveLength(3);
 expect(bodies[2]).toMatch(/name="source"\r\n\r\nsaved\r\n/);
 expect(bodies[2]).not.toContain('filename=');
 expect(calls.filter(call => call.includes('/api/activities/24'))).toEqual([]);
});

test('a Strava ride without a kept file still asks Strava for the timeline', async ({page}) => {
 await installCoach(page, {21: rideDetail(21, 'Tempo', {has_recording: false})});
 const bodies: string[] = [];
 await page.route('http://localhost:8000/api/coach/athletes/11/rides/21/timeline/', async route => {
  bodies.push(route.request().postData() ?? '');
  await json(route, 200, {...timeline, elapsed_seconds: 60, bucket_seconds: 1, series: {power: [{average: 180, low: 100, high: 200}]}});
 });
 await page.goto(baseURL + '/coaching/11/rides/21');
 await expect(page.getByText('Analysis from Strava streams')).toBeVisible();
 await expect(page.getByRole('button', {name: 'Load FIT timeline'})).toHaveCount(0);
 await expect(page.getByRole('button', {name: 'Use saved FIT file'})).toHaveCount(0);
 await expect(page.getByRole('button', {name: 'Use Strava instead'})).toHaveCount(0);
 await expect(page.getByText('This ride has no recording you can open.')).toHaveCount(0);
 expect(bodies).toHaveLength(1);
 expect(bodies[0]).toContain('name="source"');
 expect(bodies[0]).toContain('strava');
 expect(bodies[0]).not.toContain('filename=');
});

test('a failed kept-file timeline can be opened again', async ({page}) => {
 await installCoach(page, {24: rideDetail(24, 'Uploaded ride', {source: 'fit', strava_id: null, coach_feedback: [], has_recording: true})});
 let attempts = 0;
 await page.route('http://localhost:8000/api/coach/athletes/11/rides/24/timeline/', async route => {
  const body = route.request().postData() ?? '';
  expect(body).toMatch(/name="source"\r\n\r\nsaved\r\n/);
  expect(body).not.toContain('filename=');
  attempts += 1;
  if (attempts === 1) {
   return json(route, 400, {detail: 'This ride has no recording you can open. The athlete can keep its FIT file with the ride.'});
  }
  return json(route, 200, {...timeline, elapsed_seconds: 60, bucket_seconds: 1, series: {power: [{average: 200, low: 180, high: 220}]}});
 });
 await page.goto(baseURL + '/coaching/11/rides/24');
 await expect(page.getByRole('alert')).toHaveText('This ride has no recording you can open. The athlete can keep its FIT file with the ride.');
 await expect(page.getByRole('button', {name: 'Load FIT timeline'})).toBeVisible();
 await expect(page.getByLabel('Original FIT recording')).toHaveCount(0);
 await page.getByRole('button', {name: 'Load FIT timeline'}).click();
 await expect(page.getByRole('slider', {name: 'Elapsed time'})).toHaveAttribute('max', '60');
 await expect(page.getByText('Analysis from the athlete’s FIT file')).toBeVisible();
 await expect(page.getByRole('button', {name: 'Load FIT timeline'})).toHaveCount(0);
 expect(attempts).toBe(2);
});

test('a kept file removed after the page opened shows an error, not Strava under its name', async ({page}) => {
 await installCoach(page, {24: rideDetail(24, 'Linked ride', {source: 'fit', strava_id: 77, coach_feedback: [], has_recording: true})});
 const sources: string[] = [];
 await page.route('http://localhost:8000/api/coach/athletes/11/rides/24/timeline/', async route => {
  const strava = route.request().postData()?.includes('strava');
  sources.push(strava ? 'strava' : route.request().postData()?.includes('saved') ? 'saved' : 'none');
  await (strava ? json(route, 200, timeline) : json(route, 400, {detail: 'The athlete no longer keeps a FIT file with this ride.'}));
 });
 await page.goto(baseURL + '/coaching/11/rides/24');
 await expect(page.getByRole('alert').filter({hasText: 'The athlete no longer keeps a FIT file with this ride.'})).toBeVisible();
 await expect(page.getByText('Analysis from')).toHaveCount(0);
 await page.getByRole('button', {name: 'Load Strava timeline'}).click();
 await expect(page.getByText('Analysis from Strava streams')).toBeVisible();
 expect(sources).toEqual(['saved', 'strava']);
});

test('a Strava request after the ride is unlinked keeps the athlete’s file under its own name', async ({page}) => {
 await installCoach(page, {24: rideDetail(24, 'Linked ride', {source: 'fit', strava_id: 77, coach_feedback: [], has_recording: true})});
 const fit = {...timeline, elapsed_seconds: 60, bucket_seconds: 1, series: {power: [{average: 200, low: 180, high: 220}]}};
 const bodies: string[] = [];
 await page.route('http://localhost:8000/api/coach/athletes/11/rides/24/timeline/', async route => {
  const body = route.request().postData() ?? '';
  bodies.push(body);
  if (/name="source"\r\n\r\nstrava\r\n/.test(body)) {
   return json(route, 400, {detail: 'This ride is no longer linked to Strava.'});
  }
  expect(body).toMatch(/name="source"\r\n\r\nsaved\r\n/);
  expect(body).not.toContain('filename=');
  return json(route, 200, fit);
 });
 await page.goto(baseURL + '/coaching/11/rides/24');
 await expect(page.getByRole('slider', {name: 'Elapsed time'})).toHaveAttribute('max', '60');
 await expect(page.getByText('Analysis from the athlete’s FIT file')).toBeVisible();

 await page.getByRole('button', {name: 'Use Strava instead'}).click();
 await expect(page.getByRole('alert').filter({hasText: 'This ride is no longer linked to Strava.'})).toBeVisible();
 await expect(page.getByText('Analysis from the athlete’s FIT file')).toBeVisible();
 await expect(page.getByText('Analysis from Strava streams')).toHaveCount(0);
 await expect(page.getByRole('slider', {name: 'Elapsed time'})).toHaveAttribute('max', '60');
 await expect(page.getByRole('button', {name: 'Use Strava instead'})).toBeVisible();
 expect(bodies).toHaveLength(2);
 expect(bodies[1]).toMatch(/name="source"\r\n\r\nstrava\r\n/);
 expect(bodies[1]).not.toContain('filename=');
 expect(bodies[1]).not.toContain('saved');
});

test('points a coach at the athlete profile when power was recorded without zones', async ({page}) => {
 const samples = {elapsed_seconds: 4000, bucket_seconds: 1000, series: {power: [{average: 180, low: 120, high: 250}]},
  intervals: [], best_efforts: {}, workout_name: null};
 const noHeartRate = {zones: [], recorded_seconds: 0, outside_seconds: 0, basis: null, bpm_seconds: {}};
 await installCoach(page, {
  21: rideDetail(21, 'Tempo'),
  22: rideDetail(22, 'Long climb'),
 }, true, {
  21: {...samples, time_in_zones: {
   power: {zones: [], recorded_seconds: 400, outside_seconds: 0, basis: null},
   heart_rate: noHeartRate,
  }},
  22: {...samples, highlights: [{
   metric: 'power', seconds: 3600, value: 210.5, previous_value: 200, kind: 'near', scope: 'all_time', start_seconds: 0,
  }], time_in_zones: {
   power: {zones: [{zone: 'Z2 Endurance', min: 137, max: 187, seconds: 600, color: '#8ecbff'}],
    recorded_seconds: 600, outside_seconds: 0, basis: 'Confirmed FTP of 250 W'},
   heart_rate: noHeartRate,
  }},
 });

 await page.goto(baseURL + '/coaching/11/rides/21');
 const missing = page.getByRole('region', {name: 'Power zones'});
 await expect(missing).toContainText('Power zones require a confirmed FTP in the athlete’s profile.');
 await expect(missing.getByRole('link')).toHaveCount(0);
 await expect(page.getByRole('region', {name: 'Heart-rate zones'})).toContainText('No usable heart-rate samples.');
 await expect(page.getByRole('region', {name: 'Ride highlights'})).toHaveCount(0);

 await page.goto(baseURL + '/coaching/11/rides/22');
 const power = page.getByRole('region', {name: 'Power zones'});
 await expect(power).toContainText('Confirmed FTP of 250 W · 10:00 recorded');
 await expect(power.getByRole('listitem').filter({hasText: 'Z2 Endurance'})).toContainText('137–186 W');
 await expect(power.getByRole('link')).toHaveCount(0);
 const highlights = page.getByRole('region', {name: 'Ride highlights'});
 await expect(highlights.getByText('Near all-time best', {exact: true})).toBeVisible();
 await expect(highlights.getByText('1 h power', {exact: true})).toBeVisible();
 await expect(highlights.getByText('+10.5 W vs. 200 W')).toBeVisible();
 const elapsed = page.getByRole('slider', {name: 'Elapsed time'});
 await expect(elapsed).toHaveAttribute('max', '4000');
 await highlights.getByRole('button', {name: 'Show 1 h power effort on timeline'}).click();
 await expect(page.getByRole('heading', {name: 'Ride timeline'})).toBeFocused();
 await expect(elapsed).toHaveAttribute('min', '0');
 await expect(elapsed).toHaveAttribute('max', '3600');
});

test('shows the athlete’s ride highlights from the coach ride when the timeline omits them @smoke', async ({page}) => {
 const highlight = {metric: 'power', seconds: 5, value: 500, previous_value: 450, kind: 'best',
  scope: 'all_time', start_seconds: null};
 const samples = {elapsed_seconds: 1200, bucket_seconds: 60, series: {power: [{average: 200, low: 100, high: 500}]},
  intervals: [], best_efforts: {}, workout_name: null};
 const calls = await installCoach(page, {
  23: rideDetail(23, 'Sprint', {highlights: [highlight]}),
  24: rideDetail(24, 'Empty curve', {highlights: [highlight]}),
 }, true, {24: {...samples, highlights: []}});
 let release = () => {};
 const gate = new Promise<void>(resolve => { release = resolve; });
 await page.route('http://localhost:8000/api/coach/athletes/11/rides/23/timeline/', async route => {
  await gate;
  await json(route, 200, {...samples, highlights: [{...highlight, start_seconds: 40}]});
 });

 await page.goto(baseURL + '/coaching/11/rides/23');
 const highlights = page.getByRole('region', {name: 'Ride highlights'});
 await expect(highlights.getByText('New all-time best', {exact: true})).toBeVisible();
 await expect(highlights.getByText('5 s power', {exact: true})).toBeVisible();
 await expect(highlights.getByText('+50 W vs. 450 W')).toBeVisible();
 await expect(highlights.getByRole('button', {name: /show.*effort on timeline/i})).toHaveCount(0);
 expect(calls).toContain('GET /api/coach/athletes/11/rides/23/');
 expect(calls.filter(call => call.includes('/api/activities/23'))).toEqual([]);

 release();
 const elapsed = page.getByRole('slider', {name: 'Elapsed time'});
 await highlights.getByRole('button', {name: 'Show 5 s power effort on timeline'}).click();
 await expect(page.getByRole('heading', {name: 'Ride timeline'})).toBeFocused();
 await expect(elapsed).toHaveAttribute('min', '40');
 await expect(elapsed).toHaveAttribute('max', '45');

 await page.goto(baseURL + '/coaching/11/rides/24');
 await expect(page.getByRole('heading', {name: 'Best efforts'})).toBeVisible();
 await expect(page.getByRole('region', {name: 'Ride highlights'})).toHaveCount(0);
});

test('a coach sees how the ride compares with the athlete’s usual rides @smoke', async ({page}) => {
 const comparison = {kind: 'outdoor', window_days: 365, metrics: [
  {metric: 'effort', value: 80, usual: 40, rides: 10, rides_below: 9, rides_above: 1},
  {metric: 'climbing', value: 200, usual: 500, rides: 10, rides_below: 2, rides_above: 7},
 ]};
 const calls = await installCoach(page, {
  21: rideDetail(21, 'Tempo', {source: 'fit', strava_id: null, coach_feedback: [], comparison}),
 });
 await page.goto(baseURL + '/coaching/11/rides/21');
 const section = page.getByRole('region', {name: 'Harder than 90% of your outdoor rides in the 12 months before this one'});
 await expect(section).toBeVisible();
 const effort = section.getByRole('listitem').filter({hasText: 'Relative effort'});
 await expect(effort).toContainText('80');
 await expect(effort).toContainText('Usual: 40 · 10 rides');
 const climbing = section.getByRole('listitem').filter({hasText: 'Climbing'});
 await expect(climbing).toContainText('200 m');
 await expect(climbing).toContainText('Less climbing than 70% of your outdoor rides in the 12 months before this one');
 await expect(climbing).toContainText('Usual: 500 m · 10 rides');
 await expect(section.getByRole('listitem')).toHaveCount(2);
 await expect(section.getByText('Moving time')).toHaveCount(0);
 await expect(page.getByLabel('Original FIT recording')).toHaveCount(0);
 expect(calls).toContain('GET /api/coach/athletes/11/rides/21/');
 expect(calls.filter(call => call.includes('/api/activities/21'))).toEqual([]);
});

test('the feedback list offers no ride page when the athlete hasn’t consented', async ({page}) => {
 await installCoach(page, {21: rideDetail(21, 'Tempo')}, false);
 await page.goto(baseURL + '/coaching/11');
 const region = page.getByRole('region', {name: 'Recent rides'});
 await region.locator('summary', {hasText: 'Tempo'}).click();
 await expect(region.getByText('Keep the cadence up.')).toBeVisible();
 await expect(region.getByRole('link', {name: /Open ride page/})).toHaveCount(0);
});
