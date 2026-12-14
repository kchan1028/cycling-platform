// @covers backend/training/services/season_analysis.py
// @covers backend/training/views/season_analysis.py
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync} from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const backendDir = path.resolve(process.cwd(), 'backend');
const PASSWORD = 'Cycle-season-load-9';

type Account = {ctx: APIRequestContext; email: string};
type Read = {status: number; text: string; body: any};
type RideSeed = {
 daysAgo: number;
 normalized_power?: number;
 avg_hr?: number;
 rpe?: number;
 training_load?: number;
 avg_power_source?: string;
};
type Place = 'three-days' | 'yesterday' | 'today';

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

// Season days start on 1 January, so 1–2 January cannot place three rides on
// separate days inside the year. Later dates use today, yesterday and the day before.
function placeFor(today: string): Place {
 const start = `${today.slice(0, 4)}-01-01`;
 if (shift(today, -2) >= start) return 'three-days';
 if (shift(today, -1) >= start) return 'yesterday';
 return 'today';
}

function seed(email: string, today: string, hrZones: boolean, rides: RideSeed[]) {
 runManage(djangoPython(), ['shell', '-c', [
  'import json, os',
  'from datetime import date, datetime, time, timedelta, timezone as utc',
  'from django.contrib.auth import get_user_model',
  'from django.utils import timezone',
  'from training.models import Activity',
  'spec = json.loads(os.environ["SEED"])',
  'user = get_user_model().objects.get(email=os.environ["RIDER_EMAIL"])',
  'athlete = user.athlete',
  'athlete.timezone = "UTC"',
  'if spec["hrZones"]:',
  '    athlete.training_zones = {"hr_zones": [[0, 99], [100, 119], [120, 139], [140, 159], [160, None]]}',
  'athlete.save()',
  'today = date.fromisoformat(os.environ["TODAY"])',
  'now = timezone.now()',
  'for index, ride in enumerate(spec["rides"]):',
  '    days_ago = int(ride["daysAgo"])',
  '    if days_ago == 0:',
  '        started = now - timedelta(seconds=30 + index * 10)',
  '    else:',
  '        started = datetime.combine(today - timedelta(days=days_ago), time(15, index), utc.utc)',
  '    fields = {key: ride[key] for key in ("normalized_power", "avg_hr", "rpe", "training_load", "avg_power_source") if key in ride}',
  '    Activity.objects.create(athlete=athlete, name="Ride", sport_type="Ride", source="strava", started_at=started, duration_seconds=3600, **fields)',
  'print("seeded")',
 ].join('\n')], {...serverEnv, RIDER_EMAIL: email, TODAY: today, SEED: JSON.stringify({hrZones, rides})});
}

function recordedRows(load: {days: Array<{date: string; recorded: number; load_sources: Record<string, number>}>}) {
 return load.days.map(day => [day.date, day.recorded, day.load_sources]);
}

test.beforeAll(async () => {
 test.setTimeout(180_000);
 const port = await freePort();
 baseURL = `http://127.0.0.1:${port}`;
 dbFile = path.join('/tmp', `season-load-sources-${process.pid}.sqlite3`);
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

async function avoidUtcMidnight() {
 const untilMidnight = DAY_MS - (Date.now() % DAY_MS);
 if (untilMidnight < MIDNIGHT_MARGIN_MS) await new Promise(resolve => setTimeout(resolve, untilMidnight + 5_000));
}

test('recorded load prefers measured power, then heart rate, then session RPE @smoke', async () => {
 test.setTimeout(120_000);
 await avoidUtcMidnight();
 const rider = await register('Ada');
 const opened = await read(await rider.ctx.get('/api/performance/analysis/'));
 expect(opened.status, opened.text).toBe(200);
 const today = opened.body.today as string;
 const place = placeFor(today);
 const power = {normalized_power: 225, avg_hr: 144, rpe: 7, training_load: 84, avg_power_source: 'measured'};
 const heart = {avg_hr: 144, rpe: 7, training_load: 62};
 const effort = {rpe: 7, training_load: 62};
 const rides: RideSeed[] = place === 'three-days'
  ? [{...power, daysAgo: 2}, {...heart, daysAgo: 1}, {...effort, daysAgo: 0}]
  : place === 'yesterday'
   ? [{...power, daysAgo: 1}, {...heart, daysAgo: 0}, {...effort, daysAgo: 0}]
   : [{...power, daysAgo: 0}, {...heart, daysAgo: 0}, {...effort, daysAgo: 0}];
 seed(rider.email, today, true, rides);

 const analysis = await read(await rider.ctx.get('/api/performance/analysis/'));
 expect(analysis.status, analysis.text).toBe(200);
 expect(analysis.body.today).toBe(today);
 const load = analysis.body.load;
 expect(load.power_rides).toBe(1);
 expect(load.estimated_rides).toBe(2);
 const yesterday = shift(today, -1);
 const twoAgo = shift(today, -2);
 const expected = place === 'three-days'
  ? [[twoAgo, 84, {measured_power: 84}], [yesterday, 81, {heart_rate: 81}], [today, 49, {rpe: 49}]]
  : place === 'yesterday'
   ? [[yesterday, 84, {measured_power: 84}], [today, 130, {heart_rate: 81, rpe: 49}]]
   : [[today, 214, {measured_power: 84, heart_rate: 81, rpe: 49}]];
 expect(recordedRows(load)).toEqual(expected);
});

test('a ride with no load stays out until saved load fills earlier days', async () => {
 test.setTimeout(120_000);
 await avoidUtcMidnight();
 const rider = await register('Bea');
 const opened = await read(await rider.ctx.get('/api/performance/analysis/'));
 expect(opened.status, opened.text).toBe(200);
 const today = opened.body.today as string;
 seed(rider.email, today, false, [{daysAgo: 0}]);

 const empty = await read(await rider.ctx.get('/api/performance/analysis/'));
 expect(empty.status, empty.text).toBe(200);
 expect(empty.body.load.days).toEqual([]);
 expect(empty.body.load.power_rides).toBe(0);
 expect(empty.body.load.estimated_rides).toBe(0);

 const place = placeFor(today);
 const withHeart = {avg_hr: 144, rpe: 7, training_load: 62};
 const savedOnly = {training_load: 56};
 const rides: RideSeed[] = place === 'three-days'
  ? [{...withHeart, daysAgo: 2}, {...savedOnly, daysAgo: 1}]
  : place === 'yesterday'
   ? [{...withHeart, daysAgo: 1}, {...savedOnly, daysAgo: 1}]
   : [{...withHeart, daysAgo: 0}, {...savedOnly, daysAgo: 0}];
 seed(rider.email, today, false, rides);

 const analysis = await read(await rider.ctx.get('/api/performance/analysis/'));
 expect(analysis.status, analysis.text).toBe(200);
 const load = analysis.body.load;
 expect(load.power_rides).toBe(0);
 expect(load.estimated_rides).toBe(2);
 const yesterday = shift(today, -1);
 const twoAgo = shift(today, -2);
 const expected = place === 'three-days'
  ? [[twoAgo, 62, {duration: 62}], [yesterday, 56, {duration: 56}], [today, 0, {}]]
  : place === 'yesterday'
   ? [[yesterday, 118, {duration: 118}], [today, 0, {}]]
   : [[today, 118, {duration: 118}]];
 expect(recordedRows(load)).toEqual(expected);
});
