// @covers frontend/src/hooks/useDashboard.ts
// @covers frontend/src/hooks/useWorkouts.ts
// @covers frontend/src/components/LoadError.tsx
// @covers frontend/src/components/DashboardProblem.tsx
// @covers frontend/src/components/RideDetailModal.tsx
// @covers frontend/src/routes/AppRoutes.tsx
// @covers frontend/src/pages/Today.tsx
// @covers frontend/src/pages/Activities.tsx
// @covers frontend/src/pages/Calendar.tsx
// @covers frontend/src/pages/Learn.tsx
// @covers frontend/src/pages/AdminJobs.tsx
// @covers frontend/src/sections/TrainingCalendar.tsx
// @covers frontend/src/utils/greeting.ts
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const frontendDir = path.resolve(process.cwd(), 'frontend');
const signedInUser = {email: 'rider@example.com', username: 'rider', email_verified: true};
const dashboard = (role: string) => ({
 athlete: {id: 7, name: 'Sam Rider', ftp: 241, weekly_hours: 8, primary_goal: 'Gran fondo', role},
 state: {readiness: 64, acute_load: 41, chronic_load: 37, form: -4, has_load: true},
 recommendation: {workout: {name: 'Tempo builder', workout_type: 'Tempo', duration_minutes: 60, target_intensity: 0.8, notes: ''}, reasons: ['Your load is steady.']},
 upcoming: [], announcements: [],
});
const ride = {id: 5, name: 'Ridge loop', source: 'strava', sport_type: 'Ride', started_at: new Date().toISOString(),
 duration_seconds: 3600, distance_km: 30, training_load: 55, avg_power: 180, normalized_power: 190, avg_cadence: 88};

let devServer: ChildProcess | undefined;
let baseURL = '';

function freePort(): Promise<number> {
 return new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
   const address = server.address();
   if (!address || typeof address === 'string') { server.close(); reject(new Error('No port')); return; }
   const {port} = address;
   server.close(error => error ? reject(error) : resolve(port));
  });
 });
}

