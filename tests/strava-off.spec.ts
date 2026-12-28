// The signed-in app built with Strava turned off (VITE_STRAVA_ENABLED), as accounts first launch.
// @covers frontend/src/features.ts
// @covers frontend/src/pages/Today.tsx
// @covers frontend/src/pages/Activities.tsx
// @covers frontend/src/pages/Profile.tsx
// @covers frontend/src/pages/learn/guideContent.ts
// @covers frontend/src/auth/auth.tsx
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const frontendDir = path.resolve(process.cwd(), 'frontend');
const dashboard = {
 athlete: {id: 7, name: 'Demo Athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete'},
 state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [], announcements: [],
};
const ride = (id: number, source: string) => ({id, name: `${source} ride`, source, started_at: '2026-06-14T15:30:00Z',
 duration_seconds: 5400, distance_km: 42.2, avg_power: 198, normalized_power: 214, avg_hr: 142, avg_cadence: 88, training_load: 86});

let devServer: ChildProcess | undefined;
let baseURL = '';

function freePort(): Promise<number> {
 return new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
   const {port} = server.address() as net.AddressInfo;
   server.close(error => error ? reject(error) : resolve(port));
  });
 });
}

test.beforeAll(async () => {
 const port = await freePort();
 const url = `http://127.0.0.1:${port}`;
 let log = '';
 const child = spawn(process.execPath, [
  path.join(frontendDir, 'node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', String(port), '--strictPort',
 ], {cwd: frontendDir, stdio: ['ignore', 'pipe', 'pipe'],
  env: {...process.env, BROWSER: 'none', VITE_API_BASE_URL: 'http://localhost:8000/api', VITE_STRAVA_ENABLED: 'false'}});
 devServer = child;
 child.stdout?.on('data', chunk => { log += chunk; });
 child.stderr?.on('data', chunk => { log += chunk; });
 const deadline = Date.now() + 20_000;
 while (Date.now() < deadline) {
  if (child.exitCode != null) throw new Error(`Vite exited early\n${log}`);
  try {
   if ((await fetch(url)).ok) { baseURL = url; return; }
  } catch {
   // Not accepting connections yet.
  }
  await new Promise(resolve => setTimeout(resolve, 200));
 }
 throw new Error(`Vite did not start\n${log}`);
});
test.afterAll(() => { devServer?.kill('SIGTERM'); });

async function stubApp(page: Page, {connected = false, rides = [ride(41, 'fit')], signedIn = true} = {}) {
 await page.route('http://localhost:8000/**', route => {
  const {pathname} = new URL(route.request().url());
  const json = pathname.endsWith('/auth/session/')
   ? {authenticated: signedIn, csrf_token: 'token', user: signedIn ? {email: 'rider@example.com', username: 'rider', email_verified: true, health_consent: true} : null}
   : pathname.endsWith('/strava/status/') ? {connected, history_pending: false, strava_athlete_id: connected ? 99 : null}
   : pathname.endsWith('/dashboard/') ? dashboard
   : pathname.endsWith('/activities/') ? rides
   : pathname.endsWith('/athletes/') ? [{...dashboard.athlete, weight_kg: 70}]
   : pathname.endsWith('/workouts/') ? [] : null;
  return json === null ? route.fulfill({status: 404, contentType: 'application/json', body: '{"detail":"Not stubbed"}'})
   : route.fulfill({contentType: 'application/json', body: JSON.stringify(json)});
 });
}

test('Today offers the FIT upload and no Strava connection', async ({page}) => {
 await stubApp(page);
 await page.goto(`${baseURL}/today`);
 await expect(page.getByRole('heading', {name: 'Add your training data'})).toBeVisible();
 await expect(page.getByRole('button', {name: 'Upload FIT file'})).toBeVisible();
 await expect(page.getByRole('main')).not.toContainText('Strava');
});

test('Activities shows FIT import, no Strava buttons and no Strava filter', async ({page}) => {
 await stubApp(page);
 await page.goto(`${baseURL}/activities`);
 await expect(page.getByRole('heading', {name: 'Import ride history from FIT files'})).toBeVisible();
 await expect(page.getByText('fit ride')).toBeVisible();
 await expect(page.getByRole('main')).not.toContainText('Strava');
});

test('a rider who is already connected can disconnect but not sync', async ({page}) => {
 await stubApp(page, {connected: true, rides: [ride(41, 'strava')]});
 await page.goto(`${baseURL}/activities`);
 const connection = page.getByRole('group', {name: 'Strava connection'});
 await expect(connection.getByRole('button')).toHaveText(['Disconnect']);
 await expect(page.getByText('strava ride')).toBeVisible();   // rides already imported stay, and can be filtered
 await expect(page.getByRole('main')).toContainText('FIT File');
 await expect(page.getByText('Strava', {exact: true}).first()).toBeAttached();
 await page.goto(`${baseURL}/today`);
 await expect(page.getByRole('button', {name: 'Disconnect', exact: true})).toBeVisible();
 await expect(page.getByRole('button', {name: /Sync Strava/})).toHaveCount(0);
});

test('Profile shows the Strava connection only to a rider who has one', async ({page}) => {
 await stubApp(page);
 await page.goto(`${baseURL}/profile`);
 await expect(page.getByRole('heading', {name: 'Privacy & data'})).toBeVisible();
 await expect(page.getByRole('main')).not.toContainText('Strava');
 await page.unrouteAll();
 await stubApp(page, {connected: true});
 await page.reload();
 await expect(page.getByRole('heading', {name: 'Strava connection'})).toBeVisible();
 await expect(page.getByRole('button', {name: 'Manage connection'})).toBeVisible();
});

test('the first guide explains FIT files and the sign-in page does not mention Strava', async ({page}) => {
 await stubApp(page);
 await page.goto(`${baseURL}/learn/bring-in-rides`);
 await expect(page.getByText('On Today, choose Upload FIT file and pick that file.')).toBeVisible();
 await expect(page.getByRole('main')).not.toContainText('Strava');
 await page.unrouteAll();
 await stubApp(page, {signedIn: false});
 await page.goto(`${baseURL}/login`);
 await expect(page.getByRole('button', {name: 'Log in', exact: true})).toBeVisible();
 await expect(page.getByRole('main')).not.toContainText('Strava');
});
