// @covers backend/training/views/notifications.py
// @covers backend/training/serializers/__init__.py
// @covers backend/training/models/__init__.py
// @covers backend/training/views/weekly_summary.py
// @covers backend/training/views/messaging.py
// @covers backend/training/urls.py
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync} from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const backendDir = path.resolve(process.cwd(), 'backend');
const PASSWORD = 'Cycle-notify-settings-9';
const MOVED = 'The daily athlete email moved to Profile, Notifications. Reload the page and change it there.';
const RIDER_SWITCHES = [
 'all_emails_off', 'bike_email', 'bike_push', 'goal_email', 'goal_push', 'message_email', 'message_push',
 'summary_email', 'summary_today', 'workout_email', 'workout_evening', 'workout_morning', 'workout_push',
];

type Account = {ctx: APIRequestContext; email: string; name: string};
type Read = {status: number; text: string; body: any};

let server: ChildProcess | undefined;
let baseURL = '';
let dbDir = '';
const contexts: APIRequestContext[] = [];

function freePort(): Promise<number> {
 return new Promise((resolve, reject) => {
  const listener = net.createServer();
  listener.once('error', reject);
  listener.listen(0, '127.0.0.1', () => {
   const address = listener.address();
   if (!address || typeof address === 'string') {
    listener.close();
    reject(new Error('Could not reserve a port'));
    return;
   }
   const {port} = address;
   listener.close(error => error ? reject(error) : resolve(port));
  });
 });
}

function djangoPython(): string {
 const requirements = readFileSync(path.join(backendDir, 'requirements.txt'));
 const venv = path.join(process.cwd(), 'node_modules', '.cache', `e2e-venv-${createHash('sha256').update(requirements).digest('hex').slice(0, 12)}`);
 const python = path.join(venv, 'bin', 'python');
 if (existsSync(python)) return python;
 const building = `${venv}-${process.pid}`;
 rmSync(building, {recursive: true, force: true});
 mkdirSync(path.dirname(venv), {recursive: true});
 const created = spawnSync('python3', ['-m', 'venv', building], {encoding: 'utf8'});
 if (created.status !== 0) throw new Error(created.stderr || 'Could not create a Python environment for the API.');
 const pip = spawnSync(path.join(building, 'bin', 'python'), ['-m', 'pip', 'install', '-r', path.join(backendDir, 'requirements.txt')], {encoding: 'utf8'});
 if (pip.status !== 0) throw new Error(pip.stderr || pip.stdout || 'Could not install the API dependencies.');
 try {
  renameSync(building, venv);
 } catch {
  rmSync(building, {recursive: true, force: true});
 }
 return python;
}

function runManage(python: string, args: string[], env: NodeJS.ProcessEnv) {
 const result = spawnSync(python, ['manage.py', ...args], {cwd: backendDir, env, encoding: 'utf8'});
 if (result.status !== 0) throw new Error(`manage.py ${args.join(' ')} failed\n${result.stdout}\n${result.stderr}`);
 return result.stdout;
}

async function read(response: APIResponse): Promise<Read> {
 const text = await response.text();
 let body: any = null;
 if (text) {
  try { body = JSON.parse(text); } catch { body = text; }
 }
 return {status: response.status(), text, body};
}

async function call(ctx: APIRequestContext, method: 'GET' | 'POST' | 'PATCH', pathname: string, data?: unknown): Promise<Read> {
 const session = await read(await ctx.get('/api/auth/session/'));
 expect(session.status, session.text).toBe(200);
 const headers = {Origin: baseURL, Referer: `${baseURL}/`, 'X-CSRFToken': session.body.csrf_token};
 return read(await ctx.fetch(pathname, {method, data, headers}));
}

async function register(role: 'coach' | 'athlete', name: string): Promise<Account> {
 const email = `${role}.${name}.${Date.now()}.${contexts.length}@example.com`.toLowerCase();
 const ctx = await request.newContext({baseURL});
 contexts.push(ctx);
 const created = await call(ctx, 'POST', '/api/auth/session/', {
  action: 'register', email, password: PASSWORD, name, role, health_consent: true, birth_year: 1990,
 });
 expect(created.status, created.text).toBe(200);
 return {ctx, email, name};
}

