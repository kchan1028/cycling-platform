// @covers frontend/src/pages/Profile.tsx
// @covers frontend/src/pages/Challenges.tsx
// @covers frontend/src/utils/timeZone.ts
// @covers frontend/src/hooks/useDashboard.ts
// @covers frontend/src/types/types.ts
// @covers frontend/src/utils/calendarDates.ts
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const BROWSER_ZONE = 'America/Los_Angeles';
process.env.TZ = BROWSER_ZONE;
test.use({locale: 'en-US', timezoneId: BROWSER_ZONE});

const SERVER_TODAY = '2026-12-12';
const DEVICE_TODAY = '2026-12-11';
const ZONES = ['UTC', 'America/Los_Angeles', 'America/Denver', 'Asia/Tokyo', 'Europe/Paris'];

const frontendDir = path.resolve(process.cwd(), 'frontend');
const signedInUser = {email: 'rider@example.com', username: 'rider', email_verified: true};
const baseAthlete = {
 id: 7, name: 'Demo Athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete',
 weight_kg: 70, weight_unit: 'kg' as const, distance_unit: 'km' as const, timezone: '', home_location: '',
};
const dashboardShell = {
 state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [],
 announcements: [],
};

type Athlete = typeof baseAthlete;
type FillMode = 'store' | 'empty' | 'echo';
type State = {
 athlete: Athlete;
 zones: string[] | 'fail-once';
 zoneReads: number;
 fillMode: FillMode;
 fillResponse: {timezone: string; today: string};
 fills: {timezone?: string}[];
 patches: Record<string, unknown>[];
 challengeUrls: string[];
 events: Record<string, unknown>[];
 holdDefault: Promise<void> | null;
 patchTimezone: string | null;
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

function state(partial: Omit<Partial<State>, 'athlete'> & {athlete?: Partial<Athlete>} = {}): State {
 return {
  athlete: {...baseAthlete, ...partial.athlete},
  zones: partial.zones ?? ZONES,
  zoneReads: 0,
  fillMode: partial.fillMode ?? 'store',
  fillResponse: partial.fillResponse ?? {timezone: BROWSER_ZONE, today: SERVER_TODAY},
  fills: [],
  patches: [],
  challengeUrls: [],
  events: partial.events ?? [],
  holdDefault: null,
  patchTimezone: partial.patchTimezone ?? null,
 };
}

function noZoneQuery(url: string) {
 expect(new URL(url).searchParams.has('timezone'), url).toBe(false);
}

async function enableChallenges(page: Page) {
 await page.route('**/src/features.ts*', async route => {
  const response = await route.fetch();
  const headers = response.headers();
  delete headers['content-length'];
  delete headers['content-encoding'];
  await route.fulfill({
   status: response.status(),
   headers,
   body: (await response.text()).replaceAll('CHALLENGES_ENABLED = false', 'CHALLENGES_ENABLED = true'),
  });
 });
}

async function install(page: Page, current: State) {
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  const method = route.request().method();
  const json = (body: unknown, status = 200) => route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body)});
  if (url.includes('/auth/session/')) {
   await json({user: signedInUser, csrf_token: 'test'});
   return;
  }
  if (url.includes('/account/timezones/')) {
   current.zoneReads += 1;
   if (current.zones === 'fail-once' && current.zoneReads === 1) {
    await json({detail: 'unavailable'}, 500);
    return;
   }
   await json(current.zones === 'fail-once' ? ZONES : current.zones);
   return;
  }
  if (url.includes('/account/timezone/default/') && method === 'POST') {
   const body = route.request().postDataJSON() as {timezone?: string};
   current.fills.push(body);
   const held = current.holdDefault;
   current.holdDefault = null;
   if (held) await held;
   const response = current.fillMode === 'empty' ? {timezone: '', today: ''}
    : current.fillMode === 'echo' ? {timezone: String(body.timezone || ''), today: SERVER_TODAY}
    : current.fillResponse;
   if (response.timezone) current.athlete = {...current.athlete, timezone: response.timezone};
   await json(response);
   return;
  }
  if (url.includes('/athletes/') && method === 'PATCH') {
   const body = route.request().postDataJSON() as Record<string, unknown>;
   current.patches.push(body);
   current.athlete = {...current.athlete, ...body, ...(current.patchTimezone != null ? {timezone: current.patchTimezone} : {})};
   await json(current.athlete);
   return;
  }
  if (url.includes('/athletes/')) {
   await json([current.athlete]);
   return;
  }
  if (url.includes('/challenges/')) {
   current.challengeUrls.push(url);
   noZoneQuery(url);
   if (method === 'POST' && /\/challenges\/?$/.test(new URL(url).pathname)) {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    const created = {id: 8, description: '', track: 'all', status: 'upcoming', participant_count: 0, registered: false, ...body};
    current.events = [created];
    await json(created);
    return;
   }
   if (url.includes('/leaderboard/')) {
    await json({entries: []});
    return;
   }
   await json(current.events);
   return;
  }
  if (url.includes('/dashboard/')) {
   await json({...dashboardShell, athlete: current.athlete});
   return;
  }
  if (url.includes('/my-coaches/')) {
   await json({invitations: [], coaches: []});
   return;
  }
  if (url.includes('/strava/status/')) {
   await json({connected: false});
   return;
  }
  await json(url.includes('/performance/') ? {} : []);
 });
}

