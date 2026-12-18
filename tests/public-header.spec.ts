// @covers frontend/src/public/components.tsx
// @covers frontend/src/public/pages/HomePage.tsx
// @covers frontend/src/public/public.css
// @covers frontend/src/features.ts
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const frontendDir = path.resolve(process.cwd(), 'frontend');
const signedInUser = {email: 'rider@example.com', username: 'rider', email_verified: true};

let devServer: ChildProcess | undefined;
let baseURL = '';
// Accounts exist only on localhost and 127.0.0.1. This host still resolves
// here, so the public site can be opened with accounts switched off.
let offAccountsServer: ChildProcess | undefined;
let offAccountsURL = '';
let offAccountsReady: Promise<void> | undefined;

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

// `pageHost` can differ from the address Vite binds. accounts-off.localhost
// resolves to loopback in the browser, and it is not a host where accounts are
// offered. Readiness is probed on the bound address, since Node's resolver may
// not resolve wildcard .localhost names.
async function startVite(listenHost: string, pageHost = listenHost): Promise<{child: ChildProcess; url: string}> {
 const port = await freePort();
 const url = `http://${pageHost}:${port}`;
 const probeURL = `http://${listenHost}:${port}`;
 let log = '';
 const child = spawn(process.execPath, [
  path.join(frontendDir, 'node_modules/vite/bin/vite.js'),
  '--host', listenHost,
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
    const response = await fetch(probeURL);
    if (response.ok) return {child, url};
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

function ensureOffAccountsServer(): Promise<void> {
 if (offAccountsURL) return Promise.resolve();
 if (!offAccountsReady) {
  offAccountsReady = startVite('127.0.0.1', 'accounts-off.localhost').then(started => {
   offAccountsServer = started.child;
   offAccountsURL = started.url;
  }).catch(error => {
   offAccountsReady = undefined;
   throw error;
  });
 }
 return offAccountsReady;
}

test.beforeAll(async () => {
 const started = await startVite('127.0.0.1');
 devServer = started.child;
 baseURL = started.url;
});

test.afterAll(() => {
 devServer?.kill('SIGTERM');
 offAccountsServer?.kill('SIGTERM');
});

// The public header asks the API origin directly. Everything except the session
// check fails closed so the signed-in app stays on its demo data.
async function stubApi(page: Page, session: {status: number; body: unknown} | {abort: true}) {
 await page.route('http://localhost:8000/**', async route => {
  if (!route.request().url().includes('/auth/session/')) {
   await route.fulfill({status: 404, contentType: 'application/json', body: '{}'});
   return;
  }
  if ('abort' in session) {
   await route.abort('failed');
   return;
  }
  await route.fulfill({
   status: session.status,
   contentType: 'application/json',
   body: JSON.stringify(session.body),
  });
 });
}

function publicHeader(page: Page) {
 return page.locator('header.site-header');
}

// The header reports the session check's result in data-session, so
// signed-out assertions only run after the app has processed the response.
async function settleAfterSession(page: Page) {
 await expect(publicHeader(page)).toHaveAttribute('data-session', 'signed-out');
}

test('a signed-in visit to the public home opens the dashboard @smoke', async ({page}) => {
 await stubApi(page, {status: 200, body: {user: signedInUser, csrf_token: 'test'}});

 await page.goto(baseURL + '/');
 await expect(page).toHaveURL(/\/today$/);
 await expect(page.getByText('Signed in as').locator('strong')).toHaveText('rider@example.com');
 await expect(publicHeader(page)).toHaveCount(0);

 await page.goto(baseURL + '/tools/');
 await expect(publicHeader(page).getByRole('link', {name: 'Dashboard'})).toBeVisible();
 await publicHeader(page).getByRole('link', {name: 'SurgeIQ Lab home'}).click();
 await expect(page).toHaveURL(/\/today$/);
 await page.goBack();
 await expect(page).toHaveURL(/\/tools\/$/);
 await expect(page.getByRole('heading', {name: 'Cycling Training Tools'})).toBeVisible();
});

test('a signed-in rider sees Dashboard on other public pages @smoke', async ({page}) => {
 await stubApi(page, {status: 200, body: {user: signedInUser, csrf_token: 'test'}});

 await page.goto(baseURL + '/tools/');
 const dashboard = publicHeader(page).getByRole('link', {name: 'Dashboard'});
 await expect(dashboard).toBeVisible();
 await expect(dashboard).toHaveAttribute('href', '/today');
 await expect(publicHeader(page).getByRole('link', {name: 'Log in'})).toHaveCount(0);
 await expect(page).toHaveURL(/\/tools\/$/);
 await expect(page.getByRole('heading', {name: 'Cycling Training Tools'})).toBeVisible();

 await dashboard.click();
 await expect(page).toHaveURL(/\/today$/);
 await expect(page.getByText('Signed in as').locator('strong')).toHaveText('rider@example.com');
 await expect(publicHeader(page)).toHaveCount(0);
});

test('a rider who is not signed in keeps the public pages and the Log in link', async ({page}) => {
 await stubApi(page, {status: 200, body: {user: null, csrf_token: 'test'}});

 const session = page.waitForResponse(response =>
  response.url().includes('/auth/session/') && response.request().method() === 'GET');
 await page.goto(baseURL + '/');
 expect((await session).ok()).toBe(true);
 await settleAfterSession(page);
 await expect(page).toHaveURL(baseURL + '/');
 await expect(page.getByRole('heading', {name: 'Your cycling stats. Free.'})).toBeVisible();
 await expect(publicHeader(page).getByRole('link', {name: 'Log in'})).toBeVisible();
 await expect(publicHeader(page).getByRole('link', {name: 'Dashboard'})).toHaveCount(0);

 const toolsSession = page.waitForResponse(response =>
  response.url().includes('/auth/session/') && response.request().method() === 'GET');
 await page.goto(baseURL + '/tools/');
 await toolsSession;
 await settleAfterSession(page);
 await expect(page).toHaveURL(/\/tools\/$/);
 await expect(publicHeader(page).getByRole('link', {name: 'Log in'})).toBeVisible();
 await expect(publicHeader(page).getByRole('link', {name: 'Dashboard'})).toHaveCount(0);
});

test('a session error does not show Dashboard', async ({page}) => {
 await stubApi(page, {status: 401, body: {user: signedInUser}});

 const rejected = page.waitForResponse(response => response.url().includes('/auth/session/'));
 await page.goto(baseURL + '/');
 expect((await rejected).status()).toBe(401);
 await settleAfterSession(page);
 await expect(page).toHaveURL(baseURL + '/');
 await expect(page.getByRole('heading', {name: 'Your cycling stats. Free.'})).toBeVisible();
 await expect(publicHeader(page).getByRole('link', {name: 'Log in'})).toBeVisible();
 await expect(publicHeader(page).getByRole('link', {name: 'Dashboard'})).toHaveCount(0);
});

test('a failed session request leaves the public header logged out', async ({page}) => {
 await stubApi(page, {abort: true});

 const failed = page.waitForEvent('requestfailed', request => request.url().includes('/auth/session/'));
 await page.goto(baseURL + '/guides/');
 await failed;
 await settleAfterSession(page);
 await expect(page).toHaveURL(/\/guides\/$/);
 await expect(publicHeader(page).getByRole('link', {name: 'Log in'})).toBeVisible();
 await expect(publicHeader(page).getByRole('link', {name: 'Dashboard'})).toHaveCount(0);
});

test('the public home stays up while the session check is still in flight', async ({page}) => {
 let release = () => {};
 const gate = new Promise<void>(resolve => { release = resolve; });
 await page.route('http://localhost:8000/**', async route => {
  if (!route.request().url().includes('/auth/session/')) {
   await route.fulfill({status: 404, contentType: 'application/json', body: '{}'});
   return;
  }
  await gate;
  await route.fulfill({
   status: 200,
   contentType: 'application/json',
   body: JSON.stringify({user: signedInUser, csrf_token: 'test'}),
  });
 });

 try {
  await page.goto(baseURL + '/');
  await expect(publicHeader(page)).toHaveAttribute('data-session', 'checking');
  await expect(page).toHaveURL(baseURL + '/');
  await expect(page.getByRole('heading', {name: 'Your cycling stats. Free.'})).toBeVisible();
  await expect(publicHeader(page).getByRole('link', {name: 'Log in'})).toBeVisible();
  await expect(publicHeader(page).getByRole('link', {name: 'Dashboard'})).toHaveCount(0);
  release();
  await expect(page).toHaveURL(/\/today$/);
  await expect(page.getByText('Signed in as').locator('strong')).toHaveText('rider@example.com');
 } finally {
  release();
 }
});

test('a host where accounts are off ignores a signed-in session', async ({page}) => {
 await ensureOffAccountsServer();
 let sessionCalls = 0;
 await page.route('http://localhost:8000/**', async route => {
  if (route.request().url().includes('/auth/session/')) sessionCalls += 1;
  await route.fulfill({
   status: 200,
   contentType: 'application/json',
   body: JSON.stringify({user: signedInUser, csrf_token: 'test'}),
  });
 });
 // Count session fetches in the page itself, from before any app code runs.
 await page.addInitScript(() => {
  const w = window as unknown as {__sessionFetches: number};
  w.__sessionFetches = 0;
  const original = window.fetch.bind(window);
  window.fetch = (input, init) => {
   if (String(input instanceof Request ? input.url : input).includes('/auth/session/')) w.__sessionFetches += 1;
   return original(input, init);
  };
 });

 await page.goto(offAccountsURL + '/');
 await expect(page.getByRole('heading', {name: 'Your cycling stats. Free.'})).toBeVisible();
 await expect(publicHeader(page)).toHaveAttribute('data-session', 'signed-out');
 // The header is mounted, so its mount effects have been scheduled. networkidle
 // only resolves after the page has made no requests for 500 ms, which a fetch
 // started by those effects would break, so by then any session check has begun.
 await page.waitForLoadState('networkidle');
 expect(await page.evaluate(() => (window as unknown as {__sessionFetches: number}).__sessionFetches)).toBe(0);
 expect(sessionCalls).toBe(0);
 await expect(page).toHaveURL(offAccountsURL + '/');
 await expect(publicHeader(page).getByRole('link', {name: 'Dashboard'})).toHaveCount(0);
 await expect(publicHeader(page).getByRole('link', {name: 'Log in'})).toHaveCount(0);
});

test('the phone homepage brings the demo before the secondary actions @smoke', async ({page}) => {
 await page.setViewportSize({width: 390, height: 844});
 await page.emulateMedia({reducedMotion: 'reduce'});
 await stubApi(page, {status: 200, body: {user: null, csrf_token: 'test'}});

 await page.goto(baseURL + '/');
 const hero = page.locator('.home-hero');
 const primary = hero.getByRole('link', {name: 'Get your cycling stats — free'});
 const demo = hero.getByRole('region', {name: /from FTP to a workout/i});
 const secondary = hero.getByRole('link', {name: 'Build a workout'});
 const account = hero.getByRole('link', {name: 'Create an account'});

 await expect(hero.getByText('Find your power zones and build workouts for your bike computer.')).toBeVisible();
 await expect(primary).toHaveAttribute('href', '/tools/power-zones/');
 await expect(account).toHaveAttribute('href', '/today');
 await expect(demo.getByRole('button', {name: 'Play', exact: true})).toBeVisible();
 const [primaryBox, demoBox, secondaryBox, accountBox] = await Promise.all([
  primary.boundingBox(), demo.boundingBox(), secondary.boundingBox(), account.boundingBox(),
 ]);
 expect(primaryBox).not.toBeNull();
 expect(demoBox).not.toBeNull();
 expect(secondaryBox).not.toBeNull();
 expect(accountBox).not.toBeNull();
 expect(primaryBox!.y + primaryBox!.height).toBeLessThan(demoBox!.y);
 expect(demoBox!.y).toBeLessThan(844 / 2);
 expect(demoBox!.y + demoBox!.height).toBeLessThan(secondaryBox!.y);
 expect(demoBox!.y + demoBox!.height).toBeLessThan(accountBox!.y);
 expect(primaryBox!.width).toBeCloseTo(demoBox!.width, 0);
 expect(primaryBox!.height).toBeGreaterThanOrEqual(48);
 expect(secondaryBox!.height).toBeGreaterThanOrEqual(44);
 expect(accountBox!.height).toBeGreaterThanOrEqual(44);
});

test('a wide homepage keeps the demo beside the intro', async ({page}) => {
 await page.setViewportSize({width: 1280, height: 800});
 await page.emulateMedia({reducedMotion: 'reduce'});
 await stubApi(page, {status: 200, body: {user: null, csrf_token: 'test'}});

 await page.goto(baseURL + '/');
 const hero = page.locator('.home-hero');
 const primary = hero.getByRole('link', {name: 'Get your cycling stats — free'});
 const demo = hero.getByRole('region', {name: /from FTP to a workout/i});
 const workout = hero.getByRole('link', {name: 'Build a workout'});
 const account = hero.getByRole('link', {name: 'Create an account'});

 await expect(demo.getByRole('button', {name: 'Play', exact: true})).toBeVisible();
 const [primaryBox, demoBox, workoutBox, accountBox] = await Promise.all([
  primary.boundingBox(), demo.boundingBox(), workout.boundingBox(), account.boundingBox(),
 ]);
 expect(primaryBox).not.toBeNull();
 expect(demoBox).not.toBeNull();
 expect(workoutBox).not.toBeNull();
 expect(accountBox).not.toBeNull();
 expect(demoBox!.x).toBeGreaterThan(primaryBox!.x + primaryBox!.width);
 expect(demoBox!.y).toBeLessThan(primaryBox!.y + primaryBox!.height);
 expect(primaryBox!.y + primaryBox!.height).toBeLessThan(workoutBox!.y);
 expect(workoutBox!.x + workoutBox!.width).toBeLessThan(demoBox!.x);
 expect(primaryBox!.y + primaryBox!.height).toBeLessThan(accountBox!.y);
 expect(accountBox!.x).toBeGreaterThan(workoutBox!.x);
 expect(primaryBox!.width).toBeLessThan(demoBox!.width);
});
