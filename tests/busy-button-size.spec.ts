// @covers frontend/src/components/BusyButton.tsx
// @covers frontend/src/styles.css
// @covers frontend/src/pages/Today.tsx
// @covers frontend/src/pages/Messages.tsx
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
 athlete: {id: 7, name: 'Demo Athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete', timezone: TIMEZONE},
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
const latestMessage = {id: 2, sender: 'Ada', body: 'See you at the ride.', mine: false, created_at: '2026-12-15T15:00:00Z'};
const olderMessage = {id: 1, sender: 'Ada', body: 'Earlier note.', mine: false, created_at: '2026-12-14T15:00:00Z'};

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

type ButtonBox = {
 width: number;
 height: number;
 locked: boolean;
 spinnerOnly: boolean;
 idleWidth: string;
 idleHeight: string;
 paddingTop: string;
 paddingLeft: string;
 whiteSpace: string;
};

function buttonBox(button: Locator): Promise<ButtonBox> {
 return button.evaluate(node => {
  const box = node.getBoundingClientRect();
  const style = getComputedStyle(node);
  return {
   width: box.width,
   height: box.height,
   locked: node.hasAttribute('data-size-locked'),
   spinnerOnly: node.hasAttribute('data-spinner-only') || Array.from(node.querySelectorAll('.busy-label')).some(label => {
    const rect = label.getBoundingClientRect();
    return rect.width <= 1 || rect.height <= 1 || getComputedStyle(label).clipPath !== 'none';
   }),
   idleWidth: node.style.getPropertyValue('--idle-width'),
   idleHeight: node.style.getPropertyValue('--idle-height'),
   paddingTop: style.paddingTop,
   paddingLeft: style.paddingLeft,
   whiteSpace: style.whiteSpace,
  };
 });
}

function sameBox(actual: ButtonBox, expected: ButtonBox) {
 expect(Math.abs(actual.width - expected.width)).toBeLessThanOrEqual(1);
 expect(Math.abs(actual.height - expected.height)).toBeLessThanOrEqual(1);
}

function expectIdle(box: ButtonBox) {
 expect(box.locked).toBe(false);
 expect(box.spinnerOnly).toBe(false);
 expect(box.idleWidth).toBe('');
 expect(box.idleHeight).toBe('');
 expect(box.paddingTop).toBe('12px');
 expect(box.paddingLeft).toBe('16px');
 expect(box.whiteSpace).toBe('normal');
}

function expectLocked(box: ButtonBox, idle: ButtonBox, spinnerOnly: boolean) {
 expect(box.locked).toBe(true);
 expect(box.spinnerOnly).toBe(spinnerOnly);
 expect(parseFloat(box.idleWidth)).toBeCloseTo(idle.width, 1);
 expect(parseFloat(box.idleHeight)).toBeCloseTo(idle.height, 1);
 expect(box.paddingTop).toBe('0px');
 expect(box.paddingLeft).toBe('0px');
 expect(box.whiteSpace).toBe('nowrap');
 sameBox(box, idle);
}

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

async function stubMessages(page: Page, holdOlder: Promise<void>) {
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  if (url.includes('/messages/threads/') && url.includes('before=')) {
   await holdOlder;
   return json(route, {items: [olderMessage], before: 1});
  }
  if (url.includes('/messages/threads/')) return json(route, {items: [latestMessage], before: 2});
  if (url.includes('/messages')) {
   return json(route, {
    threads: [{id: 4, name: 'Ada', athlete_id: 11, viewer_is_coach: false}],
    announcements_unread: 0, can_announce: false, message_daily_email: false, push_public_key: '',
   });
  }
  const body = url.includes('/auth/session/') ? {user: signedInUser, csrf_token: 'test'}
   : url.includes('/dashboard/') ? dashboard
   : url.includes('/activities/') ? []
   : url.includes('/strava/status/') ? {connected: false}
   : {};
  return json(route, body);
 });
}

test.beforeAll(startVite);
test.afterAll(() => { devServer?.kill('SIGTERM'); });

