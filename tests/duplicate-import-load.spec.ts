// @covers backend/training/services/activity_load.py
// @covers backend/training/services/training.py
// @covers backend/training/services/gamification.py
// @covers backend/training/services/season_analysis.py
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync} from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const backendDir = path.resolve(process.cwd(), 'backend');
const PASSWORD = 'Cycle-dedupe-load-9';
// Two starts on the same day: 840 (not 420 or 0) plus 85 (not the later 40).
const KEPT_LOAD = 840 + 85;
// One day of that load on an otherwise empty history: chronic = load/42, acute = load/7.
const CHRONIC = 22;
const ACUTE = 132.1;
const FORM = -110.1;
const PEAK = 22;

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

// Copies share a start time. The later, smaller import must not replace the higher load.
function seedDuplicates(email: string) {
 runManage(djangoPython(), ['shell', '-c', [
  'import os',
  'from datetime import timedelta',
  'from django.contrib.auth import get_user_model',
  'from django.utils import timezone',
  'from training.models import Activity',
  'user = get_user_model().objects.get(email=os.environ["RIDER_EMAIL"])',
  'athlete = user.athlete',
  'athlete.timezone = "UTC"',
  'athlete.save(update_fields=["timezone"])',
  'now = timezone.now()',
  'same = now - timedelta(seconds=30)',
  'other = now - timedelta(seconds=15)',
  'def add(started, load, power=None):',
  '    Activity.objects.create(athlete=athlete, name="Imported ride", sport_type="Ride",',
  '        started_at=started, duration_seconds=3600, training_load=load, avg_power=power)',
  'add(same, 420)',
  'add(same, 840, 200)',
  'add(same, 0)',
  'add(other, 85, 200)',
  'add(other, 40)',
 ].join('\n')], {...serverEnv, RIDER_EMAIL: email});
}

test.beforeAll(async () => {
 test.setTimeout(180_000);
 const port = await freePort();
 baseURL = `http://127.0.0.1:${port}`;
 dbFile = path.join('/tmp', `duplicate-import-load-${process.pid}.sqlite3`);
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
const MIDNIGHT_MARGIN_MS = 45_000;

async function awayFromUtcMidnight() {
 const since = Date.now() % DAY_MS;
 const until = DAY_MS - since;
 if (since < MIDNIGHT_MARGIN_MS) await new Promise(resolve => setTimeout(resolve, MIDNIGHT_MARGIN_MS - since + 1_000));
 else if (until < MIDNIGHT_MARGIN_MS) await new Promise(resolve => setTimeout(resolve, until + 1_000));
}

test('duplicate ride imports count once, keeping the higher load @smoke', async () => {
 test.setTimeout(120_000);
 await awayFromUtcMidnight();
 const rider = await register('Ada');
 const other = await register('Bea');
 seedDuplicates(rider.email);

 const performance = await read(await rider.ctx.get('/api/performance/'));
 expect(performance.status, performance.text).toBe(200);
 expect(performance.body.training_load).toEqual({ctl: CHRONIC, atl: ACUTE, tsb: FORM});
 const peak = performance.body.progression.improvement.find((track: {id: string}) => track.id === 'peak_fitness');
 expect(peak.count).toBe(PEAK);

 const analysis = await read(await rider.ctx.get('/api/performance/analysis/'));
 expect(analysis.status, analysis.text).toBe(200);
 const today = analysis.body.load.days.find((day: {date: string}) => day.date === analysis.body.today);
 expect(today).toMatchObject({recorded: KEPT_LOAD, load: KEPT_LOAD, projected: false});
 expect(analysis.body.load.power_rides).toBe(2);
 expect(analysis.body.load.estimated_rides).toBe(0);

 const week = await read(await rider.ctx.get(`/api/training-week/?start=${analysis.body.today}`));
 expect(week.status, week.text).toBe(200);
 expect(week.body.load.done).toBe(KEPT_LOAD);

 const dashboard = await read(await rider.ctx.get('/api/dashboard/'));
 expect(dashboard.status, dashboard.text).toBe(200);
 expect(dashboard.body.state.acute_load).toBe(ACUTE);
 expect(dashboard.body.state.chronic_load).toBe(CHRONIC);
 expect(dashboard.body.state.form).toBe(FORM);

 const isolated = await read(await other.ctx.get('/api/performance/'));
 expect(isolated.status, isolated.text).toBe(200);
 expect(isolated.body.training_load).toEqual({ctl: 0, atl: 0, tsb: 0});
 const isolatedPeak = isolated.body.progression.improvement.find((track: {id: string}) => track.id === 'peak_fitness');
 expect(isolatedPeak.count).toBe(0);
});
