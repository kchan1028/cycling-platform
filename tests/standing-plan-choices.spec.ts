// @covers backend/training/services/coaching/persist.py
// @covers backend/training/models/__init__.py
// @covers backend/training/migrations/0040_athlete_plan_preferences.py
// @covers backend/training/management/commands/plan_week.py
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync} from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const backendDir = path.resolve(process.cwd(), 'backend');
const PASSWORD = 'Cycle-standing-plan-9';
// Mondays. Standing choices are ride days, rest days, the long-ride day and strength.
const FIRST = '2026-10-05';
const NEXT = '2026-10-12';
const LATER = '2026-10-19';
const AFTER = '2026-11-02';

type Account = {ctx: APIRequestContext; email: string};
type Preferences = Record<string, unknown>;
type Read = {status: number; text: string; body: any};

let server: ChildProcess | undefined;
let baseURL = '';
let dbFile = '';
let serverEnv: NodeJS.ProcessEnv = {};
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

async function send(ctx: APIRequestContext, pathname: string, data?: unknown): Promise<Read> {
 const session = await read(await ctx.get('/api/auth/session/'));
 expect(session.status, session.text).toBe(200);
 const headers = {Origin: baseURL, Referer: `${baseURL}/`, 'X-CSRFToken': session.body.csrf_token};
 return read(await ctx.post(pathname, {data, headers}));
}

async function register(name: string): Promise<Account> {
 const email = `rider.${name}.${Date.now()}.${contexts.length}@example.com`.toLowerCase();
 const ctx = await request.newContext({baseURL});
 contexts.push(ctx);
 const created = await send(ctx, '/api/auth/session/', {
  action: 'register', email, password: PASSWORD, name, role: 'athlete', health_consent: true, birth_year: 1990,
 });
 expect(created.status, created.text).toBe(200);
 expect(created.body.user.email).toBe(email);
 return {ctx, email};
}

function seedRide(email: string) {
 runManage(djangoPython(), ['shell', '-c', [
  'import os',
  'from datetime import datetime',
  'from django.contrib.auth import get_user_model',
  'from django.utils import timezone',
  'from training.models import Activity',
  'user = get_user_model().objects.get(email=os.environ["RIDER_EMAIL"])',
  'Activity.objects.create(athlete=user.athlete, name="Seed ride", sport_type="Ride",',
  ' started_at=timezone.make_aware(datetime(2026, 10, 1, 16, 0)), duration_seconds=3600, distance_km=30)',
 ].join('\n')], {...serverEnv, RIDER_EMAIL: email});
}

async function preferences(account: Account, start: string): Promise<Preferences> {
 const response = await read(await account.ctx.get(`/api/training-week/?start=${start}`));
 expect(response.status, response.text).toBe(200);
 return response.body.preferences;
}

async function generate(account: Account, start: string, choices: Preferences): Promise<Preferences> {
 const response = await send(account.ctx, '/api/training-week/generate/', {start, preferences: choices});
 expect(response.status, response.text).toBe(200);
 return response.body.preferences;
}

test.beforeAll(async () => {
 test.setTimeout(180_000);
 const port = await freePort();
 baseURL = `http://127.0.0.1:${port}`;
 dbFile = path.join('/tmp', `standing-plan-choices-${process.pid}.sqlite3`);
 const python = djangoPython();
 serverEnv = {
  ...process.env,
  DJANGO_DEBUG: 'true',
  DJANGO_SSL_REDIRECT: 'false',
  DJANGO_ALLOWED_HOSTS: '127.0.0.1,localhost',
  DATABASE_SSL_REQUIRE: 'false',
  DATABASE_URL: `sqlite:///${dbFile}`,
  FRONTEND_URL: baseURL,
  EMAIL_BACKEND: 'django.core.mail.backends.locmem.EmailBackend',
 };
 runManage(python, ['migrate', '--verbosity', '0'], serverEnv);
 runManage(python, ['createcachetable'], serverEnv);
 let log = '';
 const child = spawn(python, ['manage.py', 'runserver', `127.0.0.1:${port}`, '--noreload'], {
  cwd: backendDir, env: serverEnv, stdio: ['ignore', 'pipe', 'pipe'],
 });
 child.stdout?.on('data', chunk => { log += chunk; });
 child.stderr?.on('data', chunk => { log += chunk; });
 const deadline = Date.now() + 30_000;
 while (Date.now() < deadline) {
  if (child.exitCode != null) throw new Error(`API server exited\n${log}`);
  try {
   const response = await fetch(`${baseURL}/api/auth/session/`);
   if (response.ok) { server = child; return; }
  } catch {
   // Not accepting connections yet.
  }
  await new Promise(resolve => setTimeout(resolve, 200));
 }
 child.kill('SIGTERM');
 throw new Error(`API server did not start\n${log}`);
});

