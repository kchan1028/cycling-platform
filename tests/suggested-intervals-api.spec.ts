// @covers backend/training/services/suggested_intervals.py
// @covers backend/training/services/ride_timeline.py
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync} from 'node:fs';
import net from 'node:net';
import path from 'node:path';

// Uploads generated FIT recordings to the real timeline API and checks which
// stretches come back as suggested intervals.

const backendDir = path.resolve(process.cwd(), 'backend');
const PASSWORD = 'Cycle-intervals-9';

type Account = {ctx: APIRequestContext; email: string};
type Read = {status: number; text: string; body: any};
type Segment = [seconds: number, watts: number];
type Point = [second: number, watts: number];
type Suggestion = {start: number; end: number; kind: 'work' | 'recovery'; average_w: number};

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

async function headers(ctx: APIRequestContext) {
 const session = await read(await ctx.get('/api/auth/session/'));
 expect(session.status, session.text).toBe(200);
 return {Origin: baseURL, Referer: `${baseURL}/`, 'X-CSRFToken': session.body.csrf_token};
}

async function register(name: string): Promise<Account> {
 const email = `rider.${name}.${Date.now()}.${contexts.length}@example.com`.toLowerCase();
 const ctx = await request.newContext({baseURL});
 contexts.push(ctx);
 const created = await read(await ctx.post('/api/auth/session/', {
  headers: await headers(ctx),
  data: {action: 'register', email, password: PASSWORD, name, role: 'athlete', health_consent: true, birth_year: 1990},
 }));
 expect(created.status, created.text).toBe(200);
 return {ctx, email};
}

// One power reading per second, plus a closing sample so the last second counts.
function segmentPoints(segments: Segment[]): {points: Point[]; elapsed: number} {
 const watts = segments.flatMap(([seconds, power]) => Array<number>(seconds).fill(power));
 watts.push(watts[watts.length - 1]);
 return {points: watts.map((power, second) => [second, power]), elapsed: watts.length - 1};
}

// Seeds a ride for the rider and builds a FIT recording with the backend's own
// test encoder. Timer stops split the recording the same way a paused head unit does.
function rideWithRecording(email: string, points: Point[], elapsed: number, timerStops: number[] = [], timerStarts: number[] = []): {ride: number; fit: Buffer} {
 const stdout = runManage(djangoPython(), ['shell', '-c', [
  'import base64, json, os',
  'from django.contrib.auth import get_user_model',
  'from training.models import Activity',
  'from training.tests.test_interval_analysis import START, recording',
  'points = json.loads(os.environ["RIDE_POINTS"])',
  'stops = json.loads(os.environ["TIMER_STOPS"])',
  'starts = json.loads(os.environ["TIMER_STARTS"])',
  'elapsed = int(os.environ["RIDE_ELAPSED"])',
  'user = get_user_model().objects.get(email=os.environ["RIDER_EMAIL"])',
  'ride = Activity.objects.create(athlete=user.athlete, name="Interval ride", source="fit",',
  ' started_at=START, duration_seconds=elapsed)',
  'data = recording(*[(second, {"power": power}) for second, power in points],',
  ' timer_stops=tuple(stops), timer_starts=tuple(starts), elapsed=elapsed)',
  'print("SEEDED " + json.dumps({"ride": ride.pk, "fit": base64.b64encode(data).decode()}))',
 ].join('\n')], {
  ...serverEnv,
  RIDER_EMAIL: email,
  RIDE_POINTS: JSON.stringify(points),
  RIDE_ELAPSED: String(elapsed),
  TIMER_STOPS: JSON.stringify(timerStops),
  TIMER_STARTS: JSON.stringify(timerStarts),
 });
 const line = stdout.split('\n').find(row => row.startsWith('SEEDED '));
 if (!line) throw new Error(`seed did not report a ride\n${stdout}`);
 const seeded = JSON.parse(line.slice('SEEDED '.length));
 return {ride: seeded.ride, fit: Buffer.from(seeded.fit, 'base64')};
}

async function postedSuggestions(rider: Account, points: Point[], elapsed: number, timerStops: number[] = [], timerStarts: number[] = []): Promise<Suggestion[]> {
 const {ride, fit} = rideWithRecording(rider.email, points, elapsed, timerStops, timerStarts);
 const response = await read(await rider.ctx.post(`/api/activities/${ride}/timeline/`, {
  headers: await headers(rider.ctx),
  multipart: {file: {name: 'ride.fit', mimeType: 'application/octet-stream', buffer: fit}},
 }));
 expect(response.status, response.text).toBe(200);
 expect(Array.isArray(response.body.suggested_intervals)).toBe(true);
 return response.body.suggested_intervals;
}

