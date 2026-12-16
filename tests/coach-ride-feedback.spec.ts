// @covers frontend/src/components/CoachRideFeedback.tsx
// @covers frontend/src/pages/CoachAthleteCalendar.tsx
// @covers frontend/src/api/coach.ts
// @covers frontend/src/components/RideDetailModal.tsx
// @covers frontend/src/pages/Calendar.tsx
// @covers frontend/src/types/types.ts
import {expect, test, type Page, type Route} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import {emptyPowerProfile} from './support/emptyPowerProfile';

const TIMEZONE = 'America/Los_Angeles';
process.env.TZ = TIMEZONE;
test.use({locale: 'en-US', timezoneId: TIMEZONE});

const frontendDir = path.resolve(process.cwd(), 'frontend');
const coachUser = {email: 'coach@example.com', username: 'coach', email_verified: true};
const athleteUser = {email: 'rider@example.com', username: 'rider', email_verified: true};

// Monday 7 Dec 2026, 8:30am Pacific. Footer dates use the same zone.
const MON = '2026-12-07T16:30:00.000Z';
const TUE = '2026-12-08T18:00:00.000Z';
const SUN = '2026-12-06T17:00:00.000Z';
const WED_NOON = '2026-12-09T20:00:00.000Z';

const coachDashboard = {
 athlete: {id: 3, name: 'Coach Kim', ftp: 280, weekly_hours: 10, primary_goal: 'Coaching', role: 'coach'},
 state: {readiness: 80, acute_load: 70, chronic_load: 65, form: 5},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [],
 announcements: [],
};
const athleteDashboard = {
 athlete: {id: 7, name: 'Demo Athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete'},
 state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [],
 announcements: [],
};

type Note = {id: number; coach_id: number; coach_name: string; body: string; created_at: string; updated_at: string};
type Write = {method: string; path: string; body: unknown; csrf: string | undefined};

function note(id: number, coachId: number, coachName: string, body: string, created: string): Note {
 return {id, coach_id: coachId, coach_name: coachName, body, created_at: created, updated_at: created};
}

function ride(id: number, name: string, started: string, seconds: number, extra: Record<string, unknown> = {}) {
 return {
  id, name, sport_type: 'Ride', started_at: started, duration_seconds: seconds,
  distance_km: 0, avg_power: null, normalized_power: null, training_load: 0, feedback: [],
  ...extra,
 };
}

const ownNote = note(5, 3, 'Coach Kim', 'Keep the cadence up.', TUE);
const samNote = note(6, 8, 'Sam Coach', 'Nice line from Sam.', MON);
const tempo = ride(21, 'Tempo', MON, 5400, {
 distance_km: 42.2, avg_power: 180, normalized_power: 210, training_load: 80,
 feedback: [ownNote, samNote],
});
const easy = ride(22, 'Easy Spin', TUE, 2700, {distance_km: 0, avg_power: 0, normalized_power: null, feedback: []});
const hill = ride(23, 'Hill', SUN, 1800, {distance_km: null, feedback: [note(7, 3, 'Coach Kim', 'Short and sharp.', SUN)]});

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

function readJson(route: Route) {
 const raw = route.request().postData();
 if (!raw) return null;
 try { return JSON.parse(raw) as {body?: string}; } catch { return null; }
}

async function json(route: Route, status: number, body: unknown) {
 await route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body)});
}

type CoachState = {
 athleteFor: (urlId: string) => {id: number; name: string};
 ridesFor: (urlId: string) => {status: number; body: unknown};
 holdFor: string | null;
 hold: Promise<void> | null;
 holdWrite: Promise<void> | null;
 rejectWrite: string | null;
 writes: Write[];
 rideGets: string[];
};

function coachState(overrides: Partial<CoachState> = {}): CoachState {
 return {
  athleteFor: urlId => ({id: Number(urlId), name: urlId === '12' ? 'Bo' : 'Ann'}),
  ridesFor: urlId => ({status: 200, body: urlId === '12' ? [ride(31, 'Bo Spin', TUE, 3600, {distance_km: 20, feedback: []})] : [easy, tempo, hill]}),
  holdFor: null,
  hold: null,
  holdWrite: null,
  rejectWrite: null,
  writes: [],
  rideGets: [],
  ...overrides,
 };
}