async function startVite(): Promise<void> {
 const port = await freePort();
 const url = `http://127.0.0.1:${port}`;
 let log = '';
 const child = spawn(process.execPath, [path.join(frontendDir, 'node_modules/vite/bin/vite.js'),
  '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
 {cwd: frontendDir, stdio: ['ignore', 'pipe', 'pipe'], env: {...process.env, BROWSER: 'none'}});
 child.stdout?.on('data', chunk => { log += chunk; });
 child.stderr?.on('data', chunk => { log += chunk; });
 const deadline = Date.now() + 20_000;
 while (Date.now() < deadline) {
  if (child.exitCode != null) throw new Error(`Vite exited early\n${log}`);
  try {
   if ((await fetch(url)).ok) { devServer = child; baseURL = url; return; }
  } catch {
   // Not accepting connections yet.
  }
  await new Promise(resolve => setTimeout(resolve, 200));
 }
 child.kill('SIGTERM');
 throw new Error(`Vite did not start\n${log}`);
}

type Endpoint = 'dashboard' | 'activities' | 'workouts';

// Endpoints in `failing` answer 500 until removed from the set.
async function stub(page: Page, failing: Set<Endpoint>, {role = 'athlete', rides = [] as unknown[]} = {}) {
 await page.route('http://localhost:8000/**', async route => {
  const {pathname} = new URL(route.request().url());
  const endpoint = (['dashboard', 'activities', 'workouts'] as const).find(name => pathname === `/api/${name}/`);
  if (endpoint && failing.has(endpoint)) {
   await route.fulfill({status: 500, contentType: 'application/json', body: '{"detail": "Server error"}'});
   return;
  }
  const body = pathname.includes('/auth/session/') ? {user: signedInUser, csrf_token: 'test'}
   : endpoint === 'dashboard' ? dashboard(role)
   : endpoint === 'activities' ? rides
   : endpoint === 'workouts' ? []
   : pathname.includes('/fit/upload/') ? {status: 'imported', activity: ride}
   : pathname.includes('/strava/status/') ? {connected: false}
   : pathname.includes('/data-status/') ? {rides: {}, waiting_to_import: 0}
   : /\/(events|availability|training-plans|workout-templates|templates|workout-library)\//.test(pathname) ? []
   : {};
  await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
 });
}

test.beforeAll(async () => { await startVite(); });
test.afterAll(() => { devServer?.kill('SIGTERM'); });

test('Today says it could not load instead of showing made-up numbers, then recovers @smoke', async ({page}) => {
 const failing = new Set<Endpoint>(['dashboard']);
 await stub(page, failing);
 await page.goto(baseURL + '/today');
 const alert = page.getByRole('main').getByRole('alert').filter({hasText: 'Your training data couldn’t be loaded.'});
 await expect(alert).toBeVisible();
 await expect(page.getByText(/Demo/)).toHaveCount(0);
 await expect(page.getByText('Readiness')).toHaveCount(0);
 await expect(page.getByText('Today’s recommendation')).toHaveCount(0);

 failing.clear();
 await alert.getByRole('button', {name: 'Try again'}).click();
 await expect(page.getByRole('heading', {name: /^Good (morning|afternoon|evening), Sam\.$/})).toBeVisible();
 await expect(page.getByText('64/100')).toBeVisible();
 await expect(alert).toHaveCount(0);
});

test('Today keeps its numbers but says so when a refresh fails @smoke', async ({page}) => {
 const failing = new Set<Endpoint>();
 await stub(page, failing);
 await page.goto(baseURL + '/today');
 await expect(page.getByText('64/100')).toBeVisible();

 // Uploading a ride refreshes the dashboard.
 failing.add('dashboard');
 await page.getByLabel('Ride FIT file').setInputFiles({name: 'ride.fit', mimeType: 'application/octet-stream', buffer: Buffer.from('fit')});
 const alert = page.getByRole('alert').filter({hasText: 'Your training data couldn’t be refreshed, so these numbers may be out of date.'});
 await expect(alert).toBeVisible();
 await expect(page.getByText('64/100')).toBeVisible();

 failing.clear();
 await alert.getByRole('button', {name: 'Try again'}).click();
 await expect(alert).toHaveCount(0);
 await expect(page.getByText('64/100')).toBeVisible();
});

test('Learn says its numbers may be out of date after a failed refresh, with a retry', async ({page}) => {
 const failing = new Set<Endpoint>();
 await stub(page, failing);
 await page.goto(baseURL + '/today');
 await expect(page.getByText('64/100')).toBeVisible();
 failing.add('dashboard');
 await page.getByLabel('Ride FIT file').setInputFiles({name: 'ride.fit', mimeType: 'application/octet-stream', buffer: Buffer.from('fit')});
 await expect(page.getByRole('alert').filter({hasText: 'Your training data couldn’t be refreshed'})).toBeVisible();

 await page.getByRole('link', {name: /^Guides/}).click();
 await expect(page).toHaveURL(/\/learn$/);
 const alert = page.getByRole('alert').filter({hasText: 'Your account couldn’t be refreshed, so your progress and numbers here may be out of date.'});
 await expect(alert).toBeVisible();
 failing.clear();
 await alert.getByRole('button', {name: 'Try again'}).click();
 await expect(alert).toHaveCount(0);
});

test('Coaching waits for the account instead of refusing a coach', async ({page}) => {
 const failing = new Set<Endpoint>(['dashboard']);
 await stub(page, failing, {role: 'coach'});
 await page.goto(baseURL + '/coaching');
 await expect(page.getByText('Your training data couldn’t be loaded.')).toBeVisible();
 await expect(page.getByText('Coach account required')).toHaveCount(0);
});

test('Activities reports a failed load without claiming there are no rides @smoke', async ({page}) => {
 const failing = new Set<Endpoint>(['activities']);
 await stub(page, failing, {rides: [ride]});
 await page.goto(baseURL + '/activities');
 const alert = page.getByRole('alert').filter({hasText: 'Your activities couldn’t be loaded.'});
 await expect(alert).toBeVisible();
 await expect(page.getByText('No activities synced yet.')).toHaveCount(0);
 await expect(page.getByLabel('Activity summary')).toHaveCount(0);

 failing.clear();
 await alert.getByRole('button', {name: 'Try again'}).click();
 await expect(page.getByRole('link', {name: 'Ridge loop'})).toBeVisible();
 await expect(page.getByLabel('Activity summary')).toBeVisible();
 await expect(alert).toHaveCount(0);
});

test('Calendar reports missing workouts and rides instead of open days @smoke', async ({page}) => {
 const failing = new Set<Endpoint>(['workouts', 'activities']);
 await stub(page, failing);
 await page.goto(baseURL + '/calendar');
 const workouts = page.getByRole('alert').filter({hasText: 'Your workouts couldn’t be loaded'});
 const rides = page.getByRole('alert').filter({hasText: 'Your rides couldn’t be loaded'});
 await expect(workouts).toBeVisible();
 await expect(rides).toBeVisible();
 await expect(page.getByText('Rest / Open day')).toHaveCount(0);
 await expect(page.getByText('Estimated load:')).toHaveCount(0);

 failing.clear();
 await workouts.getByRole('button', {name: 'Try again'}).click();
 await rides.getByRole('button', {name: 'Try again'}).click();
 await expect(page.getByText('Rest / Open day')).toHaveCount(7);
 await expect(page.getByText('Estimated load:')).toBeVisible();
 await expect(workouts).toHaveCount(0);
 await expect(rides).toHaveCount(0);
});

const upload = (page: Page) => page.getByLabel('Ride FIT file')
 .setInputFiles({name: 'ride.fit', mimeType: 'application/octet-stream', buffer: Buffer.from('fit')});
const reply = (readiness: number, timezone: string) => {
 const body = dashboard('athlete');
 return {...body, athlete: {...body.athlete, timezone}, state: {...body.state, readiness}};
};
// A promise a test settles itself, to hold a reply back.
function hold() {
 let release = () => {};
 const held = new Promise<void>(resolve => { release = resolve; });
 return {held, release};
}

test('a slow older dashboard reply does not replace the numbers loaded after an upload', async ({page}) => {
 await stub(page, new Set());
 let reads = 0;
 const slow = hold();
 await page.route('http://localhost:8000/api/dashboard/', async route => {
  reads += 1;
  if (reads === 1) return route.fulfill({json: reply(64, 'UTC')});
  if (reads === 2) { await slow.held; return route.fulfill({json: reply(65, 'UTC')}); }
  return route.fulfill({json: reply(71, 'UTC')});
 });
 await page.goto(baseURL + '/today');
 await expect(page.getByText('64/100')).toBeVisible();
 await upload(page);
 await expect.poll(() => reads).toBe(2);
 await upload(page);
 await expect(page.getByText('71/100')).toBeVisible();
 const late = page.waitForResponse('http://localhost:8000/api/dashboard/');
 slow.release();
 await (await late).finished();
 await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 100)));
 await expect(page.getByText('71/100')).toBeVisible();
});

