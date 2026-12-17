import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

// @covers frontend/src/pages/Activities.tsx
// @covers frontend/src/utils/rideDataStatus.ts
// @covers frontend/src/pages/RideAnalysis.tsx
const frontendDir = path.resolve(process.cwd(), 'frontend');
const athlete = {
 id: 7, name: 'Demo Athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete',
 weight_kg: 70, weight_unit: 'kg', distance_unit: 'km', timezone: 'UTC', home_location: '',
};
const ride = (id: number, name: string, source = 'strava') => ({
 id, name, source, sport_type: 'Ride', strava_id: source === 'strava' ? 1000 + id : null,
 started_at: `2026-12-${String(id).padStart(2, '0')}T08:00:00Z`, duration_seconds: 3600, distance_km: 30,
 avg_power: null, normalized_power: null, avg_hr: null, avg_cadence: null, training_load: 50, is_indoor: false, is_race: false,
 coach_feedback: [], reply_coach_ids: [], fueling: null,
});
const rides = [ride(1, 'Queued ride'), ride(2, 'Unanalysed ride'), ride(3, 'Manual entry'), ride(4, 'No power ride'),
 ride(5, 'Old outdoor ride'), ride(6, 'Full ride', 'fit')];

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
  path.join(frontendDir, 'node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', String(port), '--strictPort',
 ], {cwd: frontendDir, stdio: ['ignore', 'pipe', 'pipe'], env: {...process.env, BROWSER: 'none'}});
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

async function install(page: Page, {statusFails = false, refreshFails = false} = {}) {
 const retried: string[] = [];
 let analysed = false;
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  const json = (body: unknown, status = 200) => route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body)});
  if (url.includes('/auth/session/')) return json({user: {email: 'rider@example.com', username: 'rider', email_verified: true,
   health_consent: true}, csrf_token: 'test'});
  if (url.includes('/activities/data-status/')) {
   if (statusFails || (refreshFails && analysed)) return json({detail: 'down'}, 500);
   return json({waiting_to_import: 1, rides: {
    1: {state: 'queued', attempts: 1},
    2: analysed ? {state: 'complete', missing: [], unknown: []} : {state: 'retry', reason: 'not_analysed'},
    3: {state: 'needs_fit', reason: 'strava_unavailable'},
    4: {state: 'missing', missing: ['power'], unknown: []},
    5: {state: 'unknown', missing: [], unknown: ['gps']},
    6: {state: 'complete', missing: [], unknown: []},
   }});
  }
  if (url.includes('/best-efforts/')) {
   retried.push(url);
   analysed = true;
   return json({has_efforts: true, unavailable: false, denied: false});
  }
  if (url.includes('/timeline/')) return json({detail: 'Strava has no recording for this ride.'}, 404);
  if (url.includes('/activities/duplicates/')) return json({pairs: [], decided: []});
  if (/\/activities\/\d+\/$/.test(url)) return json({...rides[2], highlights: [], climb_efforts: [], saved_recording: null,
   share: {can_share: false, reason: 'strava'}});
  if (url.endsWith('/activities/')) return json(rides);
  if (url.includes('/strava/status/')) return json({connected: true});
  if (url.includes('/athletes/')) return json([athlete]);
  if (url.includes('/my-coaches/')) return json({invitations: [], coaches: []});
  if (url.includes('/dashboard/')) return json({athlete, state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
   recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
   upcoming: [], announcements: []});
  return json(url.includes('/performance/') ? {} : []);
 });
 return retried;
}

test.beforeAll(async () => { await startVite(); });
test.afterAll(() => { devServer?.kill('SIGTERM'); });

test('a rider filters rides by analysis status and retries one', async ({page}) => {
 const retried = await install(page);
 await page.goto(baseURL + '/activities');
 const log = page.getByRole('region', {name: /Activities/});
 await expect(log).toContainText('Waiting for analysis. Tried 1 time, trying again soon.');
 await expect(log).toContainText('Strava has no recording for this ride. Add its original FIT file.');
 await expect(log).toContainText('No power recorded.');
 await expect(log).toContainText('Not known whether GPS was recorded.');
 await expect(page.getByText('1 new Strava ride is waiting to be imported and analysed.')).toBeVisible();

 const status = log.getByLabel('Analysis status');
 await status.selectOption({label: 'No power recorded'});
 await expect(log.getByRole('heading', {name: 'Activities (1)'})).toBeVisible();
 await expect(log.getByRole('link', {name: 'No power ride'})).toBeVisible();

 await status.selectOption({label: 'Can be retried'});
 await expect(log.getByRole('link', {name: 'Unanalysed ride'})).toBeVisible();
 await log.getByRole('button', {name: 'Retry analysis'}).click();
 await expect.poll(() => retried.length).toBe(1);
 // Analysed now, so it leaves the "can be retried" list.
 await expect(log.getByText('No activities match these filters.')).toBeVisible();

 await status.selectOption({label: 'Needs its FIT file'});
 await log.getByRole('link', {name: 'Add FIT file'}).click();
 await expect(page).toHaveURL(/\/activities\/3\?fit=1$/);
 await expect(page.getByLabel('Original FIT recording')).toBeVisible();
});

test('the list still works when the analysis status fails to load', async ({page}) => {
 await install(page, {statusFails: true});
 await page.goto(baseURL + '/activities');
 const log = page.getByRole('region', {name: /Activities/});
 await expect(log.getByRole('status').filter({hasText: 'Couldn’t load why ride data is missing'})).toBeVisible();
 await expect(log.getByLabel('Analysis status')).toBeDisabled();
 await expect(log.getByRole('heading', {name: 'Activities (6)'})).toBeVisible();
});

test('a failed refresh drops the earlier statuses and turns the filter off', async ({page}) => {
 await install(page, {refreshFails: true});
 await page.goto(baseURL + '/activities');
 const log = page.getByRole('region', {name: /Activities/});
 await log.getByLabel('Analysis status').selectOption({label: 'Can be retried'});
 await log.getByRole('button', {name: 'Retry analysis'}).click();
 await expect(log.getByRole('status').filter({hasText: 'Couldn’t load why ride data is missing'})).toBeVisible();
 await expect(log.getByLabel('Analysis status')).toBeDisabled();
 await expect(log.getByRole('heading', {name: 'Activities (6)'})).toBeVisible();
 await expect(log.getByText('Waiting for analysis.', {exact: false})).toHaveCount(0);
});
