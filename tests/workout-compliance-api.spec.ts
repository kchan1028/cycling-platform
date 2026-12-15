// @covers backend/training/services/workout_compliance.py
// @covers backend/training/serializers/__init__.py
// @covers backend/training/views/__init__.py
// @covers backend/training/views/coach.py
// @covers backend/training/services/coaching/persist.py
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync} from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const backendDir = path.resolve(process.cwd(), 'backend');
const PASSWORD = 'Cycle-compliance-9';

type Account = {ctx: APIRequestContext; email: string; name: string};
type Read = {status: number; text: string; body: any};
type Compliance = {state: string; reason: string} | null;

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

async function register(role: 'coach' | 'athlete', name: string): Promise<Account> {
 const email = `${role}.${name}.${Date.now()}.${contexts.length}@example.com`.toLowerCase();
 const ctx = await request.newContext({baseURL});
 contexts.push(ctx);
 const created = await send(ctx, '/api/auth/session/', {
  action: 'register', email, password: PASSWORD, name, role, health_consent: true, birth_year: 1990,
 });
 expect(created.status, created.text).toBe(200);
 expect(created.body.user.email).toBe(email);
 return {ctx, email, name};
}

async function link(coach: Account, athlete: Account) {
 const invited = await send(coach.ctx, '/api/coach/athletes/', {email: athlete.email});
 expect(invited.status, invited.text).toBe(201);
 const mine = await read(await athlete.ctx.get('/api/my-coaches/'));
 expect(mine.status, mine.text).toBe(200);
 const invitation = mine.body.invitations.find((row: {coach_name: string}) => row.coach_name === coach.name);
 expect(invitation, mine.text).toBeTruthy();
 const accepted = await send(athlete.ctx, `/api/my-coaches/${invitation.id}/`, {});
 expect(accepted.status, accepted.text).toBe(200);
}

function seed(email: string): {week_start: string} {
 const stdout = runManage(djangoPython(), ['shell', '-c', [
  'import json, os',
  'from datetime import timedelta',
  'from django.conf import settings',
  'from django.contrib.auth import get_user_model',
  'from django.utils import timezone',
  'from training.models import Activity, Workout',
  'from training.services.challenges import athlete_today',
  'user = get_user_model().objects.get(email=os.environ["RIDER_EMAIL"])',
  'athlete = user.athlete',
  'athlete.timezone = settings.TIME_ZONE',
  'athlete.save(update_fields=["timezone"])',
  'today = athlete_today(athlete)',
  'assert today == timezone.localdate()',
  'past = today - timedelta(days=9)',
  'future = today + timedelta(days=2)',
  'week_start = today - timedelta(days=today.weekday())',
  'def ride(seconds, load):',
  '    return Activity.objects.create(athlete=athlete, name="Ride", sport_type="Ride",',
  '        started_at=timezone.now(), duration_seconds=seconds, training_load=load)',
  'def add(name, day, seconds=None, load=0, **fields):',
  '    Workout.objects.create(athlete=athlete, name=name, scheduled_date=day,',
  '        workout_type=fields.pop("kind", "Endurance"),',
  '        duration_minutes=fields.pop("minutes", 60),',
  '        target_intensity=fields.pop("intensity", 0.7),',
  '        completed_activity=None if seconds is None else ride(seconds, load), **fields)',
  'add("On plan", past, 62 * 60, 50)',
  'add("Partly", past, 40 * 60, 47)',
  'add("Exact seconds", past, 47 * 60 + 31, 49)',
  'add("Off plan", past, 60 * 60, 110)',
  'add("At 80 percent", past, 48 * 60, 49)',
  'add("Under 80 percent", past, 47 * 60, 49)',
  'add("At 50 percent", past, 30 * 60, 49)',
  'add("Under 50 percent", past, 29 * 60, 49)',
  'add("At 120 percent", past, 72 * 60, 49)',
  'add("Over 120 percent", past, 73 * 60, 49)',
  'add("At 150 percent", past, 90 * 60, 49)',
  'add("Over 150 percent", past, 91 * 60, 49)',
  'add("Missed", past)',
  'add("Marked done", past, status="completed")',
  'add("Rest", past, kind="Rest")',
  'add("No measure", past, 30 * 60, 0, minutes=0, intensity=0)',
  'add("Strength", past, 44 * 60, 300, minutes=45, kind="Strength")',
  'add("Today open", today)',
  'add("Today ridden", today, 60 * 60, 49)',
  'add("Future done", future, status="completed")',
  'add("Future ridden", future, 60 * 60, 49)',
  'add("Draft", past, is_draft=True)',
  'add("Week partly", week_start, 40 * 60, 47)',
  'print("SEEDED " + json.dumps({"week_start": week_start.isoformat()}))',
 ].join('\n')], {...serverEnv, RIDER_EMAIL: email});
 const line = stdout.split('\n').find(row => row.startsWith('SEEDED '));
 if (!line) throw new Error(`seed did not report the week\n${stdout}`);
 return JSON.parse(line.slice('SEEDED '.length));
}

