// @covers backend/training/services/coaching/planner.py
// @covers backend/training/services/coaching/persist.py
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync} from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const backendDir = path.resolve(process.cwd(), 'backend');
const PASSWORD = 'Cycle-beginner-wording-9';
// Monday. A seeded ride sits inside the 14 days before this week.
const WEEK = '2026-12-14';
const TOLD = 'the longest ride you said you could do now';
const HISTORY = 'your longest ride in the last 14 days';
const START = {longest_minutes: 75, rides_per_week: 2, ride_minutes: 50};

type Account = {ctx: APIRequestContext; email: string};
type Read = {status: number; text: string; body: any};
type Session = {session_type: string | null; duration_minutes: number; why: string; source: string; workout_type: string};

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
  'Activity.objects.create(athlete=user.athlete, name="Recent long ride", sport_type="Ride",',
  ' started_at=timezone.make_aware(datetime(2026, 12, 8, 9, 0)), duration_seconds=90 * 60, distance_km=40)',
 ].join('\n')], {...serverEnv, RIDER_EMAIL: email});
}

async function week(account: Account): Promise<any> {
 const response = await read(await account.ctx.get(`/api/training-week/?start=${WEEK}`));
 expect(response.status, response.text).toBe(200);
 return response.body;
}

async function generate(account: Account, startingPoint: typeof START | null) {
 const preferences: Record<string, unknown> = {
  rest_days: [], ride_days: [], strength_per_week: 0, focus: 'auto', hours: null, long_day: null,
 };
 if (startingPoint) preferences.starting_point = startingPoint;
 const response = await send(account.ctx, '/api/training-week/generate/', {start: WEEK, preferences});
 expect(response.status, response.text).toBe(200);
 return response.body.week;
}

function longCheck(week: {load_checks: {label: string; recent: string}[]}) {
 const check = week.load_checks.find(item => item.label === 'Long ride');
 expect(check, JSON.stringify(week.load_checks)).toBeTruthy();
 return check!;
}

function longWhy(week: {days: {sessions: Session[]}[]}): string {
 const rides = week.days.flatMap(day => day.sessions).filter(session =>
  session.source === 'generated' && session.workout_type !== 'Rest' && session.workout_type !== 'Strength');
 // The long ride by its role (the planner's long-ride text), not by the wording under test.
 const long = rides.find(session => /^Longest ride of the week|is capped at/.test(session.why));
 expect(long, JSON.stringify(rides.map(session => [session.duration_minutes, session.why]))).toBeTruthy();
 return long!.why;
}

test.beforeAll(async () => {
 test.setTimeout(180_000);
 const port = await freePort();
 baseURL = `http://127.0.0.1:${port}`;
 dbFile = path.join('/tmp', `beginner-wording-${process.pid}.sqlite3`);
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

test('a plan from the beginner answers calls the cap the longest ride they said they could do now @smoke', async () => {
 const rider = await register('Ada');
 const before = await week(rider);
 expect(before.needs_starting_point).toBe(true);
 expect(before.week).toBeNull();

 const refused = await send(rider.ctx, '/api/training-week/generate/', {
  start: WEEK,
  preferences: {rest_days: [], ride_days: [], strength_per_week: 0, focus: 'auto', hours: null, long_day: null},
 });
 expect(refused.status, refused.text).toBe(400);

 const planned = await generate(rider, START);
 const check = longCheck(planned);
 expect(check.recent).toBe(`${TOLD} 1 h 15 min`);
 expect(check.recent).not.toContain('you told us about');
 const why = longWhy(planned);
 expect(why).toContain(`${TOLD} (1 h 15 min)`);
 expect(why).not.toContain('you told us about');
 const rides = planned.days.flatMap((day: {sessions: Session[]}) => day.sessions).filter((session: Session) =>
  session.source === 'generated' && session.workout_type !== 'Rest' && session.workout_type !== 'Strength');
 expect(Math.max(...rides.map((session: Session) => session.duration_minutes))).toBeLessThanOrEqual(START.longest_minutes);
});

test('recent riding keeps the 14-day long-ride wording even when a starting point is sent', async () => {
 const rider = await register('Bo');
 seedRide(rider.email);
 const before = await week(rider);
 expect(before.needs_starting_point).toBe(false);

 const planned = await generate(rider, START);
 const check = longCheck(planned);
 expect(check.recent).toBe(`${HISTORY} 1 h 30 min`);
 expect(check.recent).not.toContain(TOLD);
 const why = longWhy(planned);
 expect(why).toContain(HISTORY);
 expect(why).toContain('1 h 30 min');
 expect(why).not.toContain(TOLD);
});
