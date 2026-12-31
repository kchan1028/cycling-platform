// @covers frontend/src/pages/Today.tsx
// @covers frontend/src/api/dashboard.ts
// @covers frontend/src/public/pages/Trust.tsx
import {expect, test, type Page, type Request} from '@playwright/test';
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

// 15:30 UTC is 08:30 in Los Angeles on Sunday 14 June 2026.
const STARTED = '2026-06-14T15:30:00.000Z';
const DAY = 'Sun, Jun 14';
const RIDE = 'Morning Loop';
const IMPORTED = `Imported "${RIDE}" (${DAY}). It's on your calendar and in Activities.`;
const PROBABLE = `This looks like "${RIDE}" (${DAY}), which is already in your activities, so nothing was added.`;
const SAME_FILE = `You've already imported this file ("${RIDE}", ${DAY}), so nothing was added.`;
const CONSENT = 'Turn on consent for training and heart-rate data in Profile before importing rides.';
const IMPORT_ANYWAY = "It's a different ride: import anyway";

const fitFile = {
 name: 'morning-loop.fit',
 mimeType: 'application/octet-stream',
 buffer: Buffer.from('fit-bytes-morning'),
};
const eveningFile = {
 name: 'evening-loop.fit',
 mimeType: 'application/octet-stream',
 buffer: Buffer.from('fit-bytes-evening'),
};
// 06:30 UTC is 23:30 the previous evening in Los Angeles: Sunday 14 June, not Monday 15 June.
const LATE = '2026-06-15T06:30:00.000Z';
const NIGHT = 'Night Ride';
const EVENING = 'Evening Loop';
const NIGHT_IMPORTED = `Imported "${NIGHT}" (${DAY}). It's on your calendar and in Activities.`;
const EVENING_PROBABLE = `This looks like "${EVENING}" (${DAY}), which is already in your activities, so nothing was added.`;
const EVENING_IMPORTED = `Imported "${EVENING}" (${DAY}). It's on your calendar and in Activities.`;