async function profile(account: Account): Promise<{id: number; name: string}> {
 const listed = await read(await account.ctx.get('/api/athletes/'));
 expect(listed.status, listed.text).toBe(200);
 expect(listed.body).toHaveLength(1);
 expect(listed.body[0]).not.toHaveProperty('coach_daily_email');
 return listed.body[0];
}

function switches(body: Record<string, unknown>, coach = false) {
 const names = coach ? [...RIDER_SWITCHES, 'coach_email', 'athlete_goal_email', 'athlete_goal_push'] : RIDER_SWITCHES;
 return Object.fromEntries(names.map(name => [name, body[name]]));
}

function statusFor(port: number, host: string): Promise<number> {
 return new Promise(resolve => {
  const req = http.get({host: '127.0.0.1', port, path: '/api/auth/session/', headers: {Host: host}}, res => { res.resume(); resolve(res.statusCode ?? 0); });
  req.on('error', () => resolve(0));
  req.setTimeout(2_000, () => { req.destroy(); resolve(0); });
 });
}

test.beforeAll(async () => {
 test.setTimeout(180_000);
 dbDir = mkdtempSync(path.join(os.tmpdir(), 'notification-settings-api-'));
 const runHost = `${path.basename(dbDir).toLowerCase().replace(/[^a-z0-9-]/g, '')}.localhost`;
 const python = djangoPython();
 const baseEnv = {
  ...process.env,
  DJANGO_DEBUG: 'true',
  DJANGO_SSL_REDIRECT: 'false',
  DJANGO_ALLOWED_HOSTS: `127.0.0.1,localhost,${runHost}`,
  DATABASE_SSL_REQUIRE: 'false',
  DATABASE_URL: `sqlite:///${path.join(dbDir, 'db.sqlite3')}`,
  EMAIL_BACKEND: 'django.core.mail.backends.locmem.EmailBackend',
  MESSAGE_PUSH_PUBLIC_KEY: '',
  MESSAGE_PUSH_PRIVATE_KEY: '',
  MESSAGE_PUSH_SUBJECT: '',
 };
 runManage(python, ['migrate', '--verbosity', '0'], baseEnv);
 runManage(python, ['createcachetable'], baseEnv);
 let log = '';
 for (let attempt = 0; attempt < 3; attempt++) {
  const port = await freePort();
  baseURL = `http://127.0.0.1:${port}`;
  const env = {...baseEnv, FRONTEND_URL: baseURL};
  log = '';
  const child = spawn(python, ['manage.py', 'runserver', `127.0.0.1:${port}`, '--noreload'], {
   cwd: backendDir, env, stdio: ['ignore', 'pipe', 'pipe'],
  });
  server = child;
  child.stdout?.on('data', chunk => { log += chunk; });
  child.stderr?.on('data', chunk => { log += chunk; });
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline && child.exitCode == null) {
   try {
    if (await statusFor(port, `${runHost}:${port}`) === 200 && child.exitCode == null) return;
   } catch {
    // Not accepting connections yet.
   }
   await new Promise(resolve => setTimeout(resolve, 200));
  }
  child.kill('SIGTERM');
  server = undefined;
  if (!/already in use/i.test(log)) break;
 }
 throw new Error(`API server did not start\n${log}`);
});

test.afterAll(() => {
 server?.kill('SIGTERM');
 if (dbDir) rmSync(dbDir, {recursive: true, force: true});
});

test.afterEach(async () => {
 await Promise.all(contexts.splice(0).map(ctx => ctx.dispose()));
});

