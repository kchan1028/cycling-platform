// @covers frontend/src/styles.css
// @covers frontend/src/pages/Today.tsx
// @covers frontend/src/components/DailyCheckIn.tsx
import {expect, test, type Locator, type Page, type Route} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const TIMEZONE = 'America/Los_Angeles';
test.use({timezoneId: TIMEZONE, locale: 'en-US'});

const frontendDir = path.resolve(process.cwd(), 'frontend');
const signedInUser = {email: 'rider@example.com', username: 'rider', email_verified: true};
const dashboard = {
 athlete: {id: 7, name: 'Demo Athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete'},
 state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [],
 announcements: [],
};
const fitFile = {
 name: 'morning-loop.fit',
 mimeType: 'application/octet-stream',
 buffer: Buffer.from('fit-bytes-morning'),
};
const savedCheckIn = {
 date: '2026-12-15', resting_hr: null, hrv_ms: null, sleep_hours: null, soreness: null,
 status: 'well', note: '', updated_at: '2026-12-15T20:00:00Z',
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

function deferred() {
 let release!: () => void;
 const promise = new Promise<void>(resolve => { release = resolve; });
 return {promise, release};
}

function json(route: Route, body: unknown, status = 200) {
 return route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body)});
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

// Holds one in-flight request so the button stays busy long enough to read.
async function stubToday(page: Page, hold: {fit?: Promise<void>; checkIn?: Promise<void>}) {
 await page.route('http://localhost:8000/**', async route => {
  const request = route.request();
  const url = request.url();
  if (url.includes('/fit/upload')) {
   if (hold.fit) await hold.fit;
   return json(route, {status: 'imported', activity: {name: 'Morning Loop', started_at: '2026-12-15T16:30:00.000Z'}}, 201);
  }
  if (url.includes('/check-ins/') && request.method() === 'PUT') {
   if (hold.checkIn) await hold.checkIn;
   return json(route, savedCheckIn);
  }
  if (url.includes('/check-ins/')) return json(route, {today: '2026-12-15', check_ins: []});
  const body = url.includes('/auth/session/') ? {user: signedInUser, csrf_token: 'test'}
   : url.includes('/dashboard/') ? dashboard
   : url.includes('/activities/') ? []
   : url.includes('/strava/status/') ? {connected: false}
   : url.includes('/garmin/status/') || url.includes('/wahoo/status/') ? {configured: false, connected: false}
   : {};
  return json(route, body);
 });
}

async function openToday(page: Page) {
 await page.goto(baseURL + '/today');
 await expect(page.locator('.api')).toHaveText('Live API');
 await expect(page.getByRole('heading', {name: 'Good morning, Demo.'})).toBeVisible();
 await expect(page.getByRole('button', {name: 'Upload FIT file'})).toBeEnabled();
 await expect(page.getByRole('button', {name: 'Save check-in'})).toBeEnabled();
}

function spinner(button: Locator) {
 return button.evaluate(node => {
  const before = getComputedStyle(node, '::before');
  const icon = node.querySelector(':scope > svg');
  return {
   content: before.content,
   display: before.display,
   width: before.width,
   height: before.height,
   radius: before.borderTopLeftRadius,
   animation: before.animationName,
   borderTopWidth: before.borderTopWidth,
   borderTopColor: before.borderTopColor,
   borderRightColor: before.borderRightColor,
   iconDisplay: icon ? getComputedStyle(icon).display : null,
  };
 });
}

// content: '' is reported with the quotes included.
function spinnerIsDrawn(style: {content: string; display: string; width: string; height: string; radius: string; borderTopWidth: string; borderTopColor: string; borderRightColor: string}) {
 expect(style.content).toBe('""');
 // Buttons are inline-flex, so the spinner's inline-block blockifies to block.
 expect(style.display).toBe('block');
 expect(style.width).toBe(style.height);
 expect(parseFloat(style.width)).toBeGreaterThan(0);
 expect(style.borderTopWidth).toBe('2px');
 expect(style.borderRightColor).not.toBe(style.borderTopColor);
 const side = parseFloat(style.width);
 const radius = style.radius === '50%' ? side / 2 : parseFloat(style.radius);
 expect(radius).toBeGreaterThan(side / 2 - 1);
}

