// @covers frontend/src/api/requestActivity.ts
// @covers frontend/src/components/RequestIndicator.tsx
// @covers frontend/src/components/requestIndicator.css
// @covers frontend/src/api/index.ts
// @covers frontend/src/main.tsx
// @covers frontend/src/pages/Messages.tsx
// @covers frontend/src/api/messaging.ts
// @covers frontend/src/public/publicApi.ts
import {expect, test, type Page, type Route} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const frontendDir = path.resolve(process.cwd(), 'frontend');
const frozen = new Date('2026-12-15T12:00:00.000Z');
const preview = {
 steps: [{
  message_index: 0, wkt_step_name: 'Warmup', intensity: 'warmup', duration_type: 'time', duration_value: 600000,
  target_type: 'power', target_value: 50, custom_target_value_low: 50, custom_target_value_high: 65,
 }],
 issues: [],
};
const dashboard = {
 athlete: {
  id: 11, name: 'Ann', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete',
  timezone: 'America/Los_Angeles', guides_read: [] as string[],
 },
 state: {readiness: 80, acute_load: 70, chronic_load: 65, form: 5},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [],
 announcements: [],
};
const inbox = {
 threads: [{id: 81, name: 'Coach Kim', athlete_id: 3, viewer_is_coach: false}],
 can_announce: false, message_daily_email: false, push_public_key: '',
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

function loadingChip(page: Page) {
 return page.locator('.request-indicator').getByText('Loading…', {exact: true});
}

// Records every time the indicator's text becomes a loading message, including
// a flash that is gone before the next assertion.
async function watchLoading(page: Page) {
 await page.addInitScript(() => {
  const flashes: string[] = [];
  const hook = window as unknown as {__loadingSeen?: string[]; __loadingHook?: string};
  hook.__loadingSeen = flashes;
  hook.__loadingHook = 'installed';
  const target = document.documentElement;
  if (!target) {
   hook.__loadingHook = 'no document element';
   return;
  }
  new MutationObserver(() => {
   const text = document.querySelector('.request-indicator')?.textContent ?? '';
   if (text.includes('Loading')) flashes.push(text);
  }).observe(target, {childList: true, subtree: true, characterData: true});
 });
}

async function loadingFlashes(page: Page) {
 return page.evaluate(() => {
  const hook = window as unknown as {__loadingSeen?: string[]; __loadingHook?: string};
  if (!hook.__loadingSeen) throw new Error(`loading watcher did not run (${hook.__loadingHook ?? 'missing'})`);
  return hook.__loadingSeen;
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

async function freezeClock(page: Page) {
 await page.clock.install({time: frozen});
 await page.clock.pauseAt(frozen);
}

async function stubPublicApi(page: Page, fit: (route: Route) => Promise<void>) {
 await page.route('http://localhost:8000/**', async route => {
  if (new URL(route.request().url()).pathname === '/api/public/fit-workout/') return fit(route);
  await route.fulfill({json: {user: null, csrf_token: ''}});
 });
}

test.beforeAll(startVite);
test.afterAll(() => { devServer?.kill('SIGTERM'); });

test('a slow workout preview shows Loading… after the delay, stays clickable, and clears when the preview arrives @smoke', async ({page}) => {
 const held = deferred();
 let posts = 0;
 await freezeClock(page);
 await stubPublicApi(page, async route => {
  const body = route.request().postDataJSON();
  expect(body.preview).toBe(true);
  expect(body.name).toBe('VO2max 4 × 5');
  posts += 1;
  await held.promise;
  await route.fulfill({json: preview});
 });

 await page.goto(baseURL + '/guides/fit-workout-files/');
 await expect.poll(() => posts).toBe(1);
 const loading = loadingChip(page);
 const region = page.locator('.request-indicator');
 await expect(region).toHaveAttribute('aria-live', 'polite');
 await expect(region).toHaveAttribute('aria-atomic', 'true');
 await expect(loading).toHaveCount(0);

 await page.clock.fastForward(399);
 await expect(loading).toHaveCount(0);
 await page.clock.fastForward(1);
 await expect(loading).toBeVisible();
 await expect(region).toHaveCSS('position', 'fixed');
 await expect(region).toHaveCSS('pointer-events', 'none');
 const blocksPointer = await loading.evaluate(node => {
  const box = node.getBoundingClientRect();
  const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
  return !!hit && node.contains(hit);
 });
 expect(blocksPointer).toBe(false);
 await expect(loading).toHaveCSS('animation-name', 'none');
 const spin = await loading.evaluate(node => getComputedStyle(node, '::before').animationName);
 expect(spin).toBe('spin');

 await page.locator('a[href="#example"]').click();
 await expect(page).toHaveURL(/#example$/);
 await expect(loading).toBeVisible();

 held.release();
 await expect(page.getByRole('cell', {name: 'Warmup', exact: true})).toBeVisible();
 await expect(loading).toHaveCount(0);
});

test('a preview that returns immediately never shows Loading…', async ({page}) => {
 await watchLoading(page);
 await stubPublicApi(page, route => route.fulfill({json: preview}));
 await page.goto(baseURL + '/guides/fit-workout-files/');
 await expect(page.getByRole('cell', {name: 'Warmup', exact: true})).toBeVisible();
 await page.waitForTimeout(500);
 await expect(loadingChip(page)).toHaveCount(0);
 expect(await loadingFlashes(page)).toEqual([]);
 await expect(page.locator('.request-indicator')).toHaveAttribute('aria-live', 'polite');
});

test('a failed preview clears Loading… when the request ends', async ({page}) => {
 const held = deferred();
 await freezeClock(page);
 await stubPublicApi(page, async route => {
  await held.promise;
  await route.fulfill({status: 503, json: {detail: 'The workout could not be converted.'}});
 });
 await page.goto(baseURL + '/guides/fit-workout-files/');
 await expect(page.getByText('Loading the encoded example…')).toBeVisible();
 await page.clock.fastForward(400);
 await expect(loadingChip(page)).toBeVisible();
 held.release();
 await expect(page.getByText('Couldn’t load the live example (The workout could not be converted.)')).toBeVisible();
 await expect(loadingChip(page)).toHaveCount(0);
});

test('the spinner stays still when the rider prefers reduced motion', async ({page}) => {
 const held = deferred();
 await page.emulateMedia({reducedMotion: 'reduce'});
 await freezeClock(page);
 await stubPublicApi(page, async route => {
  await held.promise;
  await route.fulfill({json: preview});
 });
 await page.goto(baseURL + '/guides/fit-workout-files/');
 await page.clock.fastForward(400);
 const loading = loadingChip(page);
 await expect(loading).toBeVisible();
 expect(await loading.evaluate(node => getComputedStyle(node, '::before').animationName)).toBe('none');
 held.release();
 await expect(loading).toHaveCount(0);
});

test('downloading a FIT file shows Loading… without blocking the builder, then clears @smoke', async ({page}) => {
 const held = deferred();
 let posts = 0;
 await freezeClock(page);
 await stubPublicApi(page, async route => {
  const body = route.request().postDataJSON();
  expect(body.preview).toBeUndefined();
  expect(body.name).toBe('VO2max 4 × 5');
  posts += 1;
  await held.promise;
  await route.fulfill({body: Buffer.from('fit-bytes'), contentType: 'application/octet-stream'});
 });

 await page.goto(baseURL + '/tools/workout-builder/');
 await page.getByRole('button', {name: 'Download FIT workout'}).click();
 await expect.poll(() => posts).toBe(1);
 await page.clock.fastForward(399);
 await expect(loadingChip(page)).toHaveCount(0);
 await expect(page.getByRole('button', {name: 'Download FIT workout', exact: true})).toBeDisabled();
 await page.clock.fastForward(1);
 await expect(loadingChip(page)).toBeVisible();

 await page.getByRole('button', {name: 'Endurance 90'}).click();
 await expect(page.locator('#wname')).toHaveValue('Endurance 90');
 await expect(loadingChip(page)).toBeVisible();

 const download = page.waitForEvent('download');
 held.release();
 expect((await download).suggestedFilename()).toBe('vo2max-4-5.fit');
 await expect(page.getByRole('status')).toContainText('FIT workout file downloaded to this device.');
 await expect(loadingChip(page)).toHaveCount(0);
});

function coachMessage(id: number, body: string, mine = false) {
 return {id, sender: mine ? 'Ann' : 'Coach Kim', body, created_at: '2026-12-10T18:00:00Z', mine};
}

async function openMessages(page: Page, handleThread: (route: Route) => Promise<void>, settled = true) {
 let open = 0;
 let devices = 0;
 await page.route('http://localhost:8000/**', async route => {
  open += 1;
  try {
   const url = new URL(route.request().url());
   const json = (body: unknown, status = 200) => route.fulfill({status, json: body});
   if (url.pathname === '/api/auth/session/') await json({user: {email: 'ann@example.com', username: 'ann', email_verified: true}, csrf_token: 'test'});
   else if (url.pathname === '/api/dashboard/') await json(dashboard);
   else if (url.pathname === '/api/activities/') await json([]);
   else if (url.pathname === '/api/strava/status/') await json({connected: false});
   else if (url.pathname === '/api/garmin/status/' || url.pathname === '/api/wahoo/status/') {
    devices += 1;
    await json({configured: false, connected: false});
   } else if (url.pathname === '/api/messages/') await json(inbox);
   else if (url.pathname === '/api/messages/threads/81/') await handleThread(route);
   else await json({});
  } finally {
   open -= 1;
  }
 });
 await page.goto(baseURL + '/messages');
 await expect(page.getByRole('heading', {name: 'Coach Kim', level: 2})).toBeVisible();
 if (settled) {
  await expect.poll(() => devices >= 2 && open === 0).toBe(true);
  await expect(loadingChip(page)).toHaveCount(0);
 }
 return {inFlight: () => open, deviceChecks: () => devices};
}

test('a refresh of the open conversation does not show Loading… @smoke', async ({page}) => {
 await watchLoading(page);
 await freezeClock(page);
 const poll = deferred();
 let gets = 0;
 await openMessages(page, async route => {
  gets += 1;
  const pageBody = gets === 1
   ? {items: [coachMessage(20, 'How did the intervals feel?')], before: 20}
   : {items: [coachMessage(20, 'How did the intervals feel?'), coachMessage(21, 'New note from the coach.')], before: 20};
  if (gets > 1) await poll.promise;
  await route.fulfill({json: pageBody});
 });
 await expect(page.getByText('How did the intervals feel?')).toBeVisible();

 await page.clock.fastForward(20_000);
 await expect.poll(() => gets).toBe(2);
 await page.clock.fastForward(500);
 await expect(loadingChip(page)).toHaveCount(0);
 poll.release();
 await expect(page.getByText('New note from the coach.')).toBeVisible();
 await page.clock.fastForward(1_000);
 await expect(loadingChip(page)).toHaveCount(0);
 expect(await loadingFlashes(page)).toEqual([]);
});

test('sending and loading older messages share one Loading… until the later request finishes @smoke', async ({page}) => {
 await freezeClock(page);
 const older = deferred();
 const sent = deferred();
 let olderGets = 0;
 let sends = 0;
 await openMessages(page, async route => {
  const url = new URL(route.request().url());
  if (route.request().method() === 'POST') {
   sends += 1;
   const body = route.request().postDataJSON();
   expect(body.body).toBe('Legs felt good.');
   expect(body.client_id).toMatch(/^[0-9a-f-]{36}$/);
   await sent.promise;
   return route.fulfill({status: 201, json: coachMessage(30, body.body, true)});
  }
  if (url.searchParams.get('before') === '20') {
   olderGets += 1;
   await older.promise;
   return route.fulfill({json: {items: [coachMessage(10, 'Welcome to the team.')], before: null}});
  }
  return route.fulfill({json: {items: [coachMessage(20, 'How did the intervals feel?')], before: 20}});
 });

 await page.getByLabel('Message', {exact: true}).fill('Legs felt good.');
 await page.getByRole('button', {name: 'Send message'}).click();
 await page.getByRole('button', {name: 'Load older messages'}).click();
 await expect.poll(() => sends).toBe(1);
 await expect.poll(() => olderGets).toBe(1);
 await page.clock.fastForward(399);
 await expect(loadingChip(page)).toHaveCount(0);
 await page.clock.fastForward(1);
 await expect(loadingChip(page)).toBeVisible();

 sent.release();
 await expect(page.getByText('Legs felt good.', {exact: true})).toBeVisible();
 await expect(loadingChip(page)).toBeVisible();
 await page.clock.fastForward(500);
 await expect(loadingChip(page)).toBeVisible();

 older.release();
 await expect(page.getByText('Welcome to the team.')).toBeVisible();
 await expect(loadingChip(page)).toHaveCount(0);
});

test('a request that finishes inside the delay starts a fresh wait for the next one', async ({page}) => {
 await freezeClock(page);
 const older = deferred();
 const sent = deferred();
 let holdOlder = true;
 let holdSend = false;
 await openMessages(page, async route => {
  const url = new URL(route.request().url());
  if (route.request().method() === 'POST') {
   if (holdSend) await sent.promise;
   const body = route.request().postDataJSON();
   return route.fulfill({status: 201, json: coachMessage(30, body.body, true)});
  }
  if (url.searchParams.get('before') === '20') {
   if (holdOlder) await older.promise;
   return route.fulfill({json: {items: [coachMessage(10, 'Welcome to the team.')], before: null}});
  }
  return route.fulfill({json: {items: [coachMessage(20, 'How did the intervals feel?')], before: 20}});
 });

 await page.getByRole('button', {name: 'Load older messages'}).click();
 await page.clock.fastForward(200);
 await expect(loadingChip(page)).toHaveCount(0);
 older.release();
 await expect(page.getByText('Welcome to the team.')).toBeVisible();
 await expect(loadingChip(page)).toHaveCount(0);
 await page.clock.fastForward(500);
 await expect(loadingChip(page)).toHaveCount(0);

 holdSend = true;
 await page.getByLabel('Message', {exact: true}).fill('Legs felt good.');
 await page.getByRole('button', {name: 'Send message'}).click();
 await page.clock.fastForward(399);
 await expect(loadingChip(page)).toHaveCount(0);
 await page.clock.fastForward(1);
 await expect(loadingChip(page)).toBeVisible();
 sent.release();
 await expect(page.getByText('Legs felt good.', {exact: true})).toBeVisible();
 await expect(loadingChip(page)).toHaveCount(0);
});

test('opening a conversation shows Loading… when the first fetch is slow @smoke', async ({page}) => {
 await freezeClock(page);
 const held = deferred();
 let gets = 0;
 const activity = await openMessages(page, async route => {
  gets += 1;
  if (gets === 1) await held.promise;
  await route.fulfill({json: {items: [coachMessage(20, 'How did the intervals feel?')], before: 20}});
 }, false);
 await expect(page.getByRole('status').getByText('Loading messages…')).toBeVisible();
 await expect.poll(() => gets === 1 && activity.deviceChecks() >= 2 && activity.inFlight() === 1).toBe(true);
 await expect(loadingChip(page)).toHaveCount(0);
 await page.clock.fastForward(399);
 await expect(loadingChip(page)).toHaveCount(0);
 await page.clock.fastForward(1);
 await expect(loadingChip(page)).toBeVisible();
 held.release();
 await expect(page.getByText('How did the intervals feel?')).toBeVisible();
 await expect(loadingChip(page)).toHaveCount(0);
});

test('a second request keeps the first delay when the earlier one finishes inside it', async ({page}) => {
 await freezeClock(page);
 const older = deferred();
 const sent = deferred();
 let olderGets = 0;
 let sends = 0;
 await openMessages(page, async route => {
  const url = new URL(route.request().url());
  if (route.request().method() === 'POST') {
   sends += 1;
   const body = route.request().postDataJSON();
   expect(body.body).toBe('Legs felt good.');
   await sent.promise;
   return route.fulfill({status: 201, json: coachMessage(30, body.body, true)});
  }
  if (url.searchParams.get('before') === '20') {
   olderGets += 1;
   await older.promise;
   return route.fulfill({json: {items: [coachMessage(10, 'Welcome to the team.')], before: null}});
  }
  return route.fulfill({json: {items: [coachMessage(20, 'How did the intervals feel?')], before: 20}});
 });

 await page.getByRole('button', {name: 'Load older messages'}).click();
 await expect.poll(() => olderGets).toBe(1);
 await page.clock.fastForward(200);
 await expect(loadingChip(page)).toHaveCount(0);

 await page.getByLabel('Message', {exact: true}).fill('Legs felt good.');
 await page.getByRole('button', {name: 'Send message'}).click();
 await expect.poll(() => sends).toBe(1);
 await page.clock.fastForward(100);
 await expect(loadingChip(page)).toHaveCount(0);

 older.release();
 await expect(page.getByText('Welcome to the team.')).toBeVisible();
 await expect(loadingChip(page)).toHaveCount(0);

 await page.clock.fastForward(99);
 await expect(loadingChip(page)).toHaveCount(0);
 await page.clock.fastForward(1);
 await expect(loadingChip(page)).toBeVisible();

 sent.release();
 await expect(page.getByText('Legs felt good.', {exact: true})).toBeVisible();
 await expect(loadingChip(page)).toHaveCount(0);
});