const morning = {
 id: 41, name: RIDE, source: 'fit', started_at: STARTED,
 duration_seconds: 5400, distance_km: 42.2, avg_power: 198, normalized_power: 214,
 avg_hr: 142, avg_cadence: 88, training_load: 86,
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

function rawBody(request: Request): string {
 const buffer = request.postDataBuffer();
 if (!buffer) throw new Error('FIT upload had no body');
 return buffer.toString('latin1');
}

const REFRESHED_READINESS = 71;

// Stubs the signed-in app. `onUpload` answers POST /api/fit/upload/.
// Activity reloads after the first one return the imported ride, and dashboard loads after an accepted upload the new readiness.
async function stubApp(page: Page, onUpload: (request: Request, index: number) => {status: number; json: unknown} | Promise<{status: number; json: unknown}>, importedActivities: unknown[] = [morning]) {
 const uploads: {body: string; csrf: string | undefined; method: string; path: string}[] = [];
 let activityFetches = 0;
 let accepted = false;
 await page.route('http://localhost:8000/**', async route => {
  const request = route.request();
  const url = request.url();
  if (url.includes('/fit/upload')) {
   // Recorded as sent, so tests assert the exact method and path rather than a substring.
   const index = uploads.length;
   uploads.push({body: rawBody(request), csrf: request.headers()['x-csrftoken'],
                 method: request.method(), path: new URL(url).pathname});
   const reply = await onUpload(request, index);
   if (reply.status === 201) accepted = true;
   await route.fulfill({status: reply.status, contentType: 'application/json', body: JSON.stringify(reply.json)});
   return;
  }
  const body = url.includes('/auth/session/') ? {user: signedInUser, csrf_token: 'test'}
   : url.includes('/activities/') ? (activityFetches++ === 0 ? [] : importedActivities)
   : url.includes('/dashboard/')
    ? (accepted ? {...dashboard, state: {...dashboard.state, readiness: REFRESHED_READINESS}} : dashboard)
   : url.includes('/strava/status/') ? {connected: false}
   : url.includes('/garmin/status/') ? {configured: false, connected: false}
   : {};
  await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
 });
 return {
  uploads,
  activityFetches: () => activityFetches,
 };
}

async function openToday(page: Page) {
 await page.goto(baseURL + '/today');
 await expect(page.getByRole('heading', {name: /^Good (morning|afternoon|evening), Demo\.$/})).toBeVisible();
 await expect(page.getByRole('button', {name: 'Upload FIT file'})).toBeEnabled();
}

async function chooseFit(page: Page, file: typeof fitFile = fitFile) {
 const chooser = page.waitForEvent('filechooser');
 await page.getByRole('button', {name: 'Upload FIT file'}).click();
 await (await chooser).setFiles(file);
}

test.beforeAll(async () => {
 await startVite();
});

test.afterAll(() => {
 devServer?.kill('SIGTERM');
});

function trainingConnections(page: Page) {
 return page.getByRole('article').filter({has: page.getByRole('heading', {name: 'Connect your training data'})});
}

test('an uploaded .FIT ride is posted once, shown on Today, and can be chosen again @smoke', async ({page}) => {
 let release = () => {};
 const hold = new Promise<void>(resolve => { release = resolve; });
 let held = true;
 const api = await stubApp(page, async () => {
  if (held) {
   held = false;
   await hold;
  }
  return {status: 201, json: {status: 'imported', activity: {name: RIDE, started_at: STARTED}}};
 });
 await openToday(page);
 const input = page.getByLabel('Ride FIT file');
 await expect(input).toHaveAttribute('accept', '.fit,.FIT');
 await expect(input).toHaveValue('');
 await expect(page.getByRole('heading', {name: /Synced Activities/})).toHaveCount(0);

 await chooseFit(page);
 await expect(page.getByRole('button', {name: 'Upload FIT file'})).toBeDisabled();
 await expect(page.getByRole('button', {name: 'Importing…'})).toHaveCount(0);
 await expect(trainingConnections(page).getByRole('status')).toHaveText('Importing morning-loop.fit…');
 await expect(input).toHaveValue('');
 release();

 await expect(trainingConnections(page).getByRole('status')).toHaveText(IMPORTED);
 await expect(page.getByRole('alert')).toHaveCount(0);
 await expect(page.getByRole('button', {name: IMPORT_ANYWAY})).toHaveCount(0);
 await expect(page.getByRole('button', {name: 'Upload FIT file'})).toBeEnabled();
 await expect(page.getByRole('heading', {name: 'Synced Activities (1)'})).toBeVisible();
 await expect(page.getByRole('link', {name: RIDE, exact: true})).toBeVisible();
 await expect(input).toHaveValue('');
 expect(api.uploads).toHaveLength(1);
 expect(api.uploads[0].csrf).toBe('test');
 expect(api.uploads[0]).toMatchObject({method: 'POST', path: '/api/fit/upload/'});
 expect(api.uploads[0].body).toContain('name="file"');
 expect(api.uploads[0].body).toContain('filename="morning-loop.fit"');
 expect(api.uploads[0].body).toContain('fit-bytes-morning');
 expect(api.uploads[0].body).not.toContain('name="force"');
 await expect.poll(() => api.activityFetches()).toBe(2);

 await chooseFit(page);
 await expect.poll(() => api.uploads.length).toBe(2);
 await expect(trainingConnections(page).getByRole('status')).toHaveText(IMPORTED);
 expect(api.uploads[1].csrf).toBe('test');
 expect(api.uploads[1]).toMatchObject({method: 'POST', path: '/api/fit/upload/'});
 expect(api.uploads[1].body).toContain('filename="morning-loop.fit"');
 expect(api.uploads[1].body).not.toContain('name="force"');
 await expect.poll(() => api.activityFetches()).toBe(3);
});

test('a probable match can be imported anyway @smoke', async ({page}) => {
 const api = await stubApp(page, (_request, index) => {
  if (index === 0) return {status: 200, json: {status: 'duplicate', reason: 'probable', activity: {name: RIDE, started_at: STARTED}}};
  return {status: 201, json: {status: 'imported', activity: {name: RIDE, started_at: STARTED}}};
 });
 await openToday(page);
 await chooseFit(page);

 await expect(trainingConnections(page).getByRole('status')).toHaveText(PROBABLE);
 await expect(page.getByRole('alert')).toHaveCount(0);
 await expect(page.getByRole('heading', {name: /Synced Activities/})).toHaveCount(0);
 expect(api.uploads).toHaveLength(1);
 expect(api.uploads[0].body).not.toContain('name="force"');
 expect(api.activityFetches()).toBe(1);
 const anyway = page.getByRole('button', {name: IMPORT_ANYWAY});
 await expect(anyway).toBeEnabled();

 await anyway.click();
 await expect.poll(() => api.uploads.length).toBe(2);
 await expect(trainingConnections(page).getByRole('status')).toHaveText(IMPORTED);
 await expect(anyway).toHaveCount(0);
 await expect(page.getByRole('heading', {name: 'Synced Activities (1)'})).toBeVisible();
 expect(api.uploads[1].csrf).toBe('test');
 expect(api.uploads[1]).toMatchObject({method: 'POST', path: '/api/fit/upload/'});
 expect(api.uploads[1].body).toContain('filename="morning-loop.fit"');
 expect(api.uploads[1].body).toContain('fit-bytes-morning');
 // The force field is exactly "true": the part ends right after it.
 expect(api.uploads[1].body).toMatch(/name="force"\r\n\r\ntrue\r\n--/);
 await expect.poll(() => api.activityFetches()).toBe(2);
});

test('an exact file match says the file was already imported and offers no override', async ({page}) => {
 const api = await stubApp(page, () => ({status: 200, json: {status: 'duplicate', reason: 'same_file', activity: {name: RIDE, started_at: STARTED}}}));
 await openToday(page);
 await chooseFit(page);
 await expect.poll(() => api.uploads.length).toBe(1);
 expect(api.uploads[0]).toMatchObject({method: 'POST', path: '/api/fit/upload/'});
 await expect(trainingConnections(page).getByRole('status')).toHaveText(SAME_FILE);
 await expect(page.getByRole('button', {name: IMPORT_ANYWAY})).toHaveCount(0);
 await expect(page.getByRole('heading', {name: /Synced Activities/})).toHaveCount(0);
 expect(api.uploads).toHaveLength(1);
 expect(api.uploads[0].body).not.toContain('name="force"');
 expect(api.activityFetches()).toBe(1);
});

test('a refused upload shows the server reason and keeps the rider signed in', async ({page}) => {
 const api = await stubApp(page, () => ({status: 403, json: {detail: CONSENT}}));
 await openToday(page);
 await chooseFit(page);
 await expect.poll(() => api.uploads.length).toBe(1);
 expect(api.uploads[0]).toMatchObject({method: 'POST', path: '/api/fit/upload/'});

 await expect(page.getByRole('alert')).toHaveText(CONSENT);
 await expect(trainingConnections(page).getByRole('status')).toHaveCount(0);
 await expect(page.getByRole('button', {name: 'Upload FIT file'})).toBeEnabled();
 await expect(page.getByRole('button', {name: IMPORT_ANYWAY})).toHaveCount(0);
 await expect(page.getByText('Signed in as')).toBeVisible();
 await expect(page.getByRole('heading', {name: /Synced Activities/})).toHaveCount(0);
 expect(api.uploads).toHaveLength(1);
 expect(api.uploads[0].body).toContain('filename="morning-loop.fit"');
 expect(api.activityFetches()).toBe(1);
});

test('a ride that starts on the next UTC day is labeled with the rider\'s local day', async ({page}) => {
 const night = {
  id: 42, name: NIGHT, source: 'fit', started_at: LATE,
  duration_seconds: 3600, distance_km: 28.5, avg_power: 180, normalized_power: 190,
  avg_hr: 140, avg_cadence: 85, training_load: 50,
 };
 const api = await stubApp(page, () => ({status: 201, json: {status: 'imported', activity: {name: NIGHT, started_at: LATE}}}), [night]);
 await openToday(page);
 await expect(page.getByText(`${dashboard.state.readiness}/100`)).toBeVisible();
 await chooseFit(page, {name: 'night-ride.fit', mimeType: 'application/octet-stream', buffer: Buffer.from('fit-bytes-night')});

 await expect(trainingConnections(page).getByRole('status')).toHaveText(NIGHT_IMPORTED);
 await expect(page.getByRole('alert')).toHaveCount(0);
 await expect(page.getByRole('heading', {name: 'Synced Activities (1)'})).toBeVisible();
 await expect(page.getByRole('link', {name: NIGHT, exact: true})).toBeVisible();
 await expect(page.getByText('Jun 14, 2026 • 60 mins • 28.5 km')).toBeVisible();
 await expect(page.getByText(`${REFRESHED_READINESS}/100`)).toBeVisible();
 expect(api.uploads).toHaveLength(1);
 expect(api.uploads[0]).toMatchObject({method: 'POST', path: '/api/fit/upload/'});
 expect(api.uploads[0].body).toContain('filename="night-ride.fit"');
 expect(api.uploads[0].body).not.toContain('name="force"');
 await expect.poll(() => api.activityFetches()).toBe(2);
});

test('a later file replaces a probable match, and import anyway forces only that file', async ({page}) => {
 let release = () => {};
 const hold = new Promise<void>(resolve => { release = resolve; });
 const api = await stubApp(page, async (_request, index) => {
  if (index === 0) return {status: 200, json: {status: 'duplicate', reason: 'probable', activity: {name: RIDE, started_at: STARTED}}};
  if (index === 1) {
   await hold;
   return {status: 200, json: {status: 'duplicate', reason: 'probable', activity: {name: EVENING, started_at: STARTED}}};
  }
  return {status: 201, json: {status: 'imported', activity: {name: EVENING, started_at: STARTED}}};
 });
 await openToday(page);
 await chooseFit(page);

 await expect(trainingConnections(page).getByRole('status')).toHaveText(PROBABLE);
 await expect(page.getByRole('button', {name: IMPORT_ANYWAY})).toBeEnabled();
 expect(api.uploads).toHaveLength(1);
 expect(api.uploads[0].body).toContain('filename="morning-loop.fit"');
 expect(api.uploads[0].body).not.toContain('name="force"');
 expect(api.activityFetches()).toBe(1);

 await chooseFit(page, eveningFile);
 await expect(page.getByRole('button', {name: 'Upload FIT file'})).toBeDisabled();
 await expect(trainingConnections(page).getByRole('status')).toHaveText('Importing evening-loop.fit…');
 await expect(page.getByRole('button', {name: IMPORT_ANYWAY})).toHaveCount(0);
 await expect.poll(() => api.uploads.length).toBe(2);
 expect(api.uploads[1]).toMatchObject({method: 'POST', path: '/api/fit/upload/'});
 expect(api.uploads[1].body).toContain('filename="evening-loop.fit"');
 expect(api.uploads[1].body).toContain('fit-bytes-evening');
 expect(api.uploads[1].body).not.toContain('morning-loop.fit');
 expect(api.uploads[1].body).not.toContain('name="force"');
 release();

 await expect(trainingConnections(page).getByRole('status')).toHaveText(EVENING_PROBABLE);
 await expect(page.getByRole('alert')).toHaveCount(0);
 const anyway = page.getByRole('button', {name: IMPORT_ANYWAY});
 await expect(anyway).toBeEnabled();
 expect(api.activityFetches()).toBe(1);

 await anyway.click();
 await expect.poll(() => api.uploads.length).toBe(3);
 await expect(trainingConnections(page).getByRole('status')).toHaveText(EVENING_IMPORTED);
 await expect(anyway).toHaveCount(0);
 expect(api.uploads[2].csrf).toBe('test');
 expect(api.uploads[2]).toMatchObject({method: 'POST', path: '/api/fit/upload/'});
 expect(api.uploads[2].body).toContain('filename="evening-loop.fit"');
 expect(api.uploads[2].body).toContain('fit-bytes-evening');
 expect(api.uploads[2].body).not.toContain('morning-loop.fit');
 expect(api.uploads[2].body).toMatch(/name="force"\r\n\r\ntrue\r\n--/);
 await expect.poll(() => api.activityFetches()).toBe(2);
});

test('keeping an uploaded FIT file says an accepted coach can open its timeline @smoke', async ({page}) => {
 await stubApp(page, () => ({status: 201, json: {}}));
 await openToday(page);
 const keep = page.getByRole('checkbox', {name: /Keep the original file with the ride, so you and any coach you’ve accepted can open its timeline later/});
 await expect(keep).toBeVisible();
 await expect(keep).not.toBeChecked();
 await expect(page.getByText('Only you can download it, and you can remove it from the ride page.')).toBeVisible();
});

test('the privacy policy says a coach can open a kept FIT timeline but not the file', async ({page}) => {
 await page.goto(baseURL + '/privacy/');
 await expect(page.getByRole('heading', {name: 'Rides you upload'})).toBeVisible();
 await expect(page.getByText('While you keep it, a coach you’ve accepted can open the ride’s timeline from it, second by second, but can’t download the file, and sees the route only if you’ve turned on route maps.')).toBeVisible();
});

test('the health data policy says an uploaded ride keeps a summary, and the file only if you choose to keep it', async ({page}) => {
 await page.goto(baseURL + '/health-data-privacy/');
 await expect(page.getByRole('heading', {name: 'Where it comes from'})).toBeVisible();
 await expect(page.getByText('From you (profile, workouts, daily check-ins, and rides you upload as FIT files), from a coach you’ve accepted and, if you connect it, from Strava. From an uploaded ride we keep a summary and the figures worked out from it. We keep the file itself, with its GPS route and second-by-second heart rate and power, only if you choose to keep it.')).toBeVisible();
 await expect(page.getByRole('listitem').filter({hasText: 'Coaches you have accepted.'})).toContainText('If you keep a ride’s FIT file, they can open its heart rate and power timeline, but can’t download the file.');
 await expect(page.getByText('never the GPS track')).toHaveCount(0);
 await expect(page.getByText('If you connect Wahoo and import rides, we keep completed cycling summaries, including available power, heart rate and cadence averages.')).toBeVisible();
});

test('the about and privacy pages describe Wahoo ride import', async ({page}) => {
 await page.goto(baseURL + '/about/');
 await expect(page.getByText('Imported rides sit next to the plan, with load, zones and trends.')).toBeVisible();
 await expect(page.getByText('Importing rides from Garmin is not available yet. Import rides from Strava, Wahoo or a FIT file.')).toBeVisible();

 await page.goto(baseURL + '/privacy/');
 await expect(page.getByRole('heading', {name: 'Wahoo', exact: true})).toBeVisible();
 await expect(page.getByText('When you choose to import Wahoo rides, we fetch your recent workouts with your consent and keep only completed cycling summaries.')).toBeVisible();
 await expect(page.getByText('sport type, start time, duration, distance, ascent, power, heart rate, cadence and training load when available.')).toBeVisible();
 await expect(page.getByText(/delete the tokens, IDs, and imported Wahoo rides/)).toBeVisible();
 await expect(page.getByText(/We don.t read activities or health data from Garmin/)).toBeVisible();
});
