// @covers backend/training/services/goals.py
// @covers backend/training/views/goals.py
// @covers backend/training/models/goals.py
// @covers backend/training/migrations/0080_power_profile_goals.py
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync} from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const backendDir = path.resolve(process.cwd(), 'backend');
const PASSWORD = 'Cycle-power-goal-9';

type Account = {ctx: APIRequestContext; email: string; name: string};
type Read = {status: number; text: string; body: any};
type Ride = {daysAgo: number; watts: number; seconds: number};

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
}

function shell(email: string, lines: string[]) {
 runManage(djangoPython(), ['shell', '-c', [
  'import os',
  'from django.contrib.auth import get_user_model',
  'user = get_user_model().objects.get(email=os.environ["RIDER_EMAIL"])',
  'athlete = user.athlete',
  ...lines,
 ].join('\n')], {...serverEnv, RIDER_EMAIL: email});
}

function seedRides(email: string, rides: Ride[], extra: string[] = []) {
 const creates = rides.map(ride =>
  `Activity.objects.create(athlete=athlete, sport_type="Ride", duration_seconds=3600, avg_power_source="measured", started_at=now - timedelta(days=${ride.daysAgo}), best_efforts={"power": {"${ride.seconds}": {"value": ${ride.watts}}}})`);
 shell(email, [
  'from datetime import timedelta',
  'from django.utils import timezone',
  'from training.models import Activity, AthleteSetting',
  'athlete.timezone = "UTC"',
  'athlete.performance_data_confirmed = True',
  'athlete.weight_kg = 68',
  'athlete.save(update_fields=["timezone", "performance_data_confirmed", "weight_kg"])',
  'Activity.objects.filter(athlete=athlete).delete()',
  'AthleteSetting.objects.filter(athlete=athlete).delete()',
  'now = timezone.now()',
  ...creates,
  ...extra,
 ]);
}

async function read(response: APIResponse): Promise<Read> {
 const text = await response.text();
 let body: any = null;
 if (text) {
  try { body = JSON.parse(text); } catch { body = text; }
 }
 return {status: response.status(), text, body};
}

async function send(ctx: APIRequestContext, method: 'POST' | 'PUT', pathname: string, data?: unknown): Promise<Read> {
 const session = await read(await ctx.get('/api/auth/session/'));
 expect(session.status, session.text).toBe(200);
 const headers = {Origin: baseURL, Referer: `${baseURL}/`, 'X-CSRFToken': session.body.csrf_token};
 const response = method === 'POST' ? await ctx.post(pathname, {data, headers}) : await ctx.put(pathname, {data, headers});
 return read(response);
}

async function register(name: string): Promise<Account> {
 const email = `athlete.${name}.${Date.now()}.${contexts.length}@example.com`.toLowerCase();
 const ctx = await request.newContext({baseURL});
 contexts.push(ctx);
 const created = await send(ctx, 'POST', '/api/auth/session/', {
  action: 'register', email, password: PASSWORD, name, role: 'athlete', health_consent: true, birth_year: 1990,
 });
 expect(created.status, created.text).toBe(200);
 return {ctx, email, name};
}

async function goalOf(account: Account): Promise<Read> {
 const response = await read(await account.ctx.get('/api/goal/'));
 expect(response.status, response.text).toBe(200);
 return response;
}

function plusDays(iso: string, days: number): string {
 const [year, month, day] = iso.split('-').map(Number);
 const date = new Date(Date.UTC(year, month - 1, day));
 date.setUTCDate(date.getUTCDate() + days);
 return date.toISOString().slice(0, 10);
}

async function putGoal(account: Account, fields: Record<string, unknown>): Promise<Read> {
 const current = await goalOf(account);
 return send(account.ctx, 'PUT', '/api/goal/', {
  metric: 'p300', target: 340, target_date: plusDays(current.body.today, 90), revision: null, ...fields,
 });
}