function zonePicker(page: Page) {
 return page.getByRole('combobox', {name: /^Time zone/});
}

async function openProfile(page: Page) {
 await page.goto(baseURL + '/profile');
 await expect(page.getByRole('heading', {name: 'My profile'})).toBeVisible();
}

test.beforeAll(async () => {
 await startVite();
});

test.afterAll(() => {
 devServer?.kill('SIGTERM');
});

test('keeps a saved time zone when other profile details are saved @smoke', async ({page}) => {
 const current = state({athlete: {timezone: 'Asia/Tokyo'}});
 await install(page, current);
 await openProfile(page);
 const picker = zonePicker(page);
 await expect(picker).toHaveValue('Asia/Tokyo');
 await expect(picker.getByRole('option')).toHaveText(ZONES.map(zone => zone.replaceAll('_', ' ')));
 await expect(page.getByText('Sets when a day starts and ends for you, e.g. for challenges.')).toBeVisible();

 await page.getByLabel('Home location (optional)').fill('Denver, CO');
 await page.getByRole('button', {name: 'Save changes'}).click();
 await expect(page.getByText('Your profile has been saved.')).toBeVisible();
 expect(current.patches).toHaveLength(1);
 expect(current.patches[0].home_location).toBe('Denver, CO');
 expect(current.patches[0].name).toBe('Demo Athlete');
 expect(current.patches[0]).not.toHaveProperty('timezone');
 expect(current.fills).toEqual([]);
 await expect(picker).toHaveValue('Asia/Tokyo');
});

test('sends a time zone only after the picker is changed, then shows the zone that was stored', async ({page}) => {
 const current = state({athlete: {timezone: 'Asia/Tokyo'}, patchTimezone: 'Europe/Paris'});
 await install(page, current);
 await openProfile(page);
 const picker = zonePicker(page);
 await picker.selectOption('America/Denver');
 await page.getByRole('button', {name: 'Save changes'}).click();
 await expect(page.getByText('Your profile has been saved.')).toBeVisible();
 expect(current.patches[0].timezone).toBe('America/Denver');
 await expect(picker).toHaveValue('Europe/Paris');
 expect(current.fills).toEqual([]);
});

test('fills an empty zone from the browser before the picker is shown', async ({page}) => {
 const current = state();
 await install(page, current);
 await openProfile(page);
 await expect(zonePicker(page)).toHaveValue(BROWSER_ZONE);
 expect(current.fills.length).toBeGreaterThan(0);
 expect(current.fills.every(body => body.timezone === BROWSER_ZONE)).toBe(true);

 await page.getByRole('button', {name: 'Save changes'}).click();
 await expect(page.getByText('Your profile has been saved.')).toBeVisible();
 expect(current.patches[0]).not.toHaveProperty('timezone');
 await expect(zonePicker(page)).toHaveValue(BROWSER_ZONE);
});

