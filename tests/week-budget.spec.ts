// @covers backend/training/services/coaching/budget.py
// @covers backend/training/services/coaching/planner.py
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync} from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const backendDir = path.resolve(process.cwd(), 'backend');
const PASSWORD = 'Cycle-week-budget-9';
// Monday. History is seeded in the eight weeks before this.
const WEEK = '2026-12-14';

type Account = {ctx: APIRequestContext; email: string};
type Read = {status: number; text: string; body: any};
type Session = {
 date: string;
 workout_type: string;
 session_type: string | null;
 duration_minutes: number;
 source: string;
 why: string;
};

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

function seedHistory(email: string, kind: 'steady' | 'short') {
 const script = [
  'import os',
  'from datetime import datetime, time, timedelta',
  'from django.contrib.auth import get_user_model',
  'from django.utils import timezone',
  'from training.models import Activity',
  'WEEK = datetime(2026, 12, 14).date()',
  'user = get_user_model().objects.get(email=os.environ["RIDER_EMAIL"])',
  'athlete = user.athlete',
  'athlete.ftp = 275',
  'athlete.performance_data_confirmed = True',
  'athlete.training_zones = {"source": "strava", "ftp": 275, "ftp_is_estimated": False,',
  ' "hr_zones": [[0, 132], [133, 164], [165, 181], [182, 197], [198, None]], "hr_zone_source": "strava"}',
  'athlete.save()',
  'def add(day, minutes, name="Ride", effort=40, hr=140, watts=170, cadence=88, bests=None):',
  '    Activity.objects.create(athlete=athlete, name=name, sport_type="Ride",',
  '        started_at=timezone.make_aware(datetime.combine(day, time(9))),',
  '        duration_seconds=minutes * 60, distance_km=minutes * 0.45, elevation_m=200,',
  '        avg_power=watts, avg_hr=hr, avg_cadence=cadence, relative_effort=effort, power_bests=bests)',
  `kind = ${JSON.stringify(kind)}`,
  'if kind == "steady":',
  '    for week in range(1, 9):',
  '        base = WEEK - timedelta(days=7 * week)',
  '        add(base + timedelta(days=1), 60)',
  '        add(base + timedelta(days=3), 75, name="Tempo 2x12", effort=90, hr=158, watts=210, bests={"5min": 320, "20min": 262})',
  '        add(base + timedelta(days=5), 150, effort=110, hr=145, watts=180, cadence=86)',
  '        add(base + timedelta(days=6), 90, effort=60, hr=138, watts=165, cadence=87)',
  'else:',
  '    for day in range(1, 57):',
  '        if day % 7 in (0, 3):',
  '            continue',
  '        for _ in range(2):',
  '            add(WEEK - timedelta(days=day), 60, effort=50, hr=135, watts=150)',
 ].join('\n');
 runManage(djangoPython(), ['shell', '-c', script], {...serverEnv, RIDER_EMAIL: email});
}

type Choices = {
 focus?: string;
 hours?: number | null;
 long_day?: number | null;
 ride_days?: number[];
 rest_days?: number[];
 starting_point?: {longest_minutes: number; rides_per_week: number; ride_minutes: number};
};

async function generate(account: Account, choices: Choices) {
 const response = await send(account.ctx, '/api/training-week/generate/', {
  start: WEEK,
  preferences: {
   rest_days: choices.rest_days ?? [],
   ride_days: choices.ride_days ?? [],
   strength_per_week: 0,
   focus: choices.focus ?? 'auto',
   hours: choices.hours ?? null,
   long_day: choices.long_day ?? null,
   ...(choices.starting_point ? {starting_point: choices.starting_point} : {}),
  },
 });
 expect(response.status, response.text).toBe(200);
 return response.body.week;
}

