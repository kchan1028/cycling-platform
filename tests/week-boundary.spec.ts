// @covers backend/training/views/training_week.py
// @covers backend/training/views/coach.py
// @covers backend/training/views/account.py
// @covers backend/training/views/__init__.py
// @covers backend/training/services/coaching/season_plan.py
// @covers backend/training/services/race_calendar.py
// @covers backend/training/services/challenges.py
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync} from 'node:fs';
import net from 'node:net';
import path from 'node:path';

// 05:00 UTC on Monday 14 Dec 2026 is still 23:00 Sunday in America/Chicago,
// Django's default TIME_ZONE (settings.py does not set one). A rider with no
// zone is already on Monday; a Los Angeles rider is still on Sunday.
const FROZEN_UTC = '2026-12-14T05:00:00+00:00';
const SERVER_WEEK = '2026-12-07';
const RIDER_WEEK = '2026-12-14';
const SUNDAY = '2026-12-13';
const MONDAY = '2026-12-14';
const MIDWEEK = '2026-12-16';

const backendDir = path.resolve(process.cwd(), 'backend');
const stubDir = path.resolve(process.cwd(), 'tests/support/week-boundary');
const PASSWORD = 'Cycle-week-boundary-9';

type Account = {ctx: APIRequestContext; email: string; name: string};
type Read = {status: number; text: string; body: any};
type PlanShape = {title: string; weeks: {week_start: string; races: string[]}[]};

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

