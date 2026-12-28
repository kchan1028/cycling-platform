// @covers frontend/src/components/PersonalAccessPanel.tsx
// @covers frontend/src/components/PrivacyPanel.tsx
import {expect, test, type Page, type Route} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const frontendDir = path.resolve(process.cwd(), 'frontend');
const athlete = {
 id: 7, name: 'Demo Athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete',
 weight_kg: 70, weight_unit: 'kg', distance_unit: 'km', timezone: 'UTC', home_location: '',
};
const expiresAt = '2027-03-14T15:00:00.000Z';
let devServer: ChildProcess | undefined;
let baseURL = '';

type TokenStatus = {eligible: boolean; expires_at: string | null};
type Posted = {password: unknown; csrf: string | undefined};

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

function json(route: Route, body: unknown, status = 200) {
 return route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body)});
}

async function openProfile(page: Page, options: {
 status: TokenStatus;
 statusError?: string;
 holdStatus?: Promise<void>;
 create?: (password: unknown) => {status: number; body: unknown};
 posts: Posted[];
 deletes: string[];
}) {
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  const method = route.request().method();
  if (url.includes('/account/personal-access-token/')) {
   if (method === 'GET') {
    if (options.holdStatus) await options.holdStatus;
    if (options.statusError) return json(route, {detail: options.statusError}, 500);
    return json(route, options.status);
   }
   if (method === 'POST') {
    const body = route.request().postDataJSON() as {password?: unknown};
    options.posts.push({password: body.password, csrf: route.request().headers()['x-csrftoken']});
    const created = options.create?.(body.password) ?? {status: 500, body: {detail: 'Missing create handler.'}};
    return json(route, created.body, created.status);
   }
   if (method === 'DELETE') {
    options.deletes.push(route.request().headers()['x-csrftoken'] ?? '');
    return route.fulfill({status: 204});
   }
  }
  if (url.includes('/auth/session/')) return json(route, {user: {email: 'rider@example.com', username: 'rider', email_verified: true,
   health_consent: true, coach_route_sharing: false}, csrf_token: 'test'});
  if (url.includes('/strava/status/')) return json(route, {connected: false});
  if (url.includes('/account/timezones/')) return json(route, ['UTC']);
  if (url.includes('/athletes/')) return json(route, [athlete]);
  if (url.includes('/my-coaches/')) return json(route, {invitations: [], coaches: []});
  if (url.includes('/dashboard/')) return json(route, {athlete, state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
   recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
   upcoming: [], announcements: []});
  return json(route, url.includes('/performance/') ? {} : []);
 });
 await page.goto(baseURL + '/profile');
}

function panel(page: Page) {
 return page.getByRole('region', {name: 'Privacy & data'}).getByRole('region', {name: 'Personal access token'});
}

test.beforeAll(async () => { await startVite(); });
test.afterAll(() => { devServer?.kill('SIGTERM'); });

