// @covers frontend/src/features.ts
// @covers frontend/src/public/pages/Trust.tsx
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const frontendDir = path.resolve(process.cwd(), 'frontend');

const GARMIN_STILL = 'When you change or delete a workout you’ve already sent to Garmin, its copy there is updated or removed.';
const WAHOO_STILL = 'When you delete a workout you’ve already sent to Wahoo, its copy there is removed; other changes aren’t sent to Wahoo.';
const GARMIN_RECIPIENT = 'Garmin, only if you connected an account while that was on offer, for updates to and removals of workouts you’ve already sent, until you disconnect it.';
const WAHOO_RECIPIENT = 'Wahoo, only if you connected an account while that was on offer, for removals of workouts you’ve already sent, until you disconnect it.';
const GARMIN_HEALTH = 'Garmin, only if you connected an account while that was on offer: updates to workouts you’ve already sent, with their targets and notes, until you disconnect it.';
const WAHOO_HEALTH = 'Wahoo, only if you connected an account while that was on offer: requests to remove workouts you’ve already sent, without their targets or notes, until you disconnect it.';
const KEPT_ID = 'we keep your user ID for that account and the workout’s ID until it has been removed there or you delete your SurgeIQ Lab account.';

let garminURL = '';
let wahooURL = '';
const servers: ChildProcess[] = [];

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

async function startVite(garmin: 'true' | 'false', wahoo: 'true' | 'false'): Promise<string> {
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
  env: {...process.env, BROWSER: 'none', VITE_STRAVA_ENABLED: 'false', VITE_GARMIN_ENABLED: garmin, VITE_WAHOO_ENABLED: wahoo},
 });
 servers.push(child);
 child.stdout?.on('data', chunk => { log += chunk; });
 child.stderr?.on('data', chunk => { log += chunk; });
 const deadline = Date.now() + 20_000;
 while (Date.now() < deadline) {
  if (child.exitCode != null) throw new Error(`Vite exited early\n${log}`);
  try {
   const response = await fetch(url);
   if (response.ok) return url;
  } catch {
   // The server is not accepting connections yet.
  }
  await new Promise(resolve => setTimeout(resolve, 200));
 }
 throw new Error(`Vite did not start\n${log}`);
}

async function quietApi(page: Page) {
 await page.route('http://localhost:8000/**', route => route.fulfill({
  status: 401, contentType: 'application/json', body: '{}',
 }));
}

test.beforeAll(async () => {
 garminURL = await startVite('true', 'false');
 wahooURL = await startVite('false', 'true');
});

test.afterAll(() => {
 for (const child of servers) child.kill('SIGTERM');
});

test('with only Garmin on, an earlier Wahoo link is removals only and Garmin is not described that way @smoke', async ({page}) => {
 await quietApi(page);

 await page.goto(`${garminURL}/privacy/`);
 await expect(page.getByRole('heading', {name: 'Wahoo', exact: true})).toBeVisible();
 await expect(page.getByText('Connecting Wahoo is not available yet. Unless you connected an account while that was on offer, we don’t receive data from it or send your data to it.')).toBeVisible();
 await expect(page.getByText(WAHOO_STILL)).toBeVisible();
 await expect(page.getByText(GARMIN_STILL)).toHaveCount(0);
 await expect(page.getByText(WAHOO_RECIPIENT)).toBeVisible();
 await expect(page.getByText(GARMIN_RECIPIENT)).toHaveCount(0);
 await expect(page.getByText('Connecting Garmin is optional.')).toBeVisible();
 await expect(page.getByText(KEPT_ID)).toBeVisible();

 await page.goto(`${garminURL}/health-data-privacy/`);
 await expect(page.getByText(WAHOO_HEALTH)).toBeVisible();
 await expect(page.getByText(GARMIN_HEALTH)).toHaveCount(0);
 await expect(page.getByText('Garmin, if you connect it, for each workout you send: its power and heart-rate targets and any notes on it.')).toBeVisible();
 await expect(page.getByText('for Wahoo your FTP')).toHaveCount(0);
});

test('with only Wahoo on, an earlier Garmin link still gets updates and Wahoo is not described that way', async ({page}) => {
 await quietApi(page);

 await page.goto(`${wahooURL}/privacy/`);
 await expect(page.getByRole('heading', {name: 'Garmin', exact: true})).toBeVisible();
 await expect(page.getByText('Connecting Garmin is not available yet. Unless you connected an account while that was on offer, we don’t receive data from it or send your data to it.')).toBeVisible();
 await expect(page.getByText(GARMIN_STILL)).toBeVisible();
 await expect(page.getByText(WAHOO_STILL)).toHaveCount(0);
 await expect(page.getByText(GARMIN_RECIPIENT)).toBeVisible();
 await expect(page.getByText(WAHOO_RECIPIENT)).toHaveCount(0);
 await expect(page.getByText('Connecting Wahoo is optional.')).toBeVisible();
 await expect(page.getByText(KEPT_ID)).toBeVisible();

 await page.goto(`${wahooURL}/health-data-privacy/`);
 await expect(page.getByText(GARMIN_HEALTH)).toBeVisible();
 await expect(page.getByText(WAHOO_HEALTH)).toHaveCount(0);
 await expect(page.getByText('for Wahoo your FTP if you’ve confirmed it')).toBeVisible();
});
