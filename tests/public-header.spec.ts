// @covers frontend/src/public/components.tsx
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const frontendDir = path.resolve(process.cwd(), 'frontend');
const signedInUser = {email: 'rider@example.com', username: 'rider', email_verified: true};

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

test.beforeAll(async () => {
 const port = await freePort();
 baseURL = `http://127.0.0.1:${port}`;
 let log = '';
 devServer = spawn(process.execPath, [
  path.join(frontendDir, 'node_modules/vite/bin/vite.js'),
  '--host', '127.0.0.1',
  '--port', String(port),
  '--strictPort',
 ], {
  cwd: frontendDir,
  stdio: ['ignore', 'pipe', 'pipe'],
  env: {...process.env, BROWSER: 'none'},
 });
 devServer.stdout?.on('data', chunk => { log += chunk; });
 devServer.stderr?.on('data', chunk => { log += chunk; });
 const deadline = Date.now() + 20_000;
 while (Date.now() < deadline) {
  if (devServer.exitCode != null) throw new Error(`Vite exited early\n${log}`);
  try {
   const response = await fetch(baseURL);
   if (response.ok) return;
  } catch {
   // The server is not accepting connections yet.
  }
  await new Promise(resolve => setTimeout(resolve, 200));
 }
 throw new Error(`Vite did not start\n${log}`);
});

test.afterAll(() => {
 devServer?.kill('SIGTERM');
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

// The header starts logged out, then updates when the session check finishes.
// Wait until that result has been painted before asserting it stayed logged out.
async function settleAfterSession(page: Page) {
 await page.evaluate(() => new Promise<void>(resolve => {
  requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
 }));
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
