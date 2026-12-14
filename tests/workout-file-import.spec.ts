// @covers frontend/src/pages/Calendar.tsx
// @covers frontend/src/api/workouts.ts
// @covers frontend/src/pages/workoutLibrary.css
import {expect, test, type Page, type Request} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const TIMEZONE = 'America/Los_Angeles';
process.env.TZ = TIMEZONE;
const FIXED_NOW = new Date(2026, 11, 9, 12, 0, 0);
test.use({timezoneId: TIMEZONE});

const frontendDir = path.resolve(process.cwd(), 'frontend');
const signedInUser = {email: 'rider@example.com', username: 'rider', email_verified: true};
const dashboard = {
 athlete: {id: 7, name: 'Demo Athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete'},
 state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [],
 announcements: [],
};

const ZWO = Buffer.from('<workout_file><name>Morning ride</name><workout></workout></workout_file>');
const NOTES = Buffer.from('not a workout');
const SKIPPED = 'Choose a ZWO, ERG, MRC or FIT workout file.';

type Saved = {
 id: number;
 name: string;
 workout_type: string;
 duration_minutes: number;
 target_intensity: number;
 notes: string;
 structure: null;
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
 if (!buffer) throw new Error('Workout import had no body');
 return buffer.toString('latin1');
}

function savedWorkout(id: number, name = 'Morning ride'): Saved {
 return {id, name, workout_type: 'Endurance', duration_minutes: 30, target_intensity: 0.67, notes: '', structure: null};
}

async function stubCalendar(page: Page, onImport: (request: Request, index: number) => Promise<{status: number; json: unknown}>) {
 const library: Saved[] = [];
 const uploads: {body: string; csrf: string | undefined; contentType: string; method: string; path: string}[] = [];
 let libraryGets = 0;
 await page.route('http://localhost:8000/**', async route => {
  const request = route.request();
  const url = request.url();
  if (url.includes('/saved-workouts/import/')) {
   const index = uploads.length;
   uploads.push({
    body: rawBody(request),
    csrf: request.headers()['x-csrftoken'],
    contentType: request.headers()['content-type'] ?? '',
    method: request.method(),
    path: new URL(url).pathname,
   });
   const reply = await onImport(request, index);
   await route.fulfill({status: reply.status, contentType: 'application/json', body: JSON.stringify(reply.json)});
   return;
  }
  if (url.includes('/workout-library/')) {
   libraryGets += 1;
   await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(library)});
   return;
  }
  const body = url.includes('/auth/session/') ? {user: signedInUser, csrf_token: 'test'}
   : url.includes('/activities/') || url.includes('/workouts/') ? []
   : url.includes('/dashboard/') ? dashboard
   : url.includes('/training-plans/') || url.includes('/workout-templates/') ? []
   : url.includes('/strava/status/') ? {connected: false}
   : url.includes('/account/timezones/') ? ['UTC', 'America/Los_Angeles']
   : {};
  await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
 });
 return {library, uploads, libraryGets: () => libraryGets};
}

async function openBuilder(page: Page) {
 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/calendar');
 await expect(page.getByRole('region', {name: 'Training calendar'})).toBeVisible();
 await page.getByRole('button', {name: 'Schedule Workout', exact: true}).click();
 const builder = page.getByRole('dialog', {name: 'Schedule Structured Workout'});
 await expect(builder).toBeVisible();
 return builder;
}

async function chooseFiles(page: Page) {
 await page.getByLabel('Import workout files').setInputFiles([
  {name: 'morning.zwo', mimeType: 'application/xml', buffer: ZWO},
  {name: 'notes.txt', mimeType: 'text/plain', buffer: NOTES},
 ]);
}

test.beforeAll(async () => {
 await startVite();
});

test.afterAll(() => {
 devServer?.kill('SIGTERM');
});

