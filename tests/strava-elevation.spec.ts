// @covers backend/training/services/strava.py
// @covers backend/training/services/trends.py
// @covers backend/training/models/__init__.py
// @covers backend/training/migrations/0054_activity_avg_power_source.py
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const backendDir = path.resolve(process.cwd(), 'backend');
const stubDir = path.resolve(process.cwd(), 'tests/support/strava-elevation');
const linkScript = path.join(stubDir, 'link_account.py');
const PASSWORD = 'Cycle-elevation-9';
const RIDE_DAY = '2026-04-28';
const STARTED_AT = `${RIDE_DAY}T23:12:23Z`;

type Account = {ctx: APIRequestContext; email: string};
type ActivityRow = {id: number; name: string; source: string; strava_id: number | null; elevation_m: number | null};
type Read = {status: number; text: string; body: any};

let server: ChildProcess | undefined;
let baseURL = '';
let dbFile = '';
let fixtureFile = '';
let serverEnv: NodeJS.ProcessEnv = {};
const contexts: APIRequestContext[] = [];
let nextStravaAthleteId = 91001;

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

// A ride as another import (Wahoo) would have saved it. The API itself can't create
// rides: they arrive only through imports that check training data consent.
function seedRide(account: Account, fields: Record<string, unknown>): number {
 const code = 'import json, os\nfrom training.models import Activity, Athlete\n'
  + 'athlete = Athlete.objects.get(user__email=os.environ["SEED_EMAIL"])\n'
  + 'print("SEEDED", Activity.objects.create(athlete=athlete, **json.loads(os.environ["SEED_FIELDS"])).pk)';
 const result = spawnSync(djangoPython(), ['manage.py', 'shell', '-c', code], {
  cwd: backendDir, env: {...serverEnv, SEED_EMAIL: account.email, SEED_FIELDS: JSON.stringify(fields)}, encoding: 'utf8',
 });
 const line = result.stdout.split('\n').find(row => row.startsWith('SEEDED '));
 if (result.status !== 0 || !line) throw new Error(`Could not seed a ride\n${result.stdout}\n${result.stderr}`);
 return Number(line.slice('SEEDED '.length));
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

function connect(account: Account) {
 const python = djangoPython();
 runManage(python, ['shell', '-c', 'import os; exec(compile(open(os.environ["LINK_SCRIPT"], encoding="utf-8").read(), os.environ["LINK_SCRIPT"], "exec"))'], {
  ...serverEnv,
  STRAVA_LINK_EMAIL: account.email,
  STRAVA_LINK_ATHLETE_ID: String(nextStravaAthleteId++),
  LINK_SCRIPT: linkScript,
 });
}

function activity(id: number, extra: Record<string, unknown> = {}) {
 return {
  id, name: `Ride ${id}`, start_date: STARTED_AT, sport_type: 'Ride',
  moving_time: 3600, distance: 25000, ...extra,
 };
}

function publish(activities: unknown[]) {
 writeFileSync(fixtureFile, JSON.stringify(activities));
}

function publishRaw(body: string) {
 writeFileSync(fixtureFile, body);
}

function activityRaw(id: number, field: string) {
 return `{
  "id": ${id},
  "name": "Ride ${id}",
  "start_date": "${STARTED_AT}",
  "sport_type": "Ride",
  "moving_time": 3600,
  "distance": 25000,
  ${field}
 }`;
}

async function sync(account: Account): Promise<Read> {
 const result = await send(account.ctx, '/api/strava/sync/');
 expect(result.status, result.text).toBe(200);
 expect(result.body.status).toBe('success');
 return result;
}

async function activities(account: Account): Promise<ActivityRow[]> {
 const response = await read(await account.ctx.get('/api/activities/'));
 expect(response.status, response.text).toBe(200);
 expect(Array.isArray(response.body)).toBe(true);
 return response.body;
}

async function ride(account: Account, stravaId: number): Promise<ActivityRow> {
 const row = (await activities(account)).find(item => item.strava_id === stravaId);
 expect(row, `Strava activity ${stravaId}`).toBeTruthy();
 return row!;
}

async function powerBySource(account: Account) {
 const query = new URLSearchParams({
  first_start: RIDE_DAY, first_end: RIDE_DAY,
  second_start: '2026-04-01', second_end: '2026-04-01',
  timezone: 'UTC', ride_type: 'all',
 });
 const response = await read(await account.ctx.get(`/api/performance/trends/compare/?${query}`));
 expect(response.status, response.text).toBe(200);
 expect(response.body.second.ride_count).toBe(0);
 return response.body.first.power_by_source;
}

async function climbing(account: Account): Promise<number | null> {
 const query = new URLSearchParams({
  first_start: RIDE_DAY, first_end: RIDE_DAY,
  second_start: '2026-04-01', second_end: '2026-04-01',
  timezone: 'UTC', ride_type: 'all',
 });
 const response = await read(await account.ctx.get(`/api/performance/trends/compare/?${query}`));
 expect(response.status, response.text).toBe(200);
 expect(response.body.second.ride_count).toBe(0);
 return response.body.first.elevation_m;
}

test.beforeAll(async () => {
 test.setTimeout(180_000);
 const port = await freePort();
 baseURL = `http://127.0.0.1:${port}`;
 dbFile = path.join('/tmp', `strava-elevation-${process.pid}.sqlite3`);
 fixtureFile = path.join('/tmp', `strava-activities-${process.pid}.json`);
 writeFileSync(fixtureFile, '[]');
 const python = djangoPython();
 serverEnv = {
  ...process.env,
  PYTHONPATH: [stubDir, process.env.PYTHONPATH].filter(Boolean).join(path.delimiter),
  STRAVA_ACTIVITIES_FIXTURE: fixtureFile,
  STRAVA_CLIENT_ID: '',
  STRAVA_CLIENT_SECRET: '',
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
 if (fixtureFile) rmSync(fixtureFile, {force: true});
});

test.afterEach(async () => {
 await Promise.all(contexts.splice(0).map(ctx => ctx.dispose()));
});

test('saves Strava climbing on import, keeps it when a later sync omits it, and stores zero @smoke', async () => {
 const rider = await register('Ada');
 await connect(rider);
 const status = await read(await rider.ctx.get('/api/strava/status/'));
 expect(status.status, status.text).toBe(200);
 expect(status.body.connected).toBe(true);

 publish([activity(2501, {total_elevation_gain: 163, name: 'Hill ride'})]);
 expect((await sync(rider)).body.new).toBe(1);
 expect((await ride(rider, 2501)).elevation_m).toBe(163);
 expect(await climbing(rider)).toBe(163);

 publish([activity(2501, {name: 'Hill ride'})]);
 expect((await sync(rider)).body.updated).toBe(1);
 expect((await ride(rider, 2501)).elevation_m).toBe(163);
 expect(await climbing(rider)).toBe(163);

 publish([activity(2501, {total_elevation_gain: 0, name: 'Hill ride'})]);
 expect((await sync(rider)).body.updated).toBe(1);
 expect((await ride(rider, 2501)).elevation_m).toBe(0);
 expect(await climbing(rider)).toBe(0);
});

test('fills climbing the next time Strava includes it', async () => {
 const rider = await register('Bo');
 await connect(rider);
 publish([activity(2502)]);
 expect((await sync(rider)).body.new).toBe(1);
 expect((await ride(rider, 2502)).elevation_m).toBeNull();
 expect(await climbing(rider)).toBeNull();

 publish([activity(2502, {total_elevation_gain: 420})]);
 expect((await sync(rider)).body.updated).toBe(1);
 expect((await ride(rider, 2502)).elevation_m).toBe(420);
 expect(await climbing(rider)).toBe(420);
});

test('replaces a Wahoo ride with Strava climbing, and clears it when Strava omits climbing @smoke', async () => {
 const rider = await register('Cia');
 await connect(rider);
 const createdId = seedRide(rider, {
  name: 'Wahoo Endurance', source: 'wahoo', sport_type: 'Ride', started_at: STARTED_AT,
  duration_seconds: 3600, distance_km: 28, elevation_m: 500, training_load: 40,
 });

 publish([activity(2503, {total_elevation_gain: 163, name: 'Morning Loop'})]);
 expect((await sync(rider)).body.updated).toBe(1);
 const replaced = await ride(rider, 2503);
 expect(replaced.id).toBe(createdId);
 expect(replaced.source).toBe('strava');
 expect(replaced.name).toBe('Morning Loop');
 expect(replaced.elevation_m).toBe(163);
 expect(await activities(rider)).toHaveLength(1);
 expect(await climbing(rider)).toBe(163);

 // A later sync of that Strava ride is covered above. Clearing applies when
 // Strava first takes over the Wahoo row and reports no climbing.
 const other = await register('Evan');
 await connect(other);
 const wahooId = seedRide(other, {
  name: 'Wahoo Endurance', source: 'wahoo', sport_type: 'Ride', started_at: STARTED_AT,
  duration_seconds: 3600, distance_km: 28, elevation_m: 500, training_load: 40,
 });
 publish([activity(2504, {name: 'Strava copy'})]);
 expect((await sync(other)).body.updated).toBe(1);
 const cleared = await ride(other, 2504);
 expect(cleared.id).toBe(wahooId);
 expect(cleared.source).toBe('strava');
 expect(cleared.name).toBe('Strava copy');
 expect(cleared.elevation_m).toBeNull();
 expect(await activities(other)).toHaveLength(1);
 expect(await climbing(other)).toBeNull();
});

test('imports the ride when climbing is not a usable number, and does not replace a saved value', async () => {
 const rider = await register('Dee');
 await connect(rider);
 const unusable = [
  {id: 2510, field: '"total_elevation_gain": -4', label: 'negative'},
  {id: 2511, field: '"total_elevation_gain": "163"', label: 'text'},
  {id: 2512, field: '"total_elevation_gain": true', label: 'boolean'},
  {id: 2513, field: '"total_elevation_gain": NaN', label: 'not a number'},
  {id: 2514, field: '"total_elevation_gain": Infinity', label: 'infinite'},
 ];
 for (const item of unusable) {
  publishRaw(`[${activityRaw(item.id, item.field)}]`);
  const result = await sync(rider);
  expect(result.body.new, item.label).toBe(1);
  expect((await ride(rider, item.id)).elevation_m, item.label).toBeNull();
 }

 publish([activity(2515, {total_elevation_gain: 163})]);
 expect((await sync(rider)).body.new).toBe(1);
 publishRaw(`[${activityRaw(2515, '"total_elevation_gain": -4')}]`);
 expect((await sync(rider)).body.updated).toBe(1);
 expect((await ride(rider, 2515)).elevation_m).toBe(163);
});

test('classifies Strava average power from the device flag and keeps it when a refresh omits the flag', async () => {
 const rider = await register('Power');
 await connect(rider);
 const empty = {average: null, rides: 0};

 publish([activity(2601, {average_watts: 210})]);
 expect((await sync(rider)).body.new).toBe(1);
 expect(await powerBySource(rider)).toEqual({measured: empty, estimated: empty, unknown: {average: 210, rides: 1}});

 publish([activity(2601, {average_watts: 210, device_watts: true})]);
 expect((await sync(rider)).body.updated).toBe(1);
 expect(await powerBySource(rider)).toEqual({measured: {average: 210, rides: 1}, estimated: empty, unknown: empty});

 publish([activity(2601, {average_watts: 210})]);
 expect((await sync(rider)).body.updated).toBe(1);
 expect((await powerBySource(rider)).measured).toEqual({average: 210, rides: 1});

 publish([activity(2601, {average_watts: 210, device_watts: 'true'})]);
 expect((await sync(rider)).body.updated).toBe(1);
 expect((await powerBySource(rider)).measured).toEqual({average: 210, rides: 1});

 publish([activity(2601, {average_watts: 200})]);
 expect((await sync(rider)).body.updated).toBe(1);
 expect(await powerBySource(rider)).toEqual({measured: empty, estimated: empty, unknown: {average: 200, rides: 1}});

 publish([activity(2601, {average_watts: 0, device_watts: false})]);
 expect((await sync(rider)).body.updated).toBe(1);
 expect(await powerBySource(rider)).toEqual({measured: empty, estimated: {average: 0, rides: 1}, unknown: empty});

 publish([
  activity(2601, {device_watts: true}),
  activity(2602, {average_watts: 150, device_watts: 'yes'}),
 ]);
 const last = await sync(rider);
 expect(last.body.updated).toBe(1);
 expect(last.body.new).toBe(1);
 expect(await powerBySource(rider)).toEqual({measured: empty, estimated: empty, unknown: {average: 150, rides: 1}});
});

test('replaces a Wahoo power label with the Strava device flag', async () => {
 const rider = await register('WahooPower');
 await connect(rider);
 seedRide(rider, {
  name: 'Wahoo Endurance', source: 'wahoo', sport_type: 'Ride', started_at: STARTED_AT,
  duration_seconds: 3600, distance_km: 28, avg_power: 300, avg_power_source: 'measured', training_load: 40,
 });
 publish([activity(2610, {average_watts: 180, device_watts: false, name: 'Strava copy'})]);
 expect((await sync(rider)).body.updated).toBe(1);
 expect(await activities(rider)).toHaveLength(1);
 expect(await powerBySource(rider)).toEqual({
  measured: {average: null, rides: 0},
  estimated: {average: 180, rides: 1},
  unknown: {average: null, rides: 0},
 });
});

test('counts a boolean device flag only, and an explicit flag replaces the previous label at the same watts', async () => {
 const rider = await register('Flags');
 await connect(rider);
 const empty = {average: null, rides: 0};

 publish([activity(2801, {average_watts: 200, device_watts: 1})]);
 expect((await sync(rider)).body.new).toBe(1);
 expect(await powerBySource(rider)).toEqual({measured: empty, estimated: empty, unknown: {average: 200, rides: 1}});

 publish([activity(2802, {average_watts: 150, device_watts: 0})]);
 expect((await sync(rider)).body.new).toBe(1);
 expect(await powerBySource(rider)).toEqual({measured: empty, estimated: empty, unknown: {average: 175, rides: 2}});

 publish([activity(2803, {average_watts: 100, device_watts: 'false'})]);
 expect((await sync(rider)).body.new).toBe(1);
 expect(await powerBySource(rider)).toEqual({measured: empty, estimated: empty, unknown: {average: 150, rides: 3}});

 publish([activity(2805, {average_watts: 220, device_watts: true})]);
 expect((await sync(rider)).body.new).toBe(1);
 expect(await powerBySource(rider)).toEqual({
  measured: {average: 220, rides: 1}, estimated: empty, unknown: {average: 150, rides: 3},
 });

 publish([activity(2805, {average_watts: 220, device_watts: false})]);
 expect((await sync(rider)).body.updated).toBe(1);
 expect(await powerBySource(rider)).toEqual({
  measured: empty, estimated: {average: 220, rides: 1}, unknown: {average: 150, rides: 3},
 });

 publish([activity(2805, {average_watts: 220, device_watts: true})]);
 expect((await sync(rider)).body.updated).toBe(1);
 expect(await powerBySource(rider)).toEqual({
  measured: {average: 220, rides: 1}, estimated: empty, unknown: {average: 150, rides: 3},
 });
});

test('drops a Wahoo power label when Strava omits the flag, and leaves a linked file unchanged', async () => {
 const rider = await register('WahooOmit');
 await connect(rider);
 const empty = {average: null, rides: 0};
 seedRide(rider, {
  name: 'Wahoo Endurance', source: 'wahoo', sport_type: 'Ride', started_at: STARTED_AT,
  duration_seconds: 3600, distance_km: 28, avg_power: 180, avg_power_source: 'measured', training_load: 40,
 });
 publish([activity(2810, {average_watts: 180, name: 'Strava copy'})]);
 expect((await sync(rider)).body.updated).toBe(1);
 expect(await activities(rider)).toHaveLength(1);
 expect(await powerBySource(rider)).toEqual({
  measured: empty, estimated: empty, unknown: {average: 180, rides: 1},
 });

 const filed = await register('LinkedFile');
 await connect(filed);
 seedRide(filed, {
  name: 'Uploaded ride', source: 'fit', sport_type: 'Ride', started_at: STARTED_AT, strava_id: 2811,
  duration_seconds: 3600, distance_km: 28, avg_power: 300, avg_power_source: 'measured', training_load: 40,
 });
 publish([activity(2811, {average_watts: 111, device_watts: false, name: 'Strava copy'})]);
 const skipped = await sync(filed);
 expect(skipped.body.new).toBe(0);
 expect(skipped.body.updated).toBe(0);
 expect(await activities(filed)).toHaveLength(1);
 expect(await powerBySource(filed)).toEqual({
  measured: {average: 300, rides: 1}, estimated: empty, unknown: empty,
 });
});