test('one endpoint reads and changes every switch, and the profile refuses the moved coach email field @smoke', async () => {
 test.setTimeout(60_000);
 const anonymous = await request.newContext({baseURL});
 contexts.push(anonymous);
 expect((await read(await anonymous.get('/api/notifications/'))).status).toBe(403);
 expect((await read(await anonymous.patch('/api/notifications/', {data: {message_push: false}}))).status).toBe(403);

 const rider = await register('athlete', 'Ada');
 const opened = await read(await rider.ctx.get('/api/notifications/'));
 expect(opened.status, opened.text).toBe(200);
 expect(switches(opened.body)).toEqual({
  workout_morning: false, workout_evening: false, workout_email: true, workout_push: false,
  summary_today: false, summary_email: false, message_email: false, message_push: true,
  bike_email: false, bike_push: true, goal_email: false, goal_push: false, all_emails_off: false,
 });
 expect(opened.body).not.toHaveProperty('coach_email');
 expect(opened.body).not.toHaveProperty('athlete_goal_email');
 expect(opened.body.email_verified).toBe(false);
 expect(opened.body.health_consent).toBe(true);
 expect(opened.body.push_public_key).toBe('');
 const riderProfile = await profile(rider);

 const changed = await call(rider.ctx, 'PATCH', '/api/notifications/', {summary_email: true, message_push: false});
 expect(changed.status, changed.text).toBe(200);
 expect(switches(changed.body)).toMatchObject({
  summary_email: true, message_push: false, workout_email: true, bike_email: false, bike_push: true,
 });
 for (const body of [{}, {summary_email: 'yes'}, {admin: true}, {coach_email: false}, {bike_email: 'yes'}, {bike_push: 1}]) {
  const refused = await call(rider.ctx, 'PATCH', '/api/notifications/', body);
  expect(refused.status, `${JSON.stringify(body)} → ${refused.text}`).toBe(400);
  expect(refused.text).toContain('true or false');
  expect(refused.text).toContain('bike_email');
  expect(refused.text).toContain('bike_push');
 }
 const kept = await read(await rider.ctx.get('/api/notifications/'));
 expect(switches(kept.body)).toMatchObject({
  summary_email: true, message_push: false, workout_email: true, bike_email: false, bike_push: true,
 });
 const bikeOn = await call(rider.ctx, 'PATCH', '/api/notifications/', {bike_email: true});
 expect(bikeOn.status, bikeOn.text).toBe(200);
 expect(switches(bikeOn.body)).toMatchObject({
  bike_email: true, bike_push: true, summary_email: true, message_push: false, all_emails_off: false,
 });
 const bikeOff = await call(rider.ctx, 'PATCH', '/api/notifications/', {bike_push: false});
 expect(bikeOff.status, bikeOff.text).toBe(200);
 expect(switches(bikeOff.body)).toMatchObject({
  bike_email: true, bike_push: false, summary_email: true, message_push: false,
 });
 expect(kept.body).not.toHaveProperty('coach_email');

 const staleRider = await call(rider.ctx, 'PATCH', `/api/athletes/${riderProfile.id}/`, {
  coach_daily_email: false, name: 'Opted out',
 });
 expect(staleRider.status, staleRider.text).toBe(400);
 expect(staleRider.text).toContain(MOVED);
 expect((await profile(rider)).name).toBe('Ada');

 const coach = await register('coach', 'Noor');
 const coachOpened = await read(await coach.ctx.get('/api/notifications/'));
 expect(coachOpened.status, coachOpened.text).toBe(200);
 expect(coachOpened.body.coach_email).toBe(true);
 expect(coachOpened.body.bike_email).toBe(false);
 expect(coachOpened.body.bike_push).toBe(true);
 const coachBike = await call(coach.ctx, 'PATCH', '/api/notifications/', {bike_email: true});
 expect(coachBike.status, coachBike.text).toBe(200);
 expect(coachBike.body.bike_email).toBe(true);
 expect(coachBike.body.bike_push).toBe(true);
 expect(coachBike.body.coach_email).toBe(true);
 const coachGoals = await call(coach.ctx, 'PATCH', '/api/notifications/', {athlete_goal_email: true, goal_push: true});
 expect(coachGoals.status, coachGoals.text).toBe(200);
 expect(switches(coachGoals.body, true)).toMatchObject({athlete_goal_email: true, athlete_goal_push: false, goal_email: false, goal_push: true});
 const riderRefused = await call(rider.ctx, 'PATCH', '/api/notifications/', {athlete_goal_push: true});
 expect(riderRefused.status, riderRefused.text).toBe(400);
 const coachProfile = await profile(coach);
 const optedOut = await call(coach.ctx, 'PATCH', `/api/athletes/${coachProfile.id}/`, {
  coach_daily_email: false, name: 'Opted out',
 });
 expect(optedOut.status, optedOut.text).toBe(400);
 expect(optedOut.text).toContain(MOVED);
 expect((await profile(coach)).name).toBe('Noor');
 expect((await read(await coach.ctx.get('/api/notifications/'))).body.coach_email).toBe(true);

 const turnedOff = await call(coach.ctx, 'PATCH', '/api/notifications/', {coach_email: false});
 expect(turnedOff.status, turnedOff.text).toBe(200);
 expect(turnedOff.body.coach_email).toBe(false);
 const staleOn = await call(coach.ctx, 'PATCH', `/api/athletes/${coachProfile.id}/`, {
  coach_daily_email: true, name: 'Opted in',
 });
 expect(staleOn.status, staleOn.text).toBe(400);
 expect(staleOn.text).toContain(MOVED);
 expect((await profile(coach)).name).toBe('Noor');
 expect((await read(await coach.ctx.get('/api/notifications/'))).body.coach_email).toBe(false);

 const renamed = await call(coach.ctx, 'PATCH', `/api/athletes/${coachProfile.id}/`, {name: 'Renamed'});
 expect(renamed.status, renamed.text).toBe(200);
 expect(renamed.body.name).toBe('Renamed');
 expect(renamed.body).not.toHaveProperty('coach_daily_email');
 expect((await read(await coach.ctx.get('/api/notifications/'))).body.coach_email).toBe(false);
});