test.afterAll(() => {
 server?.kill('SIGTERM');
 if (dbFile) {
  for (const suffix of ['', '-journal', '-wal', '-shm']) rmSync(dbFile + suffix, {force: true});
 }
});

test.afterEach(async () => {
 await Promise.all(contexts.splice(0).map(ctx => ctx.dispose()));
});

test('a week not yet planned keeps standing choices and resets focus and hours @smoke', async () => {
 const rider = await register('Ada');
 expect(await preferences(rider, LATER)).toEqual({focus: 'auto', hours: null});

 seedRide(rider.email);
 const saved = await generate(rider, FIRST, {
  rest_days: [0, 4], ride_days: [1, 2, 5], long_day: 6, strength_per_week: 2, focus: 'build', hours: 6,
 });
 expect(saved).toMatchObject({
  rest_days: [0, 4], ride_days: [1, 2, 5], long_day: 6, strength_per_week: 2, focus: 'build', hours: 6,
 });

 expect(await preferences(rider, LATER)).toEqual({
  focus: 'auto', hours: null,
  rest_days: [0, 4], ride_days: [1, 2, 5], long_day: 6, strength_per_week: 2,
 });
 expect(await preferences(rider, FIRST)).toMatchObject({focus: 'build', hours: 6, rest_days: [0, 4], long_day: 6});
});

test('an earlier week shows the current standing choices and its own focus @smoke', async () => {
 const rider = await register('Bo');
 seedRide(rider.email);
 await generate(rider, FIRST, {rest_days: [4], focus: 'build'});
 await generate(rider, NEXT, {rest_days: [2], focus: 'easy'});

 const earlier = await preferences(rider, FIRST);
 expect(earlier.rest_days).toEqual([2]);
 expect(earlier.focus).toBe('build');
 expect(await preferences(rider, AFTER)).toMatchObject({rest_days: [2], focus: 'auto', hours: null});
});

test('saving an earlier week replaces standing choices from a later week', async () => {
 const rider = await register('Cam');
 seedRide(rider.email);
 await generate(rider, NEXT, {rest_days: [2], long_day: 1});
 await generate(rider, FIRST, {rest_days: [4], long_day: 6});
 expect(await preferences(rider, AFTER)).toMatchObject({rest_days: [4], long_day: 6, focus: 'auto', hours: null});
});

test('plan_week keeps a standing long-ride day it does not send', async () => {
 const rider = await register('Dee');
 seedRide(rider.email);
 await generate(rider, FIRST, {long_day: 5, strength_per_week: 2, rest_days: [4], ride_days: [1, 2, 6]});
 runManage(djangoPython(), ['plan_week', '--email', rider.email, '--week-start', NEXT, '--rest-days', 'mon', '--strength', '1'], serverEnv);

 expect(await preferences(rider, AFTER)).toEqual({
  focus: 'auto', hours: null,
  long_day: 5, strength_per_week: 1, rest_days: [0], ride_days: [],
 });
 const replanned = await preferences(rider, NEXT);
 expect(replanned.long_day).toBe(5);
 expect(replanned.rest_days).toEqual([0]);
 expect(replanned.strength_per_week).toBe(1);
 expect(replanned.focus).toBeUndefined();
});

test('migration copies standing choices from the latest saved week', async () => {
 const rider = await register('Eve');
 seedRide(rider.email);
 await generate(rider, NEXT, {rest_days: [2], long_day: 1, focus: 'easy'});
 await generate(rider, FIRST, {rest_days: [3], long_day: 6, focus: 'build'});
 runManage(djangoPython(), ['shell', '-c', [
  'import os',
  'from django.apps import apps',
  'from django.contrib.auth import get_user_model',
  'from importlib import import_module',
  'from training.models import Athlete',
  'user = get_user_model().objects.get(email=os.environ["RIDER_EMAIL"])',
  'Athlete.objects.filter(pk=user.athlete.pk).update(plan_preferences={})',
  'import_module("training.migrations.0040_athlete_plan_preferences").copy_from_latest_week(apps, None)',
 ].join('\n')], {...serverEnv, RIDER_EMAIL: rider.email});

 expect(await preferences(rider, AFTER)).toEqual({
  focus: 'auto', hours: null,
  ride_days: [], rest_days: [3], long_day: 6, strength_per_week: 0,
 });
 const earlier = await preferences(rider, NEXT);
 expect(earlier.rest_days).toEqual([3]);
 expect(earlier.long_day).toBe(6);
 expect(earlier.focus).toBe('easy');
});