test('a first visit waits for the time zone, so numbers for the wrong day never show @smoke', async ({page}) => {
 await stub(page, new Set());
 const saving = hold();
 let zone = '';
 await page.route('http://localhost:8000/api/account/timezone/default/', async route => {
  await saving.held;
  zone = 'UTC';
  return route.fulfill({json: {timezone: zone, today: '2026-12-26'}});
 });
 await page.route('http://localhost:8000/api/dashboard/', route => route.fulfill({json: reply(zone ? 71 : 64, zone)}));
 const asked = page.waitForRequest('http://localhost:8000/api/account/timezone/default/');
 await page.goto(baseURL + '/today');
 await asked;
 await expect(page.getByText('Loading your training data…')).toBeVisible();
 await expect(page.getByText('64/100')).toHaveCount(0);
 await expect(page.getByRole('button', {name: 'Start workout'})).toHaveCount(0);
 saving.release();
 await expect(page.getByText('71/100')).toBeVisible();
});

test('Calendar loads its workouts on an address with a trailing slash', async ({page}) => {
 await stub(page, new Set());
 await page.goto(baseURL + '/calendar/');
 await expect(page.getByText('Estimated load:')).toBeVisible();
 await expect(page.getByText('Rest / Open day')).toHaveCount(7);
});