async function installCoach(page: Page, state: CoachState) {
 await page.unroute('http://localhost:8000/**').catch(() => {});
 await page.route('http://localhost:8000/**', async route => {
  const request = route.request();
  const url = new URL(request.url());
  const method = request.method();
  const pathname = url.pathname;

  if (pathname.endsWith('/auth/session/')) {
   await json(route, 200, {user: coachUser, csrf_token: 'test'});
   return;
  }
  const feedback = pathname.match(/^\/api\/coach\/athletes\/(\d+)\/rides\/(\d+)\/feedback\/(\d+\/)?$/);
  if (feedback && method !== 'GET') {
   const body = readJson(route);
   state.writes.push({method, path: pathname, body, csrf: request.headers()['x-csrftoken']});
   if (state.holdWrite) await state.holdWrite;
   if (state.rejectWrite) {
    await json(route, 404, {detail: state.rejectWrite});
    return;
   }
   if (method === 'DELETE') {
    await route.fulfill({status: 204, body: ''});
    return;
   }
   const text = body?.body ?? '';
   const saved = note(method === 'POST' ? 9 : 5, 3, 'Coach Kim', text, method === 'POST' ? '2026-12-09T18:00:00.000Z' : TUE);
   await json(route, method === 'POST' ? 201 : 200, saved);
   return;
  }
  const rides = pathname.match(/^\/api\/coach\/athletes\/(\d+)\/rides\/$/);
  if (rides && method === 'GET') {
   state.rideGets.push(rides[1]);
   if (state.holdFor === rides[1] && state.hold) await state.hold;
   const result = state.ridesFor(rides[1]);
   await json(route, result.status, result.body);
   return;
  }
  const workouts = pathname.match(/^\/api\/coach\/athletes\/(\d+)\/workouts\/$/);
  if (workouts && method === 'GET') {
   const athlete = state.athleteFor(workouts[1]);
   await json(route, 200, {athlete: {...athlete, role: 'athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium'}, workouts: [], events: []});
   return;
  }
  if (pathname === '/api/coach/athletes/' && method === 'GET') {
   await json(route, 200, [
    {id: 11, name: 'Ann', primary_goal: 'Criterium', ftp: 250, weekly_hours: 8},
    {id: 12, name: 'Bo', primary_goal: 'Gran fondo', ftp: 220, weekly_hours: 6},
   ]);
   return;
  }
  if (pathname.includes('/power-profile/')) {
   await json(route, 200, emptyPowerProfile);
   return;
  }
  const body = pathname.startsWith('/api/coach/roster/') ? {week_start: '2026-12-07', week_end: '2026-12-13', athletes: []}
   : pathname.startsWith('/api/coach/templates/') || pathname.startsWith('/api/coach/invitations/') || pathname.includes('/activities/') ? []
   : pathname.includes('/dashboard/') ? coachDashboard
   : pathname.includes('/strava/status/') ? {connected: false}
   : {};
  await json(route, 200, body);
 });
}

async function installAthlete(page: Page, activities: unknown[]) {
 await page.unroute('http://localhost:8000/**').catch(() => {});
 await page.route('http://localhost:8000/**', async route => {
  const pathname = new URL(route.request().url()).pathname;
  const body = pathname.endsWith('/auth/session/') ? {user: athleteUser, csrf_token: 'test'}
   : pathname.includes('/activities/') ? activities
   : pathname.includes('/dashboard/') ? athleteDashboard
   : pathname.includes('/strava/status/') ? {connected: false}
   : pathname.includes('/workouts/') || pathname.includes('/workout-templates/') || pathname.includes('/training-plans/') ? []
   : {};
  await json(route, 200, body);
 });
}

const shownTo = (name: string) => `Feedback you leave shows on the ride in ${name}\u2019s calendar.`;

test.beforeAll(async () => {
 await startVite();
});

