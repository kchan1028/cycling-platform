// @covers frontend/src/styles.css
// @covers frontend/src/components/layout/AppShell.tsx
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const frontendDir = path.resolve(process.cwd(), 'frontend');
const signedInUser = {email: 'rider@example.com', username: 'rider', email_verified: true};
const dashboard = {
 athlete: {id: 7, name: 'Demo Athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete'},
 state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [],
 announcements: [],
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

async function stubSignedIn(page: Page) {
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  const body = url.includes('/auth/session/') ? {user: signedInUser, csrf_token: 'test'}
   : url.includes('/activities/') ? []
   : url.includes('/dashboard/') ? dashboard
   : url.includes('/strava/status/') ? {connected: false}
   : url.includes('/garmin/status/') ? {configured: false, connected: false}
   : url.includes('/workouts/') ? []
   : {};
  await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
 });
}

// `main { margin: auto }` centers a short column in the shell. The bug only
// shows when the shell is taller than that column, so the viewport is grown
// past the content before the edges are compared.
async function expectMainFlushWithShellTop(page: Page, firstContent = 'h1') {
 const main = page.locator('.shell > main');
 await expect(main).toBeVisible();
 const width = page.viewportSize()?.width ?? 1280;
 const intrinsic = await main.evaluate(el => {
  const last = el.lastElementChild;
  if (!last) return el.getBoundingClientRect().height;
  const padBottom = parseFloat(getComputedStyle(el).paddingBottom);
  return Math.ceil(last.getBoundingClientRect().bottom - el.getBoundingClientRect().top + padBottom);
 });
 await page.setViewportSize({width, height: intrinsic + 640});
 await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))));
 const box = await main.evaluate((el, selector) => {
  const shell = el.parentElement!.getBoundingClientRect();
  const mainBox = el.getBoundingClientRect();
  const heading = el.querySelector(selector)!.getBoundingClientRect();
  const last = el.lastElementChild!.getBoundingClientRect();
  return {
   shellTop: shell.top,
   shellHeight: shell.height,
   mainTop: mainBox.top,
   headingTop: heading.top,
   contentBottom: last.bottom,
   viewportHeight: window.innerHeight,
  };
 }, firstContent);
 expect(box.shellHeight).toBeGreaterThanOrEqual(box.viewportHeight - 1);
 expect(box.shellHeight).toBeGreaterThan(box.contentBottom - box.shellTop + 200);
 expect(box.mainTop).toBeCloseTo(box.shellTop, 0);
 expect(box.headingTop - box.shellTop).toBeGreaterThan(20);
 expect(box.headingTop - box.shellTop).toBeLessThan(160);
}

test.beforeAll(async () => {
 await startVite();
});

test.afterAll(() => {
 devServer?.kill('SIGTERM');
});

test('signed-in app pages pin the main column to the top of the shell @smoke', async ({page}) => {
 await stubSignedIn(page);
 await page.setViewportSize({width: 1280, height: 800});
 await page.goto(baseURL + '/today');
 await expect(page.getByRole('heading', {name: 'Good morning, Demo.'})).toBeVisible();
 await expect(page.locator('.api')).toHaveText('Live API');
 await expectMainFlushWithShellTop(page);

 await page.goto(baseURL + '/activities');
 await expect(page.getByRole('heading', {name: 'Activities (0)'})).toBeVisible();
 await expect(page.getByRole('button', {name: 'Connect Strava'})).toBeVisible();
 await expectMainFlushWithShellTop(page, '[aria-label="Activity summary"]');
});

test('a narrow signed-in page still starts at the top of the shell @smoke', async ({page}) => {
 await stubSignedIn(page);
 await page.setViewportSize({width: 390, height: 800});
 await page.goto(baseURL + '/today');
 await expect(page.getByRole('heading', {name: 'Good morning, Demo.'})).toBeVisible();
 await expect(page.getByRole('button', {name: 'Menu'})).toBeVisible();
 await expectMainFlushWithShellTop(page);
});