test('Calendar keeps planned totals but no ridden time when only rides fail', async ({page}) => {
 const failing = new Set<Endpoint>(['activities']);
 await stub(page, failing);
 await page.goto(baseURL + '/calendar');
 await expect(page.getByRole('alert').filter({hasText: 'Your rides couldn’t be loaded'})).toBeVisible();
 await expect(page.getByText('Estimated load:')).toBeVisible();
 await expect(page.getByText('Ridden:')).toHaveCount(0);
 await expect(page.getByText('Rest / Open day')).toHaveCount(0);
});

test('Calendar keeps the ridden time but no planned totals when only workouts fail', async ({page}) => {
 const failing = new Set<Endpoint>(['workouts']);
 await stub(page, failing, {rides: [{...ride, started_at: new Date().toISOString()}]});
 await page.goto(baseURL + '/calendar');
 await expect(page.getByRole('alert').filter({hasText: 'Your workouts couldn’t be loaded'})).toBeVisible();
 const ridden = page.locator('.calendar-summary span', {hasText: 'Ridden:'}).locator('strong');
 await expect(ridden).toHaveText(`${Math.floor(ride.duration_seconds / 3600)}h ${Math.round(ride.duration_seconds % 3600 / 60)}m`);
 await expect(page.getByText('Scheduled:')).toHaveCount(0);
 await expect(page.getByText('Estimated load:')).toHaveCount(0);
 await expect(page.getByText('Completed:')).toHaveCount(0);

 failing.clear();
 await page.getByRole('button', {name: 'Try again'}).click();
 await expect(page.getByText('Scheduled:')).toBeVisible();
 await expect(ridden).toBeVisible();
});

test('a ride’s details say the workouts could not load instead of offering an empty match', async ({page}) => {
 const failing = new Set<Endpoint>(['workouts']);
 await stub(page, failing, {rides: [ride]});
 await page.goto(baseURL + '/activities');
 await page.getByRole('button', {name: /^View ride details: Ridge loop/}).click();
 const dialog = page.getByRole('dialog', {name: 'Ridge loop'});
 const alert = dialog.getByRole('alert').filter({hasText: 'Your workouts couldn’t be loaded, so this ride can’t be matched to one yet.'});
 await expect(alert).toBeVisible();
 await expect(dialog.getByText('No available workouts on this date')).toHaveCount(0);
 await expect(dialog.getByText('Nothing was planned for this day.')).toHaveCount(0);

 failing.clear();
 await alert.getByRole('button', {name: 'Try again'}).click();
 await expect(alert).toHaveCount(0);
 await expect(dialog.getByLabel('Cycling workout')).toBeVisible();
 await expect(dialog.getByText('Nothing was planned for this day.')).toBeVisible();
});