test.afterAll(() => {
 devServer?.kill('SIGTERM');
});

test('a coach reads recent rides and can leave, edit, and remove only their own feedback @smoke', async ({page}) => {
 const state = coachState();
 await installCoach(page, state);
 await page.goto(baseURL + '/coaching/11');

 const region = page.getByRole('region', {name: 'Recent rides'});
 await expect(page.getByRole('heading', {name: "Ann's Calendar"})).toBeVisible();
 await expect(region.getByRole('heading', {name: 'Recent rides'})).toBeVisible();
 await expect(region.getByText(shownTo('Ann'))).toBeVisible();
 // Server order, normalized power ahead of average, zeros omitted, note counts pluralized.
 await expect(region.locator('summary')).toHaveText([
  'Easy Spin · Tue, Dec 8 · 45 min',
  'Tempo · Mon, Dec 7 · 1h 30m · 42.2 km · 210 W · 2 notes',
  'Hill · Sun, Dec 6 · 30 min · 1 note',
 ]);

 const tempoDetails = region.locator('details', {has: page.locator('summary', {hasText: 'Tempo'})});
 await tempoDetails.locator('summary').click();
 const sam = tempoDetails.locator('blockquote', {hasText: 'Nice line from Sam.'});
 await expect(sam).toContainText('Sam Coach, Dec 7');
 await expect(sam.getByRole('button')).toHaveCount(0);
 const mine = tempoDetails.locator('blockquote', {hasText: 'Keep the cadence up.'});
 await expect(mine).toContainText('Coach Kim, Dec 8');
 await expect(tempoDetails.getByRole('button', {name: 'Edit'})).toHaveCount(1);
 await expect(tempoDetails.getByRole('button', {name: 'Delete'})).toHaveCount(1);

 await mine.getByRole('button', {name: 'Edit'}).click();
 const editor = tempoDetails.getByLabel('Edit your feedback');
 await expect(editor).toHaveValue('Keep the cadence up.');
 await editor.fill('   ');
 await expect(tempoDetails.getByRole('button', {name: 'Save'})).toBeDisabled();
 await tempoDetails.getByRole('button', {name: 'Cancel'}).click();
 await expect(mine).toBeVisible();
 expect(state.writes).toHaveLength(0);

 await mine.getByRole('button', {name: 'Edit'}).click();
 await tempoDetails.getByLabel('Edit your feedback').fill('Sit in on the climb.');
 await tempoDetails.getByRole('button', {name: 'Save'}).click();
 await expect(tempoDetails.locator('blockquote', {hasText: 'Sit in on the climb.'})).toContainText('Coach Kim, Dec 8');
 await expect(tempoDetails.getByText('Keep the cadence up.')).toHaveCount(0);

 const draft = tempoDetails.getByLabel('Feedback on Tempo');
 const send = tempoDetails.getByRole('button', {name: 'Send feedback'});
 await expect(send).toBeDisabled();
 await draft.fill('   ');
 await expect(send).toBeDisabled();
 await draft.fill('Hold the last effort.');
 await send.click();
 const added = tempoDetails.locator('blockquote', {hasText: 'Hold the last effort.'});
 await expect(added).toContainText('Coach Kim, Dec 9');
 await expect(draft).toHaveValue('');
 await expect(tempoDetails.locator('summary')).toContainText('3 notes');

 await added.getByRole('button', {name: 'Delete'}).click();
 await expect(added).toHaveCount(0);
 await expect(tempoDetails.locator('summary')).toContainText('2 notes');
 await expect(sam).toBeVisible();
 await expect(tempoDetails.locator('blockquote', {hasText: 'Sit in on the climb.'})).toBeVisible();

 expect(state.writes).toEqual([
  {method: 'PATCH', path: '/api/coach/athletes/11/rides/21/feedback/5/', body: {body: 'Sit in on the climb.'}, csrf: 'test'},
  {method: 'POST', path: '/api/coach/athletes/11/rides/21/feedback/', body: {body: 'Hold the last effort.'}, csrf: 'test'},
  {method: 'DELETE', path: '/api/coach/athletes/11/rides/21/feedback/9/', body: null, csrf: 'test'},
 ]);
 await expect(page.getByText('Signed in as')).toContainText('coach@example.com');
});

