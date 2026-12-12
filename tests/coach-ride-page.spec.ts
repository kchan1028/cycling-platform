// @covers frontend/src/pages/RideAnalysis.tsx
// @covers frontend/src/api/rideAnalysis.ts
// @covers frontend/src/components/CoachRideFeedback.tsx
// @covers frontend/src/components/CoachRoster.tsx
// @covers frontend/src/routes/AppRoutes.tsx
import {expect, test, type Page, type Route} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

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
async function installCoach(page: Page, rides: Record<number, ReturnType<typeof rideDetail>>, consent = true) {
 const calls: string[] = [];
 await page.route('http://localhost:8000/**', async route => {
  const request = route.request();
  const pathname = new URL(request.url()).pathname;
  calls.push(`${request.method()} ${pathname}`);
  if (pathname.endsWith('/auth/session/')) return json(route, 200, {user: {email: 'coach@example.com', username: 'coach', email_verified: true}, csrf_token: 'test'});
  const one = pathname.match(/^\/api\/coach\/athletes\/11\/rides\/(\d+)\/(timeline\/)?$/);
  if (one) return one[2] ? json(route, 200, timeline) : json(route, 200, rides[Number(one[1])]);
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
 await expect(page.getByText('No planned workout is linked to this ride.')).toBeVisible();
 expect(calls).toContain('POST /api/coach/athletes/11/rides/21/timeline/');
 expect(calls.filter(call => call.includes('/api/activities/21'))).toEqual([]);

 await page.getByRole('link', {name: 'Athlete calendar'}).click();
 await expect(page).toHaveURL(/\/coaching\/11$/);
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

test('a ride without Strava tells the coach only Strava rides have a timeline', async ({page}) => {
 const calls = await installCoach(page, {24: rideDetail(24, 'Uploaded ride', {source: 'fit', strava_id: null, coach_feedback: []})});
 await page.goto(baseURL + '/coaching/11/rides/24');
 await expect(page.getByRole('heading', {name: 'Uploaded ride', level: 1})).toBeVisible();
 await expect(page.getByText(/Only rides imported from Strava have a timeline you can open/)).toBeVisible();
 await expect(page.getByLabel('Original FIT recording')).toHaveCount(0);
 await expect(page.getByRole('button', {name: 'Load Strava timeline'})).toHaveCount(0);
 expect(calls.some(call => call.endsWith('/timeline/'))).toBe(false);
});

test('the feedback list offers no ride page when the athlete hasn’t consented', async ({page}) => {
 await installCoach(page, {21: rideDetail(21, 'Tempo')}, false);
 await page.goto(baseURL + '/coaching/11');
 const region = page.getByRole('region', {name: 'Recent rides'});
 await region.locator('summary', {hasText: 'Tempo'}).click();
 await expect(region.getByText('Keep the cadence up.')).toBeVisible();
 await expect(region.getByRole('link', {name: /Open ride page/})).toHaveCount(0);
});