function runManage(python: string, args: string[], env: NodeJS.ProcessEnv): string {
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

async function send(ctx: APIRequestContext, method: 'POST' | 'PUT', pathname: string, data?: unknown): Promise<Read> {
 const session = await read(await ctx.get('/api/auth/session/'));
 expect(session.status, session.text).toBe(200);
 const headers = {Origin: baseURL, Referer: `${baseURL}/`, 'X-CSRFToken': session.body.csrf_token};
 const response = method === 'POST' ? await ctx.post(pathname, {data, headers}) : await ctx.put(pathname, {data, headers});
 return read(response);
}

async function register(role: 'coach' | 'athlete', name: string): Promise<Account> {
 const email = `${role}.${name}.${Date.now()}.${contexts.length}@example.com`.toLowerCase().replace(/[^a-z0-9.@]/g, '');
 const ctx = await request.newContext({baseURL});
 contexts.push(ctx);
 const created = await send(ctx, 'POST', '/api/auth/session/', {
  action: 'register', email, password: PASSWORD, name, role, health_consent: true, birth_year: 1990,
 });
 expect(created.status, created.text).toBe(200);
 expect(created.body.user.email).toBe(email);
 return {ctx, email, name};
}

async function link(coach: Account, athlete: Account): Promise<number> {
 const invited = await send(coach.ctx, 'POST', '/api/coach/athletes/', {email: athlete.email});
 expect(invited.status, invited.text).toBe(201);
 const mine = await read(await athlete.ctx.get('/api/my-coaches/'));
 expect(mine.status, mine.text).toBe(200);
 const invitation = mine.body.invitations.find((row: {coach_name: string}) => row.coach_name === coach.name);
 expect(invitation, mine.text).toBeTruthy();
 const accepted = await send(athlete.ctx, 'POST', `/api/my-coaches/${invitation.id}/`, {});
 expect(accepted.status, accepted.text).toBe(200);
 return invited.body.athlete_id as number;
}

async function rememberZone(account: Account, timezone: string): Promise<{timezone: string; today: string}> {
 const saved = await send(account.ctx, 'POST', '/api/account/timezone/default/', {timezone});
 expect(saved.status, saved.text).toBe(200);
 return saved.body;
}

async function addRace(account: Account, title: string, eventDate: string): Promise<void> {
 const created = await send(account.ctx, 'POST', '/api/events/', {
  title, event_type: 'race', event_date: eventDate, priority: 'A',
 });
 expect(created.status, created.text).toBe(201);
}

async function seasonPlan(ctx: APIRequestContext, athleteId?: number): Promise<PlanShape> {
 const pathname = athleteId == null ? '/api/season-plan/' : `/api/coach/athletes/${athleteId}/season-plan/`;
 const response = await read(await ctx.get(pathname));
 expect(response.status, response.text).toBe(200);
 expect(response.body.truncated).toBe(false);
 expect(response.body.race?.title).toEqual(expect.any(String));
 return {
  title: response.body.race.title,
  weeks: response.body.weeks.map((week: {week_start: string; races: {title: string}[]}) => ({
   week_start: week.week_start,
   races: week.races.map(race => race.title),
  })),
 };
}

function seedRatedRides(email: string): {sunday: number; monday: number} {
 const code = [
  'import os',
  'from datetime import datetime, timezone',
  'from django.contrib.auth import get_user_model',
  'from training.models import Activity, Workout',
  'athlete = get_user_model().objects.get(email=os.environ["RIDER_EMAIL"]).athlete',
  'sunday = Activity.objects.create(athlete=athlete, name="Sunday spin", sport_type="Ride", duration_seconds=3600,',
  ' started_at=datetime(2026, 12, 13, 18, 0, tzinfo=timezone.utc))',
  'monday = Activity.objects.create(athlete=athlete, name="Monday hills", sport_type="Ride", duration_seconds=3600,',
  ' started_at=datetime(2026, 12, 14, 16, 0, tzinfo=timezone.utc))',
  'Workout.objects.create(athlete=athlete, name="Sunday spin", workout_type="Endurance", status="completed",',
  ' scheduled_date="2026-12-13", duration_minutes=60, completed_activity=sunday)',
  'Workout.objects.create(athlete=athlete, name="Monday hills", workout_type="VO2", status="completed",',
  ' scheduled_date="2026-12-14", duration_minutes=60, completed_activity=monday)',
  'print("SEEDED", sunday.pk, monday.pk)',
 ].join('\n');
 const out = runManage(djangoPython(), ['shell', '-c', code], {...serverEnv, RIDER_EMAIL: email});
 const line = out.split('\n').find(row => row.startsWith('SEEDED '));
 if (!line) throw new Error(`could not seed rides\n${out}`);
 const [, sunday, monday] = line.split(' ');
 return {sunday: Number(sunday), monday: Number(monday)};
}

test.beforeAll(async () => {
 test.setTimeout(180_000);
 const port = await freePort();
 baseURL = `http://127.0.0.1:${port}`;
 dbFile = path.join('/tmp', `week-boundary-${process.pid}.sqlite3`);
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
  E2E_FROZEN_UTC: FROZEN_UTC,
  PYTHONPATH: [stubDir, process.env.PYTHONPATH].filter(Boolean).join(path.delimiter),
 };
 runManage(python, ['migrate', '--verbosity', '0'], serverEnv);
 runManage(python, ['createcachetable'], serverEnv);
 const clock = runManage(python, ['shell', '-c', [
  'from django.utils import timezone',
  'print("CLOCK", timezone.get_current_timezone_name(), timezone.localdate().isoformat(), timezone.now().isoformat())',
 ].join('\n')], serverEnv);
 const line = clock.split('\n').find(row => row.startsWith('CLOCK '));
 if (line !== `CLOCK America/Chicago ${SUNDAY} ${FROZEN_UTC}`) {
  throw new Error(`expected a frozen Sunday night in America/Chicago\n${clock}`);
 }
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

test('a season follows the rider\'s day when the server is still on Sunday @smoke', async () => {
 test.setTimeout(60_000);
 const coach = await register('coach', 'Coach Kim');
 const ada = await register('athlete', 'Ada');
 const bea = await register('athlete', 'Bea');
 const adaId = await link(coach, ada);
 const beaId = await link(coach, bea);
 expect(await rememberZone(ada, '')).toEqual({timezone: '', today: MONDAY});
 expect(await rememberZone(bea, 'America/Los_Angeles')).toEqual({timezone: 'America/Los_Angeles', today: SUNDAY});
 for (const rider of [ada, bea]) {
  await addRace(rider, 'Sunday Crit', SUNDAY);
  await addRace(rider, 'Midweek', MIDWEEK);
 }

 const adaPlan = {
  title: 'Midweek',
  weeks: [{week_start: RIDER_WEEK, races: ['Midweek']}],
 };
 const beaPlan = {
  title: 'Sunday Crit',
  weeks: [{week_start: SERVER_WEEK, races: ['Sunday Crit']}],
 };
 expect(await seasonPlan(ada.ctx)).toEqual(adaPlan);
 expect(await seasonPlan(coach.ctx, adaId)).toEqual(adaPlan);
 expect(await seasonPlan(bea.ctx)).toEqual(beaPlan);
 expect(await seasonPlan(coach.ctx, beaId)).toEqual(beaPlan);
});

test('the roster stays on the server\'s week until the coach asks for the rider\'s day @smoke', async () => {
 test.setTimeout(60_000);
 const coach = await register('coach', 'Coach Kim');
 const ada = await register('athlete', 'Ada');
 await link(coach, ada);
 expect(await rememberZone(ada, '')).toEqual({timezone: '', today: MONDAY});
 const rides = seedRatedRides(ada.email);
 const sunday = await send(ada.ctx, 'PUT', `/api/activities/${rides.sunday}/feel/`, {rpe: 6, comment: 'Easy'});
 const monday = await send(ada.ctx, 'PUT', `/api/activities/${rides.monday}/feel/`, {rpe: 9, comment: 'Cooked'});
 expect(sunday.body).toEqual({rpe: 6, rider_comment: 'Easy'});
 expect(monday.body).toEqual({rpe: 9, rider_comment: 'Cooked'});

 const serverWeek = await read(await coach.ctx.get('/api/coach/roster/'));
 expect(serverWeek.status, serverWeek.text).toBe(200);
 expect(serverWeek.body.week_start).toBe(SERVER_WEEK);
 expect(serverWeek.body.week_end).toBe(SUNDAY);
 const onSunday = serverWeek.body.athletes.find((row: {athlete: {name: string}}) => row.athlete.name === 'Ada');
 expect(onSunday.sessions.map((session: {date: string; feel: unknown}) => ({date: session.date, feel: session.feel}))).toEqual([
  {date: SUNDAY, feel: {rpe: 6, comment: 'Easy'}},
 ]);

 const riderWeek = await read(await coach.ctx.get(`/api/coach/roster/?start=${MONDAY}`));
 expect(riderWeek.status, riderWeek.text).toBe(200);
 expect(riderWeek.body.week_start).toBe(RIDER_WEEK);
 expect(riderWeek.body.week_end).toBe('2026-12-20');
 const onMonday = riderWeek.body.athletes.find((row: {athlete: {name: string}}) => row.athlete.name === 'Ada');
 expect(onMonday.sessions.map((session: {date: string; feel: unknown}) => ({date: session.date, feel: session.feel}))).toEqual([
  {date: MONDAY, feel: {rpe: 9, comment: 'Cooked'}},
 ]);
});