test('stores the shown zone through the fill endpoint when a save still has none', async ({page}) => {
 const current = state({fillMode: 'empty'});
 await install(page, current);
 await openProfile(page);
 await expect(zonePicker(page)).toHaveValue(BROWSER_ZONE);
 const fillsBeforeSave = current.fills.length;
 current.fillMode = 'echo';
 await page.getByRole('button', {name: 'Save changes'}).click();
 await expect(page.getByText('Your profile has been saved.')).toBeVisible();
 expect(current.patches[0]).not.toHaveProperty('timezone');
 expect(current.fills.slice(fillsBeforeSave)).toEqual([{timezone: BROWSER_ZONE}]);
 await expect(zonePicker(page)).toHaveValue(BROWSER_ZONE);
});

test('uses the browser zone, then UTC, only when that zone is one the server accepts', async ({page}) => {
 const current = state({
  athlete: {timezone: 'Pacific/Auckland'},
  zones: ['UTC', BROWSER_ZONE],
 });
 await install(page, current);
 await openProfile(page);
 const picker = zonePicker(page);
 await expect(picker).toHaveValue(BROWSER_ZONE);
 await expect(picker.getByRole('option')).toHaveText(['UTC', 'America/Los Angeles']);

 const utcOnly = state({zones: ['UTC', 'Europe/Paris'], fillMode: 'empty'});
 await install(page, utcOnly);
 await page.goto(baseURL + '/profile');
 await expect(zonePicker(page)).toHaveValue('UTC');
});

test('retries when the time zone list fails to load', async ({page}) => {
 const current = state({athlete: {timezone: 'Europe/Paris'}, zones: 'fail-once'});
 await install(page, current);
 await openProfile(page);
 const alert = page.getByRole('alert');
 await expect(alert).toContainText('Time zones couldn’t be loaded.');
 await expect(alert.getByRole('button')).toHaveText('Try again');
 await expect(zonePicker(page)).toHaveCount(0);
 await alert.getByRole('button').click();
 await expect(zonePicker(page)).toHaveValue('Europe/Paris');
 expect(current.zoneReads).toBe(2);
});

test('asks the browser for a zone on the first signed-in page when none is saved @smoke', async ({page}) => {
 const current = state();
 await install(page, current);
 const calls: string[] = [];
 page.on('request', request => {
  const {pathname} = new URL(request.url());
  if (pathname === '/api/dashboard/' || pathname === '/api/account/timezone/default/') calls.push(pathname);
 });
 await page.goto(baseURL + '/today');
 await expect(page.getByRole('heading', {name: /^Good (morning|afternoon|evening)/})).toBeVisible();
 await expect.poll(() => current.fills).toEqual([{timezone: BROWSER_ZONE}]);
 // The first numbers were counted in the default zone, so they load once more after the zone is saved.
 await expect.poll(() => calls).toEqual(['/api/dashboard/', '/api/account/timezone/default/', '/api/dashboard/']);
});

test('does not replace a zone that is already saved when Today loads', async ({page}) => {
 const current = state({athlete: {timezone: 'Asia/Tokyo'}});
 await install(page, current);
 await page.goto(baseURL + '/today');
 await expect(page.getByRole('heading', {name: /^Good (morning|afternoon|evening)/})).toBeVisible();
 expect(current.fills).toEqual([]);
});