test.beforeAll(async () => {
 test.setTimeout(180_000);
 const port = await freePort();
 baseURL = `http://127.0.0.1:${port}`;
 dbFile = path.join('/tmp', `power-profile-goals-${process.pid}.sqlite3`);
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
  } catch { /* not accepting connections yet */ }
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

test('best power is the best effort for that duration in the last 90 days @smoke', async () => {
 test.setTimeout(60_000);
 const rider = await register('Ada');
 seedRides(rider.email, [
  {daysAgo: 95, watts: 500, seconds: 300},
  {daysAgo: 10, watts: 320, seconds: 300},
  {daysAgo: 5, watts: 900, seconds: 5},
 ]);
 const saved = await putGoal(rider, {metric: 'p300', target: 340});
 expect(saved.status, saved.text).toBe(200);
 expect(saved.body.goal.metric).toBe('p300');
 expect(saved.body.goal.target).toBe(340);
 expect(saved.body.current).toBe(320);
 expect(saved.body.points.some((point: {value: number | null}) => point.value === 500)).toBe(true);
});

test('best W/kg divides each ride by the weight on its date', async () => {
 test.setTimeout(60_000);
 const rider = await register('Bea');
 seedRides(rider.email, [
  {daysAgo: 120, watts: 5000, seconds: 300},
  {daysAgo: 75, watts: 350, seconds: 300},
  {daysAgo: 3, watts: 346, seconds: 300},
  {daysAgo: 2, watts: 0, seconds: 300},
  {daysAgo: 1, watts: 300, seconds: 300},
 ], [
  'AthleteSetting.objects.create(athlete=athlete, field="weight_kg", value=70, effective_at=now - timedelta(days=80))',
  'AthleteSetting.objects.create(athlete=athlete, field="weight_kg", value=68, effective_at=now - timedelta(days=15))',
 ]);
 const saved = await putGoal(rider, {metric: 'w300', target: 5.5});
 expect(saved.status, saved.text).toBe(200);
 expect(saved.body.goal.metric).toBe('w300');
 expect(saved.body.goal.target).toBe(5.5);
 expect(saved.body.current).toBe(5.09);
 expect(saved.body.points.some((point: {value: number | null}) => point.value === 5)).toBe(true);
 // A later, easier ride stays under the best, and a ride from before any weight is not divided by a later one.
 expect(saved.body.points.every((point: {value: number | null}) => point.value === null || point.value <= 5.09)).toBe(true);
});

test('best W/kg needs a confirmed weight and best watts does not', async () => {
 test.setTimeout(60_000);
 const rider = await register('Cam');
 seedRides(rider.email, [{daysAgo: 2, watts: 346, seconds: 300}]);
 shell(rider.email, [
  'athlete.performance_data_confirmed = False',
  'athlete.save(update_fields=["performance_data_confirmed"])',
 ]);
 const perKg = await putGoal(rider, {metric: 'w300', target: 5.5});
 expect(perKg.status, perKg.text).toBe(200);
 expect(perKg.body.status).toBe('too_little_data');
 expect(perKg.body.reason).toBe('unconfirmed');
 expect(perKg.body.current).toBeNull();

 const watts = await putGoal(rider, {metric: 'p300', target: 400, revision: perKg.body.goal.revision});
 expect(watts.status, watts.text).toBe(200);
 expect(watts.body.current).toBe(346);
 expect(watts.body.status).toBe('too_little_data');
 expect(watts.body.reason).toBe('few_points');
});

test('a best power goal is reached only by an effort on or before the target date', async () => {
 test.setTimeout(60_000);
 const rider = await register('Dee');
 shell(rider.email, ['athlete.timezone = "UTC"', 'athlete.save(update_fields=["timezone"])']);
 const saved = await putGoal(rider, {metric: 'p5', target: 1200});
 expect(saved.status, saved.text).toBe(200);
 shell(rider.email, [
  'from datetime import timedelta',
  'from django.utils import timezone',
  'from training.models import Activity, PerformanceGoal',
  'now = timezone.now()',
  'goal = athlete.performance_goal',
  'PerformanceGoal.objects.filter(pk=goal.pk).update(updated_at=now - timedelta(days=3), target_date=(now + timedelta(days=2)).date())',
  'Activity.objects.create(athlete=athlete, sport_type="Ride", duration_seconds=60, avg_power_source="measured", started_at=now - timedelta(days=1), best_efforts={"power": {"5": {"value": 1210}}})',
 ]);
 const reached = await goalOf(rider);
 expect(reached.body.status).toBe('reached');
 expect(reached.body.current).toBe(1210);

 shell(rider.email, [
  'from datetime import timedelta',
  'from django.utils import timezone',
  'from training.models import PerformanceGoal',
  'now = timezone.now()',
  'PerformanceGoal.objects.filter(pk=athlete.performance_goal.pk).update(updated_at=now - timedelta(days=3), target_date=(now - timedelta(days=2)).date())',
 ]);
 const missed = await goalOf(rider);
 expect(missed.body.status).toBe('missed');
 expect(missed.body.current).toBe(1210);
});

test('each power profile duration has its own target range', async () => {
 test.setTimeout(60_000);
 const rider = await register('Eli');
 const rejected = [
  ['p5', 99, 'Choose a target between 100 and 2500 W.'],
  ['p60', 1501, 'Choose a target between 50 and 1500 W.'],
  ['p1200', 801, 'Choose a target between 50 and 800 W.'],
  ['w5', 0.4, 'Choose a target between 1 and 30 W/kg.'],
  ['w60', 21, 'Choose a target between 0.5 and 20 W/kg.'],
  ['w300', 11, 'Choose a target between 0.5 and 10 W/kg.'],
 ] as const;
 for (const [metric, target, detail] of rejected) {
  const reply = await putGoal(rider, {metric, target});
  expect(reply.status, reply.text).toBe(400);
  expect(reply.body.detail).toBe(detail);
 }
 expect((await goalOf(rider)).body.goal).toBeNull();

 const unknown = await putGoal(rider, {metric: 'vo2', target: 300});
 expect(unknown.status, unknown.text).toBe(400);
 expect((await goalOf(rider)).body.goal).toBeNull();

 const saved = await putGoal(rider, {metric: 'p5', target: 1500});
 expect(saved.status, saved.text).toBe(200);
 expect(saved.body.goal).toMatchObject({metric: 'p5', target: 1500});

 let revision = saved.body.goal.revision as string;
 for (const [metric, target] of [
  ['p5', 100], ['p5', 2500], ['p60', 1500], ['p300', 50], ['p1200', 800],
  ['w5', 1], ['w60', 0.5], ['w300', 10], ['w1200', 0.5],
 ] as const) {
  const reply = await putGoal(rider, {metric, target, revision});
  expect(reply.status, reply.text).toBe(200);
  expect(reply.body.goal).toMatchObject({metric, target});
  revision = reply.body.goal.revision;
 }
});

test('a rising best power series is on track or behind by the same projection rule', async () => {
 test.setTimeout(60_000);
 const rider = await register('Fay');
 seedRides(rider.email, [
  {daysAgo: 175, watts: 180, seconds: 60},
  {daysAgo: 130, watts: 260, seconds: 60},
  {daysAgo: 90, watts: 340, seconds: 60},
  {daysAgo: 50, watts: 430, seconds: 60},
  {daysAgo: 18, watts: 510, seconds: 60},
  {daysAgo: 6, watts: 560, seconds: 60},
  {daysAgo: 1, watts: 0, seconds: 60},
  {daysAgo: 1, watts: 2400, seconds: 5},
 ]);
 const today = (await goalOf(rider)).body.today as string;
 const onTrack = await putGoal(rider, {metric: 'p60', target: 561, target_date: plusDays(today, 600)});
 expect(onTrack.status, onTrack.text).toBe(200);
 expect(onTrack.body.current, JSON.stringify(onTrack.body.points)).toBe(560);
 expect(onTrack.body.trend.points).toBeGreaterThanOrEqual(3);
 expect(onTrack.body.trend.per_month).toBeGreaterThan(0);
 expect(onTrack.body.trend.projected).toBeGreaterThanOrEqual(561);
 expect(onTrack.body.status, JSON.stringify(onTrack.body.trend)).toBe('on_track');

 const behind = await putGoal(rider, {
  metric: 'p60', target: 1500, target_date: plusDays(today, 21), revision: onTrack.body.goal.revision,
 });
 expect(behind.status, behind.text).toBe(200);
 expect(behind.body.current).toBe(560);
 expect(behind.body.trend.projected).toBeLessThan(1500);
 expect(behind.body.status, JSON.stringify(behind.body.trend)).toBe('behind');
});
