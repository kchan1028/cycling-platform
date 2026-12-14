// @covers frontend/src/pages/RideAnalysis.tsx
// @covers frontend/src/utils/chartFindings.ts
// @covers frontend/src/api/rideAnalysis.ts
import {expect, test, type Page, type Route} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const frontendDir = path.resolve(process.cwd(), 'frontend');
const signedInUser = {email: 'rider@example.com', username: 'rider', email_verified: true};
const dashboard = {
 athlete: {id: 7, name: 'Demo Athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete', distance_unit: 'km'},
 state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [],
 announcements: [],
};
const ride = {
 id: 441, source: 'strava', strava_id: 441, name: 'Hill race', is_race: true,
 started_at: '2026-12-09T20:00:00.000Z', duration_seconds: 3600, distance_km: 40, training_load: 90,
};

type Past = {
 days: number; rides: number; low_pct?: number; deeper_than: number;
 shallower_than?: number; lowest_pct: number | null;
};

let devServer: ChildProcess | undefined;
let baseURL = '';
let minimumKj = 5;
let capacityKj = 20;
let past: Past | undefined = {days: 90, rides: 3, deeper_than: 2, shallower_than: 1, lowest_pct: 15};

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

async function json(route: Route, body: unknown) {
 await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
}

function timeline() {
 const balance: {
  capacity_kj: number; cp_watts: number; minimum_kj: number; buckets: number[]; past?: Past;
 } = {capacity_kj: capacityKj, cp_watts: 240, minimum_kj: minimumKj, buckets: [18, 12, minimumKj]};
 if (past) balance.past = past;
 return {
  elapsed_seconds: 3600, bucket_seconds: 1200,
  series: {power: [{average: 280, low: 200, high: 420}]},
  intervals: [], best_efforts: {}, workout_name: null,
  w_prime_balance: balance,
 };
}

async function install(page: Page) {
 await page.route('http://localhost:8000/**', async route => {
  const pathname = new URL(route.request().url()).pathname;
  if (pathname === '/api/auth/session/') return json(route, {user: signedInUser, csrf_token: 'test'});
  if (pathname === '/api/activities/441/') return json(route, ride);
  if (pathname === '/api/activities/441/timeline/') return json(route, timeline());
  if (pathname.endsWith('/activities/')) return json(route, [ride]);
  if (pathname.includes('/dashboard/')) return json(route, dashboard);
  if (pathname.includes('/strava/status/')) return json(route, {connected: false});
  if (pathname.includes('/workouts/') || pathname.includes('/training-plans/') || pathname.includes('/workout-templates/')) return json(route, []);
  return json(route, {});
 });
}

function balancePanel(page: Page) {
 return page.getByRole('region', {name: 'Estimated W′ balance'});
}

test.beforeAll(async () => { await startVite(); });
test.afterAll(() => { devServer?.kill('SIGTERM'); });

test('shows how deep this ride’s W′ went against earlier modeled rides @smoke', async ({page}) => {
 minimumKj = 5;
 capacityKj = 20;
 past = {days: 90, rides: 3, deeper_than: 2, shallower_than: 1, lowest_pct: 15};
 await install(page);
 await page.goto(baseURL + '/activities/441');
 const panel = balancePanel(page);
 await expect(panel.getByRole('heading', {level: 2})).toHaveText('Used 15 of 20 kJ above critical power, down to 5 kJ');
 await expect(panel.getByText('Lowest balance 5 kJ · Starting capacity 20 kJ')).toBeVisible();
 await expect(panel.getByText('Lowest at 25% of W′: deeper than 2 of your 3 modeled rides in the previous 90 days (deepest 15%).')).toHaveCount(1);
 await expect(panel.getByText('not as deep')).toHaveCount(0);
 await expect(panel.getByText('level with')).toHaveCount(0);
});

test('shows a tie, the ranked percentage, no earlier rides, and stays quiet without a comparison', async ({page}) => {
 await install(page);
 const show = async (next: {minimum: number; capacity: number; past?: Past}, sentence: string) => {
  minimumKj = next.minimum;
  capacityKj = next.capacity;
  past = next.past;
  await page.goto(baseURL + '/activities/441');
  const panel = balancePanel(page);
  await expect(panel.getByText(`Lowest balance ${next.minimum} kJ · Starting capacity ${next.capacity} kJ`)).toBeVisible();
  await expect(panel.getByText(sentence)).toHaveCount(1);
 };

 await show({minimum: 5, capacity: 20, past: {days: 90, rides: 3, deeper_than: 3, shallower_than: 0, lowest_pct: 40}},
  'Lowest at 25% of W′: deeper than all 3 modeled rides in the previous 90 days.');
 await show({minimum: 5, capacity: 20, past: {days: 90, rides: 1, deeper_than: 0, shallower_than: 1, lowest_pct: 10}},
  'Lowest at 25% of W′: not as deep as your one modeled ride in the previous 90 days (deepest 10%).');
 await show({minimum: 5, capacity: 20, past: {days: 90, rides: 0, deeper_than: 0, lowest_pct: null}},
  'No modeled ride in the 90 days before this one to compare with. Races and rides with a planned workout are modeled once opened.');
 await show({minimum: 0, capacity: 20, past: {days: 90, rides: 1, deeper_than: 0, shallower_than: 0, lowest_pct: 0}},
  'Lowest at 0% of W′: level with your deepest modeled ride in the previous 90 days.');
 await show({minimum: 0, capacity: 20, past: {days: 90, rides: 3, deeper_than: 0, shallower_than: 1, lowest_pct: -5}},
  'Lowest at 0% of W′: level with 2 of your 3 modeled rides in the previous 90 days, with 1 going deeper (deepest -5%).');
 // 5.25 / 20 would round to 26.3%. The page shows the percentage the ranking used.
 await show({minimum: 5.25, capacity: 20, past: {days: 90, rides: 1, low_pct: 26.2, deeper_than: 0, shallower_than: 0, lowest_pct: 26.2}},
  'Lowest at 26.2% of W′: level with your deepest modeled ride in the previous 90 days.');
 await expect(balancePanel(page).getByText('26.3%')).toHaveCount(0);

 minimumKj = 9;
 capacityKj = 18;
 past = undefined;
 await page.goto(baseURL + '/activities/441');
 const panel = balancePanel(page);
 await expect(panel.getByText('Lowest balance 9 kJ · Starting capacity 18 kJ')).toBeVisible();
 await expect(panel.getByRole('heading', {level: 2})).toHaveText('Used 9 of 18 kJ above critical power, down to 9 kJ');
 await expect(panel.getByText(/modeled ride/)).toHaveCount(0);
 await expect(panel.getByText(/Lowest at /)).toHaveCount(0);
});