test('an eligible rider creates a token, copies it once, and revokes it @smoke', async ({page}) => {
 let releaseStatus: () => void = () => {};
 const holdStatus = new Promise<void>(resolve => { releaseStatus = resolve; });
 const posts: Posted[] = [];
 const deletes: string[] = [];
 await openProfile(page, {
  status: {eligible: true, expires_at: null},
  holdStatus,
  posts,
  deletes,
  create: () => ({status: 201, body: {token: 'siq_7_created-token-value-shown-once', expires_at: expiresAt}}),
 });
 const access = panel(page);
 await expect(access.getByRole('status').filter({hasText: 'Checking token status…'})).toBeVisible();
 releaseStatus();
 await expect(access.getByRole('status').filter({hasText: 'No active token.'})).toBeVisible();
 await expect(access).toContainText('Tokens expire after 90 days. Creating a new token replaces the old one.');
 await expect(access).toContainText('Authorization: Bearer YOUR_TOKEN');
 await expect(access).toContainText('http://localhost:8000/api/account/personal-data/');
 await access.getByLabel('Current password for token', {exact: true}).fill('correct-horse');
 await access.getByRole('button', {name: 'Create token'}).click();
 const revealed = access.getByLabel('Copy your token now. It’s shown only once.');
 await expect(revealed).toHaveValue('siq_7_created-token-value-shown-once');
 await expect(access.getByLabel('Current password for token', {exact: true})).toHaveValue('');
 const shownExpiry = await page.evaluate(iso => new Date(iso).toLocaleDateString(undefined, {month: 'short', day: 'numeric', year: 'numeric'}), expiresAt);
 await expect(access.getByRole('status').filter({hasText: 'Token expires'})).toHaveText(`Token expires ${shownExpiry}.`);
 await expect(access.getByRole('button', {name: 'Replace token'})).toBeVisible();
 expect(posts).toEqual([{password: 'correct-horse', csrf: 'test'}]);
 await access.getByRole('button', {name: 'Hide token'}).click();
 await expect(revealed).toHaveCount(0);
 await access.getByRole('button', {name: 'Revoke token'}).click();
 await expect(access.getByRole('status').filter({hasText: 'No active token.'})).toBeVisible();
 await expect(access.getByRole('button', {name: 'Create token'})).toBeVisible();
 await expect(access.getByRole('button', {name: 'Revoke token'})).toHaveCount(0);
 expect(deletes).toEqual(['test']);
});

test('a wrong password and a lockout stay on the panel and do not reveal a token', async ({page}) => {
 const posts: Posted[] = [];
 let attempt = 0;
 await openProfile(page, {
  status: {eligible: true, expires_at: expiresAt},
  posts,
  deletes: [],
  create: () => {
   attempt += 1;
   return attempt === 1
    ? {status: 400, body: {detail: 'Your password is incorrect.'}}
    : {status: 429, body: {detail: 'Too many attempts. Wait a few minutes and try again.'}};
  },
 });
 const access = panel(page);
 const shownExpiry = await page.evaluate(iso => new Date(iso).toLocaleDateString(undefined, {month: 'short', day: 'numeric', year: 'numeric'}), expiresAt);
 await expect(access.getByRole('status').filter({hasText: 'Token expires'})).toHaveText(`Token expires ${shownExpiry}.`);
 await access.getByLabel('Current password for token', {exact: true}).fill('nope');
 await access.getByRole('button', {name: 'Replace token'}).click();
 await expect(access.getByRole('alert')).toHaveText('Your password is incorrect.');
 await expect(access.getByLabel('Copy your token now. It’s shown only once.')).toHaveCount(0);
 await access.getByLabel('Current password for token', {exact: true}).fill('still-nope');
 await access.getByRole('button', {name: 'Replace token'}).click();
 await expect(access.getByRole('alert')).toHaveText('Too many attempts. Wait a few minutes and try again.');
 await expect(access.getByRole('status').filter({hasText: 'Token expires'})).toHaveText(`Token expires ${shownExpiry}.`);
 expect(posts.map(post => post.password)).toEqual(['nope', 'still-nope']);
});

test('a birth year that does not confirm 18 hides token controls', async ({page}) => {
 await openProfile(page, {status: {eligible: false, expires_at: null}, posts: [], deletes: []});
 const access = panel(page);
 await expect(access).toContainText('Available when your account’s birth year confirms you’re at least 18.');
 await expect(access.getByLabel('Current password for token')).toHaveCount(0);
 await expect(access.getByRole('button', {name: 'Create token'})).toHaveCount(0);
 await expect(access.getByRole('button', {name: 'Revoke token'})).toHaveCount(0);
});

test('a failed status check shows an alert and no token form', async ({page}) => {
 await openProfile(page, {
  status: {eligible: true, expires_at: null},
  statusError: 'Could not check token status.',
  posts: [],
  deletes: [],
 });
 const access = panel(page);
 await expect(access.getByRole('alert')).toHaveText('Could not check token status.');
 await expect(access.getByLabel('Current password for token')).toHaveCount(0);
 await expect(access.getByText('No active token.')).toHaveCount(0);
});