test.beforeAll(startVite);
test.afterAll(() => { devServer?.kill('SIGTERM'); });

test('a busy upload keeps its label and replaces the icon with a spinner @smoke', async ({page}) => {
 const gate = deferred();
 await stubToday(page, {fit: gate.promise});
 await openToday(page);
 const upload = page.getByRole('button', {name: 'Upload FIT file'});
 const checkIn = page.getByRole('button', {name: 'Save check-in'});
 const idle = await spinner(upload);
 expect(idle.content).toBe('none');
 expect(idle.iconDisplay).not.toBe('none');
 expect(idle.iconDisplay).not.toBeNull();

 const chooser = page.waitForEvent('filechooser');
 await upload.click();
 await (await chooser).setFiles(fitFile);

 const busy = page.getByRole('button', {name: 'Upload FIT file'});
 await expect(busy).toBeDisabled();
 await expect(busy).toHaveAttribute('aria-busy', 'true');
 await expect(busy).toHaveText('Upload FIT file');
 await expect(busy).toHaveCSS('cursor', 'wait');
 const spinning = await spinner(busy);
 spinnerIsDrawn(spinning);
 expect(spinning.animation).toBe('spin');
 expect(spinning.iconDisplay).toBe('none');
 expect((await spinner(checkIn)).content).toBe('none');
 await expect(checkIn).toHaveAttribute('aria-busy', 'false');

 gate.release();
 await expect(upload).toBeEnabled();
 await expect(upload).toHaveAttribute('aria-busy', 'false');
 await expect(upload).toHaveText('Upload FIT file');
 const done = await spinner(upload);
 expect(done.content).toBe('none');
 expect(done.iconDisplay).not.toBe('none');
});

test('a busy text button keeps Save check-in and shows the spinner on that button only @smoke', async ({page}) => {
 const gate = deferred();
 await stubToday(page, {checkIn: gate.promise});
 await openToday(page);
 const upload = page.getByRole('button', {name: 'Upload FIT file'});
 await page.getByRole('button', {name: 'Save check-in'}).click();

 const busy = page.getByRole('button', {name: 'Save check-in'});
 await expect(busy).toBeDisabled();
 await expect(busy).toHaveAttribute('aria-busy', 'true');
 await expect(busy).toHaveText('Save check-in');
 await expect(busy.locator('svg')).toHaveCount(0);
 const spinning = await spinner(busy);
 spinnerIsDrawn(spinning);
 expect(spinning.animation).toBe('spin');
 expect(spinning.iconDisplay).toBeNull();
 await expect(upload).toBeEnabled();
 await expect(upload).toHaveAttribute('aria-busy', 'false');
 expect((await spinner(upload)).content).toBe('none');

 gate.release();
 await expect(page.getByRole('button', {name: 'Save check-in'})).toBeEnabled();
 await expect(page.getByText('Check-in saved.')).toBeVisible();
 const done = await spinner(page.getByRole('button', {name: 'Save check-in'}));
 expect(done.content).toBe('none');
});

test('the spinner stays on the button and does not spin when motion is reduced', async ({page}) => {
 const gate = deferred();
 await page.emulateMedia({reducedMotion: 'reduce'});
 await stubToday(page, {fit: gate.promise});
 await openToday(page);
 const chooser = page.waitForEvent('filechooser');
 await page.getByRole('button', {name: 'Upload FIT file'}).click();
 await (await chooser).setFiles(fitFile);

 const busy = page.getByRole('button', {name: 'Upload FIT file'});
 await expect(busy).toHaveText('Upload FIT file');
 await expect(busy).toHaveAttribute('aria-busy', 'true');
 const still = await spinner(busy);
 spinnerIsDrawn(still);
 expect(still.animation).toBe('none');
 expect(still.iconDisplay).toBe('none');

 gate.release();
 await expect(page.getByRole('button', {name: 'Upload FIT file'})).toBeEnabled();
});
