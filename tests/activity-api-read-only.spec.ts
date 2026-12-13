// @covers backend/training/views/__init__.py
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync} from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const backendDir = path.resolve(process.cwd(), 'backend');
const PASSWORD = 'Cycle-activity-ro-9';

type Account = {ctx: APIRequestContext; email: string};
type Read = {status: number; text: string; body: any};
type Seed = {ride: number; workout: number};
type Method = 'post' | 'put' | 'patch' | 'delete';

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

async function send(ctx: APIRequestContext, pathname: string, data?: unknown, method: Method = 'post'): Promise<Read> {
 const session = await read(await ctx.get('/api/auth/session/'));
 expect(session.status, session.text).toBe(200);
 const headers = {Origin: baseURL, Referer: `${baseURL}/`, 'X-CSRFToken': session.body.csrf_token};
 return read(await ctx[method](pathname, data === undefined ? {headers} : {data, headers}));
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

function seed(email: string): Seed {
 const stdout = runManage(djangoPython(), ['shell', '-c', [
  'import json, os',
  'from datetime import date, datetime',
  'from django.contrib.auth import get_user_model',
  'from django.utils import timezone',
  'from training.models import Activity, Workout',
  'user = get_user_model().objects.get(email=os.environ["RIDER_EMAIL"])',
  'ride = Activity.objects.create(athlete=user.athlete, name="Commute", duration_seconds=1800, avg_hr=140,',
  ' source="fit", started_at=timezone.make_aware(datetime(2026, 12, 1, 8, 0)))',
  'workout = Workout.objects.create(athlete=user.athlete, scheduled_date=date(2026, 12, 1),',
  ' name="Endurance", workout_type="Endurance")',
  'print("SEEDED " + json.dumps({"ride": ride.pk, "workout": workout.pk}))',
 ].join('\n')], {...serverEnv, RIDER_EMAIL: email});
 const line = stdout.split('\n').find(row => row.startsWith('SEEDED '));
 if (!line) throw new Error(`seed did not report ids\n${stdout}`);
 return JSON.parse(line.slice('SEEDED '.length));
}

async function rides(account: Account): Promise<any[]> {
 const response = await read(await account.ctx.get('/api/activities/'));
 expect(response.status, response.text).toBe(200);
 expect(Array.isArray(response.body)).toBe(true);
 return response.body;
}

async function ride(account: Account, id: number): Promise<any> {
 const response = await read(await account.ctx.get(`/api/activities/${id}/`));
 expect(response.status, response.text).toBe(200);
 return response.body;
}

test.beforeAll(async () => {
 test.setTimeout(180_000);
 const port = await freePort();
 baseURL = `http://127.0.0.1:${port}`;
 dbFile = path.join('/tmp', `activity-read-only-${process.pid}.sqlite3`);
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

test('a rider can read a ride, cannot create or rewrite it, and can still match a workout @smoke', async () => {
 test.setTimeout(60_000);
 const rider = await register('Ada');
 const seeded = seed(rider.email);
 expect((await rides(rider)).map(row => row.id)).toEqual([seeded.ride]);
 expect(await ride(rider, seeded.ride)).toMatchObject({
  name: 'Commute', avg_hr: 140, source: 'fit', strava_id: null, workout_match_manual: false,
 });

 const created = await send(rider.ctx, '/api/activities/', {
  name: 'Made up', duration_seconds: 3600, avg_hr: 150, started_at: '2026-12-02T08:00:00Z',
 });
 expect(created.status, created.text).toBe(405);
 expect(String(created.body.detail)).toContain('not allowed');

 for (const method of ['patch', 'put'] as const) {
  const rewritten = await send(rider.ctx, `/api/activities/${seeded.ride}/`, {
   avg_hr: 199, source: 'strava', strava_id: 42, name: 'Rewritten',
  }, method);
  expect(rewritten.status, rewritten.text).toBe(405);
  expect(String(rewritten.body.detail)).toContain('not allowed');
 }
 const removed = await send(rider.ctx, `/api/activities/${seeded.ride}/`, undefined, 'delete');
 expect(removed.status, removed.text).toBe(405);
 expect(String(removed.body.detail)).toContain('not allowed');

 expect(await ride(rider, seeded.ride)).toMatchObject({
  name: 'Commute', avg_hr: 140, source: 'fit', strava_id: null,
 });
 expect(await rides(rider)).toHaveLength(1);

 const matched = await send(rider.ctx, `/api/activities/${seeded.ride}/workout-match/`, {
  workout_id: seeded.workout,
 }, 'put');
 expect(matched.status, matched.text).toBe(200);
 expect(matched.body).toEqual([
  expect.objectContaining({id: seeded.workout, completed_activity: seeded.ride, status: 'completed'}),
 ]);
 expect(await ride(rider, seeded.ride)).toMatchObject({
  name: 'Commute', avg_hr: 140, source: 'fit', strava_id: null, workout_match_manual: true,
 });
});

test('another rider cannot read or match that ride @smoke', async () => {
 test.setTimeout(60_000);
 const owner = await register('Bea');
 const seeded = seed(owner.email);
 const other = await register('Cam');

 const hidden = await read(await other.ctx.get(`/api/activities/${seeded.ride}/`));
 expect(hidden.status, hidden.text).toBe(404);
 expect(await rides(other)).toEqual([]);

 // The workout is the caller's own, so only the ride's ownership can refuse the match.
 const ownWorkout = await send(other.ctx, '/api/workouts/', {
  name: 'Cam endurance', workout_type: 'Endurance', duration_minutes: 60, scheduled_date: '2026-12-01',
 });
 expect(ownWorkout.status, ownWorkout.text).toBe(201);
 const matched = await send(other.ctx, `/api/activities/${seeded.ride}/workout-match/`, {
  workout_id: ownWorkout.body.id,
 }, 'put');
 expect(matched.status, matched.text).toBe(404);

 const created = await send(other.ctx, '/api/activities/', {
  name: 'Made up', duration_seconds: 3600, avg_hr: 150, started_at: '2026-12-02T08:00:00Z',
 });
 expect(created.status, created.text).toBe(405);
 expect(await rides(other)).toEqual([]);
 expect(await ride(owner, seeded.ride)).toMatchObject({
  name: 'Commute', avg_hr: 140, source: 'fit', strava_id: null, workout_match_manual: false,
 });
});
