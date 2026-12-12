// @covers backend/training/views/training_week.py
// @covers backend/training/services/coaching/persist.py
// @covers backend/training/models/__init__.py
// @covers backend/training/migrations/0042_athlete_plan_ftp.py
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync} from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const backendDir = path.resolve(process.cwd(), 'backend');
const PASSWORD = 'Cycle-week-ftp-9';
const WEEK = '2026-12-07';

type Account = {ctx: APIRequestContext; email: string};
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

function setAthlete(email: string, assignments: string[]) {
 runManage(djangoPython(), ['shell', '-c', [
  'import os',
  'from django.contrib.auth import get_user_model',
  'user = get_user_model().objects.get(email=os.environ["RIDER_EMAIL"])',
  'athlete = user.athlete',
  ...assignments,
  'athlete.save()',
 ].join('\n')], {...serverEnv, RIDER_EMAIL: email});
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
  ' started_at=timezone.make_aware(datetime(2026, 12, 1, 16, 0)), duration_seconds=3600, distance_km=30)',
 ].join('\n')], {...serverEnv, RIDER_EMAIL: email});
}

async function week(account: Account): Promise<any> {
 const response = await read(await account.ctx.get(`/api/training-week/?start=${WEEK}`));
 expect(response.status, response.text).toBe(200);
 return response.body;
}

async function profileFtp(account: Account): Promise<{ftp: number; performance_data_confirmed: boolean; plan_ftp?: number}> {
 const response = await read(await account.ctx.get('/api/athletes/'));
 expect(response.status, response.text).toBe(200);
 expect(response.body).toHaveLength(1);
 return response.body[0];
}

function plannedFtp(body: any): number | null {
 return body.week.analysis.zones.ftp;
}