test('an athlete reads coach feedback on the ride, and a ride with none hides it @smoke', async ({page}) => {
 const hillRepeats = {
  id: 41, name: 'Hill Repeats', source: 'strava', started_at: '2026-12-09T16:15:00.000Z',
  duration_seconds: 3600, distance_km: 30, avg_power: 200, normalized_power: 220,
  avg_hr: 150, avg_cadence: 90, training_load: 70,
  coach_feedback: [
   note(1, 3, 'Coach Kim', 'Hold the last effort.\nDon\u2019t surge early.', '2026-12-09T18:00:00.000Z'),
   note(2, 8, 'Sam Coach', 'Nice and steady.', TUE),
  ],
 };
 const quiet = {
  id: 42, name: 'Quiet Spin', source: 'strava', started_at: TUE,
  duration_seconds: 1800, distance_km: 15, avg_power: 120, normalized_power: null,
  avg_hr: null, avg_cadence: null, training_load: 20,
  coach_feedback: [],
 };
 await installAthlete(page, [hillRepeats, quiet]);
 await page.clock.setFixedTime(new Date(WED_NOON));
 await page.goto(baseURL + '/calendar');
 await expect(page.getByRole('region', {name: 'Training calendar'})).toBeVisible();

 await page.getByRole('button', {name: 'Ride details: Hill Repeats'}).click();
 const dialog = page.getByRole('dialog');
 const feedback = dialog.getByRole('region', {name: 'Coach feedback'});
 await expect(feedback.getByRole('heading', {name: 'Coach feedback'})).toBeVisible();
 await expect(feedback.locator('blockquote')).toHaveCount(2);
 const first = feedback.locator('blockquote').nth(0);
 await expect(first).toHaveCSS('white-space', 'pre-wrap');
 expect(await first.evaluate(node => node.childNodes[0].textContent)).toBe('Hold the last effort.\nDon\u2019t surge early.');
 await expect(first.locator('footer')).toHaveText('Coach Kim, Dec 9');
 await expect(feedback.locator('blockquote').nth(1)).toContainText('Nice and steady.');
 await expect(feedback.locator('blockquote').nth(1).locator('footer')).toHaveText('Sam Coach, Dec 8');
 await expect(dialog.getByRole('button', {name: 'Edit'})).toHaveCount(0);
 await expect(dialog.getByRole('button', {name: 'Delete'})).toHaveCount(0);
 await expect(dialog.getByRole('button', {name: 'Send feedback'})).toHaveCount(0);

 await dialog.getByRole('button', {name: 'Close'}).click();
 await expect(page.getByRole('dialog')).toHaveCount(0);
 await page.getByRole('button', {name: 'Ride details: Quiet Spin'}).click();
 await expect(page.getByRole('dialog').getByRole('heading', {name: 'Quiet Spin'})).toBeVisible();
 await expect(page.getByRole('region', {name: 'Coach feedback'})).toHaveCount(0);
});

