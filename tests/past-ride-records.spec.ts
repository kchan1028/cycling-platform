// @covers backend/training/services/ride_zones.py
// @covers backend/training/views/__init__.py
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync} from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const backendDir = path.resolve(process.cwd(), 'backend');
const PASSWORD = 'Cycle-past-9';

type Account = {ctx: APIRequestContext; email: string};
type Read = {status: number; text: string; body: any};

let server: ChildProcess | undefined;
let baseURL = '';
let dbFile = '';
let fitFile = '';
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

function shell(code: string, env: NodeJS.ProcessEnv) {
 const result = spawnSync(djangoPython(), ['manage.py', 'shell', '-c', code], {
  cwd: backendDir, env: {...serverEnv, ...env}, encoding: 'utf8',
 });
 if (result.status !== 0) throw new Error(`Could not prepare rides\n${result.stdout}\n${result.stderr}`);
}

function confirmPerformance(email: string) {
 shell([
  'import os',
  'from training.models import Athlete',
  'athlete = Athlete.objects.get(user__email=os.environ["SEED_EMAIL"])',
  'athlete.ftp = 300',
  'athlete.performance_data_confirmed = True',
  'athlete.training_zones = {"hr_zones": [[100, 129], [130, 149], [150, -1]]}',
  'athlete.save()',
 ].join('\n'), {SEED_EMAIL: email});
}

function seedPastRecords(email: string, rideId: number) {
 shell([
  'import json, os',
  'from datetime import timedelta',
  'from training.models import Activity, Athlete',
  'athlete = Athlete.objects.get(user__email=os.environ["SEED_EMAIL"])',
  'ride = Activity.objects.get(pk=int(os.environ["RIDE_ID"]), athlete=athlete)',
  'ride.is_race = True',
  'ride.save(update_fields=["is_race"])',
  'curve = {"180": {"value": 361.11}, "300": {"value": 316.67}, "600": {"value": 283.33}, "1200": {"value": 266.67}}',
  'def zones(*seconds):',
  '    return {"ftp": 300.0, "seconds": list(seconds)}',
  'def heart(*seconds):',
  '    return {"bounds": [[100, 130], [130, 150], [150, None]], "seconds": list(seconds)}',
  'def low(pct):',
  '    return {"low_pct": pct, "cp_watts": 250, "capacity_kj": 20}',
  'def add(days, efforts, sport="Ride"):',
  '    Activity.objects.create(athlete=athlete, sport_type=sport, duration_seconds=3600,',
  '                            started_at=ride.started_at - timedelta(days=days), best_efforts=efforts)',
  'add(10, {"power": curve, "power_zones": zones(0, 600, 0, 0, 0, 0),',
  '        "heart_rate_zones": heart(600, 0, 0), "w_prime_low": low(40), "ignored": {"note": "not a record"}})',
  'add(30, {"power": {"5": {"value": 999}}, "power_zones": zones(0, 0, 0, 600, 0, 0), "w_prime_low": low(15)})',
  'add(20, {"power": {"300": {"value": 1}}, "heart_rate_zones": heart(0, 600, 0), "w_prime_low": low(60)})',
  'add(91, {"power_zones": zones(600, 0, 0, 0, 0, 0), "heart_rate_zones": heart(0, 0, 600), "w_prime_low": low(5)})',
  'add(12, {"power_zones": {"ftp": 200.0, "seconds": [600, 0, 0, 0, 0, 0]},',
  '        "heart_rate_zones": {"bounds": [[90, 120], [120, 150], [150, None]], "seconds": [600, 0, 0]},',
  '        "w_prime_low": {"low_pct": "deep"}})',
  'add(6, {"power_zones": zones(600, 0, 0, 0, 0, 0), "heart_rate_zones": heart(600, 0, 0), "w_prime_low": low(1)}, "Run")',
  'add(4, None)',
  'add(-1, {"power_zones": zones(600, 0, 0, 0, 0, 0), "heart_rate_zones": heart(600, 0, 0), "w_prime_low": low(1)})',
  // A key lookup on SQLite would decode this stored JSON text into a record. It must not count:
  // all of its time is in Z1 / Z3, and its W′ low is 1.
  'add(8, {"power_zones": json.dumps(zones(600, 0, 0, 0, 0, 0)),',
  '        "heart_rate_zones": json.dumps(heart(0, 0, 600)), "w_prime_low": json.dumps(low(1))})',
  // An object without the expected key is not a record either.
  'add(9, {"power_zones": {"ftp": 300.0}, "heart_rate_zones": {"bounds": [[100, 130], [130, 150], [150, None]]},',
  '        "w_prime_low": {"cp_watts": 250, "capacity_kj": 20}})',
 ].join('\n'), {SEED_EMAIL: email, RIDE_ID: String(rideId)});
}

