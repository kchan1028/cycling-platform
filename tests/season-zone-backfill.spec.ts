// @covers backend/training/management/commands/backfill_best_efforts.py
// @covers backend/training/services/aerobic_progress.py
// @covers backend/training/services/effort_backfill.py
// @covers backend/training/services/power_at_heart_rate.py
// @covers backend/training/services/season_comparison.py
// @covers backend/training/views/season_analysis.py
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync} from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const backendDir = path.resolve(process.cwd(), 'backend');
const stubDir = path.resolve(process.cwd(), 'tests/support/season-zone-backfill');
const PASSWORD = 'Cycle-season-zones-9';
// A season is a calendar year. Rides sit in last season's spring: always older than the 24 weeks another stage covers.
const LAST_SEASON = new Date().getUTCFullYear() - 1;
const lastSeason = (monthAndDay: string) => `${LAST_SEASON}-${monthAndDay}`;
// Monday of the week with the later steady ride (17 March); the earlier one is a week before it.
const PAIRED_WEEK = mondayOf(lastSeason('03-17'));

type Account = {ctx: APIRequestContext; email: string};
type Read = {status: number; text: string; body: any};

let server: ChildProcess | undefined;
let baseURL = '';
let dbFile = '';
let streamLog = '';
let serverEnv: NodeJS.ProcessEnv = {};
const contexts: APIRequestContext[] = [];

// Decoupling, repeatability, watts at each heart rate and conditions are already saved, so only missing zones can get a ride fetched.
const analysed = {power: {'5': {value: 200, offset_seconds: 0}}, repeatability: {}, aerobic_decoupling: null, power_at_heart_rate: {},
 ride_conditions: {}};

function mondayOf(day: string): string {
 const date = new Date(`${day}T00:00:00Z`);
 date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
 return date.toISOString().slice(0, 10);
}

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

function shell(email: string, code: string, extra: NodeJS.ProcessEnv = {}) {
 const result = spawnSync(djangoPython(), ['manage.py', 'shell', '-c', code], {
  cwd: backendDir, env: {...serverEnv, SEED_EMAIL: email, ...extra}, encoding: 'utf8',
 });
 if (result.status !== 0) throw new Error(`Could not prepare the rider\n${result.stdout}\n${result.stderr}`);
}

function connectStrava(email: string) {
 shell(email, [
  'import os',
  'from datetime import timedelta',
  'from django.utils import timezone',
  'from training.models import Athlete',
  'athlete = Athlete.objects.get(user__email=os.environ["SEED_EMAIL"])',
  'athlete.ftp = 200',
  'athlete.performance_data_confirmed = True',
  'athlete.timezone = "UTC"',
  'athlete.strava_refresh_token = "e2e-refresh"',
  'athlete.strava_access_token = "e2e-access"',
  'athlete.strava_token_expires_at = timezone.now() + timedelta(days=30)',
  'athlete.save()',
 ].join('\n'));
}

function withholdFtp(email: string) {
 shell(email, [
  'import os',
  'from training.models import Athlete',
  'Athlete.objects.filter(user__email=os.environ["SEED_EMAIL"]).update(performance_data_confirmed=False)',
 ].join('\n'));
}

function seedRides(email: string, rides: Record<string, unknown>[]) {
 shell(email, [
  'import json, os',
  'from django.utils.dateparse import parse_datetime',
  'from training.models import Activity, Athlete',
  'athlete = Athlete.objects.get(user__email=os.environ["SEED_EMAIL"])',
  'for fields in json.loads(os.environ["SEED_FIELDS"]):',
  '    fields["started_at"] = parse_datetime(fields["started_at"])',
  '    Activity.objects.create(athlete=athlete, **fields)',
 ].join('\n'), {SEED_FIELDS: JSON.stringify(rides)});
}