test('no rides, a failed load, and a rejected note stay on the recent rides panel', async ({page}) => {
 const state = coachState({ridesFor: () => ({status: 200, body: []})});
 await installCoach(page, state);
 await page.goto(baseURL + '/coaching/11');
 const region = page.getByRole('region', {name: 'Recent rides'});
 await expect(region.getByText('No rides imported yet.')).toBeVisible();
 await expect(region.locator('details')).toHaveCount(0);

 state.ridesFor = () => ({status: 403, body: {detail: 'Only coach accounts can give ride feedback.'}});
 await page.goto(baseURL + '/coaching/11');
 await expect(region.getByRole('alert')).toHaveText('Only coach accounts can give ride feedback.');
 await expect(region.getByText('No rides imported yet.')).toHaveCount(0);
 await expect(region.getByText('Loading…')).toHaveCount(0);
 await expect(page.getByRole('heading', {name: "Ann's Calendar"})).toBeVisible();
 await expect(page.getByText('Signed in as')).toContainText('coach@example.com');

 state.ridesFor = () => ({status: 200, body: [easy]});
 state.rejectWrite = 'Ride not found.';
 await page.goto(baseURL + '/coaching/11');
 const easyDetails = region.locator('details', {has: page.locator('summary', {hasText: 'Easy Spin'})});
 await easyDetails.locator('summary').click();
 const draft = easyDetails.getByLabel('Feedback on Easy Spin');
 await draft.fill('Too late, the ride is gone.');
 await easyDetails.getByRole('button', {name: 'Send feedback'}).click();
 await expect(easyDetails.getByRole('alert')).toHaveText('Ride not found.');
 await expect(draft).toHaveValue('Too late, the ride is gone.');
 await expect(easyDetails.locator('blockquote')).toHaveCount(0);
 await expect(easyDetails.getByRole('button', {name: 'Send feedback'})).toBeEnabled();
 expect(state.writes.map(write => write.method)).toEqual(['POST']);
});

test('the recent rides panel shows only the athlete being viewed, even when an earlier athlete\u2019s rides arrive late', async ({page}) => {
 let release = () => {};
 const held = new Promise<void>(resolve => { release = resolve; });
 const state = coachState({holdFor: '11', hold: held});
 try {
  await installCoach(page, state);
  await page.goto(baseURL + '/coaching/11');
  await expect(page.getByRole('region', {name: 'Recent rides'}).getByText('Loading…')).toBeVisible();
  await expect.poll(() => state.rideGets.includes('11')).toBe(true);

  await page.getByRole('link', {name: 'Back to My Athletes'}).click();
  await expect(page.getByRole('heading', {name: 'My Athletes'})).toBeVisible();
  await page.locator('a[href="/coaching/12"]').click();
  await expect(page.getByRole('heading', {name: "Bo's Calendar"})).toBeVisible();
  const region = page.getByRole('region', {name: 'Recent rides'});
  await expect(region.getByText(shownTo('Bo'))).toBeVisible();
  await expect(region.locator('summary strong')).toHaveText(['Bo Spin']);

  const late = page.waitForResponse(response => response.url().includes('/coach/athletes/11/rides/') && response.request().method() === 'GET');
  release();
  await late;
  // The panel is keyed by athlete, so Ann's late rides can't reach Bo's panel; give them time to arrive anyway.
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 150)));
  await expect(region.locator('summary strong')).toHaveText(['Bo Spin']);
  await expect(page.getByText('Tempo', {exact: true})).toHaveCount(0);
  await expect(page.getByText('Easy Spin', {exact: true})).toHaveCount(0);
  expect(state.rideGets).toEqual(['11', '12']);
 } finally {
  release();
 }
});

test('a mismatched athlete payload does not open that athlete\u2019s rides', async ({page}) => {
 const state = coachState({athleteFor: () => ({id: 99, name: 'Pat'})});
 await installCoach(page, state);
 await page.goto(baseURL + '/coaching/11');
 await expect(page.getByRole('heading', {name: "Pat's Calendar"})).toBeVisible();
 await expect(page.getByRole('region', {name: 'Training calendar'})).toBeVisible();
 await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 50)));
 expect(state.rideGets).toEqual([]);
 await expect(page.getByRole('region', {name: 'Recent rides'})).toHaveCount(0);
});

