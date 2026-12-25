// @covers backend/training/services/analysis_rules.py
// @covers backend/training/services/rpe_drift.py
// @covers backend/training/services/aerobic_progress.py
// @covers backend/training/services/repeatability.py
// @covers backend/training/views/rpe_drift.py
// @covers backend/training/views/season_analysis.py
// @covers backend/training/views/repeatability.py
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync} from 'node:fs';
import net from 'node:net';
import path from 'node:path';

// Rides sit on the new cut-offs: 3 rated rides in each RPE window, a 3% Efficiency
// Factor change, and 10 seconds at 150% of critical power.

const backendDir = path.resolve(process.cwd(), 'backend');
const PASSWORD = 'Cycle-rule-thresholds-9';

type Account = {ctx: APIRequestContext; email: string};
type Read = {status: number; text: string; body: any};
type Block = [seconds: number, watts: number];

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
 const result = spawnSync(python, ['manage.py', ...args], {cwd: backendDir, env, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024});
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

function seed(email: string, today: string, spec: unknown) {
 runManage(djangoPython(), ['shell', '-c', [
  'import json, os',
  'from datetime import date, datetime, time, timedelta, timezone as utc',
  'from django.contrib.auth import get_user_model',
  'from training.models import Activity',
  'spec = json.loads(os.environ["SEED"])',
  'user = get_user_model().objects.get(email=os.environ["RIDER_EMAIL"])',
  'athlete = user.athlete',
  'athlete.timezone = "UTC"',
  'athlete.ftp = 250',
  'athlete.performance_data_confirmed = True',
  'athlete.save()',
  'Activity.objects.filter(athlete=athlete).delete()',
  'today = date.fromisoformat(os.environ["TODAY"])',
  'def started(days_ago):',
  '    return datetime.combine(today - timedelta(days=int(days_ago)), time(15, 0), utc.utc)',
  'kind = spec["kind"]',
  'if kind == "rpe":',
  '    for ride in spec["rides"]:',
  '        Activity.objects.create(athlete=athlete, name="Rated", sport_type="Ride", source="fit",',
  '            started_at=started(ride["daysAgo"]), duration_seconds=3600, rpe=int(ride["rpe"]),',
  '            normalized_power=175, avg_power_source="measured")',
  'elif kind == "aerobic":',
  '    zones = {"power": {"5": {"value": 400}}, "power_zones": {"ftp": 250, "seconds": [600, 2400, 600, 0, 0, 0]}}',
  '    for ride in spec["rides"]:',
  '        normalized = float(ride["normalized"])',
  '        Activity.objects.create(athlete=athlete, name="Steady", sport_type="Ride", source="fit",',
  '            started_at=started(ride["daysAgo"]), duration_seconds=4200, avg_power=normalized - 5,',
  '            normalized_power=normalized, avg_hr=140, avg_power_source="measured", best_efforts=zones)',
  'elif kind == "repeatability":',
  '    from training.services.repeatability import repeatability_record',
  '    model = {"status": "tested", "cp_watts": 250, "w_prime_joules": 20000}',
  '    def spans(blocks):',
  '        result, second = [], 0',
  '        for seconds, watts in blocks:',
  '            for _ in range(int(seconds)):',
  '                result.append((second, second + 1, watts))',
  '                second += 1',
  '        return result',
  '    for index, ride in enumerate(spec["rides"]):',
  '        record = repeatability_record(spans(ride["blocks"]), ftp=None, model=model)',
  '        Activity.objects.create(athlete=athlete, name=ride["name"], sport_type="Ride", source="fit",',
  '            started_at=started(40 - index), duration_seconds=600, avg_power=200, normalized_power=220,',
  '            avg_power_source="measured",',
  '            best_efforts={"power": {"5": {"value": 400}}, "repeatability": record})',
  'else:',
  '    raise SystemExit("unknown seed")',
  'print("seeded")',
 ].join('\n')], {...serverEnv, RIDER_EMAIL: email, TODAY: today, SEED: JSON.stringify(spec)});
}

function steady(body: {comparisons: Array<{band: string}>}) {
 const band = body.comparisons.find(item => item.band === 'steady');
 expect(band, JSON.stringify(body.comparisons)).toBeTruthy();
 return band!;
}

