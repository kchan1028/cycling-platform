// @covers backend/training/services/season_analysis.py
// @covers backend/training/services/monthly_recap.py
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync} from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const backendDir = path.resolve(process.cwd(), 'backend');
const PASSWORD = 'Cycle-strength-load-9';
// An hour of strength with no power scores as time at a moderate effort (RPE 6.5).
const STRENGTH_HOUR = 0.65 ** 2 * 100;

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
 return {ctx, email};
}

function shift(day: string, days: number): string {
 const date = new Date(`${day}T00:00:00Z`);
 date.setUTCDate(date.getUTCDate() + days);
 return date.toISOString().slice(0, 10);
}

function round1(value: number): number {
 return Math.round(value * 10) / 10;
}

function decay(fitness: number, fatigue: number, load: number) {
 return [fitness + (load - fitness) / 42, fatigue + (load - fatigue) / 7];
}

// Recorded strength uses duration, not the saved training load. Planned strength
// counts even at intensity 0. Drafts, completed sessions, rests, zero-duration
// logs, yoga (recorded, but no load) and non-strength sports stay out.
function seed(email: string, today: string): string {
 const output = runManage(djangoPython(), ['shell', '-c', [
  'import os',
  'from datetime import date, datetime, time, timedelta, timezone as utc',
  'from django.contrib.auth import get_user_model',
  'from django.utils import timezone',
  'from training.models import Activity, Workout',
  'user = get_user_model().objects.get(email=os.environ["RIDER_EMAIL"])',
  'athlete = user.athlete',
  'athlete.timezone = "UTC"',
  // The API's own date, read before seeding, so the seed and the server agree on today.
  'today = date.fromisoformat(os.environ["TODAY"])',
  'athlete.a_race_date = today + timedelta(days=2)',
  'athlete.save()',
  'stamp = min(timezone.now() - timedelta(seconds=5), datetime.combine(today, time(23, 59), utc.utc))',
  'stamp = max(stamp, datetime.combine(today, time.min, utc.utc))',
  'def add(sport, seconds, **fields):',
  '    Activity.objects.create(athlete=athlete, name=sport, sport_type=sport, started_at=stamp, duration_seconds=seconds, **fields)',
  'add("Ride", 3600, avg_power=200, training_load=84)',
  'add("WeightTraining", 3600, training_load=500)',
  'add("Yoga", 1800)',
  'add("WeightTraining", 0, training_load=900)',
  'add("Run", 3600, training_load=1000)',
  'tomorrow = today + timedelta(days=1)',
  'def plan(name, workout_type, minutes, intensity, **fields):',
  '    Workout.objects.create(athlete=athlete, name=name, workout_type=workout_type, scheduled_date=tomorrow, duration_minutes=minutes, target_intensity=intensity, **fields)',
  'plan("Gym", "Strength", 60, 0)',
  'plan("Core", "strength", 45, 0.8)',
  'plan("Spin", "Threshold", 60, 0)',
  'plan("Draft gym", "Strength", 90, 1, is_draft=True)',
  'plan("Done gym", "Strength", 30, 1, status="completed")',
  'plan("Rest day", "Rest", 60, 0)',
  'print(today.isoformat())',
 ].join('\n')], {...serverEnv, RIDER_EMAIL: email, TODAY: today});
 const seeded = output.trim().split('\n').filter(Boolean).at(-1) ?? '';
 if (!/^\d{4}-\d{2}-\d{2}$/.test(seeded)) throw new Error(`Seed did not report a date\n${output}`);
 return seeded;
}

test.beforeAll(async () => {
 test.setTimeout(180_000);
 const port = await freePort();
 baseURL = `http://127.0.0.1:${port}`;
 dbFile = path.join('/tmp', `strength-load-${process.pid}.sqlite3`);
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

const DAY_MS = 86_400_000;
const MIDNIGHT_MARGIN_MS = 120_000;

test('recorded and planned strength sessions raise fitness, fatigue and the monthly recap', async () => {
 test.setTimeout(200_000);
 // The live server's clock can't be frozen, so the test never runs across UTC
 // midnight: near it, wait until just after. The whole test takes seconds.
 const untilMidnight = DAY_MS - (Date.now() % DAY_MS);
 if (untilMidnight < MIDNIGHT_MARGIN_MS) await new Promise(resolve => setTimeout(resolve, untilMidnight + 5_000));
 const rider = await register('Ada');
 const other = await register('Bea');
 const before = await read(await rider.ctx.get('/api/performance/analysis/'));
 expect(before.status, before.text).toBe(200);
 expect(before.body.load.strength_sessions).toBe(0);
 expect(before.body.load.days).toEqual([]);

 const today = seed(rider.email, before.body.today);
 const tomorrow = shift(today, 1);
 const race = shift(today, 2);
 const recorded = 84 + STRENGTH_HOUR;
 const planned = STRENGTH_HOUR + (45 / 60) * 0.8 ** 2 * 100;
 const [fitnessToday, fatigueToday] = decay(0, 0, recorded);
 const [fitnessNext, fatigueNext] = decay(fitnessToday, fatigueToday, planned);

 const analysis = await read(await rider.ctx.get('/api/performance/analysis/'));
 expect(analysis.status, analysis.text).toBe(200);
 expect(analysis.body.today).toBe(today);
 const load = analysis.body.load;
 expect(load.strength_sessions).toBe(1);
 expect(load.power_rides).toBe(1);
 expect(load.estimated_rides).toBe(0);
 expect(load.race_date).toBe(race);
 expect(load.days.map((day: {date: string}) => day.date)).toEqual([today, tomorrow, race]);
 const point = (date: string) => load.days.find((day: {date: string}) => day.date === date);
 expect(point(today)).toMatchObject({
  fitness: round1(fitnessToday), fatigue: round1(fatigueToday), form: round1(fitnessToday - fatigueToday), projected: false,
 });
 expect(point(tomorrow)).toMatchObject({
  fitness: round1(fitnessNext), fatigue: round1(fatigueNext), form: round1(fitnessNext - fatigueNext), projected: true,
 });
 expect(point(race)).toMatchObject({
  fitness: round1(fitnessNext), fatigue: round1(fatigueNext), form: round1(fitnessNext - fatigueNext), projected: true,
 });
 expect(load.projected_form).toBe(round1(fitnessNext - fatigueNext));

 const recap = await read(await rider.ctx.get(`/api/performance/monthly-recap/?month=${today.slice(0, 7)}`));
 expect(recap.status, recap.text).toBe(200);
 expect(recap.body.rides).toBe(1);
 expect(recap.body.hours).toBe(1);
 expect(recap.body.fitness).toEqual({start: 0, end: round1(fitnessToday)});

 const isolated = await read(await other.ctx.get('/api/performance/analysis/'));
 expect(isolated.status, isolated.text).toBe(200);
 expect(isolated.body.load.strength_sessions).toBe(0);
 expect(isolated.body.load.days).toEqual([]);
 const otherRecap = await read(await other.ctx.get(`/api/performance/monthly-recap/?month=${today.slice(0, 7)}`));
 expect(otherRecap.status, otherRecap.text).toBe(200);
 expect(otherRecap.body.fitness).toBeNull();
 expect(otherRecap.body.rides).toBe(0);
});