function ride(day: string, stravaId: number, extra: Record<string, unknown> = {}) {
 const {best_efforts: more, ...fields} = extra;
 return {
  name: `Ride ${stravaId}`,
  started_at: `${day}T12:00:00+00:00`,
  duration_seconds: 3600,
  avg_power: 130,
  normalized_power: 135,
  avg_hr: 135,
  avg_power_source: 'measured',
  source: 'strava',
  strava_id: stravaId,
  climbs_checked: true,
  sport_type: 'Ride',
  best_efforts: {...analysed, ...(more as object || {})},
  ...fields,
 };
}

function utcDay(daysAgo: number): string {
 const date = new Date();
 date.setUTCHours(12, 0, 0, 0);
 date.setUTCDate(date.getUTCDate() - daysAgo);
 return date.toISOString().slice(0, 10);
}

// Zones, decoupling and repeatability are already saved. Dropping the heart-rate watts leaves only that reason to fetch.
function withoutHeartRateWatts(day: string, stravaId: number, extra: Record<string, unknown> = {}) {
 const {best_efforts: more, ...fields} = extra;
 return ride(day, stravaId, {
  ...fields,
  best_efforts: {
   power_zones: {ftp: 200, seconds: [0, 9, 0, 0, 0, 0]},
   repeatability: {cp_watts: 250},
   ...(more as object || {}),
   power_at_heart_rate: undefined,
  },
 });
}

