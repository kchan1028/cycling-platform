// @covers backend/training/services/trends.py
// @covers backend/training/services/ride_comparison.py
// @covers backend/training/views/trends.py
// @covers backend/training/views/__init__.py
// @covers backend/training/models/__init__.py
// @covers backend/training/migrations/0054_activity_avg_power_source.py
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync} from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const backendDir = path.resolve(process.cwd(), 'backend');
const PASSWORD = 'Cycle-coverage-9';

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

function seedRides(account: Account, rides: Record<string, unknown>[]): Record<string, number> {
 const code = 'import json, os\nfrom training.models import Activity, Athlete\n'
  + 'athlete = Athlete.objects.get(user__email=os.environ["SEED_EMAIL"])\n'
  + 'ids = {}\n'
  + 'for fields in json.loads(os.environ["SEED_FIELDS"]):\n'
  + '    ids[fields["name"]] = Activity.objects.create(athlete=athlete, **fields).pk\n'
  + 'print("SEEDED", json.dumps(ids))';
 const result = spawnSync(djangoPython(), ['manage.py', 'shell', '-c', code], {
  cwd: backendDir, env: {...serverEnv, SEED_EMAIL: account.email, SEED_FIELDS: JSON.stringify(rides)}, encoding: 'utf8',
 });
 const line = result.stdout.split('\n').find(row => row.startsWith('SEEDED '));
 if (result.status !== 0 || !line) throw new Error(`Could not seed rides\n${result.stdout}\n${result.stderr}`);
 return JSON.parse(line.slice('SEEDED '.length));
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

function ride(name: string, startedAt: string, extra: Record<string, unknown> = {}) {
 return {
  name, started_at: startedAt, duration_seconds: 3600, distance_km: 20, training_load: 40,
  sport_type: 'Ride', source: 'fit', ...extra,
 };
}

async function compare(account: Account, rideType: string, first: string, second: string) {
 const query = new URLSearchParams({
  first_start: first, first_end: first, second_start: second, second_end: second,
  timezone: 'America/Los_Angeles', ride_type: rideType,
 });
 const response = await read(await account.ctx.get(`/api/performance/trends/compare/?${query}`));
 expect(response.status, response.text).toBe(200);
 return response.body;
}

function metric(comparison: {metrics: {metric: string}[]}, name: string) {
 return comparison.metrics.find(item => item.metric === name);
}

test.beforeAll(async () => {
 test.setTimeout(180_000);
 const port = await freePort();
 baseURL = `http://127.0.0.1:${port}`;
 dbFile = path.join('/tmp', `cycling-coverage-${process.pid}.sqlite3`);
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

test('counts rides that support a comparison and ranks indoor rides together', async () => {
 const rider = await register('Coverage');
 const other = await register('Other');
 const paired = {
  avg_hr: 145, normalized_power: 210, avg_power: 190,
  power_bests: {'5min': 210, '20min': 180},
  best_efforts: {power: {'300': {value: 220, offset_seconds: 0}}},
 };
 const ids = seedRides(rider, [
  ride('Paired', '2023-04-01T03:00:00Z', paired),
  ride('Legacy only', '2023-04-01T04:00:00Z', {avg_hr: 0, normalized_power: 190, power_bests: {'5min': 200}}),
  ride('Unreadable effort', '2023-04-01T05:00:00Z', {
   avg_hr: 145, normalized_power: 0, best_efforts: {power: {'300': {value: '300'}}},
  }),
  ride('Power and heart rate', '2023-04-01T06:00:00Z', {avg_power: 180, avg_hr: 140}),
  ride('Next day power', '2023-04-01T08:00:00Z', {avg_power: 145}),
  ride('Trainer', '2024-04-01T15:00:00Z', {is_indoor: true, avg_power: 100}),
  ride('Virtual', '2024-04-01T16:00:00Z', {sport_type: 'VirtualRide', is_indoor: null, avg_power: 0}),
  ride('Road marked outdoor', '2024-04-01T17:00:00Z', {is_indoor: false}),
  ride('Road unset', '2024-04-01T18:00:00Z', {
   is_indoor: null, avg_hr: 120, normalized_power: 180, avg_cadence: 0, power_bests: {'5min': 250},
   best_efforts: {power: {'300': {value: '300'}}},
  }),
  ride('Indoor target', '2026-06-15T17:00:00Z', {
   is_indoor: true, relative_effort: 80, duration_seconds: 2700, elevation_m: 400,
  }),
  ...[10, 11, 12, 13, 14].map(day => ride(`Virtual peer ${day}`, `2026-06-${day}T17:00:00Z`, {
   sport_type: 'VirtualRide', is_indoor: null, relative_effort: 40, duration_seconds: 1800, elevation_m: 10,
  })),
  ride('Indoor peer', '2026-06-09T17:00:00Z', {
   is_indoor: true, relative_effort: 50, duration_seconds: 1800, elevation_m: 20,
  }),
  ...[1, 2, 3, 4, 5, 6].map(day => ride(`Outdoor peer ${day}`, `2026-05-0${day}T17:00:00Z`, {
   is_indoor: false, relative_effort: 200, duration_seconds: 18000, elevation_m: 900,
  })),
  ride('Outdoor target', '2026-06-16T17:00:00Z', {
   is_indoor: false, relative_effort: 210, duration_seconds: 3600, elevation_m: 100,
  }),
 ]);
 seedRides(other, [
  ride('Someone else', '2023-04-01T03:00:00Z', paired),
  ride('Someone else indoor', '2024-04-01T15:00:00Z', {is_indoor: true, sport_type: 'VirtualRide'}),
  ride('Someone else peer', '2026-06-12T17:00:00Z', {is_indoor: true, relative_effort: 999, duration_seconds: 1800}),
 ]);

 const counted = await compare(rider, 'all', '2023-03-31', '2023-04-01');
 expect(counted.first.ride_count).toBe(4);
 expect(counted.first.efforts.power_rides).toBe(2);
 expect(counted.first.rides_with_paired_power_hr).toBe(1);
 expect(counted.first.sensors.power.rides).toBe(2);
 expect(counted.first.sensors.heart_rate.rides).toBe(3);
 expect(counted.second.efforts.power_rides).toBe(0);
 expect(counted.second.rides_with_paired_power_hr).toBe(0);
 expect(counted.second.sensors.power.rides).toBe(1);

 const indoor = await compare(rider, 'indoor', '2024-04-01', '2024-04-02');
 const outdoor = await compare(rider, 'outdoor', '2024-04-01', '2024-04-02');
 expect(indoor.first.ride_count).toBe(2);
 expect(indoor.second.ride_count).toBe(0);
 expect(indoor.first.sensors.power.rides).toBe(2);
 expect(outdoor.first.ride_count).toBe(2);
 expect(outdoor.first.sensors.power.rides).toBe(0);
 expect(outdoor.first.sensors.heart_rate.rides).toBe(1);
 expect(outdoor.first.sensors.cadence.rides).toBe(0);
 expect(outdoor.first.rides_with_paired_power_hr).toBe(1);
 expect(outdoor.first.efforts.power_rides).toBe(1);

 const indoorPage = await read(await rider.ctx.get(`/api/activities/${ids['Indoor target']}/`));
 expect(indoorPage.status, indoorPage.text).toBe(200);
 expect(indoorPage.body.comparison.kind).toBe('indoor');
 expect(indoorPage.body.comparison.window_days).toBe(365);
 expect(metric(indoorPage.body.comparison, 'effort')).toMatchObject({value: 80, usual: 40, rides: 6, rides_below: 6, rides_above: 0});
 expect(metric(indoorPage.body.comparison, 'duration')).toMatchObject({value: 2700, usual: 1800, rides: 6, rides_below: 6, rides_above: 0});
 expect(metric(indoorPage.body.comparison, 'climbing')).toMatchObject({value: 400, usual: 10, rides: 6, rides_below: 6, rides_above: 0});

 const outdoorPage = await read(await rider.ctx.get(`/api/activities/${ids['Outdoor target']}/`));
 expect(outdoorPage.status, outdoorPage.text).toBe(200);
 expect(outdoorPage.body.comparison.kind).toBe('outdoor');
 expect(metric(outdoorPage.body.comparison, 'effort')).toMatchObject({value: 210, usual: 200, rides: 6, rides_below: 6, rides_above: 0});
});

test('keeps measured, estimated and unknown power averages separate, including a valid zero', async () => {
 const rider = await register('Sources');
 const other = await register('OtherSource');
 seedRides(rider, [
  ride('Measured', '2023-04-01T02:00:00Z', {avg_power: 240, avg_power_source: 'measured'}),
  ride('Estimated', '2023-04-01T03:00:00Z', {avg_power: 120, avg_power_source: 'estimated'}),
  ride('Estimated zero', '2023-04-01T04:00:00Z', {avg_power: 0, avg_power_source: 'estimated'}),
  ride('Default unknown', '2023-04-01T05:00:00Z', {avg_power: 200}),
  ride('No average', '2023-04-01T05:30:00Z', {normalized_power: 210}),
  ride('Negative', '2023-04-01T05:45:00Z', {avg_power: -5, avg_power_source: 'measured'}),
  ride('Unrecognized', '2023-04-01T06:00:00Z', {avg_power: 50, avg_power_source: 'meter'}),
  ride('Next day', '2023-04-01T07:00:00Z', {avg_power: 175, avg_power_source: 'measured'}),
 ]);
 seedRides(other, [
  ride('Someone else', '2023-04-01T02:00:00Z', {avg_power: 999, avg_power_source: 'measured'}),
 ]);

 const compared = await compare(rider, 'all', '2023-03-31', '2023-04-01');
 expect(compared.first.power_by_source).toEqual({
  measured: {average: 240, rides: 1},
  estimated: {average: 60, rides: 2},
  unknown: {average: 125, rides: 2},
 });
 expect(compared.first.sensors.power.rides).toBe(5);
 expect(compared.second.power_by_source).toEqual({
  measured: {average: 175, rides: 1},
  estimated: {average: null, rides: 0},
  unknown: {average: null, rides: 0},
 });
 expect(compared.second.sensors.power.rides).toBe(1);
});

test('rounds each source to one decimal and keeps the indoor and outdoor split', async () => {
 const rider = await register('Rounded');
 seedRides(rider, [
  ride('Measured early', '2023-04-01T15:00:00Z', {avg_power: 100, avg_power_source: 'measured', is_indoor: true}),
  ride('Measured middle', '2023-04-01T16:00:00Z', {avg_power: 100, avg_power_source: 'measured', is_indoor: true}),
  ride('Measured late', '2023-04-01T17:00:00Z', {avg_power: 101, avg_power_source: 'measured', is_indoor: true}),
  ride('Outdoor estimate', '2023-04-01T18:00:00Z', {avg_power: 180, avg_power_source: 'estimated', is_indoor: false}),
  ride('Virtual estimate', '2023-04-01T19:00:00Z', {avg_power: 90, avg_power_source: 'estimated', sport_type: 'VirtualRide', is_indoor: null}),
  ride('Outdoor unlabeled', '2023-04-01T20:00:00Z', {avg_power: 50, is_indoor: false}),
  ride('Run', '2023-04-01T21:00:00Z', {avg_power: 999, avg_power_source: 'measured', sport_type: 'Run'}),
 ]);

 const empty = {average: null, rides: 0};
 const compared = await compare(rider, 'all', '2023-04-01', '2023-04-03');
 expect(compared.first.ride_count).toBe(6);
 expect(compared.first.power_by_source).toEqual({
  measured: {average: 100.3, rides: 3},
  estimated: {average: 135, rides: 2},
  unknown: {average: 50, rides: 1},
 });
 expect(compared.first.sensors.power.rides).toBe(6);
 expect(compared.second.ride_count).toBe(0);
 expect(compared.second.power_by_source).toEqual({measured: empty, estimated: empty, unknown: empty});

 const indoor = await compare(rider, 'indoor', '2023-04-01', '2023-04-03');
 expect(indoor.first.ride_count).toBe(4);
 expect(indoor.first.power_by_source).toEqual({
  measured: {average: 100.3, rides: 3},
  estimated: {average: 90, rides: 1},
  unknown: empty,
 });

 const outdoor = await compare(rider, 'outdoor', '2023-04-01', '2023-04-03');
 expect(outdoor.first.ride_count).toBe(2);
 expect(outdoor.first.power_by_source).toEqual({
  measured: empty,
  estimated: {average: 180, rides: 1},
  unknown: {average: 50, rides: 1},
 });
});