test('a ride shows average power when normalized power is missing, keeps line breaks, and dates the note from when it was written', async ({page}) => {
 const written = note(4, 3, 'Coach Kim', 'Line one.\nLine two.', MON);
 written.updated_at = '2026-12-10T18:00:00.000Z';
 const steady = ride(24, 'Steady', MON, 3600, {
  distance_km: 12.34, avg_power: 199.2, normalized_power: null, feedback: [written],
 });
 const state = coachState({ridesFor: () => ({status: 200, body: [steady]})});
 await installCoach(page, state);
 await page.goto(baseURL + '/coaching/11');

 const region = page.getByRole('region', {name: 'Recent rides'});
 await expect(region.locator('summary')).toHaveText([
  'Steady · Mon, Dec 7 · 1h 00m · 12.3 km · 199 W · 1 note',
 ]);
 const details = region.locator('details');
 await details.locator('summary').click();
 const quote = details.locator('blockquote');
 await expect(quote).toHaveCSS('white-space', 'pre-wrap');
 expect(await quote.evaluate(node => node.childNodes[0].textContent)).toBe('Line one.\nLine two.');
 await expect(quote.locator('footer')).toContainText('Coach Kim, Dec 7');

 const draft = details.getByLabel('Feedback on Steady');
 const editor = details.getByLabel('Edit your feedback');
 await expect(draft).toHaveAttribute('maxlength', '2000');
 await draft.fill('y'.repeat(2001));
 await expect(draft).toHaveValue('y'.repeat(2000));
 await quote.getByRole('button', {name: 'Edit'}).click();
 await expect(editor).toHaveAttribute('maxlength', '2000');
 await editor.fill('z'.repeat(2001));
 await expect(editor).toHaveValue('z'.repeat(2000));
});

test('a rejected edit or delete leaves the note in place and shows the error', async ({page}) => {
 const state = coachState({
  ridesFor: () => ({status: 200, body: [tempo]}),
  rejectWrite: 'Feedback not found.',
 });
 await installCoach(page, state);
 await page.goto(baseURL + '/coaching/11');
 const tempoDetails = page.getByRole('region', {name: 'Recent rides'}).locator('details', {has: page.locator('summary', {hasText: 'Tempo'})});
 await tempoDetails.locator('summary').click();
 const mine = tempoDetails.locator('blockquote', {hasText: 'Keep the cadence up.'});
 await mine.getByRole('button', {name: 'Edit'}).click();
 const editor = tempoDetails.getByLabel('Edit your feedback');
 await editor.fill('This should not stick.');
 await tempoDetails.getByRole('button', {name: 'Save'}).click();
 await expect(tempoDetails.getByRole('alert')).toHaveText('Feedback not found.');
 await expect(editor).toHaveValue('This should not stick.');
 await expect(tempoDetails.getByRole('button', {name: 'Save'})).toBeEnabled();
 await tempoDetails.getByRole('button', {name: 'Cancel'}).click();
 await expect(mine).toContainText('Keep the cadence up.');

 // A different message, so the edit's alert can't satisfy the delete check.
 state.rejectWrite = 'Feedback already deleted.';
 await mine.getByRole('button', {name: 'Delete'}).click();
 await expect(tempoDetails.getByRole('alert')).toHaveText('Feedback already deleted.');
 await expect(mine).toContainText('Keep the cadence up.');
 await expect(tempoDetails.locator('blockquote', {hasText: 'Nice line from Sam.'}).getByRole('button')).toHaveCount(0);
 expect(state.writes.map(write => write.method)).toEqual(['PATCH', 'DELETE']);
});

test('sending feedback stays on Saving until the note is stored, and does not send twice', async ({page}) => {
 let releaseWrite = () => {};
 const heldWrite = new Promise<void>(resolve => { releaseWrite = resolve; });
 const state = coachState({
  ridesFor: () => ({status: 200, body: [easy]}),
  holdWrite: heldWrite,
 });
 try {
  await installCoach(page, state);
  await page.goto(baseURL + '/coaching/11');
  const easyDetails = page.getByRole('region', {name: 'Recent rides'}).locator('details', {has: page.locator('summary', {hasText: 'Easy Spin'})});
  await easyDetails.locator('summary').click();
  await easyDetails.getByLabel('Feedback on Easy Spin').fill('Stay seated.');
  const pending = page.waitForRequest(request => request.method() === 'POST' && request.url().includes('/rides/22/feedback/'));
  await easyDetails.getByRole('button', {name: 'Send feedback'}).click();
  await pending;
  const saving = easyDetails.getByRole('button', {name: 'Saving…'});
  await expect(saving).toBeDisabled();
  await expect.poll(() => state.writes.length).toBe(1);
  releaseWrite();
  const saved = easyDetails.locator('blockquote', {hasText: 'Stay seated.'});
  await expect(saved).toBeVisible();
  await expect(easyDetails.getByRole('button', {name: 'Send feedback'})).toBeDisabled();
  await expect(easyDetails.getByLabel('Feedback on Easy Spin')).toHaveValue('');
  expect(state.writes).toHaveLength(1);
 } finally {
  releaseWrite();
 }
});