test('imports workout files into the open library and sends the same files again @smoke', async ({page}) => {
 let release = () => {};
 const hold = new Promise<void>(resolve => { release = resolve; });
 let held = true;
 const api = await stubCalendar(page, async () => {
  if (held) {
   held = false;
   await hold;
  }
  const saved = savedWorkout(500 + api.library.length);
  api.library.push(saved);
  return {status: 200, json: {
   imported: [saved],
   skipped: [{file: 'notes.txt', reason: SKIPPED}],
  }};
 });

 const builder = await openBuilder(page);
 const library = builder.getByRole('region', {name: 'Personal workout library'});
 const input = library.getByLabel('Import workout files');
 const result = library.locator('.workout-library-import-result');
 await expect(input).toBeEnabled();
 await expect(input).toHaveAttribute('accept', '.zwo,.erg,.mrc,.fit');
 await expect(input).toHaveAttribute('multiple', '');
 await expect(input).toHaveValue('');
 await expect(result).toBeHidden();
 await expect(library.getByRole('list', {name: 'Saved workouts'})).toHaveCount(0);
 expect(api.libraryGets()).toBe(0);

 await chooseFiles(page);
 await expect(input).toBeDisabled();
 await expect(result).toHaveText('Importing workout files…');
 await expect(library.getByRole('alert')).toHaveCount(0);
 release();

 await expect(result).toContainText('1 imported, 1 skipped.');
 await expect(library.getByRole('list', {name: 'Imported workouts'})).toHaveText('Morning ride');
 const skipped = library.getByRole('list', {name: 'Skipped files'});
 await expect(skipped).toHaveText(`notes.txt · ${SKIPPED}`);
 await expect(skipped.locator('li')).toHaveCSS('overflow-wrap', 'anywhere');
 await expect(input).toBeEnabled();
 await expect(input).toHaveValue('');
 expect(api.uploads).toHaveLength(1);
 expect(api.uploads[0].csrf).toBe('test');
 expect(api.uploads[0]).toMatchObject({method: 'POST', path: '/api/saved-workouts/import/'});
 expect(api.uploads[0].contentType).toContain('multipart/form-data');
 expect(api.uploads[0].contentType).not.toContain('application/json');
 expect(api.uploads[0].body).toContain('name="files"');
 expect(api.uploads[0].body).toContain('filename="morning.zwo"');
 expect(api.uploads[0].body).toContain('filename="notes.txt"');
 expect(api.uploads[0].body).toContain('<name>Morning ride</name>');
 expect(api.uploads[0].body).toContain('not a workout');
 expect(api.libraryGets()).toBe(0);

 await library.getByRole('button', {name: 'Load from my library'}).click();
 const saved = library.getByRole('list', {name: 'Saved workouts'});
 await expect(saved.getByRole('listitem')).toHaveCount(1);
 await expect(saved.getByRole('button', {name: /Morning ride/})).toContainText('Endurance · 30 min');
 expect(api.libraryGets()).toBe(1);

 await chooseFiles(page);
 await expect(saved.getByRole('listitem')).toHaveCount(2);
 await expect(result).toContainText('1 imported, 1 skipped.');
 expect(api.uploads).toHaveLength(2);
 expect(api.uploads[1].body).toContain('filename="morning.zwo"');
 expect(api.libraryGets()).toBe(2);
});

test('a failed import shows the error and keeps the library that already loaded', async ({page}) => {
 let calls = 0;
 const api = await stubCalendar(page, async () => {
  calls += 1;
  if (calls === 1) {
   const saved = savedWorkout(501);
   api.library.push(saved);
   return {status: 200, json: {imported: [saved], skipped: []}};
  }
  return {status: 400, json: {detail: 'Import is unavailable.'}};
 });

 const builder = await openBuilder(page);
 const library = builder.getByRole('region', {name: 'Personal workout library'});
 const result = library.locator('.workout-library-import-result');
 await chooseFiles(page);
 await expect(result).toContainText('1 imported, 0 skipped.');
 await expect(library.getByRole('list', {name: 'Imported workouts'})).toHaveText('Morning ride');

 await chooseFiles(page);
 await expect(library.getByRole('alert')).toHaveText('Import is unavailable.');
 await expect(result).toBeHidden();
 await expect(library.getByRole('list', {name: 'Imported workouts'})).toHaveCount(0);
 await expect(library.getByLabel('Import workout files')).toBeEnabled();

 await library.getByRole('button', {name: 'Load from my library'}).click();
 await expect(library.getByRole('list', {name: 'Saved workouts'}).getByRole('listitem')).toHaveCount(1);
 expect(api.libraryGets()).toBe(1);
});

test('a batch that saves nothing does not reload the library', async ({page}) => {
 const api = await stubCalendar(page, async () => ({status: 200, json: {
  imported: [],
  skipped: [{file: 'broken.zwo', reason: 'That file isn’t a readable ZWO file.'}],
 }}));

 const builder = await openBuilder(page);
 const library = builder.getByRole('region', {name: 'Personal workout library'});
 await library.getByRole('button', {name: 'Load from my library'}).click();
 await expect(library.getByText('Save a workout from your calendar or the builder to find it here.')).toBeVisible();
 const getsAfterOpen = api.libraryGets();
 expect(getsAfterOpen).toBeGreaterThan(0);

 await page.getByLabel('Import workout files').setInputFiles({
  name: 'broken.zwo', mimeType: 'application/xml', buffer: Buffer.from('<broken'),
 });
 const result = library.locator('.workout-library-import-result');
 await expect(result).toContainText('0 imported, 1 skipped.');
 await expect(library.getByRole('list', {name: 'Imported workouts'})).toHaveCount(0);
 await expect(library.getByRole('list', {name: 'Skipped files'})).toHaveText('broken.zwo · That file isn’t a readable ZWO file.');
 await expect(library.getByText('Save a workout from your calendar or the builder to find it here.')).toBeVisible();
 expect(api.libraryGets()).toBe(getsAfterOpen);
 expect(api.uploads).toHaveLength(1);
 expect(api.uploads[0].body).toContain('filename="broken.zwo"');
});
