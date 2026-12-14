import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

// @covers frontend/src/components/PrivacyPanel.tsx
const frontendDir = path.resolve(process.cwd(), 'frontend');
const athlete = {
 id: 7, name: 'Demo Athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete',
 weight_kg: 70, weight_unit: 'kg', distance_unit: 'km', timezone: 'UTC', home_location: '',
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

// The session is read on load; later refreshes of the Strava status fail, so the
// panel has to show the setting the server confirmed rather than wait for a refresh.
async function install(page: Page, sharingCalls: unknown[]) {
 let stravaReads = 0;
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  const json = (body: unknown, status = 200) => route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body)});
  if (url.includes('/auth/session/')) return json({user: {email: 'rider@example.com', username: 'rider', email_verified: true,
   health_consent: true, coach_route_sharing: false}, csrf_token: 'test'});
  if (url.includes('/account/coach-route-sharing/')) {
   const body = route.request().postDataJSON() as {share: boolean};
   sharingCalls.push(body);
   return json({coach_route_sharing: body.share});
  }
  if (url.includes('/strava/status/')) return (stravaReads += 1) === 1 ? json({connected: false}) : json({detail: 'down'}, 500);
  if (url.includes('/account/timezones/')) return json(['UTC']);
  if (url.includes('/athletes/')) return json([athlete]);
  if (url.includes('/my-coaches/')) return json({invitations: [], coaches: []});
  if (url.includes('/dashboard/')) return json({athlete, state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
   recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
   upcoming: [], announcements: []});
  return json(url.includes('/performance/') ? {} : []);
 });
}

test.beforeAll(async () => { await startVite(); });
test.afterAll(() => { devServer?.kill('SIGTERM'); });

test('an athlete shares route maps with their coach and stops again @smoke', async ({page}) => {
 const calls: unknown[] = [];
 await install(page, calls);
 await page.goto(baseURL + '/profile');
 const privacy = page.getByRole('region', {name: 'Privacy & data'});
 await expect(privacy).toContainText('Route maps: only you see them');
 await privacy.getByRole('button', {name: 'Share my route maps with my coach'}).click();
 await expect(privacy).toContainText('Route maps: shared with your coaches');
 await privacy.getByRole('button', {name: 'Stop sharing route maps'}).click();
 await expect(privacy).toContainText('Route maps: only you see them');
 expect(calls).toEqual([{share: true}, {share: false}]);
});