test('a ride with no coach feedback field hides the section', async ({page}) => {
 const bare = {
  id: 43, name: 'Bare Spin', source: 'strava', started_at: '2026-12-09T16:15:00.000Z',
  duration_seconds: 2400, distance_km: 18, avg_power: 140, normalized_power: 150,
  avg_hr: 130, avg_cadence: 85, training_load: 30,
 };
 await installAthlete(page, [bare]);
 await page.clock.setFixedTime(new Date(WED_NOON));
 await page.goto(baseURL + '/calendar');
 await page.getByRole('button', {name: 'Ride details: Bare Spin'}).click();
 const dialog = page.getByRole('dialog');
 await expect(dialog.getByRole('heading', {name: 'Bare Spin'})).toBeVisible();
 await expect(dialog.getByRole('region', {name: 'Coach feedback'})).toHaveCount(0);
});

test('a coach edits one note at a time on a ride, and another ride stays editable @smoke', async ({page}) => {
 const first = note(5, 3, 'Coach Kim', 'Keep the cadence up.', TUE);
 const second = note(10, 3, 'Coach Kim', 'Ease into the start.', MON);
 const tempoPair = ride(21, 'Tempo', MON, 5400, {
  distance_km: 42.2, avg_power: 180, normalized_power: 210, training_load: 80,
  feedback: [first, second],
 });
 const spin = ride(22, 'Easy Spin', TUE, 2700, {
  feedback: [note(11, 3, 'Coach Kim', 'Stay smooth.', TUE)],
 });
 const state = coachState({ridesFor: () => ({status: 200, body: [tempoPair, spin]})});
 await installCoach(page, state);
 await page.goto(baseURL + '/coaching/11');

 const region = page.getByRole('region', {name: 'Recent rides'});
 const tempoDetails = region.locator('details', {has: page.locator('summary', {hasText: 'Tempo'})});
 const spinDetails = region.locator('details', {has: page.locator('summary', {hasText: 'Easy Spin'})});
 await tempoDetails.locator('summary').click();
 await spinDetails.locator('summary').click();

 const kept = tempoDetails.locator('blockquote', {hasText: 'Keep the cadence up.'});
 const eased = tempoDetails.locator('blockquote', {hasText: 'Ease into the start.'});
 await kept.getByRole('button', {name: 'Edit'}).click();
 await expect(tempoDetails.getByLabel('Edit your feedback')).toHaveValue('Keep the cadence up.');
 await expect(eased.getByRole('button', {name: 'Edit'})).toBeDisabled();
 await expect(tempoDetails.getByRole('button', {name: 'Edit'})).toHaveCount(1);

 const spinNote = spinDetails.locator('blockquote', {hasText: 'Stay smooth.'});
 await expect(spinNote.getByRole('button', {name: 'Edit'})).toBeEnabled();
 await spinNote.getByRole('button', {name: 'Edit'}).click();
 await expect(spinDetails.getByLabel('Edit your feedback')).toHaveValue('Stay smooth.');
 await expect(tempoDetails.getByLabel('Edit your feedback')).toHaveValue('Keep the cadence up.');

 await tempoDetails.getByRole('button', {name: 'Cancel'}).click();
 await expect(kept.getByRole('button', {name: 'Edit'})).toBeEnabled();
 await expect(eased.getByRole('button', {name: 'Edit'})).toBeEnabled();
 await expect(spinDetails.getByLabel('Edit your feedback')).toHaveValue('Stay smooth.');
 await spinDetails.getByRole('button', {name: 'Cancel'}).click();
 await expect(spinNote.getByRole('button', {name: 'Edit'})).toBeEnabled();
 expect(state.writes).toHaveLength(0);
});
