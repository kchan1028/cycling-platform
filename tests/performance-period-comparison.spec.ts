// @covers backend/training/services/performance.py
// @covers backend/training/services/training.py
// @covers backend/training/views/__init__.py
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync} from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const backendDir = path.resolve(process.cwd(), 'backend');
const PASSWORD = 'Cycle-period-9';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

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
}

function seedRides(email: string, rides: Record<string, unknown>[]) {
 const code = [
  'import json, os',
  'from django.utils.dateparse import parse_datetime',
  'from training.models import Activity, Athlete',
  'athlete = Athlete.objects.get(user__email=os.environ["SEED_EMAIL"])',
  'for fields in json.loads(os.environ["SEED_FIELDS"]):',
  '    fields["started_at"] = parse_datetime(fields["started_at"])',
  '    Activity.objects.create(athlete=athlete, **fields)',
 ].join('\n');
 const result = spawnSync(djangoPython(), ['manage.py', 'shell', '-c', code], {
  cwd: backendDir, env: {...serverEnv, SEED_EMAIL: email, SEED_FIELDS: JSON.stringify(rides)}, encoding: 'utf8',
 });
 if (result.status !== 0) throw new Error(`Could not seed rides\n${result.stdout}\n${result.stderr}`);
}

function seedDayLoads(email: string, loads: {name: string; days_ago: number; training_load: number}[]) {
 const code = [
  'import json, os',
  'from datetime import datetime, time, timedelta',
  'from django.utils import timezone',
  'from training.models import Activity, Athlete',
  'athlete = Athlete.objects.get(user__email=os.environ["SEED_EMAIL"])',
  'today = timezone.now().date()',
  'for fields in json.loads(os.environ["SEED_FIELDS"]):',
  '    day = today - timedelta(days=fields.pop("days_ago"))',
  '    fields["started_at"] = timezone.make_aware(datetime.combine(day, time(12, 0)))',
  '    Activity.objects.create(athlete=athlete, duration_seconds=3600, sport_type="Ride", **fields)',
 ].join('\n');
 const result = spawnSync(djangoPython(), ['manage.py', 'shell', '-c', code], {
  cwd: backendDir, env: {...serverEnv, SEED_EMAIL: email, SEED_FIELDS: JSON.stringify(loads)}, encoding: 'utf8',
 });
 if (result.status !== 0) throw new Error(`Could not seed day loads\n${result.stdout}\n${result.stderr}`);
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

async function performance(account: Account) {
 const response = await read(await account.ctx.get('/api/performance/'));
 expect(response.status, response.text).toBe(200);
 return response.body;
}

function ride(now: number, name: string, offsetMs: number, extra: Record<string, unknown> = {}) {
 return {name, started_at: new Date(now + offsetMs).toISOString(), duration_seconds: 3600, sport_type: 'Ride', ...extra};
}

test.beforeAll(async () => {
 test.setTimeout(180_000);
 const port = await freePort();
 baseURL = `http://127.0.0.1:${port}`;
 dbFile = path.join('/tmp', `performance-period-${process.pid}.sqlite3`);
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

test('compares the last 28 days of efficiency and cadence with the 28 before @smoke', async () => {
 test.setTimeout(120_000);
 const now = Date.now();
 const rider = await register('Ada');
 const other = await register('Bea');
 const empty = await register('Cy');
 // 660 W over 450 bpm is 1.47 from three paired rides. Cadence in the same window is
 // (90 + 88 + 80 + 92 + 70) / 5 = 84. The earlier window is 200/140 = 1.43, and
 // (84 + 60 + 50) / 3 = 64.7. The cuts sit an hour inside each boundary.
 seedRides(rider.email, [
  ride(now, 'Recent both', -3 * DAY, {normalized_power: 220, avg_hr: 140, avg_cadence: 90}),
  ride(now, 'Recent virtual', -8 * DAY, {sport_type: 'VirtualRide', normalized_power: 200, avg_hr: 160, avg_cadence: 92}),
  ride(now, 'Recent second', -10 * DAY, {normalized_power: 240, avg_hr: 150, avg_cadence: 88}),
  ride(now, 'Cadence only', -12 * DAY, {avg_cadence: 80}),
  ride(now, 'Just inside 28 days', -28 * DAY + HOUR, {avg_cadence: 70}),
  ride(now, 'Earlier both', -35 * DAY, {normalized_power: 200, avg_hr: 140, avg_cadence: 84}),
  ride(now, 'Just outside 28 days', -28 * DAY - HOUR, {avg_cadence: 60}),
  ride(now, 'Just inside 56 days', -56 * DAY + HOUR, {avg_cadence: 50}),
  ride(now, 'Older than both windows', -70 * DAY, {normalized_power: 300, avg_hr: 150, avg_cadence: 100}),
  ride(now, 'Just outside 56 days', -56 * DAY - HOUR, {normalized_power: 400, avg_hr: 100, avg_cadence: 40}),
  ride(now, 'Future clock', DAY, {normalized_power: 900, avg_hr: 100, avg_cadence: 200}),
  ride(now, 'Run', -2 * DAY, {sport_type: 'Run', normalized_power: 400, avg_hr: 100, avg_cadence: 130}),
  ride(now, 'Power without heart rate', -5 * DAY, {normalized_power: 500, avg_cadence: 0}),
  ride(now, 'Heart rate without normalized power', -6 * DAY, {avg_power: 300, avg_hr: 180}),
 ]);
 seedRides(other.email, [
  ride(now, 'Other rider', -DAY, {normalized_power: 100, avg_hr: 50, avg_cadence: 50}),
 ]);

 const body = await performance(rider);
 expect(body.period_comparison).toEqual({
  days: 28,
  efficiency: {current: {value: 1.47, rides: 3}, previous: {value: 1.43, rides: 1}},
  cadence: {current: {value: 84, rides: 5}, previous: {value: 64.7, rides: 3}},
  form: {current: 0, previous: 0},
 });
 // The lifetime tile still counts rides older than 56 days. The comparison does not.
 expect(body.hr_vs_power.rides).toBe(6);
 expect(body.hr_vs_power.efficiency_factor).not.toBe(1.47);
 expect(body.cadence.rides).toBe(10);
 expect(body.cadence.avg_rpm).not.toBe(84);

 const isolated = await performance(other);
 expect(isolated.period_comparison).toEqual({
  days: 28,
  efficiency: {current: {value: 2, rides: 1}, previous: {value: null, rides: 0}},
  cadence: {current: {value: 50, rides: 1}, previous: {value: null, rides: 0}},
  form: {current: 0, previous: 0},
 });

 const none = await performance(empty);
 expect(none.period_comparison).toEqual({
  days: 28,
  efficiency: {current: {value: null, rides: 0}, previous: {value: null, rides: 0}},
  cadence: {current: {value: null, rides: 0}, previous: {value: null, rides: 0}},
  form: {current: 0, previous: 0},
 });
});

test('form on the comparison is today against the same day 28 days ago', async () => {
 test.setTimeout(120_000);
 const now = Date.now();
 const recentOnly = await register('Dee');
 seedRides(recentOnly.email, [
  ride(now, 'This week', -2 * DAY, {training_load: 200}),
 ]);
 const recent = await performance(recentOnly);
 expect(recent.period_comparison.form.current).toBe(recent.training_load.tsb);
 expect(recent.period_comparison.form.current).not.toBe(0);
 expect(recent.period_comparison.form.previous).toBe(0);
 expect(recent.period_comparison.efficiency).toEqual({
  current: {value: null, rides: 0}, previous: {value: null, rides: 0},
 });

 const both = await register('Eve');
 seedRides(both.email, [
  ride(now, 'Six weeks ago', -40 * DAY, {training_load: 150}),
  ride(now, 'Yesterday', -2 * DAY, {training_load: 200}),
 ]);
 const compared = await performance(both);
 expect(compared.period_comparison.form.current).toBe(compared.training_load.tsb);
 expect(compared.period_comparison.form.previous).not.toBe(0);
 expect(compared.period_comparison.form.previous).not.toBe(compared.period_comparison.form.current);
});

test('form 28 days ago is that day from the same fitness pass @smoke', async () => {
 test.setTimeout(120_000);
 // 42 TSS on an untrained day is fitness 1 and fatigue 6, so form is -5.
 // Twenty-eight quiet days later that form has decayed to 0.4.
 const onTheDay = await register('Fay');
 seedDayLoads(onTheDay.email, [{name: 'Comparison day', days_ago: 28, training_load: 42}]);
 const opened = await performance(onTheDay);
 expect(opened.period_comparison.days).toBe(28);
 expect(opened.period_comparison.form.previous).toBe(-5);
 expect(opened.period_comparison.form.current).toBe(0.4);
 expect(opened.training_load.tsb).toBe(0.4);

 // 84 TSS forty days ago is form -10 that day and -0.4 after twelve quiet days.
 // 42 TSS two days ago moves today to -2.7 and leaves the earlier day alone.
 const aroundIt = await register('Gil');
 seedDayLoads(aroundIt.email, [
  {name: 'Before the window', days_ago: 40, training_load: 84},
  {name: 'After the comparison day', days_ago: 2, training_load: 42},
 ]);
 const compared = await performance(aroundIt);
 expect(compared.period_comparison.form.previous).toBe(-0.4);
 expect(compared.period_comparison.form.current).toBe(-2.7);
 expect(compared.training_load.tsb).toBe(-2.7);
 expect(compared.period_comparison.form.previous).not.toBe(compared.period_comparison.form.current);
});
