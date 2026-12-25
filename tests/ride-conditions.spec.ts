// @covers backend/training/management/commands/backfill_best_efforts.py
// @covers backend/training/services/best_efforts.py
// @covers backend/training/services/effort_backfill.py
// @covers backend/training/services/fit_import.py
// @covers backend/training/services/pedalling.py
// @covers backend/training/services/ride_conditions.py
// @covers backend/training/services/ride_timeline.py
// @covers backend/training/services/ride_zones.py
// @covers backend/training/services/sensor_corrections.py
// @covers backend/training/views/__init__.py
// @covers backend/training/views/sensor_corrections.py
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync} from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const backendDir = path.resolve(process.cwd(), 'backend');
const stubDir = path.resolve(process.cwd(), 'tests/support/ride-conditions');
const PASSWORD = 'Cycle-ride-conditions-9';
// 200 W at 90 rpm is about 21.22 N·m, so the 2 N·m grid stores cell 10. Stopped
// samples (40 °C, 2000 m) are outside the 30 riding seconds.
const CONDITIONS = {temperature_c: 28, altitude_m: 1500};
const PEDALLING = {'90': [10, 30]};
const STREAM_KEYS = 'time,watts,cadence,distance,moving,heartrate,temp,altitude';

type Account = {ctx: APIRequestContext; email: string};
type Read = {status: number; text: string; body: any};
type StreamCall = {id: string; keys: string};

let server: ChildProcess | undefined;
let baseURL = '';
let dbFile = '';
let streamLog = '';
let fitBytes = Buffer.alloc(0);
let serverEnv: NodeJS.ProcessEnv = {};
const contexts: APIRequestContext[] = [];

// Saved before temperature and pedalling were, with every other refresh already done,
// so only missing conditions can put a ride in the queue.
const analysed = {
 power: {'5': {value: 300, offset_seconds: 0}},
 aerobic_decoupling: null,
 repeatability: {cp_watts: 250},
 power_at_heart_rate: {},
 zones_refreshed: true,
};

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
 return result.stdout;
}