function writeFit(): string {
 const dest = path.join('/tmp', `past-ride-records-${process.pid}.fit`);
 const script = [
  'import os',
  'from datetime import datetime, timedelta, timezone',
  'from garmin_fit_sdk import Encoder, Profile',
  'start = datetime(2026, 6, 1, 15, 0, tzinfo=timezone.utc)',
  'encoder = Encoder()',
  'messages = Profile["mesg_num"]',
  'encoder.on_mesg(messages["FILE_ID"], {"type": "activity", "manufacturer": "development", "product": 0,',
  '    "serial_number": 1, "time_created": start})',
  'for second in (0, 2, 4, 6):',
  '    encoder.on_mesg(messages["RECORD"], {"timestamp": start + timedelta(seconds=second),',
  '        "power": 400, "heart_rate": 160})',
  'encoder.on_mesg(messages["SESSION"], {"timestamp": start + timedelta(seconds=8), "start_time": start,',
  '    "sport": "cycling", "total_timer_time": 8.0, "total_elapsed_time": 8.0})',
  'encoder.on_mesg(messages["ACTIVITY"], {"timestamp": start + timedelta(seconds=8), "num_sessions": 1, "type": "manual"})',
  'open(os.environ["FIT_OUT"], "wb").write(encoder.close())',
 ].join('\n');
 const result = spawnSync(djangoPython(), ['-c', script], {
  env: {...process.env, FIT_OUT: dest}, encoding: 'utf8',
 });
 if (result.status !== 0) throw new Error(result.stderr || result.stdout || 'Could not write the ride file.');
 return dest;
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

test.beforeAll(async () => {
 test.setTimeout(180_000);
 const port = await freePort();
 baseURL = `http://127.0.0.1:${port}`;
 dbFile = path.join('/tmp', `past-ride-records-${process.pid}.sqlite3`);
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
   if (response.ok) { server = child; fitFile = writeFit(); return; }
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
 if (fitFile) rmSync(fitFile, {force: true});
 if (dbFile) {
  for (const suffix of ['', '-journal', '-wal', '-shm']) rmSync(dbFile + suffix, {force: true});
 }
});

test.afterEach(async () => {
 await Promise.all(contexts.splice(0).map(ctx => ctx.dispose()));
});

test('a timeline compares past rides by the saved record alone @smoke', async () => {
 test.setTimeout(120_000);
 const rider = await register('Hana');
 confirmPerformance(rider.email);
 const session = await read(await rider.ctx.get('/api/auth/session/'));
 expect(session.status, session.text).toBe(200);
 const uploaded = await read(await rider.ctx.post('/api/fit/upload/', {
  multipart: {file: {name: 'race.fit', mimeType: 'application/octet-stream', buffer: readFileSync(fitFile)}},
  headers: {Origin: baseURL, Referer: `${baseURL}/`, 'X-CSRFToken': session.body.csrf_token},
 }));
 expect(uploaded.status, uploaded.text).toBe(201);
 const rideId = uploaded.body.activity.id;
 seedPastRecords(rider.email, rideId);

 const opened = await read(await rider.ctx.post(`/api/activities/${rideId}/timeline/`, {
  multipart: {file: {name: 'race.fit', mimeType: 'application/octet-stream', buffer: readFileSync(fitFile)}},
  headers: {Origin: baseURL, Referer: `${baseURL}/`, 'X-CSRFToken': session.body.csrf_token},
 }));
 expect(opened.status, opened.text).toBe(200);
 // Day 8 stores the same records as JSON text, and day 9 omits seconds and low_pct.
 // Counting either one would change the ride totals and shares below.
 const power = opened.body.time_in_zones.power.past;
 const heart = opened.body.time_in_zones.heart_rate.past;
 expect(power).toEqual({
  days: 90,
  rides: 2,
  zones: [
   {zone: 'Z1 Recovery', pct: 0, this_ride_pct: 0},
   {zone: 'Z2 Endurance', pct: 50, this_ride_pct: 0},
   {zone: 'Z3 Tempo', pct: 0, this_ride_pct: 0},
   {zone: 'Z4 Threshold', pct: 50, this_ride_pct: 0},
   {zone: 'Z5 VO2max', pct: 0, this_ride_pct: 0},
   {zone: 'Z6 Anaerobic', pct: 0, this_ride_pct: 100},
  ],
 });
 expect(heart).toEqual({
  days: 90,
  rides: 2,
  zones: [
   {zone: 'Z1', pct: 50, this_ride_pct: 0},
   {zone: 'Z2', pct: 50, this_ride_pct: 0},
   {zone: 'Z3', pct: 0, this_ride_pct: 100},
  ],
 });
 const past = opened.body.w_prime_balance.past;
 const lows = [40, 15, 60];
 expect(past.days).toBe(90);
 expect(past.rides).toBe(3);
 expect(past.lowest_pct).toBe(15);
 expect(past.deeper_than).toBe(lows.filter(low => low > past.low_pct).length);
 expect(past.shallower_than).toBe(lows.filter(low => low < past.low_pct).length);
});