test('a time zone that could not be saved is said, and tried again on request', async ({page}) => {
 await stub(page, new Set());
 let zone = '';
 let saves = 0;
 let reads = 0;
 await page.route('http://localhost:8000/api/account/timezone/default/', route => {
  saves += 1;
  if (saves === 1) return route.fulfill({status: 500, json: {detail: 'Server error'}});
  zone = 'UTC';
  return route.fulfill({json: {timezone: zone, today: '2026-12-26'}});
 });
 await page.route('http://localhost:8000/api/dashboard/', route => {
  reads += 1;
  if (reads === 2) return route.fulfill({status: 500, json: {detail: 'Server error'}});
  return route.fulfill({json: reply(zone ? 71 : 64, zone)});
 });
 await page.goto(baseURL + '/today');
 const alert = page.getByRole('alert').filter({hasText: 'Your time zone couldn’t be saved, so today’s numbers may be for the wrong day.'});
 await expect(alert).toBeVisible();
 await expect(page.getByText('64/100')).toBeVisible();
 // A failed save doesn't keep asking by itself.
 await page.waitForTimeout(300);
 expect([saves, reads]).toEqual([1, 1]);

 // The next refresh fails outright: both problems are said, as the time zone is still not saved.
 await alert.getByRole('button', {name: 'Try again'}).click();
 await expect(alert).toContainText('Your training data couldn’t be refreshed, so these numbers may be out of date.');
 await expect(alert).toContainText('Your time zone couldn’t be saved');

 await alert.getByRole('button', {name: 'Try again'}).click();
 await expect(page.getByText('71/100')).toBeVisible();
 await expect(alert).toHaveCount(0);
 expect([saves, reads]).toEqual([2, 4]);
});

test('out-of-date warnings stay while a retry is under way', async ({page}) => {
 const failing = new Set<Endpoint>();
 await stub(page, failing, {rides: [ride]});
 await page.goto(baseURL + '/calendar');
 await expect(page.getByText('Estimated load:')).toBeVisible();
 await expect(page.getByText('Ridden:')).toBeVisible();
 // Leaving and coming back reads the workouts again; an upload reads the rides again.
 failing.add('workouts').add('activities');
 const app = page.getByRole('navigation', {name: 'App'});
 await app.getByRole('link', {name: 'Today', exact: true}).click();
 const refreshed = page.waitForResponse('http://localhost:8000/api/activities/');
 await upload(page);
 await refreshed;
 await app.getByRole('link', {name: 'Calendar', exact: true}).click();
 const workouts = page.getByRole('alert').filter({hasText: 'Your workouts couldn’t be refreshed'});
 const rides = page.getByRole('alert').filter({hasText: 'Your rides couldn’t be refreshed'});
 await expect(workouts).toBeVisible();
 await expect(rides).toBeVisible();

 failing.clear();
 const slow = hold();
 for (const endpoint of ['workouts', 'activities']) await page.route(`http://localhost:8000/api/${endpoint}/`, async route => { await slow.held; await route.fallback(); });
 for (const [alert, endpoint] of [[workouts, 'workouts'], [rides, 'activities']] as const) {
  const retried = page.waitForRequest(`http://localhost:8000/api/${endpoint}/`);
  await alert.getByRole('button', {name: 'Try again'}).click();
  await retried;
 }
 await expect(workouts).toBeVisible();
 await expect(rides).toBeVisible();
 slow.release();
 await expect(workouts).toHaveCount(0);
 await expect(rides).toHaveCount(0);
});

test('a refresh started before an edit does not bring the old workout back', async ({page}) => {
 await stub(page, new Set());
 const today = new Date();
 const day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
 const workout = {id: 31, name: 'Tempo hour', workout_type: 'Tempo', scheduled_date: day, duration_minutes: 60, target_intensity: 0.8,
  status: 'planned', notes: '', is_draft: false, completed_activity: null, structure: null};
 let saved = workout;
 let reads = 0;
 const slow = hold();
 await page.route('http://localhost:8000/api/workouts/31/', route => {
  saved = {...saved, ...route.request().postDataJSON()};
  return route.fulfill({json: saved});
 });
 await page.route('http://localhost:8000/api/workouts/', async route => {
  reads += 1;
  const body = [saved];   // read now, so a held reply is older than an edit made meanwhile
  if (reads === 2) await slow.held;
  return route.fulfill({json: body});
 });
 await page.goto(baseURL + '/calendar');
 const completed = page.locator('.calendar-summary span', {hasText: 'Completed:'}).locator('strong');
 await expect(completed).toHaveText('0 / 1');
 // Leaving and coming back starts a refresh, held here while the workout is marked done.
 const app = page.getByRole('navigation', {name: 'App'});
 await app.getByRole('link', {name: 'Today', exact: true}).click();
 await app.getByRole('link', {name: 'Calendar', exact: true}).click();
 await expect.poll(() => reads).toBe(2);
 await page.getByRole('button', {name: 'Mark completed: Tempo hour'}).click();
 await expect(completed).toHaveText('1 / 1');
 slow.release();
 await expect.poll(() => reads).toBe(3);
 await page.waitForTimeout(200);
 await expect(completed).toHaveText('1 / 1');
});