function weekday(iso: string): number {
 return Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${WEEK}T00:00:00Z`)) / 86_400_000);
}

function generatedRides(week: {days: {sessions: Session[]}[]}): Session[] {
 return week.days.flatMap(day => day.sessions).filter(session =>
  session.source === 'generated' && session.workout_type !== 'Rest' && session.workout_type !== 'Strength');
}

function minutes(sessions: Session[]): number {
 return sessions.reduce((total, session) => total + session.duration_minutes, 0);
}

test.beforeAll(async () => {
 test.setTimeout(180_000);
 const port = await freePort();
 baseURL = `http://127.0.0.1:${port}`;
 dbFile = path.join('/tmp', `week-budget-${process.pid}.sqlite3`);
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

test('a week the rider did not shape still keeps the long ride the longest @smoke', async () => {
 // Two 60-minute rides and no hours or long-ride day: the long ride used to
 // come out at 45 min beside a 75-minute easy ride, while the week's time stayed 120.
 const rider = await register('Kay');
 const rides = generatedRides(await generate(rider, {
  starting_point: {longest_minutes: 75, rides_per_week: 2, ride_minutes: 60},
 }));
 const long = rides.filter(session => session.why.startsWith('Longest ride of the week'));
 expect(rides).toHaveLength(2);
 expect(long).toHaveLength(1);
 expect(long[0].duration_minutes).toBe(Math.max(...rides.map(session => session.duration_minutes)));
 expect(minutes(rides)).toBe(120);
});

test('decimal hours set the week to that many minutes and the rides stay inside them @smoke', async () => {
 const rider = await register('Ada');
 seedHistory(rider.email, 'steady');
 const week = await generate(rider, {hours: 2.05});
 const rides = generatedRides(week);
 expect(week.analysis.target_minutes).toBe(123);
 expect(rides.length).toBeGreaterThan(0);
 expect(minutes(rides)).toBeLessThanOrEqual(123);
});

test('a short week drops easy rides, and a slightly longer one shortens the long ride instead @smoke', async () => {
 const rider = await register('Bo');
 seedHistory(rider.email, 'steady');
 const tight = generatedRides(await generate(rider, {
  focus: 'easy', hours: 1, ride_days: [1, 2, 3, 4, 5, 6],
 }));
 expect(tight.length).toBeGreaterThan(0);
 expect(tight.length).toBeLessThan(6);
 expect(minutes(tight)).toBeLessThanOrEqual(60);

 const kept = generatedRides(await generate(rider, {
  focus: 'easy', hours: 2, ride_days: [1, 3, 5, 6], long_day: 5,
 }));
 const byDay = Object.fromEntries(kept.map(session => [weekday(session.date), session.duration_minutes]));
 expect(Object.keys(byDay).map(Number).sort((a, b) => a - b)).toEqual([1, 3, 5, 6]);
 expect(minutes(kept)).toBeLessThanOrEqual(120);
 expect(byDay[5]).toBeGreaterThanOrEqual(Math.max(byDay[1], byDay[3], byDay[6]));
});

test('a week too small for both keeps the long ride and eases the hard session', async () => {
 const rider = await register('Cam');
 seedHistory(rider.email, 'steady');
 const tight = generatedRides(await generate(rider, {ride_days: [2, 6], long_day: 6, hours: 2}));
 const tightByDay = Object.fromEntries(tight.map(session => [weekday(session.date), session]));
 expect(tightByDay[2].session_type).toBe('endurance');
 expect(tightByDay[6].duration_minutes).toBeGreaterThanOrEqual(tightByDay[2].duration_minutes);

 const open = generatedRides(await generate(rider, {ride_days: [2, 6], long_day: 6, hours: null}));
 expect(open.map(session => session.session_type)).toContain('threshold');
});

test('recent short rides keep the hard session until the hours, not history, make the long ride short', async () => {
 const rider = await register('Dee');
 seedHistory(rider.email, 'short');
 const kept = generatedRides(await generate(rider, {
  focus: 'build', ride_days: [2, 6], long_day: 6, hours: 2.5,
 }));
 expect(kept.map(session => session.session_type)).toContain('threshold');

 const eased = generatedRides(await generate(rider, {
  focus: 'build', ride_days: [2, 6], long_day: 6, hours: 1.75,
 }));
 expect(eased.map(session => session.session_type)).not.toContain('threshold');
 const byDay = Object.fromEntries(eased.map(session => [weekday(session.date), session.duration_minutes]));
 expect(byDay[6]).toBeGreaterThanOrEqual(byDay[2]);
});

test('the rider\'s own ride comes off the exact hours before new rides are planned', async () => {
 const rider = await register('Eve');
 seedHistory(rider.email, 'steady');
 const owned = await send(rider.ctx, '/api/workouts/', {
  scheduled_date: WEEK, name: 'Own ride', workout_type: 'Endurance',
  duration_minutes: 40, target_intensity: 0.65, status: 'planned', notes: '',
 });
 expect(owned.status, owned.text).toBe(201);

 const week = await generate(rider, {hours: 2.6, ride_days: [2, 5]});
 const rides = generatedRides(week);
 // 2.6 h is 156 minutes. A 2-hour cap would leave 80 after this ride.
 expect(minutes(rides)).toBeGreaterThan(80);
 expect(minutes(rides)).toBeLessThanOrEqual(116);
 expect(rides.some(session => weekday(session.date) === 0)).toBe(false);
 const monday = week.days[0].sessions as Session[];
 expect(monday).toContainEqual(expect.objectContaining({source: 'manual', duration_minutes: 40}));
});

test('an hours limit above recent volume leaves the week unchanged', async () => {
 const rider = await register('Fay');
 seedHistory(rider.email, 'steady');
 const shape = async (hours: number | null) => generatedRides(await generate(rider, {
  focus: 'easy', ride_days: [1, 5], hours,
 })).map(session => [session.date, session.session_type, session.duration_minutes]);
 expect(await shape(30)).toEqual(await shape(null));
});

test('easy time moves onto the long ride so a hard session still fits', async () => {
 const rider = await register('Gil');
 seedHistory(rider.email, 'steady');
 const open = generatedRides(await generate(rider, {ride_days: [2, 5, 6], long_day: 5, hours: 3}));
 const openByDay = Object.fromEntries(open.map(session => [weekday(session.date), session]));
 expect(openByDay[2].session_type).toBe('threshold');
 expect(openByDay[5].duration_minutes).toBeGreaterThanOrEqual(openByDay[2].duration_minutes);
 expect(minutes(open)).toBeLessThanOrEqual(180);

 // Half an hour less: the easy day goes before the hard session does.
 const tight = generatedRides(await generate(rider, {ride_days: [2, 5, 6], long_day: 5, hours: 2.5}));
 const tightByDay = Object.fromEntries(tight.map(session => [weekday(session.date), session]));
 expect(tightByDay[2].session_type).toBe('threshold');
 expect(tightByDay[5].duration_minutes).toBeGreaterThanOrEqual(tightByDay[2].duration_minutes);
 expect(minutes(tight)).toBeLessThanOrEqual(150);
 expect(tight.length).toBeLessThan(open.length);
});

test('the day after a history-capped long ride is not longer than it', async () => {
 const rider = await register('Hal');
 seedHistory(rider.email, 'short');
 const rides = generatedRides(await generate(rider, {ride_days: [2, 5, 6], long_day: 5}));
 const byDay = Object.fromEntries(rides.map(session => [weekday(session.date), session.duration_minutes]));
 expect(byDay[5]).toBeGreaterThan(0);
 expect(byDay[6]).toBeLessThanOrEqual(byDay[5]);
});

test('shortening the long ride is tried again after a day is dropped', async () => {
 const rider = await register('Ian');
 seedHistory(rider.email, 'steady');
 const rides = generatedRides(await generate(rider, {
  focus: 'easy', hours: 2, ride_days: [0, 1, 2, 5, 6], long_day: 5,
 }));
 const byDay = Object.fromEntries(rides.map(session => [weekday(session.date), session.duration_minutes]));
 expect(rides.length).toBe(4);
 expect(minutes(rides)).toBeLessThanOrEqual(120);
 expect(byDay[5]).toBeGreaterThanOrEqual(Math.max(...Object.values(byDay)));
});

test('an hour already half ridden still plans a ride inside what is left', async () => {
 const rider = await register('Jo');
 seedHistory(rider.email, 'steady');
 const owned = await send(rider.ctx, '/api/workouts/', {
  scheduled_date: WEEK, name: 'Own ride', workout_type: 'Endurance',
  duration_minutes: 30, target_intensity: 0.65, status: 'planned', notes: '',
 });
 expect(owned.status, owned.text).toBe(201);

 const rides = generatedRides(await generate(rider, {hours: 1, ride_days: [2, 5], long_day: 5}));
 expect(rides.length).toBeGreaterThan(0);
 expect(minutes(rides)).toBeLessThanOrEqual(30);
 expect(rides.some(session => weekday(session.date) === 0)).toBe(false);
});
