// @covers frontend/src/components/BikeServiceCard.tsx
// @covers frontend/src/components/BikesPanel.tsx
// @covers frontend/src/pages/Today.tsx
// @covers frontend/src/api/bikes.ts
// @covers frontend/src/utils/calendarDates.ts
// @covers frontend/src/styles.css
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const frontendDir = path.resolve(process.cwd(), 'frontend');
const signedInUser = {email: 'rider@example.com', username: 'rider', email_verified: true};
const athlete = {
 id: 7, name: 'Demo Athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete',
 timezone: 'America/Los_Angeles', weight_kg: 70, weight_unit: 'kg', distance_unit: 'km',
};
const dashboard = {
 athlete,
 state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [],
 announcements: [],
};

const chain = {
 id: 4, kind: 'chain', name: '', installed_on: '2026-01-01', removed_on: null,
 limit_km: 3000, limit_hours: null, used_km: 3200, used_hours: 90, status: 'over' as const,
};
const cassette = {
 id: 5, kind: 'cassette', name: '', installed_on: '2026-01-01', removed_on: null,
 limit_km: 8000, limit_hours: null, used_km: 7400, used_hours: 90, status: 'near' as const,
};
const bike = {
 id: 3, name: 'Road bike', strava_gear_id: '', is_default: true, retired: false,
 km: 3200, hours: 90, rides: 40, parts: [chain, cassette], replaced: [] as unknown[],
};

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

function bikesBody() {
 return {bikes: [bike]};
}

async function stubApp(page: Page) {
 const limitPatches: unknown[] = [];
 await page.route('http://localhost:8000/**', async route => {
  const request = route.request();
  const url = new URL(request.url());
  const pathname = url.pathname;
  let status = 200;
  let body: unknown = {};
  if (pathname.endsWith('/auth/session/')) body = {user: signedInUser, csrf_token: 'test'};
  else if (pathname.endsWith('/dashboard/')) body = dashboard;
  else if (pathname.endsWith('/activities/')) body = [];
  else if (pathname.endsWith('/athletes/')) body = [athlete];
  else if (pathname.endsWith('/account/timezones/')) body = ['America/Los_Angeles', 'UTC'];
  else if (pathname.endsWith('/weekly-summary/')) body = {today: false, email: false, email_verified: true, health_consent: true, latest: null};
  else if (pathname.endsWith('/workout-reminders/')) body = {morning: false, evening: false, email: false, push: false, email_verified: true, push_public_key: ''};
  else if (pathname.endsWith('/my-coaches/')) body = {invitations: [], coaches: []};
  else if (pathname.endsWith('/shares/')) body = {links: []};
  else if (pathname.endsWith('/strava/status/') || pathname.endsWith('/garmin/status/')) body = {connected: false, configured: false};
  else if (pathname.endsWith('/bikes/service-reminders/')) {
   body = {reminders: [
    {part_id: chain.id, bike: bike.name, part: 'Chain', path: `/profile#bike-part-${chain.id}`,
     limits: [{metric: 'km', used: chain.used_km, limit: chain.limit_km, status: 'over'}]},
    {part_id: cassette.id, bike: bike.name, part: 'Cassette', path: `/profile#bike-part-${cassette.id}`,
     limits: [{metric: 'km', used: cassette.used_km, limit: cassette.limit_km, status: 'near'}]},
   ]};
  } else if (pathname.endsWith('/bikes/strava-gear/')) body = {gear: []};
  else if (pathname === '/api/bikes/' && request.method() === 'GET') body = bikesBody();
  else if (pathname === `/api/bikes/${bike.id}/parts/${chain.id}/` && request.method() === 'PATCH') {
   const sent = request.postDataJSON() as {limit_km: number | null; limit_hours: number | null};
   limitPatches.push(sent);
   chain.limit_km = sent.limit_km ?? chain.limit_km;
   chain.limit_hours = sent.limit_hours;
   chain.status = 'ok';
   body = bikesBody();
  } else if (request.method() !== 'GET') {
   status = 404;
   body = {detail: `Unhandled ${request.method()} ${pathname}`};
  }
  await route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body)});
 });
 return {limitPatches};
}

test.beforeAll(async () => {
 await startVite();
});

test.afterAll(() => {
 devServer?.kill('SIGTERM');
});

test('Today shows service due and soon, and the part link opens Profile to edit the limit @smoke', async ({page}) => {
 const {limitPatches} = await stubApp(page);
 await page.goto(baseURL + '/today');
 await expect(page.getByRole('heading', {name: /^Good (morning|afternoon|evening), Demo\.$/})).toBeVisible();
 const service = page.getByRole('region', {name: 'Bike service'});
 await expect(service.getByRole('link', {name: 'Road bike · Chain'})).toBeVisible();
 await expect(service).toContainText('Road bike · Chain · Service due (3200 of 3000 km)');
 await expect(service).toContainText('Road bike · Cassette · Service soon (7400 of 8000 km)');

 await service.getByRole('link', {name: 'Road bike · Chain'}).click();
 await expect(page).toHaveURL(/\/profile#bike-part-4$/);
 await expect(page.getByRole('heading', {name: 'Bikes and parts'})).toBeVisible();
 const part = page.locator('#bike-part-4');
 const installed = await page.evaluate(day => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, {month: 'short', day: 'numeric', year: 'numeric'}), chain.installed_on);
 await expect(part).toContainText(`since ${installed}`);
 await expect(part).not.toContainText(chain.installed_on);
 await expect(part).toContainText('3200 of 3000 km');
 await expect(part).toContainText('Past its limit');
 const nameField = page.getByLabel('New bike');
 await nameField.scrollIntoViewIfNeeded();
 const labelBox = (await page.locator('label.bike-add-name').boundingBox())!;
 const fieldBox = (await nameField.boundingBox())!;
 expect(fieldBox.y).toBeGreaterThan(labelBox.y + 8);

 await part.getByRole('button', {name: 'Edit limits'}).click();
 const form = page.getByRole('form', {name: 'Edit service limits for Chain'});
 await form.getByLabel('Limit (km)').fill('5000');
 await form.getByRole('button', {name: 'Save limits'}).click();

 await expect(part).toContainText('3200 of 5000 km');
 await expect(part).toContainText('OK');
 expect(limitPatches).toEqual([{limit_km: 5000, limit_hours: null}]);
});