test.beforeAll(async () => {
 test.setTimeout(180_000);
 const port = await freePort();
 baseURL = `http://127.0.0.1:${port}`;
 dbFile = path.join('/tmp', `analysis-rule-thresholds-${process.pid}.sqlite3`);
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

test('two rides in a window are not enough to call the same intensity harder @smoke', async () => {
 test.setTimeout(60_000);
 const rider = await register('Rpe');
 const opened = await read(await rider.ctx.get('/api/performance/rpe-drift/'));
 expect(opened.status, opened.text).toBe(200);
 const today = opened.body.today as string;
 expect(opened.body.min_rides).toBe(3);
 expect(opened.body.how).toContain('at least 3 rated rides');

 const baseline = [30, 40, 50].map(daysAgo => ({daysAgo, rpe: 4}));
 seed(rider.email, today, {kind: 'rpe', rides: [...baseline, {daysAgo: 2, rpe: 6}, {daysAgo: 9, rpe: 6}]});
 const short = await read(await rider.ctx.get('/api/performance/rpe-drift/'));
 expect(short.status, short.text).toBe(200);
 expect(steady(short.body)).toMatchObject({status: 'too_few', recent_rides: 2, baseline_rides: 3});

 seed(rider.email, today, {kind: 'rpe', rides: [...baseline, {daysAgo: 2, rpe: 6}, {daysAgo: 9, rpe: 6}, {daysAgo: 16, rpe: 6}]});
 const enough = await read(await rider.ctx.get('/api/performance/rpe-drift/'));
 expect(enough.status, enough.text).toBe(200);
 expect(steady(enough.body)).toMatchObject({
  status: 'harder', change: 2, recent_rides: 3, baseline_rides: 3, recent_rpe: 6, baseline_rpe: 4,
 });
 expect(enough.body.min_rides).toBe(3);
});

test('a 2.6% efficiency change stays flat and exactly 3% is a rise or a fall', async () => {
 test.setTimeout(60_000);
 const rider = await register('Aerobic');
 const opened = await read(await rider.ctx.get('/api/performance/analysis/'));
 expect(opened.status, opened.text).toBe(200);
 const today = opened.body.today as string;

 // 170 W to 174.5 W at 140 bpm is 2.6%. Rounding each Efficiency Factor first would read it as 3.3%.
 const days = [90, 85, 60, 40, 20, 5];
 seed(rider.email, today, {kind: 'aerobic', rides: days.map((daysAgo, index) => (
  {daysAgo, normalized: index < 4 ? [170, 170, 171, 172][index] : 174.5}))});
 const flat = await read(await rider.ctx.get('/api/performance/analysis/'));
 expect(flat.status, flat.text).toBe(200);
 expect(flat.body.aerobic_progress.trends.outdoor).toMatchObject({status: 'flat', change_pct: 2.6});
 expect(flat.body.aerobic_progress.how).toContain('a change of 3% or more');

 const exact = async (later: number) => {
  seed(rider.email, today, {kind: 'aerobic', rides: [
   {daysAgo: 90, normalized: 150}, {daysAgo: 85, normalized: 150}, {daysAgo: 80, normalized: 150},
   {daysAgo: 20, normalized: later}, {daysAgo: 10, normalized: later}, {daysAgo: 5, normalized: later},
  ]});
  const reply = await read(await rider.ctx.get('/api/performance/analysis/'));
  expect(reply.status, reply.text).toBe(200);
  return reply.body.aerobic_progress.trends.outdoor;
 };
 // 154.5 W and 145.5 W at 140 bpm are exactly +3% and -3% from 150 W.
 expect(await exact(154.5)).toMatchObject({status: 'up', change_pct: 3});
 expect(await exact(145.5)).toMatchObject({status: 'down', change_pct: -3});
});

test('a surge shorter than 10 seconds is not a hard effort @smoke', async () => {
 test.setTimeout(60_000);
 const rider = await register('Matches');
 const opened = await read(await rider.ctx.get('/api/performance/repeatability/'));
 expect(opened.status, opened.text).toBe(200);
 const today = opened.body.today as string;
 expect(opened.body.rules.min_seconds).toBe(10);

 // 20 s at 300 W drains 5% of W′ and stays under 150% of CP. 9 s at 600 W is above that
 // share but shorter than 10 s. 10 s at 400 W (1.6 × CP) counts.
 const easy = (seconds: number, watts: number): Block[] => [[60, 150], [seconds, watts], [60, 150]];
 seed(rider.email, today, {kind: 'repeatability', rides: [
  {name: 'Weak surge', blocks: easy(20, 300)},
  {name: 'Nine second spike', blocks: easy(9, 600)},
  {name: 'Ten second surge', blocks: easy(10, 400)},
 ]});
 const season = await read(await rider.ctx.get('/api/performance/repeatability/'));
 expect(season.status, season.text).toBe(200);
 expect(season.body.rules.min_seconds).toBe(10);
 const efforts = Object.fromEntries(season.body.rides.map((ride: {name: string; hard_efforts: number}) => [ride.name, ride.hard_efforts]));
 expect(efforts).toEqual({'Weak surge': 0, 'Nine second spike': 0, 'Ten second surge': 1});
});