test('a busy upload keeps its idle box, and Enter on check-in does the same @smoke', async ({page}) => {
 const hold: {fit?: Promise<void>; checkIn?: Promise<void>} = {};
 const fitGate = deferred();
 hold.fit = fitGate.promise;
 await stubToday(page, hold);
 await openToday(page);
 const upload = page.getByRole('button', {name: 'Upload FIT file'});
 const checkIn = page.getByRole('button', {name: 'Save check-in'});
 const idleUpload = await buttonBox(upload);
 const idleCheckIn = await buttonBox(checkIn);
 expectIdle(idleUpload);
 expectIdle(idleCheckIn);

 const chooser = page.waitForEvent('filechooser');
 await upload.click();
 await (await chooser).setFiles(fitFile);

 const busyUpload = page.getByRole('button', {name: 'Upload FIT file'});
 await expect(busyUpload).toBeDisabled();
 await expect(busyUpload).toHaveAttribute('aria-busy', 'true');
 const lockedUpload = await buttonBox(busyUpload);
 expectLocked(lockedUpload, idleUpload, false);
 await expect(busyUpload.locator('.busy-label')).toHaveText('Upload FIT file');
 await expect(busyUpload.locator('.busy-label')).toBeVisible();
 const neighbor = await buttonBox(checkIn);
 expectIdle(neighbor);
 sameBox(neighbor, idleCheckIn);

 fitGate.release();
 await expect(upload).toBeEnabled();
 await expect(upload).toHaveAttribute('aria-busy', 'false');
 const doneUpload = await buttonBox(upload);
 expectIdle(doneUpload);
 sameBox(doneUpload, idleUpload);

 const checkInGate = deferred();
 hold.checkIn = checkInGate.promise;
 await page.getByRole('textbox', {name: 'Note (optional)'}).press('Enter');
 const busyCheckIn = page.getByRole('button', {name: 'Save check-in'});
 await expect(busyCheckIn).toBeDisabled();
 await expect(busyCheckIn).toHaveAttribute('aria-busy', 'true');
 const lockedCheckIn = await buttonBox(busyCheckIn);
 expectLocked(lockedCheckIn, idleCheckIn, false);
 await expect(busyCheckIn.locator('.busy-label')).toHaveText('Save check-in');
 await expect(busyCheckIn.locator('.busy-label')).toBeVisible();
 const uploadWhileSaving = await buttonBox(page.getByRole('button', {name: 'Upload FIT file'}));
 expectIdle(uploadWhileSaving);

 checkInGate.release();
 await expect(page.getByRole('button', {name: 'Save check-in'})).toBeEnabled();
 await expect(page.getByText('Check-in saved.')).toBeVisible();
 const doneCheckIn = await buttonBox(page.getByRole('button', {name: 'Save check-in'}));
 expectIdle(doneCheckIn);
 sameBox(doneCheckIn, idleCheckIn);
});

test('the original message label stays visible in the idle box while loading @smoke', async ({page}) => {
 const gate = deferred();
 await stubMessages(page, gate.promise);
 await page.goto(baseURL + '/messages');
 const older = page.getByRole('button', {name: 'Load older messages'});
 await expect(page.getByRole('heading', {name: 'Messages'})).toBeVisible();
 await expect(page.getByText('See you at the ride.')).toBeVisible();
 await expect(older).toBeEnabled();
 const idle = await buttonBox(older);
 expectIdle(idle);

 await older.click();
 const busy = page.getByRole('button', {name: 'Load older messages'});
 await expect(busy).toBeDisabled();
 await expect(busy).toHaveAttribute('aria-busy', 'true');
 await expect(busy).toHaveAccessibleName('Load older messages');
 const locked = await buttonBox(busy);
 expectLocked(locked, idle, false);
 const label = busy.locator('.busy-label');
 await expect(label).toHaveText('Load older messages');
 const clip = await label.evaluate(node => {
  const style = getComputedStyle(node);
  const box = node.getBoundingClientRect();
  return {position: style.position, width: style.width, height: style.height, overflow: style.overflow, clip: style.clipPath, boxWidth: box.width, boxHeight: box.height};
 });
 expect(clip.position).toBe('static');
 expect(parseFloat(clip.width)).toBeGreaterThan(1);
 expect(parseFloat(clip.height)).toBeGreaterThan(1);
 expect(clip.overflow).toBe('visible');
 expect(clip.clip).toBe('none');
 expect(clip.boxWidth).toBeLessThanOrEqual(locked.width);
 expect(clip.boxHeight).toBeLessThanOrEqual(locked.height);
 expect(await busy.evaluate(node => node.scrollWidth <= node.clientWidth && node.scrollHeight <= node.clientHeight)).toBe(true);

 gate.release();
 await expect(page.getByText('Earlier note.')).toBeVisible();
 const restored = page.getByRole('button', {name: 'Load older messages'});
 await expect(restored).toBeEnabled();
 await expect(restored).toHaveAttribute('aria-busy', 'false');
 const done = await buttonBox(restored);
 expectIdle(done);
 sameBox(done, idle);
});