function backfill(email: string, args: string[] = []) {
 rmSync(streamLog, {force: true});
 const result = spawnSync(djangoPython(), [
  'manage.py', 'backfill_best_efforts', '--email', email, '--limit', '10', '--interval', '9', ...args,
 ], {
  cwd: backendDir,
  env: {...serverEnv, PYTHONPATH: stubDir, STRAVA_STREAM_LOG: streamLog},
  encoding: 'utf8',
  timeout: 60_000,
 });
 if (result.status !== 0) {
  throw new Error(`backfill failed\n${result.stdout}\n${result.stderr}`);
 }
 const ids = existsSync(streamLog)
  ? readFileSync(streamLog, 'utf8').trim().split('\n').filter(Boolean)
  : [];
 return {stdout: result.stdout, ids};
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

async function comparison(account: Account) {
 const response = await read(await account.ctx.get('/api/performance/season-comparison/'));
 expect(response.status, response.text).toBe(200);
 return response.body;
}

function pairedEfficiency(body: {weeks: {last_start: string; last: {ef: number | null} | null}[]}) {
 const week = body.weeks.find(item => item.last_start === PAIRED_WEEK);
 expect(week, `week paired with ${PAIRED_WEEK}`).toBeTruthy();
 return week!.last?.ef ?? null;
}

function efficiencyValues(body: {weeks: {last: {ef: number | null} | null}[]}) {
 return body.weeks.map(week => week.last?.ef ?? null);
}

test.beforeAll(async () => {
 test.setTimeout(180_000);
 const port = await freePort();
 baseURL = `http://127.0.0.1:${port}`;
 dbFile = path.join('/tmp', `season-zones-${process.pid}.sqlite3`);
 streamLog = path.join('/tmp', `season-zones-streams-${process.pid}.log`);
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
 rmSync(streamLog, {force: true});
 if (dbFile) {
  for (const suffix of ['', '-journal', '-wal', '-shm']) rmSync(dbFile + suffix, {force: true});
 }
});

test.afterEach(async () => {
 await Promise.all(contexts.splice(0).map(ctx => ctx.dispose()));
});

test('older steady rides gain zone time once and then count towards Efficiency Factor @smoke', async () => {
 test.setTimeout(120_000);
 const rider = await register('Ada');
 connectStrava(rider.email);
 seedRides(rider.email, [
  ride(lastSeason('03-10'), 88001),
  ride(lastSeason('03-17'), 88002),
  ride(lastSeason('03-12'), 88003, {normalized_power: 160}),
  ride(lastSeason('03-13'), 88004, {best_efforts: {power_zones: {ftp: 200, seconds: [0, 9, 0, 0, 0, 0]}}}),
  ride(`${LAST_SEASON - 1}-11-20`, 88005),
 ]);

 const before = await comparison(rider);
 expect(pairedEfficiency(before)).toBeNull();

 const ran = backfill(rider.email);
 expect(ran.ids).toEqual(['88002', '88001']);
 expect(ran.stdout).toContain('2 refreshed');

 const after = await comparison(rider);
 expect(pairedEfficiency(after)).toBe(1);

 const again = backfill(rider.email);
 expect(again.ids).toEqual([]);
 expect(again.stdout).toContain('nothing to analyse');
 expect(pairedEfficiency(await comparison(rider))).toBe(1);
});

test('a cutoff leaves later rides that still need zones unfetched', async () => {
 test.setTimeout(120_000);
 const rider = await register('Bea');
 connectStrava(rider.email);
 seedRides(rider.email, [
  ride(lastSeason('02-01'), 88011),
  ride(lastSeason('03-10'), 88012),
  ride(lastSeason('03-17'), 88013),
 ]);

 const ran = backfill(rider.email, ['--before', lastSeason('03-01')]);
 expect(ran.ids).toEqual(['88011']);
 expect(ran.stdout).toContain('1 refreshed');
 expect(pairedEfficiency(await comparison(rider))).toBeNull();
});

test('rides that cannot count, and rides read from a corrected file, are not fetched from Strava @smoke', async () => {
 test.setTimeout(120_000);
 const rider = await register('Cara');
 connectStrava(rider.email);
 const yearBefore = LAST_SEASON - 1;
 seedRides(rider.email, [
  ride(lastSeason('03-02'), 88202, {avg_power: 180, normalized_power: 185}),
  ride(lastSeason('03-03'), 88203, {avg_power: 90, normalized_power: 95}),
  ride(lastSeason('03-04'), 88204, {duration_seconds: 1800}),
  ride(lastSeason('03-05'), 88205, {avg_hr: null}),
  ride(lastSeason('03-06'), 88206, {avg_power_source: 'estimated'}),
  ride(lastSeason('03-07'), 88207, {best_efforts: {zones_refreshed: true}}),
  ride(lastSeason('03-08'), 88208, {best_efforts: {zones_refresh_denied: true}}),
  ride(lastSeason('03-09'), 88209, {best_efforts: {corrected_sensors: ['power']}}),
  ride(lastSeason('03-11'), 88211, {source: 'fit'}),
  {...ride(`${yearBefore}-12-20`, 88212), best_efforts: {repeatability: {}}},
 ]);

 const ran = backfill(rider.email);
 expect(ran.ids).toEqual([]);
 expect(ran.stdout).toContain('nothing to analyse');
 expect(efficiencyValues(await comparison(rider)).every(value => value === null)).toBe(true);
});

test('steady rides in the month before last season are fetched and then count towards Efficiency Factor', async () => {
 test.setTimeout(120_000);
 const rider = await register('Dina');
 connectStrava(rider.email);
 const yearBefore = `${LAST_SEASON - 1}`;
 seedRides(rider.email, [
  ride(`${yearBefore}-10-01`, 88301),
  ride(`${yearBefore}-12-15`, 88302),
  ride(`${yearBefore}-12-22`, 88303),
 ]);

 expect(efficiencyValues(await comparison(rider)).every(value => value === null)).toBe(true);

 const ran = backfill(rider.email);
 expect(ran.ids).toEqual(['88303', '88302']);
 expect(ran.stdout).toContain('2 refreshed');

 const counted = efficiencyValues(await comparison(rider)).filter(value => value !== null);
 expect(counted.length).toBeGreaterThan(0);
 expect(counted.every(value => value === 1)).toBe(true);

 const again = backfill(rider.email);
 expect(again.ids).toEqual([]);
 expect(again.stdout).toContain('nothing to analyse');
});

test('a steady ride is left unfetched when the rider has not confirmed an FTP @smoke', async () => {
 test.setTimeout(120_000);
 const rider = await register('Eve');
 connectStrava(rider.email);
 withholdFtp(rider.email);
 seedRides(rider.email, [ride(lastSeason('03-17'), 88401), ride(lastSeason('03-10'), 88402)]);

 const ran = backfill(rider.email);
 expect(ran.ids).toEqual([]);
 expect(ran.stdout).toContain('nothing to analyse');
 expect(pairedEfficiency(await comparison(rider))).toBeNull();
});

test('recent rides missing watts at each heart rate are fetched once, and the chart says why the rest are out', async () => {
 test.setTimeout(120_000);
 const rider = await register('Fay');
 connectStrava(rider.email);
 seedRides(rider.email, [
  withoutHeartRateWatts(utcDay(30), 89101),
  withoutHeartRateWatts(utcDay(40), 89102, {sport_type: 'VirtualRide'}),
  ride(utcDay(50), 89103, {best_efforts: {power_zones: {ftp: 200, seconds: [0, 9, 0, 0, 0, 0]}, repeatability: {cp_watts: 250}}}),
  withoutHeartRateWatts(utcDay(60), 89104, {best_efforts: {power_at_heart_rate_unavailable: true}}),
  withoutHeartRateWatts(utcDay(70), 89105, {best_efforts: {corrected_sensors: ['power']}}),
  withoutHeartRateWatts(utcDay(80), 89106, {avg_power_source: 'estimated'}),
  withoutHeartRateWatts(utcDay(90), 89107, {avg_hr: null}),
  withoutHeartRateWatts(utcDay(400), 89109),
 ]);

 const before = await read(await rider.ctx.get('/api/performance/power-at-heart-rate/'));
 expect(before.status, before.text).toBe(200);
 expect(before.body.months).toHaveLength(12);
 expect(before.body.series).toEqual([]);
 expect(before.body.left_out).toEqual({no_power_or_heart_rate: 2, waiting: 2, denied: 0, unavailable: 2, no_minutes: 1});
 expect(before.body.rule).toMatchObject({warmup_minutes: 10, window_minutes: 3, min_minutes: 20, min_rides: 2, change_pct: 5});
 expect(before.body.rule_confirmed).toBe(false);
 const indoor = await read(await rider.ctx.get('/api/performance/power-at-heart-rate/?ride_type=indoor'));
 expect(indoor.status, indoor.text).toBe(200);
 expect(indoor.body.left_out.waiting).toBe(1);
 expect(indoor.body.left_out.no_minutes).toBe(0);
 const unknown = await read(await rider.ctx.get('/api/performance/power-at-heart-rate/?ride_type=gravel'));
 expect(unknown.status, unknown.text).toBe(400);

 const ran = backfill(rider.email);
 expect(ran.ids).toEqual(['89101', '89102']);
 const after = await read(await rider.ctx.get('/api/performance/power-at-heart-rate/'));
 expect(after.status, after.text).toBe(200);
 expect(after.body.left_out).toEqual({no_power_or_heart_rate: 2, waiting: 0, denied: 0, unavailable: 2, no_minutes: 3});
 const again = backfill(rider.email);
 expect(again.ids).toEqual([]);
 expect(again.stdout).toContain('nothing to analyse');
});

test('a ride analysed without a power recording is left out, and one awaiting a sensor refresh can still be added @smoke', async () => {
 const rider = await register('Gia');
 connectStrava(rider.email);
 // Replace the usual analysed efforts so the power curve is absent. The import still stored an average.
 seedRides(rider.email, [
  {...ride(utcDay(10), 89201), best_efforts: {distance: {}}},
  {...ride(utcDay(11), 89202), best_efforts: {zones_refreshed: true}},
  {...ride(utcDay(12), 89203), best_efforts: {distance: {}, sensor_refresh_pending: true}},
 ]);

 const chart = await read(await rider.ctx.get('/api/performance/power-at-heart-rate/'));
 expect(chart.status, chart.text).toBe(200);
 expect(chart.body.rides).toBe(0);
 expect(chart.body.series).toEqual([]);
 expect(chart.body.left_out).toEqual({
  no_power_or_heart_rate: 2, waiting: 1, denied: 0, unavailable: 0, no_minutes: 0,
 });
});
