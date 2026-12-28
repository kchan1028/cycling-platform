// A rider sets their threshold heart rate in Profile and sees the zones it gives.
// @covers frontend/src/components/HeartRateZoneField.tsx
// @covers frontend/src/pages/Profile.tsx
// @covers backend/training/services/rider_heart_rate_zones.py
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const frontendDir = path.resolve(process.cwd(), 'frontend');
const NONE = {source: null, threshold_hr: null, zones: [], confirmed: false};
const OWN = {source: 'rider', threshold_hr: 165, confirmed: false, zones: [
 {zone: 'Z1', min: 0, max: 133}, {zone: 'Z2', min: 134, max: 148}, {zone: 'Z3', min: 149, max: 164},
 {zone: 'Z4', min: 165, max: 174}, {zone: 'Z5', min: 175, max: null}]};
const STRAVA = {source: 'strava', threshold_hr: null, confirmed: false, zones: [
 {zone: 'Z1', min: 0, max: 120}, {zone: 'Z2', min: 121, max: null}]};
const dashboard = {
 athlete: {id: 7, name: 'Demo Athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete'},
 state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [], announcements: [],
};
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
  env: {...process.env, BROWSER: 'none', VITE_API_BASE_URL: 'http://localhost:8000/api'}});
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

// Returns the profile changes sent. A save replies as the server does: the zones follow the threshold.
async function stubApp(page: Page, zones: object) {
 const saves: Record<string, unknown>[] = [];
 let athlete: Record<string, unknown> = {...dashboard.athlete, weight_kg: 70, timezone: 'UTC', heart_rate_zones: zones};
 await page.route('http://localhost:8000/**', route => {
  const {pathname} = new URL(route.request().url());
  if (pathname.endsWith('/athletes/7/')) {
   const {threshold_hr, ...rest} = route.request().postDataJSON();
   saves.push({...rest, ...(threshold_hr === undefined ? {} : {threshold_hr})});
   athlete = {...athlete, ...rest, ...(threshold_hr === undefined ? {} : {heart_rate_zones: threshold_hr ? OWN : NONE})};
   return route.fulfill({contentType: 'application/json', body: JSON.stringify(athlete)});
  }
  const json = pathname.endsWith('/auth/session/')
   ? {authenticated: true, csrf_token: 'token', user: {email: 'rider@example.com', username: 'rider', email_verified: true, health_consent: true}}
   : pathname.endsWith('/strava/status/') ? {connected: false}
   : pathname.endsWith('/dashboard/') ? dashboard
   : pathname.endsWith('/athletes/') ? [athlete]
   : pathname.endsWith('/activities/') || pathname.endsWith('/workouts/') ? [] : null;
  return json === null ? route.fulfill({status: 404, contentType: 'application/json', body: '{"detail":"Not stubbed"}'})
   : route.fulfill({contentType: 'application/json', body: JSON.stringify(json)});
 });
 return saves;
}

test('a rider enters a threshold, sees five zones, and can remove it', async ({page}) => {
 const saves = await stubApp(page, NONE);
 await page.goto(`${baseURL}/profile`);
 const threshold = page.getByLabel('Threshold heart rate (bpm, optional)');
 const zones = page.getByRole('list', {name: 'Heart-rate zones'});
 await expect(threshold).toHaveValue('');
 await expect(zones).toHaveCount(0);
 await expect(page.getByText('heart-rate workout targets stay off')).toBeVisible();

 await threshold.fill('165');
 await page.getByRole('button', {name: 'Save changes'}).click();
 await expect(zones.getByRole('listitem')).toHaveText(
  ['Z1 under 134 bpm', 'Z2 134–148 bpm', 'Z3 149–164 bpm', 'Z4 165–174 bpm', 'Z5 175 bpm and over']);
 expect(saves[0].threshold_hr).toBe(165);

 await threshold.fill('');
 await page.getByRole('button', {name: 'Save changes'}).click();
 await expect(zones).toHaveCount(0);
 expect(saves[1].threshold_hr).toBeNull();
});

test('saving other details leaves the zones alone', async ({page}) => {
 const saves = await stubApp(page, OWN);
 await page.goto(`${baseURL}/profile`);
 await expect(page.getByLabel('Threshold heart rate (bpm, optional)')).toHaveValue('165');
 await page.getByLabel('Display name').fill('New Name');
 await page.getByRole('button', {name: 'Save changes'}).click();
 await expect(page.getByText('Your profile has been saved.')).toBeVisible();
 expect(saves[0].name).toBe('New Name');
 expect(saves[0]).not.toHaveProperty('threshold_hr');
});

test('zones from Strava are named as such, and the form fits a phone', async ({page}) => {
 await page.setViewportSize({width: 360, height: 800});
 await stubApp(page, STRAVA);
 await page.goto(`${baseURL}/profile`);
 await expect(page.getByText('Your heart-rate zones from Strava.')).toBeVisible();
 await expect(page.getByText('heart-rate workout targets stay off')).toHaveCount(0);
 await expect(page.getByLabel('Threshold heart rate (bpm, optional)')).toHaveValue('');
 expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});