test('a busy button with no measurable idle box keeps its padding @smoke', async ({page}) => {
 const gate = deferred();
 await stubToday(page, {fit: gate.promise});
 await openToday(page);
 const upload = page.getByRole('button', {name: 'Upload FIT file'});
 const idle = await buttonBox(upload);
 expectIdle(idle);

 // Collapse the control before the file callback so there is no idle border box to lock.
 const squashed = await upload.evaluate(node => {
  for (const [name, value] of Object.entries({
   position: 'fixed', width: '0px', height: '0px', 'min-width': '0px', 'min-height': '0px',
   padding: '0px', border: '0px', overflow: 'hidden', flex: 'none',
  })) node.style.setProperty(name, value, 'important');
  const box = node.getBoundingClientRect();
  return {width: box.width, height: box.height};
 });
 expect(squashed.width).toBe(0);
 expect(squashed.height).toBe(0);

 await page.getByLabel('Ride FIT file').setInputFiles(fitFile);
 const busy = page.getByRole('button', {name: 'Upload FIT file'});
 await expect(busy).toHaveAttribute('aria-busy', 'true');
 await busy.evaluate(node => {
  for (const name of ['position', 'width', 'height', 'min-width', 'min-height', 'padding', 'border', 'overflow', 'flex']) {
   node.style.removeProperty(name);
  }
 });
 const unlocked = await buttonBox(busy);
 expect(unlocked.locked).toBe(false);
 expect(unlocked.spinnerOnly).toBe(false);
 expect(unlocked.idleWidth).toBe('');
 expect(unlocked.idleHeight).toBe('');
 expect(unlocked.paddingTop).toBe('12px');
 expect(unlocked.paddingLeft).toBe('16px');
 expect(unlocked.width).toBeGreaterThan(40);
 await expect(busy.locator('.busy-label')).toHaveText('Upload FIT file');
 await expect(busy.locator('.busy-label')).toBeVisible();

 gate.release();
 await expect(page.getByRole('button', {name: 'Upload FIT file'})).toBeEnabled();
 const done = await buttonBox(page.getByRole('button', {name: 'Upload FIT file'}));
 expectIdle(done);
 sameBox(done, idle);
});

