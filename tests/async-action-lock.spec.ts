// @covers frontend/src/components/AsyncButton.tsx
// @covers frontend/src/pages/Coaching.tsx
// @covers frontend/src/pages/Calendar.tsx
// @covers frontend/src/sections/TrainingCalendar.tsx
// @covers frontend/src/styles.css
import {expect, test, type Page, type Route} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const TIMEZONE = 'America/Los_Angeles';
const FIXED_NOW = new Date('2026-12-15T12:00:00-08:00');
test.use({timezoneId: TIMEZONE});

const frontendDir = path.resolve(process.cwd(), 'frontend');
const coachUser = {email: 'coach@example.com', username: 'coach', email_verified: true};
const riderUser = {email: 'rider@example.com', username: 'rider', email_verified: true};
const recommendation = {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []};
const coachDashboard = {
 athlete: {id: 3, name: 'Coach Kim', ftp: 280, weekly_hours: 10, primary_goal: 'Coaching', role: 'coach'},
 state: {readiness: 80, acute_load: 70, chronic_load: 65, form: 5},
 recommendation, upcoming: [], announcements: [],
};
const riderDashboard = {
 athlete: {id: 7, name: 'Demo Athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete'},
 state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
 recommendation, upcoming: [], announcements: [],
};
const baseWeek = {
 id: 4, key: 'base', name: 'Base week', description: 'Two rides', created_by: null,
 items: [
  {id: 1, day_offset: 0, title: 'Endurance', workout_type: 'Endurance', duration_minutes: 60, target_intensity: 0.65, notes: '', structure: null},
  {id: 2, day_offset: 2, title: 'Tempo', workout_type: 'Tempo', duration_minutes: 45, target_intensity: 0.8, notes: '', structure: null},
 ],
};
const planned = {
 id: 41, name: 'Endurance', workout_type: 'Endurance', scheduled_date: '2026-12-15',
 duration_minutes: 60, target_intensity: 0.65, status: 'planned', notes: '',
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

test.beforeAll(startVite);
test.afterAll(() => { devServer?.kill('SIGTERM'); });

test('a second invitation submit does nothing until the first one settles @smoke', async ({page}) => {
 const posts: {email: string}[] = [];
 let gate = deferred();
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  const method = route.request().method();
  if (url.includes('/auth/session/')) return json(route, {user: coachUser, csrf_token: 'test'});
  if (url.includes('/coach/athletes/') && method === 'POST') {
   const current = gate;
   posts.push(route.request().postDataJSON());
   await current.promise;
   const name = posts.length === 1 ? 'Ada' : 'Bo';
   return json(route, {id: posts.length, athlete_id: 10 + posts.length, name});
  }
  if (url.includes('/coach/roster/')) return json(route, {week_start: '2026-12-14', week_end: '2026-12-20', athletes: []});
  if (url.includes('/dashboard/')) return json(route, coachDashboard);
  if (url.includes('/strava/status/')) return json(route, {connected: false});
  return json(route, []);
 });
 await page.goto(baseURL + '/coaching');
 const email = page.getByRole('textbox', {name: "Athlete's email address"});
 const send = page.getByRole('button', {name: 'Send invitation'});
 await expect(page.getByRole('heading', {name: 'My Athletes'})).toBeVisible();

 await email.fill('ada@example.com');
 await send.click();
 await expect(send).toBeDisabled();
 await expect(send).toHaveAttribute('aria-busy', 'true');
 await expect(email).toBeDisabled();
 await expect(send).toHaveCSS('opacity', '0.6');
 await expect(send).toHaveCSS('cursor', 'wait');
 // Enter can submit the form again before the button's disabled state is the only guard.
 await email.locator('xpath=ancestor::form').evaluate(form => {
  form.dispatchEvent(new Event('submit', {bubbles: true, cancelable: true}));
 });
 // The first request can still be on its way when the form is submitted again; wait for it, then check no second one came.
 await expect.poll(() => posts).toEqual([{email: 'ada@example.com'}]);

 gate.release();
 await expect(page.getByRole('heading', {name: 'Waiting for acceptance (1)'})).toBeVisible();
 await expect(page.getByRole('listitem').filter({hasText: 'Ada'})).toBeVisible();
 await expect(page.getByText(/Invitation sent to Ada\./)).toBeVisible();
 await expect(email).toHaveValue('');
 await expect(email).toBeEnabled();
 await expect(send).toBeEnabled();
 await expect(send).toHaveAttribute('aria-busy', 'false');

 gate = deferred();
 await email.fill('bo@example.com');
 await send.click();
 await expect(send).toBeDisabled();
 await expect.poll(() => posts.map(post => post.email)).toEqual(['ada@example.com', 'bo@example.com']);
 gate.release();
 await expect(page.getByRole('heading', {name: 'Waiting for acceptance (2)'})).toBeVisible();
 await expect(page.getByRole('listitem').filter({hasText: 'Bo'})).toBeVisible();
 await expect(send).toBeEnabled();
});