test.describe('greeting', () => {
 test.use({timezoneId: 'Asia/Tokyo'});
 for (const [utc, words] of [['2026-12-26T00:30:00Z', 'Good morning'], ['2026-12-26T05:00:00Z', 'Good afternoon'], ['2026-12-26T12:00:00Z', 'Good evening']]) {
  test(`Today says ${words} by the rider's own clock`, async ({page}) => {
   await page.clock.setFixedTime(new Date(utc));
   await stub(page, new Set());
   await page.goto(baseURL + '/today');
   await expect(page.getByRole('heading', {name: `${words}, Sam.`, exact: true})).toBeVisible();
  });
 }
});

test('Today hides the load numbers when no ride has counted yet @smoke', async ({page}) => {
 await stub(page, new Set());
 const body = dashboard('athlete');
 // The old stand-in numbers, sent anyway: the page must not treat them as this rider's load.
 await page.route('http://localhost:8000/api/dashboard/', route => route.fulfill({json: {
  ...body,
  state: {...body.state, has_load: false, readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
 }}));
 await page.goto(baseURL + '/today');
 await expect(page.getByRole('heading', {name: /^Good (morning|afternoon|evening), Sam\.$/})).toBeVisible();
 await expect(page.getByText('Once your rides have a training load, this page fits itself to your training.')).toBeVisible();
 await expect(page.getByText('Here’s what your training data says you should do today.')).toHaveCount(0);

 const card = (label: string) => page.locator('article.card').filter({has: page.locator('span', {hasText: new RegExp(`^${label}$`)})});
 await expect(card('Readiness').locator('strong')).toHaveText('—');
 await expect(card('Readiness').locator('small')).toHaveText('Needs training load');
 await expect(card('Fitness').locator('strong')).toHaveText('—');
 await expect(card('Form').locator('strong')).toHaveText('—');
 await expect(card('FTP').locator('strong')).toHaveText('241 W');

 const trainingLoad = page.getByRole('article', {name: 'Training load'});
 await expect(trainingLoad.getByRole('heading', {name: 'No training load from your rides yet'})).toBeVisible();
 await expect(trainingLoad.locator('.load strong')).toHaveText(['—', '—', '—']);
 await expect(page.getByText('76/100')).toHaveCount(0);
 await expect(page.getByText('Form -10, with fitness 68 and fatigue 78')).toHaveCount(0);
 await expect(page.getByRole('heading', {name: 'Tempo builder'})).toBeVisible();
});

test('Today leaves the name off the greeting when the rider has none', async ({page}) => {
 await stub(page, new Set());
 const body = dashboard('athlete');
 await page.route('http://localhost:8000/api/dashboard/', route => route.fulfill({json: {
  ...body, athlete: {...body.athlete, name: '   '},
 }}));
 await page.goto(baseURL + '/today');
 await expect(page.getByRole('heading', {name: /^Good (morning|afternoon|evening)\.$/})).toBeVisible();
 await expect(page.getByRole('heading', {name: /Sam/})).toHaveCount(0);
});

test('Activities keeps the ride list when a refresh fails', async ({page}) => {
 const failing = new Set<Endpoint>();
 await stub(page, failing, {rides: [ride]});
 await page.goto(baseURL + '/activities');
 await expect(page.getByRole('link', {name: 'Ridge loop'})).toBeVisible();
 await expect(page.getByLabel('Activity summary')).toBeVisible();

 failing.add('activities');
 const app = page.getByRole('navigation', {name: 'App'});
 await app.getByRole('link', {name: 'Today', exact: true}).click();
 await expect(page.getByText('64/100')).toBeVisible();
 const refreshed = page.waitForResponse(response => response.url().endsWith('/api/activities/') && response.status() === 500);
 await upload(page);
 await refreshed;
 await app.getByRole('link', {name: /^Activities/}).click();

 const alert = page.getByRole('alert').filter({hasText: 'Your activities couldn’t be refreshed, so this list may be out of date.'});
 await expect(alert).toBeVisible();
 await expect(page.getByRole('link', {name: 'Ridge loop'})).toBeVisible();
 await expect(page.getByLabel('Activity summary')).toBeVisible();
 await expect(page.getByText('No activities synced yet.')).toHaveCount(0);

 failing.clear();
 await alert.getByRole('button', {name: 'Try again'}).click();
 await expect(alert).toHaveCount(0);
 await expect(page.getByRole('link', {name: 'Ridge loop'})).toBeVisible();
});

test('a ride’s details keep the match when a workout refresh fails', async ({page}) => {
 const failing = new Set<Endpoint>();
 await stub(page, failing, {rides: [ride]});
 await page.goto(baseURL + '/activities');
 await page.getByRole('button', {name: /^View ride details: Ridge loop/}).click();
 const dialog = page.getByRole('dialog', {name: 'Ridge loop'});
 await expect(dialog.getByText('Nothing was planned for this day.')).toBeVisible();
 await dialog.getByRole('button', {name: 'Close'}).click();

 failing.add('workouts');
 const app = page.getByRole('navigation', {name: 'App'});
 await app.getByRole('link', {name: 'Today', exact: true}).click();
 const failed = page.waitForResponse(response => response.url().endsWith('/api/workouts/') && response.status() === 500);
 await app.getByRole('link', {name: /^Activities/}).click();
 await failed;
 await page.getByRole('button', {name: /^View ride details: Ridge loop/}).click();
 const again = page.getByRole('dialog', {name: 'Ridge loop'});
 const alert = again.getByRole('alert').filter({hasText: 'Your workouts couldn’t be refreshed, so the ones here may be out of date.'});
 await expect(alert).toBeVisible();
 await expect(again.getByText('Nothing was planned for this day.')).toBeVisible();
 await expect(again.getByText('Your workouts couldn’t be loaded, so this ride can’t be matched to one yet.')).toHaveCount(0);

 failing.clear();
 await alert.getByRole('button', {name: 'Try again'}).click();
 await expect(alert).toHaveCount(0);
 await expect(again.getByText('Nothing was planned for this day.')).toBeVisible();
});

test('admin tools wait until the account has loaded', async ({page}) => {
 const failing = new Set<Endpoint>(['dashboard']);
 await stub(page, failing, {role: 'admin'});
 await page.route('http://localhost:8000/api/admin/jobs/**', route => route.fulfill({
  json: {jobs: [], runs: [], owner_email_set: true, keep_runs_days: 30},
 }));
 await page.goto(baseURL + '/admin/jobs');
 const alert = page.getByRole('alert').filter({hasText: 'Your training data couldn’t be loaded.'});
 await expect(alert).toBeVisible();
 await expect(page.getByRole('heading', {name: 'Background jobs'})).toHaveCount(0);
 await expect(page.getByRole('heading', {name: 'Page not found'})).toHaveCount(0);

 failing.clear();
 await alert.getByRole('button', {name: 'Try again'}).click();
 await expect(page.getByRole('heading', {name: 'Background jobs'})).toBeVisible();
 await expect(alert).toHaveCount(0);
});