function byName(rows: any[], name: string) {
 const matches = rows.filter(row => row.name === name);
 expect(matches, name).toHaveLength(1);
 return matches[0];
}

const load = (minutes: number, of: number, percent: number) =>
 `training load ${minutes} of ${of} planned (${percent}%)`;

test.beforeAll(async () => {
 test.setTimeout(180_000);
 const port = await freePort();
 baseURL = `http://127.0.0.1:${port}`;
 dbFile = path.join('/tmp', `workout-compliance-${process.pid}.sqlite3`);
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

test('grades time and load, and the coach week sees the same judgement', async () => {
 test.setTimeout(60_000);
 const rider = await register('athlete', 'Ada');
 const seeded = seed(rider.email);
 const coach = await register('coach', 'Kim');
 await link(coach, rider);

 const listed = await read(await rider.ctx.get('/api/workouts/'));
 expect(listed.status, listed.text).toBe(200);
 const mine = listed.body as any[];
 const compliance = (name: string): Compliance => byName(mine, name).compliance;

 const timeAndLoad = (time: string, loadText: string) => `${time}; ${loadText}.`;
 expect(compliance('On plan')).toEqual({
  state: 'on_plan',
  reason: timeAndLoad('62 of 60 planned minutes (103%)', load(50, 49, 102)),
 });
 expect(compliance('Partly')).toEqual({
  state: 'partly',
  reason: timeAndLoad('40 of 60 planned minutes (67%)', load(47, 49, 96)),
 });
 // 47 min 31 s of 60 is under 80% even though the words round to 48 minutes.
 expect(compliance('Exact seconds')).toEqual({
  state: 'partly',
  reason: timeAndLoad('48 of 60 planned minutes (79%)', load(49, 49, 100)),
 });
 expect(compliance('Off plan')).toEqual({
  state: 'off_plan',
  reason: timeAndLoad('60 of 60 planned minutes (100%)', load(110, 49, 224)),
 });
 expect(compliance('At 80 percent').state).toBe('on_plan');
 expect(compliance('Under 80 percent').state).toBe('partly');
 expect(compliance('At 120 percent').state).toBe('on_plan');
 expect(compliance('Over 120 percent').state).toBe('partly');
 expect(compliance('At 50 percent').state).toBe('partly');
 expect(compliance('Under 50 percent').state).toBe('off_plan');
 expect(compliance('At 150 percent').state).toBe('partly');
 expect(compliance('Over 150 percent').state).toBe('off_plan');
 expect(compliance('At 80 percent').reason).toContain('48 of 60 planned minutes (80%)');
 expect(compliance('Under 50 percent').reason).toContain('29 of 60 planned minutes (48%)');
 expect(compliance('Over 150 percent').reason).toContain('91 of 60 planned minutes (152%)');

 expect(compliance('Missed')).toEqual({state: 'missed', reason: 'No ride was recorded for this workout.'});
 expect(compliance('Marked done')).toEqual({state: 'done', reason: 'Marked done, with no recorded ride to compare.'});
 expect(compliance('No measure')).toEqual({state: 'done', reason: 'Ridden; the plan has no time or load to compare.'});
 expect(compliance('Rest')).toBeNull();
 expect(compliance('Today open')).toBeNull();
 expect(compliance('Today ridden').state).toBe('on_plan');
 expect(compliance('Future done')).toBeNull();
 expect(compliance('Future ridden')).toBeNull();
 expect(mine.find(row => row.name === 'Draft')).toBeUndefined();

 const strength = compliance('Strength');
 expect(strength.state).toBe('on_plan');
 expect(strength.reason).toBe('44 of 45 planned minutes (98%).');
 expect(strength.reason).not.toContain('load');

 const athlete = await read(await rider.ctx.get('/api/athletes/'));
 expect(athlete.status, athlete.text).toBe(200);
 const coached = await read(await coach.ctx.get(`/api/coach/athletes/${athlete.body[0].id}/workouts/`));
 expect(coached.status, coached.text).toBe(200);
 const theirs = coached.body.workouts as any[];
 for (const workout of mine) {
  expect(byName(theirs, workout.name).compliance).toEqual(workout.compliance);
 }
 expect(byName(theirs, 'Draft').compliance).toBeNull();

 const week = await read(await rider.ctx.get(`/api/training-week/?start=${seeded.week_start}`));
 expect(week.status, week.text).toBe(200);
 const scheduled = week.body.scheduled as any[];
 const weekPartly = scheduled.find(row => row.title === 'Week partly');
 expect(weekPartly, week.text).toBeTruthy();
 expect(weekPartly.compliance).toEqual(compliance('Week partly'));
 expect(compliance('Week partly')).toEqual({
  state: 'partly',
  reason: timeAndLoad('40 of 60 planned minutes (67%)', load(47, 49, 96)),
 });
 const weekOpen = scheduled.find(row => row.title === 'Today open');
 expect(weekOpen, week.text).toBeTruthy();
 expect(weekOpen.compliance).toBeNull();
});