test('a tight busy button shrinks the spinner and keeps the action name visible @smoke', async ({page}) => {
 const gate = deferred();
 await stubToday(page, {checkIn: gate.promise});
 await openToday(page);
 const checkIn = page.getByRole('button', {name: 'Save check-in'});
 const tightened = await checkIn.evaluate(node => {
  const probe = document.createElement('span');
  probe.textContent = 'Save check-in';
  probe.style.whiteSpace = 'nowrap';
  node.appendChild(probe);
  const textWidth = probe.getBoundingClientRect().width;
  probe.remove();
  const fontSize = parseFloat(getComputedStyle(node).fontSize) || 16;
  // Room for a 10px spinner and a 2px gap, and not for the default 1em spinner.
  const width = Math.ceil(textWidth + 13);
  node.style.setProperty('box-sizing', 'border-box', 'important');
  node.style.setProperty('width', width + 'px', 'important');
  node.style.setProperty('max-width', width + 'px', 'important');
  node.style.setProperty('min-width', '0', 'important');
  node.style.setProperty('flex', 'none', 'important');
  node.style.setProperty('padding', '0', 'important');
  node.style.setProperty('border-width', '0', 'important');
  const box = node.getBoundingClientRect();
  return {textWidth, width, fontSize, boxWidth: box.width, boxHeight: box.height};
 });
 expect(tightened.boxWidth).toBeGreaterThan(20);
 expect(tightened.boxHeight).toBeGreaterThan(8);
 expect(tightened.width).toBeLessThan(tightened.textWidth + tightened.fontSize);

 await checkIn.click();
 const busy = page.getByRole('button', {name: 'Save check-in'});
 await expect(busy).toBeDisabled();
 await expect(busy).toHaveAttribute('aria-busy', 'true');
 await expect(busy).toHaveAttribute('data-size-locked', '');
 await expect(busy).toHaveAttribute('data-compact-spinner', '');
 await expect(busy).not.toHaveAttribute('data-spinner-only');
 await expect(busy).toHaveAccessibleName('Save check-in');
 const label = busy.locator('.busy-label');
 await expect(label).toHaveText('Save check-in');
 await expect(label).toBeVisible();

 const metrics = await busy.evaluate(node => {
  const labelNode = node.querySelector('.busy-label');
  if (!(labelNode instanceof HTMLElement)) return null;
  const labelStyle = getComputedStyle(labelNode);
  const labelBox = labelNode.getBoundingClientRect();
  const buttonBox = node.getBoundingClientRect();
  const buttonStyle = getComputedStyle(node);
  const spinner = getComputedStyle(node, '::before');
  return {
   labelPosition: labelStyle.position,
   labelClip: labelStyle.clipPath,
   labelWidth: labelBox.width,
   labelHeight: labelBox.height,
   labelInside: labelBox.left >= buttonBox.left - 1 && labelBox.right <= buttonBox.right + 1 && labelBox.top >= buttonBox.top - 1 && labelBox.bottom <= buttonBox.bottom + 1,
   whiteSpace: buttonStyle.whiteSpace,
   gap: parseFloat(buttonStyle.columnGap || buttonStyle.gap),
   spinnerWidth: parseFloat(spinner.width),
   spinnerHeight: parseFloat(spinner.height),
   spinnerDisplay: spinner.display,
   scrollFits: node.scrollWidth <= node.clientWidth + 1 && node.scrollHeight <= node.clientHeight + 1,
   boxWidth: buttonBox.width,
   boxHeight: buttonBox.height,
  };
 });
 expect(metrics).not.toBeNull();
 expect(metrics!.labelPosition).toBe('static');
 expect(metrics!.labelClip).toBe('none');
 expect(metrics!.labelWidth).toBeGreaterThan(1);
 expect(metrics!.labelHeight).toBeGreaterThan(1);
 expect(metrics!.labelInside).toBe(true);
 expect(metrics!.whiteSpace).toBe('normal');
 expect(metrics!.gap).toBe(2);
 expect(metrics!.spinnerDisplay).not.toBe('none');
 expect(metrics!.spinnerWidth).toBe(10);
 expect(metrics!.spinnerHeight).toBe(10);
 expect(metrics!.scrollFits).toBe(true);
 expect(Math.abs(metrics!.boxWidth - tightened.boxWidth)).toBeLessThanOrEqual(1);
 expect(Math.abs(metrics!.boxHeight - tightened.boxHeight)).toBeLessThanOrEqual(1);

 gate.release();
 await expect(page.getByRole('button', {name: 'Save check-in'})).toBeEnabled();
 await expect(page.getByRole('button', {name: 'Save check-in'})).toHaveAttribute('aria-busy', 'false');
 await expect(page.getByRole('button', {name: 'Save check-in'})).not.toHaveAttribute('data-compact-spinner');
 await expect(page.getByRole('button', {name: 'Save check-in'})).not.toHaveAttribute('data-size-locked');
 await expect(page.getByText('Check-in saved.')).toBeVisible();
});