async function suggestions(rider: Account, segments: Segment[]): Promise<Suggestion[]> {
 const {points, elapsed} = segmentPoints(segments);
 return postedSuggestions(rider, points, elapsed);
}

const spans = (items: Suggestion[]) => items.map(({start, end, kind}) => [start, end, kind]);

test.beforeAll(async () => {
 test.setTimeout(180_000);
 const port = await freePort();
 baseURL = `http://127.0.0.1:${port}`;
 dbFile = path.join('/tmp', `suggested-intervals-${process.pid}.sqlite3`);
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

test('a sustained effort is suggested without the warm-up or cool-down as recoveries @smoke', async () => {
 test.setTimeout(60_000);
 const rider = await register('Steady');
 const found = await suggestions(rider, [[120, 125], [240, 260], [120, 125]]);
 expect(spans(found)).toEqual([[120, 360, 'work']]);
 expect(found[0].average_w).toBe(260);
});

test('brief surges on an easy ride are not suggested as intervals @smoke', async () => {
 test.setTimeout(60_000);
 const rider = await register('Surges');
 expect(await suggestions(rider, [
  [180, 150], [45, 290], [180, 150], [30, 240], [120, 150], [25, 300], [240, 150],
 ])).toEqual([]);
});

test('three matched short repeats come back with only the recoveries between them', async () => {
 test.setTimeout(60_000);
 const rider = await register('Repeats');
 const found = await suggestions(rider, [
  [100, 125], [30, 300], [30, 125], [30, 300], [30, 125], [30, 300], [100, 125],
 ]);
 expect(spans(found)).toEqual([
  [100, 130, 'work'], [130, 160, 'recovery'], [160, 190, 'work'], [190, 220, 'recovery'], [220, 250, 'work'],
 ]);
 expect(found.filter(item => item.kind === 'work').map(item => item.average_w)).toEqual([300, 300, 300]);
});

test('two short repeats alone are not enough to suggest a set', async () => {
 test.setTimeout(60_000);
 const rider = await register('Pair');
 expect(await suggestions(rider, [[150, 125], [30, 300], [30, 125], [30, 300], [150, 125]])).toEqual([]);
});

test('a brief coast does not split a sustained effort', async () => {
 test.setTimeout(60_000);
 const rider = await register('Coast');
 const found = await suggestions(rider, [
  [120, 125], [140, 255], [10, 0], [140, 255], [60, 125], [240, 250], [120, 125],
 ]);
 expect(spans(found)).toEqual([[120, 410, 'work'], [410, 470, 'recovery'], [470, 710, 'work']]);
});

test('coasting between three matched repeats is the recovery, at zero watts', async () => {
 test.setTimeout(60_000);
 const rider = await register('CoastRepeats');
 const found = await suggestions(rider, [[30, 320], [30, 0], [30, 320], [30, 0], [30, 320]]);
 expect(spans(found)).toEqual([
  [0, 30, 'work'], [30, 60, 'recovery'], [60, 90, 'work'], [90, 120, 'recovery'], [120, 150, 'work'],
 ]);
 expect(found.filter(item => item.kind === 'recovery').map(item => item.average_w)).toEqual([0, 0]);
});

test('an easy stretch longer than five minutes is not a recovery between sustained efforts', async () => {
 test.setTimeout(60_000);
 const rider = await register('LongEasy');
 const found = await suggestions(rider, [[120, 120], [150, 280], [305, 120], [150, 280], [120, 120]]);
 expect(spans(found)).toEqual([[120, 270, 'work'], [575, 725, 'work']]);
});

test('a timer pause keeps each sustained side and leaves the stopped time out', async () => {
 test.setTimeout(60_000);
 const rider = await register('Paused');
 const points: Point[] = [];
 for (let second = 0; second <= 420; second += 1) {
  if (second >= 168 && second < 180) continue;
  points.push([second, second < 40 || second >= 315 ? 105 : 275]);
 }
 const found = await postedSuggestions(rider, points, 420, [165], [180]);
 expect(found).toEqual([
  {start: 40, end: 165, kind: 'work', average_w: 275},
  {start: 180, end: 315, kind: 'work', average_w: 275},
 ]);
});