function connectStrava(email: string) {
 shell(email, [
  'import os',
  'from datetime import timedelta',
  'from django.utils import timezone',
  'from training.models import Athlete',
  'athlete = Athlete.objects.get(user__email=os.environ["SEED_EMAIL"])',
  'athlete.ftp = 250',
  'athlete.performance_data_confirmed = True',
  'athlete.timezone = "UTC"',
  'athlete.training_zones = {"hr_zones": [[100, 139], [140, -1]]}',
  'athlete.strava_refresh_token = "e2e-refresh"',
  'athlete.strava_access_token = "e2e-access"',
  'athlete.strava_token_expires_at = timezone.now() + timedelta(days=30)',
  'athlete.save()',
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

function efforts(email: string): Record<string, any> {
 const stdout = shell(email, [
  'import json, os',
  'from training.models import Activity, Athlete',
  'athlete = Athlete.objects.get(user__email=os.environ["SEED_EMAIL"])',
  'rows = {}',
  'for ride in Activity.objects.filter(athlete=athlete):',
  '    key = str(ride.strava_id) if ride.strava_id is not None else "pk:%s" % ride.pk',
  '    rows[key] = ride.best_efforts',
  'print("EFFORTS " + json.dumps(rows))',
 ].join('\n'));
 const line = stdout.split('\n').find(item => item.startsWith('EFFORTS '));
 if (!line) throw new Error(`No saved efforts in shell output\n${stdout}`);
 return JSON.parse(line.slice('EFFORTS '.length));
}

function dropSavedConditions(email: string, rideId: number) {
 shell(email, [
  'import os',
  'from training.models import Activity',
  'ride = Activity.objects.get(pk=int(os.environ["RIDE_ID"]), athlete__user__email=os.environ["SEED_EMAIL"])',
  'efforts = dict(ride.best_efforts)',
  'efforts.pop("ride_conditions", None)',
  'efforts.pop("pedalling", None)',
  'ride.best_efforts = efforts',
  'ride.save(update_fields=["best_efforts"])',
 ].join('\n'), {RIDE_ID: String(rideId)});
}

function seededId(email: string, stravaId: string): number {
 const stdout = shell(email, [
  'import os',
  'from training.models import Activity',
  'ride = Activity.objects.get(strava_id=int(os.environ["STRAVA_ID"]), athlete__user__email=os.environ["SEED_EMAIL"])',
  'print("RIDE %s" % ride.pk)',
 ].join('\n'), {STRAVA_ID: stravaId});
 const line = stdout.split('\n').find(item => item.startsWith('RIDE '));
 if (!line) throw new Error(`No ride id in shell output\n${stdout}`);
 return Number(line.slice('RIDE '.length));
}

function ride(day: string, stravaId: number, extra: Record<string, unknown> = {}) {
 const {best_efforts: more, omitPower, ...fields} = extra;
 const saved = {...analysed, ...(more as object || {})};
 if (omitPower) delete (saved as {power?: unknown}).power;
 return {
  name: `Ride ${stravaId}`,
  started_at: `${day}T12:00:00+00:00`,
  duration_seconds: 3600,
  avg_power: 200,
  normalized_power: 210,
  avg_hr: 145,
  avg_power_source: 'measured',
  source: 'strava',
  strava_id: stravaId,
  climbs_checked: true,
  sport_type: 'Ride',
  best_efforts: saved,
  ...fields,
 };
}

function utcDay(daysAgo: number): string {
 const date = new Date();
 date.setUTCHours(12, 0, 0, 0);
 date.setUTCDate(date.getUTCDate() - daysAgo);
 return date.toISOString().slice(0, 10);
}

function streamCalls(): StreamCall[] {
 if (!existsSync(streamLog)) return [];
 const text = readFileSync(streamLog, 'utf8').trim();
 if (!text) return [];
 return text.split('\n').filter(Boolean).map(line => JSON.parse(line));
}

function backfill(email: string, extra: NodeJS.ProcessEnv = {}, timeout = 60_000) {
 rmSync(streamLog, {force: true});
 const result = spawnSync(djangoPython(), [
  'manage.py', 'backfill_best_efforts', '--email', email, '--limit', '10', '--interval', '9',
 ], {
  cwd: backendDir,
  env: {...serverEnv, PYTHONPATH: stubDir, STRAVA_STREAM_LOG: streamLog, ...extra},
  encoding: 'utf8',
  timeout,
 });
 if (result.status !== 0) throw new Error(`backfill failed\n${result.stdout}\n${result.stderr}`);
 return {stdout: result.stdout, calls: streamCalls()};
}

function fitFile(): Buffer {
 const script = [
  'import base64',
  'from datetime import datetime, timedelta, timezone',
  'from garmin_fit_sdk import Encoder, Profile',
  'start = datetime(2024, 6, 1, tzinfo=timezone.utc)',
  'elapsed = 30',
  'encoder = Encoder()',
  'messages = Profile["mesg_num"]',
  'encoder.on_mesg(messages["FILE_ID"], {"type": "activity", "manufacturer": "development", "product": 0, "serial_number": 1, "time_created": start})',
  'for second in range(elapsed + 1):',
  '    encoder.on_mesg(messages["RECORD"], {"timestamp": start + timedelta(seconds=second), "power": 200, "cadence": 90, "temperature": 28, "altitude": 1500, "enhanced_altitude": 1500})',
  'encoder.on_mesg(messages["SESSION"], {"timestamp": start + timedelta(seconds=elapsed), "start_time": start, "sport": "cycling", "total_timer_time": elapsed, "total_elapsed_time": elapsed})',
  'encoder.on_mesg(messages["ACTIVITY"], {"timestamp": start + timedelta(seconds=elapsed), "num_sessions": 1})',
  'print(base64.b64encode(encoder.close()).decode())',
 ].join('\n');
 const result = spawnSync(djangoPython(), ['-c', script], {encoding: 'utf8'});
 if (result.status !== 0) throw new Error(result.stderr || result.stdout || 'Could not build a FIT file.');
 const line = result.stdout.trim().split('\n').pop() || '';
 return Buffer.from(line, 'base64');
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

async function uploadFit(ctx: APIRequestContext): Promise<Read> {
 const session = await read(await ctx.get('/api/auth/session/'));
 expect(session.status, session.text).toBe(200);
 return read(await ctx.post('/api/fit/upload/', {
  multipart: {file: {name: 'warm-climb.fit', mimeType: 'application/octet-stream', buffer: fitBytes}},
  headers: {Origin: baseURL, Referer: `${baseURL}/`, 'X-CSRFToken': session.body.csrf_token},
 }));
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

test.beforeAll(async () => {
 test.setTimeout(180_000);
 const port = await freePort();
 baseURL = `http://127.0.0.1:${port}`;
 dbFile = path.join('/tmp', `ride-conditions-${process.pid}.sqlite3`);
 streamLog = path.join('/tmp', `ride-conditions-streams-${process.pid}.log`);
 const python = djangoPython();
 fitBytes = fitFile();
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
  cwd: backendDir,
  env: {...serverEnv, PYTHONPATH: stubDir, STRAVA_STREAM_LOG: streamLog},
  stdio: ['ignore', 'pipe', 'pipe'],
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

test('a FIT upload saves temperature, altitude and torque, and the same file restores them @smoke', async () => {
 const rider = await register('Ada');
 const uploaded = await uploadFit(rider.ctx);
 expect(uploaded.status, uploaded.text).toBe(201);
 expect(uploaded.body.status).toBe('imported');
 const rideId = uploaded.body.activity.id as number;
 const key = `pk:${rideId}`;
 const saved = efforts(rider.email)[key];
 expect(saved.ride_conditions).toEqual(CONDITIONS);
 expect(saved.pedalling).toEqual(PEDALLING);
 const power = saved.power;

 dropSavedConditions(rider.email, rideId);
 const stripped = efforts(rider.email)[key];
 expect(stripped.ride_conditions).toBeUndefined();
 expect(stripped.pedalling).toBeUndefined();

 const again = await uploadFit(rider.ctx);
 expect(again.status, again.text).toBe(200);
 expect(again.body).toMatchObject({status: 'duplicate', reason: 'same_file'});
 expect(again.body.activity.id).toBe(rideId);
 const restored = efforts(rider.email)[key];
 expect(restored.ride_conditions).toEqual(CONDITIONS);
 expect(restored.pedalling).toEqual(PEDALLING);
 expect(restored.power).toEqual(power);
});

test('opening a ride saves conditions without returning them, and excluding cadence drops only pedalling @smoke', async () => {
 test.setTimeout(60_000);
 const rider = await register('Bea');
 connectStrava(rider.email);
 seedRides(rider.email, [ride(utcDay(8), 92001)]);
 const seeded = efforts(rider.email)['92001'];
 expect(seeded.ride_conditions).toBeUndefined();
 expect(seeded.pedalling).toBeUndefined();
 const activityId = seededId(rider.email, '92001');

 rmSync(streamLog, {force: true});
 const opened = await send(rider.ctx, `/api/activities/${activityId}/timeline/`, {source: 'strava'});
 expect(opened.status, opened.text).toBe(200);
 expect(opened.body._ride_conditions).toBeUndefined();
 expect(opened.body._pedalling).toBeUndefined();
 expect(opened.body.ride_conditions).toBeUndefined();
 expect(opened.body.pedalling).toBeUndefined();
 expect(opened.body.series.power.length).toBeGreaterThan(0);
 const calls = streamCalls();
 expect(calls.map(call => call.id)).toEqual(['92001']);
 for (const name of ['temp', 'altitude', 'watts', 'cadence']) {
  expect(calls[0].keys.split(',')).toContain(name);
 }

 const saved = efforts(rider.email)['92001'];
 expect(saved.ride_conditions).toEqual(CONDITIONS);
 expect(saved.pedalling).toEqual(PEDALLING);
 expect(saved.power['5'].value).toBe(300);

 const excluded = await send(rider.ctx, `/api/activities/${activityId}/sensor-corrections/`, {
  recording_key: opened.body.sensor_correction.recording_key,
  recording_token: opened.body.sensor_correction.recording_token,
  sensor: 'cadence',
  start: 0,
  end: null,
 });
 expect(excluded.status, excluded.text).toBe(200);
 const after = efforts(rider.email)['92001'];
 expect(after.pedalling).toBeUndefined();
 expect(after.ride_conditions).toEqual(CONDITIONS);
 expect(after.power['5'].value).toBe(300);
 expect(after.corrected_sensors).toEqual(['cadence']);
 expect(after.sensor_refresh_pending).toBe(true);
});

test('backfill saves temperature, altitude and torque once and leaves the saved power best @smoke', async () => {
 const rider = await register('Cara');
 connectStrava(rider.email);
 seedRides(rider.email, [ride(utcDay(10), 92011)]);

 const ran = backfill(rider.email);
 expect(ran.calls.map(call => call.id)).toEqual(['92011']);
 expect(ran.calls[0].keys).toBe(STREAM_KEYS);
 expect(ran.stdout).toContain('1 refreshed');
 const saved = efforts(rider.email)['92011'];
 expect(saved.ride_conditions).toEqual(CONDITIONS);
 expect(saved.pedalling).toEqual(PEDALLING);
 expect(saved.power['5'].value).toBe(300);

 const again = backfill(rider.email);
 expect(again.calls).toEqual([]);
 expect(again.stdout).toContain('nothing to analyse');
 expect(efforts(rider.email)['92011'].power['5'].value).toBe(300);
});

test('rides outside the conditions query are not fetched', async () => {
 const rider = await register('Dina');
 connectStrava(rider.email);
 seedRides(rider.email, [
  ride(utcDay(400), 92021),
  ride(utcDay(11), 92022, {best_efforts: {ride_conditions: {temperature_c: 12, altitude_m: 100}}}),
  ride(utcDay(12), 92023, {best_efforts: {ride_conditions_unavailable: true}}),
  ride(utcDay(13), 92024, {avg_power_source: 'estimated'}),
  ride(utcDay(14), 92025, {best_efforts: {zones_refresh_denied: true}}),
  ride(utcDay(15), 92026, {source: 'fit', strava_id: null}),
  ride(utcDay(16), 92027, {omitPower: true}),
 ]);

 const ran = backfill(rider.email);
 expect(ran.calls).toEqual([]);
 expect(ran.stdout).toContain('nothing to analyse');
});

test('a missing Strava ride is marked unavailable and is not fetched again', async () => {
 const rider = await register('Eve');
 connectStrava(rider.email);
 seedRides(rider.email, [ride(utcDay(9), 92031)]);

 const ran = backfill(rider.email, {STRAVA_GONE_IDS: '92031'});
 expect(ran.calls.map(call => call.id)).toEqual(['92031']);
 expect(ran.calls[0].keys).toBe(STREAM_KEYS);
 expect(ran.stdout).toContain('1 unavailable');
 const saved = efforts(rider.email)['92031'];
 expect(saved.ride_conditions_unavailable).toBe(true);
 expect(saved.ride_conditions).toBeUndefined();
 expect(saved.power['5'].value).toBe(300);

 const again = backfill(rider.email, {STRAVA_GONE_IDS: '92031'});
 expect(again.calls).toEqual([]);
 expect(again.stdout).toContain('nothing to analyse');
});

test('a corrected ride gains conditions without restoring the excluded sensor', async () => {
 test.setTimeout(120_000);
 const rider = await register('Fay');
 connectStrava(rider.email);
 const cases = [
  {sensor: 'heart_rate', id: 91001, day: utcDay(5), added: ['pedalling', 'power_zones', 'ride_conditions']},
  {sensor: 'cadence', id: 91002, day: utcDay(6), added: ['heart_rate_zones', 'power_zones', 'ride_conditions']},
  {sensor: 'power', id: 91003, day: utcDay(7), added: ['heart_rate_zones', 'ride_conditions']},
 ];
 seedRides(rider.email, cases.map(item => ride(item.day, item.id, {
  best_efforts: {corrected_sensors: [item.sensor], repeatability: {}},
 })));

 const ran = backfill(rider.email, {}, 90_000);
 expect(ran.calls.map(call => call.id)).toEqual(['91001', '91002', '91003']);
 expect(ran.calls.every(call => call.keys === STREAM_KEYS)).toBe(true);
 expect(ran.stdout).toContain('3 refreshed');

 const saved = efforts(rider.email);
 for (const item of cases) {
  const before = ride(item.day, item.id, {
   best_efforts: {corrected_sensors: [item.sensor], repeatability: {}},
  }).best_efforts as Record<string, unknown>;
  const after = saved[String(item.id)];
  expect(Object.keys(after).filter(key => !(key in before)).sort()).toEqual(item.added);
  expect(after.ride_conditions).toEqual(CONDITIONS);
  expect(after.power['5'].value).toBe(300);
  expect(after.corrected_sensors).toEqual([item.sensor]);
  if (item.sensor === 'heart_rate') expect(after.pedalling).toEqual(PEDALLING);
  else expect(after.pedalling).toBeUndefined();
 }

 const again = backfill(rider.email);
 expect(again.calls).toEqual([]);
 expect(again.stdout).toContain('nothing to analyse');
});