test('cancel locks only the invitation that was clicked', async ({page}) => {
 const deleted: string[] = [];
 const gate = deferred();
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  const method = route.request().method();
  if (url.includes('/auth/session/')) return json(route, {user: coachUser, csrf_token: 'test'});
  if (method === 'DELETE' && /\/coach\/athletes\/\d+\/?$/.test(new URL(url).pathname)) {
   deleted.push(url);
   await gate.promise;
   return json(route, {});
  }
  if (url.includes('/coach/invitations/')) return json(route, [
   {id: 1, athlete_id: 11, name: 'Ada'},
   {id: 2, athlete_id: 12, name: 'Bo'},
  ]);
  if (url.includes('/coach/roster/')) return json(route, {week_start: '2026-12-14', week_end: '2026-12-20', athletes: []});
  if (url.includes('/dashboard/')) return json(route, coachDashboard);
  if (url.includes('/strava/status/')) return json(route, {connected: false});
  return json(route, []);
 });
 await page.goto(baseURL + '/coaching');
 const ada = page.getByRole('listitem').filter({hasText: 'Ada'});
 const bo = page.getByRole('listitem').filter({hasText: 'Bo'});
 const cancelAda = ada.getByRole('button', {name: 'Cancel invitation'});
 const cancelBo = bo.getByRole('button', {name: 'Cancel invitation'});
 await expect(cancelBo).toBeEnabled();

 await cancelAda.click();
 await expect(cancelAda).toBeDisabled();
 await expect(cancelAda).toHaveAttribute('aria-busy', 'true');
 await expect(cancelBo).toBeEnabled();
 await expect(cancelBo).toHaveAttribute('aria-busy', 'false');
 await cancelAda.click({force: true});
 await expect.poll(() => deleted).toHaveLength(1);
 expect(deleted[0]).toContain('/coach/athletes/11/');

 gate.release();
 await expect(ada).toHaveCount(0);
 await expect(bo).toBeVisible();
 await expect(cancelBo).toBeEnabled();
 expect(deleted).toHaveLength(1);
});

test('apply stays locked until every workout write settles, then reports the failure @smoke', async ({page}) => {
 const posts: {name: string; athlete: number; scheduled_date: string}[] = [];
 const gate = deferred();
 await stubAthlete(page, async route => {
  const url = route.request().url();
  const method = route.request().method();
  const pathname = new URL(url).pathname;
  if (method === 'POST' && /\/workouts\/?$/.test(pathname)) {
   const body = route.request().postDataJSON();
   posts.push(body);
   if (body.name === 'Tempo') await gate.promise;
   if (body.name === 'Endurance') return json(route, {detail: 'The endurance ride was rejected.'}, 400);
   return json(route, {id: 90, ...body, status: 'planned'});
  }
  if (method === 'GET' && /\/training-plans\/?$/.test(pathname)) return json(route, [baseWeek]);
  return null;
 });
 await page.clock.setFixedTime(FIXED_NOW);
 const dashboardReady = page.waitForResponse(response => response.url().includes('/dashboard/') && response.ok());
 await page.goto(baseURL + '/calendar');
 await dashboardReady;
 await expect(page.getByRole('heading', {name: 'Training Calendar'})).toBeVisible();
 await page.getByRole('button', {name: 'Apply Training Plan'}).click();
 const dialog = page.getByRole('dialog', {name: 'Apply Training Plan'});
 const apply = dialog.getByRole('button', {name: 'Apply Plan'});
 await apply.click();
 await expect.poll(() => posts.map(post => post.name).sort()).toEqual(['Endurance', 'Tempo']);
 await expect(dialog).toBeVisible();
 await expect(apply).toBeDisabled();
 await expect(apply).toHaveAttribute('aria-busy', 'true');
 await apply.click({force: true});
 expect(posts).toHaveLength(2);
 expect(posts.find(post => post.name === 'Endurance')).toMatchObject({athlete: 7, scheduled_date: '2026-12-14'});
 expect(posts.find(post => post.name === 'Tempo')).toMatchObject({athlete: 7, scheduled_date: '2026-12-16'});

 gate.release();
 await expect(dialog).toBeHidden();
 await expect(page.getByText('Unable to apply the full plan: The endurance ride was rejected.')).toBeVisible();
 expect(posts).toHaveLength(2);
});

test('marking a workout complete locks that control until the save settles', async ({page}) => {
 const patches: {status: string}[] = [];
 const gate = deferred();
 await stubAthlete(page, async route => {
  const url = route.request().url();
  const method = route.request().method();
  const pathname = new URL(url).pathname;
  if (method === 'PATCH' && /\/workouts\/\d+\/?$/.test(pathname)) {
   patches.push(route.request().postDataJSON());
   await gate.promise;
   return json(route, {...planned, status: 'completed'});
  }
  if (method === 'GET' && /\/workouts\/?$/.test(pathname)) return json(route, [planned]);
  return null;
 });
 await page.clock.setFixedTime(FIXED_NOW);
 const dashboardReady = page.waitForResponse(response => response.url().includes('/dashboard/') && response.ok());
 await page.goto(baseURL + '/calendar');
 await dashboardReady;
 const calendar = page.getByRole('region', {name: 'Training calendar'});
 const mark = calendar.getByRole('button', {name: 'Mark completed: Endurance'});
 await expect(mark).toBeVisible();
 await mark.click();
 await expect(mark).toBeDisabled();
 await expect(mark).toHaveAttribute('aria-busy', 'true');
 // The button locks before the browser sends the save, so wait for it to arrive before checking a second click adds none.
 await expect.poll(() => patches.length).toBe(1);
 await mark.click({force: true});
 expect(patches).toEqual([{status: 'completed'}]);

 gate.release();
 const plannedAgain = calendar.getByRole('button', {name: 'Mark planned: Endurance'});
 await expect(plannedAgain).toBeEnabled();
 await expect(plannedAgain).toHaveAttribute('aria-busy', 'false');
 expect(patches).toEqual([{status: 'completed'}]);
});

async function stubAthlete(page: Page, handle: (route: Route) => Promise<null | void>) {
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  if (url.includes('/auth/session/')) return json(route, {user: riderUser, csrf_token: 'test'});
  if (url.includes('/dashboard/')) return json(route, riderDashboard);
  if (url.includes('/strava/status/')) return json(route, {connected: false});
  if (await handle(route) === null) return json(route, []);
 });
}