test.beforeAll(async () => {
 test.setTimeout(180_000);
 const port = await freePort();
 baseURL = `http://127.0.0.1:${port}`;
 dbFile = path.join('/tmp', `week-plan-ftp-${process.pid}.sqlite3`);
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

test('an entered FTP is planned over Strava and leaves the profile FTP alone', async () => {
 test.setTimeout(60_000);
 const rider = await register('Ada');
 setAthlete(rider.email, [
  'athlete.ftp = 250',
  'athlete.performance_data_confirmed = False',
  'athlete.training_zones = {"source": "strava", "ftp": 200, "ftp_is_estimated": True}',
 ]);
 const before = await week(rider);
 expect(before.week).toBeNull();
 expect(before.ftp).toBeNull();
 expect(before.strava_ftp).toBe(200);
 expect(before.profile_ftp).toBeNull();

 seedRide(rider.email);
 const generated = await send(rider.ctx, '/api/training-week/generate/', {start: WEEK, ftp: 285});
 expect(generated.status, generated.text).toBe(200);
 expect(generated.body.ftp).toBe(285);
 expect(generated.body.strava_ftp).toBe(200);
 expect(generated.body.profile_ftp).toBeNull();
 expect(plannedFtp(generated.body)).toBe(285);

 const profile = await profileFtp(rider);
 expect(profile.ftp).toBe(250);
 expect(profile.performance_data_confirmed).toBe(false);
 expect(profile.plan_ftp).toBeUndefined();

 const again = await week(rider);
 expect(again.ftp).toBe(285);
 expect(plannedFtp(again)).toBe(285);
});

test('clearing the week FTP restores Strava, then a confirmed profile, then nothing', async () => {
 test.setTimeout(60_000);
 const rider = await register('Bea');
 setAthlete(rider.email, [
  'athlete.ftp = 250',
  'athlete.performance_data_confirmed = False',
  'athlete.training_zones = {"source": "strava", "ftp": 200, "ftp_is_estimated": True}',
 ]);
 seedRide(rider.email);
 expect((await send(rider.ctx, '/api/training-week/generate/', {start: WEEK, ftp: 285})).status).toBe(200);

 const backToStrava = await send(rider.ctx, '/api/training-week/generate/', {start: WEEK, ftp: null});
 expect(backToStrava.status, backToStrava.text).toBe(200);
 expect(backToStrava.body.ftp).toBeNull();
 expect(backToStrava.body.strava_ftp).toBe(200);
 expect(plannedFtp(backToStrava.body)).toBe(200);

 setAthlete(rider.email, [
  'athlete.ftp = 240',
  'athlete.performance_data_confirmed = True',
  'athlete.training_zones = None',
 ]);
 const shown = await week(rider);
 expect(shown.ftp).toBeNull();
 expect(shown.profile_ftp).toBe(240);
 expect(shown.strava_ftp).toBeNull();
 const fromProfile = await send(rider.ctx, '/api/training-week/generate/', {start: WEEK});
 expect(fromProfile.status, fromProfile.text).toBe(200);
 expect(fromProfile.body.ftp).toBeNull();
 expect(fromProfile.body.profile_ftp).toBe(240);
 expect(plannedFtp(fromProfile.body)).toBe(240);
 expect((await profileFtp(rider)).ftp).toBe(240);

 const overProfile = await send(rider.ctx, '/api/training-week/generate/', {start: WEEK, ftp: 285});
 expect(overProfile.status, overProfile.text).toBe(200);
 expect(overProfile.body.ftp).toBe(285);
 expect(overProfile.body.profile_ftp).toBe(240);
 expect(plannedFtp(overProfile.body)).toBe(285);
 expect((await profileFtp(rider)).ftp).toBe(240);

 const cleared = await send(rider.ctx, '/api/training-week/generate/', {start: WEEK, ftp: null});
 expect(cleared.body.ftp).toBeNull();
 expect(plannedFtp(cleared.body)).toBe(240);

 setAthlete(rider.email, [
  'athlete.performance_data_confirmed = False',
  'athlete.training_zones = None',
 ]);
 const neither = await send(rider.ctx, '/api/training-week/generate/', {start: WEEK});
 expect(neither.status, neither.text).toBe(200);
 expect(neither.body.ftp).toBeNull();
 expect(neither.body.profile_ftp).toBeNull();
 expect(neither.body.strava_ftp).toBeNull();
 expect(plannedFtp(neither.body)).toBeNull();
});

test('a rejected FTP changes nothing, and a rebuild that omits FTP keeps the saved one', async () => {
 test.setTimeout(60_000);
 const rider = await register('Cam');
 setAthlete(rider.email, [
  'athlete.training_zones = {"source": "strava", "ftp": 200, "ftp_is_estimated": False}',
 ]);
 seedRide(rider.email);
 const saved = await send(rider.ctx, '/api/training-week/generate/', {start: WEEK, ftp: 285});
 expect(saved.status, saved.text).toBe(200);

 for (const bad of [0, 2001, 250.5, '250', true, []]) {
  const rejected = await send(rider.ctx, '/api/training-week/generate/', {start: WEEK, ftp: bad});
  expect(rejected.status, `${JSON.stringify(bad)} ${rejected.text}`).toBe(400);
 }
 const untouched = await week(rider);
 expect(untouched.ftp).toBe(285);
 expect(plannedFtp(untouched)).toBe(285);

 const kept = await send(rider.ctx, '/api/training-week/generate/', {start: WEEK});
 expect(kept.status, kept.text).toBe(200);
 expect(kept.body.ftp).toBe(285);
 expect(plannedFtp(kept.body)).toBe(285);
});

test('heart-rate zones without a Strava FTP fall back to a confirmed profile FTP', async () => {
 test.setTimeout(60_000);
 const rider = await register('Dee');
 setAthlete(rider.email, [
  'athlete.ftp = 250',
  'athlete.performance_data_confirmed = True',
  'athlete.training_zones = {"source": "strava", "hr_zones": [[0, 120], [120, 140], [140, 155], [155, 170], [170, None]]}',
 ]);
 seedRide(rider.email);
 const before = await week(rider);
 expect(before.ftp).toBeNull();
 expect(before.strava_ftp).toBeNull();
 expect(before.profile_ftp).toBe(250);

 const hr = [[0, 120], [120, 140], [140, 155], [155, 170], [170, null]];
 const fromProfile = await send(rider.ctx, '/api/training-week/generate/', {start: WEEK});
 expect(fromProfile.status, fromProfile.text).toBe(200);
 expect(fromProfile.body.ftp).toBeNull();
 expect(fromProfile.body.profile_ftp).toBe(250);
 expect(fromProfile.body.strava_ftp).toBeNull();
 expect(plannedFtp(fromProfile.body)).toBe(250);
 expect(fromProfile.body.week.analysis.zones.hr_zones).toEqual(hr);

 const own = await send(rider.ctx, '/api/training-week/generate/', {start: WEEK, ftp: 285});
 expect(own.status, own.text).toBe(200);
 expect(own.body.ftp).toBe(285);
 expect(own.body.profile_ftp).toBe(250);
 expect(plannedFtp(own.body)).toBe(285);
 expect(own.body.week.analysis.zones.hr_zones).toEqual(hr);
 expect((await profileFtp(rider)).ftp).toBe(250);

 const cleared = await send(rider.ctx, '/api/training-week/generate/', {start: WEEK, ftp: null});
 expect(cleared.status, cleared.text).toBe(200);
 expect(cleared.body.ftp).toBeNull();
 expect(plannedFtp(cleared.body)).toBe(250);
 expect(cleared.body.week.analysis.zones.hr_zones).toEqual(hr);

 setAthlete(rider.email, ['athlete.performance_data_confirmed = False']);
 const unconfirmed = await send(rider.ctx, '/api/training-week/generate/', {start: WEEK});
 expect(unconfirmed.status, unconfirmed.text).toBe(200);
 expect(unconfirmed.body.ftp).toBeNull();
 expect(unconfirmed.body.profile_ftp).toBeNull();
 expect(plannedFtp(unconfirmed.body)).toBeNull();
 expect(unconfirmed.body.week.analysis.zones.hr_zones).toEqual(hr);
});
