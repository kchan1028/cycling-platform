// @covers backend/training/services/strava.py
// @covers backend/training/services/fit_import.py
// @covers backend/training/serializers/__init__.py
// @covers backend/training/models/__init__.py
// @covers backend/training/migrations/0036_activity_ride_flags.py
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const backendDir = path.resolve(process.cwd(), 'backend');
const stubDir = path.resolve(process.cwd(), 'tests/support/strava-elevation');
const linkScript = path.join(stubDir, 'link_account.py');
const PASSWORD = 'Cycle-ride-flags-9';
const STARTED_AT = '2026-04-28T23:12:23Z';

type Account = {ctx: APIRequestContext; email: string};
type ActivityRow = {
 id: number;
 name: string;
 source: string;
 sport_type: string;
 strava_id: number | null;
 is_indoor: boolean | null;
 is_race: boolean;
};
type Read = {status: number; text: string; body: any};

let server: ChildProcess | undefined;
let baseURL = '';
let dbFile = '';
let fixtureFile = '';
let fitScript = '';
let serverEnv: NodeJS.ProcessEnv = {};
const contexts: APIRequestContext[] = [];
const fitFiles: string[] = [];
let nextStravaAthleteId = 93001;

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

async function send(ctx: APIRequestContext, pathname: string, data?: unknown, method: 'post' | 'patch' = 'post'): Promise<Read> {
 const session = await read(await ctx.get('/api/auth/session/'));
 expect(session.status, session.text).toBe(200);
 const headers = {Origin: baseURL, Referer: `${baseURL}/`, 'X-CSRFToken': session.body.csrf_token};
 return read(await ctx[method](pathname, {data, headers}));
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

function writeFit(name: string, subSport: string, hours: number): string {
 const dest = path.join('/tmp', `ride-flags-${process.pid}-${name}.fit`);
 const result = spawnSync(djangoPython(), [fitScript], {
  env: {...process.env, FIT_OUT: dest, FIT_SUB: subSport, FIT_HOURS: String(hours)},
  encoding: 'utf8',
 });
 if (result.status !== 0) throw new Error(result.stderr || result.stdout || `Could not write ${name}.fit`);
 fitFiles.push(dest);
 return dest;
}

async function uploadFit(account: Account, filePath: string, filename: string): Promise<Read> {
 const session = await read(await account.ctx.get('/api/auth/session/'));
 expect(session.status, session.text).toBe(200);
 const headers = {Origin: baseURL, Referer: `${baseURL}/`, 'X-CSRFToken': session.body.csrf_token};
 return read(await account.ctx.post('/api/fit/upload/', {
  multipart: {
   file: {name: filename, mimeType: 'application/octet-stream', buffer: readFileSync(filePath)},
  },
  headers,
 }));
}

test.beforeAll(async () => {
 test.setTimeout(180_000);
 const port = await freePort();
 baseURL = `http://127.0.0.1:${port}`;
 dbFile = path.join('/tmp', `activity-ride-flags-${process.pid}.sqlite3`);
 fixtureFile = path.join('/tmp', `strava-ride-flags-${process.pid}.json`);
 fitScript = path.join('/tmp', `ride-flags-fit-${process.pid}.py`);
 writeFileSync(fixtureFile, '[]');
 writeFileSync(fitScript, `
import os
from datetime import datetime, timedelta, timezone
from garmin_fit_sdk import Encoder, Profile

start = datetime(2026, 6, 1, 15, 0, tzinfo=timezone.utc) + timedelta(hours=int(os.environ["FIT_HOURS"]))
encoder = Encoder()
encoder.on_mesg(Profile["mesg_num"]["FILE_ID"], {
    "type": "activity", "manufacturer": "development", "product": 0,
    "serial_number": 1, "time_created": start,
})
encoder.on_mesg(Profile["mesg_num"]["SESSION"], {
    "timestamp": start, "start_time": start, "sport": "cycling",
    "sub_sport": os.environ["FIT_SUB"],
    "total_timer_time": 3600.0, "total_distance": 20000.0,
})
encoder.on_mesg(Profile["mesg_num"]["ACTIVITY"], {"timestamp": start, "num_sessions": 1, "type": "manual"})
open(os.environ["FIT_OUT"], "wb").write(encoder.close())
`);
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
 if (fitScript) rmSync(fitScript, {force: true});
 for (const file of fitFiles) rmSync(file, {force: true});
});

test.afterEach(async () => {
 await Promise.all(contexts.splice(0).map(ctx => ctx.dispose()));
});

test('stores Strava indoor and race flags, keeps them when a later sync omits them, and updates them @smoke', async () => {
 const rider = await register('Ada');
 await connect(rider);

 publish([activity(7101, {trainer: true, tags: {Competition: true}})]);
 expect((await sync(rider)).body.new).toBe(1);
 expect(await ride(rider, 7101)).toMatchObject({is_indoor: true, is_race: true, sport_type: 'Ride'});

 publish([activity(7101)]);
 expect((await sync(rider)).body.updated).toBe(1);
 expect(await ride(rider, 7101)).toMatchObject({is_indoor: true, is_race: true});

 publish([activity(7101, {trainer: false, workout_type: 10, tags: 'Easy'})]);
 expect((await sync(rider)).body.updated).toBe(1);
 expect(await ride(rider, 7101)).toMatchObject({is_indoor: false, is_race: false});

 publish([activity(7101, {tags: ' Competition , Endurance'})]);
 expect((await sync(rider)).body.updated).toBe(1);
 expect(await ride(rider, 7101)).toMatchObject({is_indoor: false, is_race: true});

 publish([activity(7101, {trainer: true, workout_type: 11, tags: {Competition: false}})]);
 expect((await sync(rider)).body.updated).toBe(1);
 expect(await ride(rider, 7101)).toMatchObject({is_indoor: true, is_race: true});

 publishRaw(`[{
  "id": 7101,
  "name": "Ride 7101",
  "start_date": "${STARTED_AT}",
  "sport_type": "Ride",
  "moving_time": 3600,
  "distance": 25000,
  "trainer": 1
 }]`);
 expect((await sync(rider)).body.updated).toBe(1);
 expect(await ride(rider, 7101)).toMatchObject({is_indoor: true, is_race: true});
});

test('reads a race from Strava tags and ignores lookalikes', async () => {
 const rider = await register('Bo');
 await connect(rider);
 publish([
  activity(7201, {trainer: false, tags: ['Competition']}),
  activity(7202, {tags: 'competition'}),
  activity(7203, {tags: 'Not Competition'}),
  activity(7204, {tags: {Competition: 'true'}}),
  activity(7205, {tags: null}),
  activity(7206, {workout_type: 11}),
  activity(7207, {tags: ''}),
  activity(7208, {tags: ['competition']}),
 ]);
 expect((await sync(rider)).body.new).toBe(8);
 const rows = Object.fromEntries((await activities(rider)).map(row => [row.strava_id, row]));
 expect(rows[7201]).toMatchObject({is_indoor: false, is_race: true});
 expect(rows[7202]).toMatchObject({is_indoor: null, is_race: false});
 expect(rows[7203]).toMatchObject({is_indoor: null, is_race: false});
 expect(rows[7204]).toMatchObject({is_indoor: null, is_race: false});
 expect(rows[7205]).toMatchObject({is_indoor: null, is_race: false});
 expect(rows[7206]).toMatchObject({is_indoor: null, is_race: true});
 expect(rows[7207]).toMatchObject({is_indoor: null, is_race: false});
 expect(rows[7208]).toMatchObject({is_indoor: null, is_race: false});
});

test('replaces a Wahoo ride with Strava indoor and race flags', async () => {
 const rider = await register('Cia');
 await connect(rider);
 const createdId = seedRide(rider, {
  name: 'Wahoo Endurance', source: 'wahoo', sport_type: 'Ride', started_at: STARTED_AT,
  duration_seconds: 3600, distance_km: 28, training_load: 40,
 });

 publish([activity(7301, {trainer: true, workout_type: 11, name: 'Morning Loop'})]);
 expect((await sync(rider)).body.updated).toBe(1);
 const replaced = await ride(rider, 7301);
 expect(replaced.id).toBe(createdId);
 expect(replaced).toMatchObject({source: 'strava', name: 'Morning Loop', is_indoor: true, is_race: true});
 expect(await activities(rider)).toHaveLength(1);
});

test('marks indoor cycling, spin, and virtual FIT rides indoors, and leaves a road ride unset @smoke', async () => {
 const rider = await register('Dee');
 const files = [
  ['indoor-cycling.fit', 'indoor_cycling', 0],
  ['spin.fit', 'spin', 5],
  ['virtual.fit', 'virtual_activity', 10],
  ['road.fit', 'road', 15],
 ] as const;
 for (const [filename, subSport, hours] of files) {
  const uploaded = await uploadFit(rider, writeFit(filename, subSport, hours), filename);
  expect(uploaded.status, uploaded.text).toBe(201);
  expect(uploaded.body.status).toBe('imported');
 }
 const rows = Object.fromEntries((await activities(rider)).map(row => [row.name, row]));
 expect(rows['indoor-cycling']).toMatchObject({source: 'fit', sport_type: 'Ride', is_indoor: true, is_race: false});
 expect(rows.spin).toMatchObject({source: 'fit', sport_type: 'Ride', is_indoor: true, is_race: false});
 expect(rows.virtual).toMatchObject({source: 'fit', sport_type: 'VirtualRide', is_indoor: true, is_race: false});
 expect(rows.road).toMatchObject({source: 'fit', sport_type: 'Ride', is_indoor: null, is_race: false});
});

test('the client cannot create a ride or change its indoor and race flags', async () => {
 const rider = await register('Evan');
 const created = await send(rider.ctx, '/api/activities/', {
  name: 'Manual', source: 'fit', sport_type: 'Ride', started_at: '2026-08-01T12:00:00Z',
  duration_seconds: 600, distance_km: 5, training_load: 10,
  is_indoor: true, is_race: true,
 });
 expect(created.status, created.text).toBe(405);
 expect(await activities(rider)).toEqual([]);

 await connect(rider);
 publish([activity(7401, {trainer: true, tags: {Competition: true}})]);
 expect((await sync(rider)).body.new).toBe(1);
 const synced = await ride(rider, 7401);
 const overridden = await send(rider.ctx, `/api/activities/${synced.id}/`, {
  is_indoor: false, is_race: false, name: 'Renamed loop',
 }, 'patch');
 expect(overridden.status, overridden.text).toBe(405);
 expect(await ride(rider, 7401)).toMatchObject({name: synced.name, is_indoor: true, is_race: true});
});

test('defaults a ride with no flags, and a trainer update does not clear the race', async () => {
 const rider = await register('Faye');
 await connect(rider);
 publish([
  activity(7501),
  activity(7502, {trainer: 1, workout_type: '11', tags: [' Competition ', 'Endurance']}),
  activity(7503, {trainer: false, tags: {Competition: true}}),
  activity(7504, {trainer: true, tags: ['Endurance', 'Competition']}),
 ]);
 expect((await sync(rider)).body.new).toBe(4);
 const rows = Object.fromEntries((await activities(rider)).map(row => [row.strava_id, row]));
 expect(rows[7501]).toMatchObject({is_indoor: null, is_race: false});
 expect(rows[7502]).toMatchObject({is_indoor: null, is_race: false});
 expect(rows[7503]).toMatchObject({is_indoor: false, is_race: true});
 expect(rows[7504]).toMatchObject({is_indoor: true, is_race: true});

 publish([activity(7503, {trainer: 1})]);
 expect((await sync(rider)).body.updated).toBe(1);
 expect(await ride(rider, 7503)).toMatchObject({is_indoor: false, is_race: true});

 publish([activity(7503, {trainer: true})]);
 expect((await sync(rider)).body.updated).toBe(1);
 expect(await ride(rider, 7503)).toMatchObject({is_indoor: true, is_race: true});

 publish([activity(7503, {trainer: false})]);
 expect((await sync(rider)).body.updated).toBe(1);
 expect(await ride(rider, 7503)).toMatchObject({is_indoor: false, is_race: true});

 publish([activity(7502, {workout_type: 11})]);
 expect((await sync(rider)).body.updated).toBe(1);
 expect(await ride(rider, 7502)).toMatchObject({is_indoor: null, is_race: true});
});