test('challenge dates and requests use the rider’s saved zone, not a browser query @smoke', async ({page}) => {
 const current = state({
  athlete: {timezone: 'Asia/Tokyo'},
  events: [{
   id: 4, name: 'Winter base', description: 'Ride easy', track: 'endurance',
   starts_on: '2026-12-01', ends_on: '2026-12-20', status: 'active', participant_count: 2, registered: false,
  }],
 });
 await page.clock.setFixedTime(new Date('2026-12-11T20:00:00.000Z'));
 await enableChallenges(page);
 await install(page, current);
 await page.goto(baseURL + '/challenges');
 await expect(page.getByRole('heading', {name: 'Challenges'})).toBeVisible();
 const rules = page.locator('.challenge-rules').first();
 await expect(rules).toContainText('Your profile time zone decides your registration date and whether an event is still open');
 await expect(rules).toContainText('points come from the dates of your completed workouts');
 await expect(rules).not.toContainText('UTC');
 await expect(page.getByRole('heading', {name: 'Winter base'})).toBeVisible();
 const winter = page.getByRole('article').filter({has: page.getByRole('heading', {name: 'Winter base'})});
 await expect(winter).toContainText('Dec 1, 2026 – Dec 20, 2026');
 await expect(winter).not.toContainText('2026-12-01');
 expect(current.challengeUrls.some(url => url.includes('/api/challenges/'))).toBe(true);
 expect(current.challengeUrls.every(url => !new URL(url).searchParams.has('timezone'))).toBe(true);

 let release = () => {};
 current.holdDefault = new Promise(resolve => { release = resolve; });
 await page.getByRole('button', {name: 'Create challenge'}).click();
 await expect(page.getByRole('status').filter({hasText: 'Loading today’s date…'})).toBeVisible();
 await expect(page.locator('form.challenge-form')).toHaveCount(0);
 release();
 await expect(page.locator('form.challenge-form')).toBeVisible();
 await expect(page.getByLabel('Starts on')).toHaveValue(SERVER_TODAY);
 await expect(page.getByLabel('Ends on')).toHaveValue(SERVER_TODAY);

 await page.getByLabel('Name').fill('Dawn patrol');
 await page.getByRole('button', {name: 'Create event'}).click();
 await expect(page.getByRole('region', {name: 'Challenge events'}).getByRole('heading', {name: 'Dawn patrol'})).toBeVisible();
 const created = current.challengeUrls.filter(url => new URL(url).pathname.endsWith('/challenges/'));
 expect(created.length).toBeGreaterThan(0);
 const post = current.events[0];
 expect(post.starts_on).toBe(SERVER_TODAY);
 expect(post.ends_on).toBe(SERVER_TODAY);
 expect(post.name).toBe('Dawn patrol');
});

test('uses the device date for a new challenge only when the server date cannot be read', async ({page}) => {
 const current = state({athlete: {timezone: 'Asia/Tokyo'}, fillMode: 'empty'});
 await page.clock.setFixedTime(new Date('2026-12-11T20:00:00.000Z'));
 await enableChallenges(page);
 await install(page, current);
 await page.goto(baseURL + '/challenges');
 await expect(page.getByText('No challenges yet. Create the first one.')).toBeVisible();
 await page.getByRole('button', {name: 'Create challenge'}).click();
 await expect(page.getByLabel('Starts on')).toHaveValue(DEVICE_TODAY);
 await expect(page.getByLabel('Ends on')).toHaveValue(DEVICE_TODAY);
});

test('asks for today again each time the challenge form opens', async ({page}) => {
 const current = state({athlete: {timezone: 'Asia/Tokyo'}});
 await enableChallenges(page);
 await install(page, current);
 await page.goto(baseURL + '/challenges');
 await page.getByRole('button', {name: 'Create challenge'}).click();
 await expect(page.getByLabel('Starts on')).toHaveValue(SERVER_TODAY);
 await page.getByRole('button', {name: 'Close form'}).click();
 await expect(page.locator('form.challenge-form')).toHaveCount(0);
 current.fillResponse = {timezone: 'Asia/Tokyo', today: '2026-12-13'};
 await page.getByRole('button', {name: 'Create challenge'}).click();
 await expect(page.getByLabel('Starts on')).toHaveValue('2026-12-13');
 await expect(page.getByLabel('Ends on')).toHaveValue('2026-12-13');
});