test('turning all emails off and back on keeps each email choice', async () => {
 test.setTimeout(60_000);
 const rider = await register('athlete', 'Bo');
 const chosen = await call(rider.ctx, 'PATCH', '/api/notifications/', {
  message_email: true, summary_email: true, workout_morning: true, bike_email: true, bike_push: false,
 });
 expect(chosen.status, chosen.text).toBe(200);
 const before = switches(chosen.body);

 const off = await call(rider.ctx, 'PATCH', '/api/notifications/', {all_emails_off: true});
 expect(off.status, off.text).toBe(200);
 expect(switches(off.body)).toEqual({...before, all_emails_off: true});

 const on = await call(rider.ctx, 'PATCH', '/api/notifications/', {all_emails_off: false});
 expect(on.status, on.text).toBe(200);
 expect(switches(on.body)).toEqual(before);
});

test('the old per-feature settings routes are gone and Today only reads the latest summary', async () => {
 test.setTimeout(60_000);
 const anonymous = await request.newContext({baseURL});
 contexts.push(anonymous);
 const rider = await register('athlete', 'Cy');

 const emailRoute = await call(rider.ctx, 'POST', '/api/messages/email/', {enabled: true});
 expect(emailRoute.status, emailRoute.text).toBe(404);
 const reminders = await call(rider.ctx, 'GET', '/api/workout-reminders/');
 expect(reminders.status, reminders.text).toBe(404);
 const patchedReminders = await call(rider.ctx, 'PATCH', '/api/workout-reminders/', {morning: false});
 expect(patchedReminders.status, patchedReminders.text).toBe(404);

 const latest = await read(await rider.ctx.get('/api/weekly-summary/'));
 expect(latest.status, latest.text).toBe(200);
 expect(latest.body).toEqual({latest: null});
 const patchedSummary = await call(rider.ctx, 'PATCH', '/api/weekly-summary/', {today: false});
 expect(patchedSummary.status, patchedSummary.text).toBe(405);

 const turnedOff = await call(anonymous, 'POST', '/api/weekly-summary/off/', {token: 'forged'});
 expect(turnedOff.status, turnedOff.text).toBe(400);
 expect(turnedOff.body.detail).toBe(
  'This link is invalid. Turn the weekly summary off in Profile, Notifications instead.',
 );

 const box = await read(await rider.ctx.get('/api/messages/'));
 expect(box.status, box.text).toBe(200);
 expect(box.body).toEqual({threads: [], announcements_unread: 0, can_announce: false});
});
