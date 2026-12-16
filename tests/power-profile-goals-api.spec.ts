// @covers backend/training/services/goals.py
// @covers backend/training/services/goal_suggestion.py
// @covers backend/training/services/analysis_rules.py
// @covers backend/training/services/power_profile.py
// @covers backend/training/services/coaching/planner.py
// @covers backend/training/services/coaching/persist.py
// @covers backend/training/serializers/__init__.py
// @covers backend/training/views/goals.py
// @covers backend/training/views/profile_shape.py
// @covers backend/training/urls.py
// @covers backend/training/models/goals.py
// @covers backend/training/migrations/0080_power_profile_goals.py
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync} from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const backendDir = path.resolve(process.cwd(), 'backend');
const PASSWORD = 'Cycle-power-goal-9';

type Account = {ctx: APIRequestContext; email: string; name: string};
type Read = {status: number; text: string; body: any};
type Ride = {daysAgo: number; watts: number; seconds: number};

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

function shell(email: string, lines: string[]) {
 runManage(djangoPython(), ['shell', '-c', [
  'import os',
  'from django.contrib.auth import get_user_model',
  'user = get_user_model().objects.get(email=os.environ["RIDER_EMAIL"])',
  'athlete = user.athlete',
  ...lines,
 ].join('\n')], {...serverEnv, RIDER_EMAIL: email});
}

function seedRides(email: string, rides: Ride[], extra: string[] = []) {
 const creates = rides.map(ride =>
  `Activity.objects.create(athlete=athlete, sport_type="Ride", duration_seconds=3600, avg_power_source="measured", started_at=now - timedelta(days=${ride.daysAgo}), best_efforts={"power": {"${ride.seconds}": {"value": ${ride.watts}}}})`);
 shell(email, [
  'from datetime import timedelta',
  'from django.utils import timezone',
  'from training.models import Activity, AthleteSetting',
  'athlete.timezone = "UTC"',
  'athlete.performance_data_confirmed = True',
  'athlete.weight_kg = 68',
  'athlete.save(update_fields=["timezone", "performance_data_confirmed", "weight_kg"])',
  'Activity.objects.filter(athlete=athlete).delete()',
  'AthleteSetting.objects.filter(athlete=athlete).delete()',
  'now = timezone.now()',
  ...creates,
  ...extra,
 ]);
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

async function register(name: string, role: 'athlete' | 'coach' = 'athlete'): Promise<Account> {
 const email = `${role}.${name}.${Date.now()}.${contexts.length}@example.com`.toLowerCase();
 const ctx = await request.newContext({baseURL});
 contexts.push(ctx);
 const created = await send(ctx, 'POST', '/api/auth/session/', {
  action: 'register', email, password: PASSWORD, name, role, health_consent: true, birth_year: 1990,
 });
 expect(created.status, created.text).toBe(200);
 return {ctx, email, name};
}

function seedEfforts(email: string, rides: {daysAgo: number; efforts: Record<number, number>}[], extra: string[] = []) {
 const creates = rides.map(ride => {
  const power = Object.entries(ride.efforts).map(([seconds, watts]) => `"${seconds}": {"value": ${watts}}`).join(', ');
  return `Activity.objects.create(athlete=athlete, sport_type="Ride", duration_seconds=3600, avg_power_source="measured", started_at=now - timedelta(days=${ride.daysAgo}), best_efforts={"power": {${power}}})`;
 });
 shell(email, [
  'from datetime import timedelta',
  'from django.utils import timezone',
  'from training.models import Activity, AthleteSetting',
  'athlete.timezone = "UTC"',
  'athlete.performance_data_confirmed = True',
  'athlete.weight_kg = 70',
  'athlete.save(update_fields=["timezone", "performance_data_confirmed", "weight_kg"])',
  'Activity.objects.filter(athlete=athlete).delete()',
  'AthleteSetting.objects.filter(athlete=athlete).delete()',
  'AthleteSetting.objects.create(athlete=athlete, field="weight_kg", value=70, effective_at=None)',
  'now = timezone.now()',
  ...creates,
  ...extra,
 ]);
}

const limiterRides = [
 {daysAgo: 3, efforts: {5: 900, 60: 480}},
 {daysAgo: 5, efforts: {300: 340, 1200: 300}},
 {daysAgo: 8, efforts: {1200: 250}},
];

async function goalOf(account: Account): Promise<Read> {
 const response = await read(await account.ctx.get('/api/goal/'));
 expect(response.status, response.text).toBe(200);
 return response;
}

function plusDays(iso: string, days: number): string {
 const [year, month, day] = iso.split('-').map(Number);
 const date = new Date(Date.UTC(year, month - 1, day));
 date.setUTCDate(date.getUTCDate() + days);
 return date.toISOString().slice(0, 10);
}

async function putGoal(account: Account, fields: Record<string, unknown>): Promise<Read> {
 const current = await goalOf(account);
 return send(account.ctx, 'PUT', '/api/goal/', {
  metric: 'p300', target: 340, target_date: plusDays(current.body.today, 90), revision: null, ...fields,
 });
}

test.beforeAll(async () => {
 test.setTimeout(180_000);
 const port = await freePort();
 baseURL = `http://127.0.0.1:${port}`;
 dbFile = path.join('/tmp', `power-profile-goals-${process.pid}.sqlite3`);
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
  } catch { /* not accepting connections yet */ }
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

test('best power is the best effort for that duration in the last 90 days @smoke', async () => {
 test.setTimeout(60_000);
 const rider = await register('Ada');
 seedRides(rider.email, [
  {daysAgo: 95, watts: 500, seconds: 300},
  {daysAgo: 10, watts: 320, seconds: 300},
  {daysAgo: 5, watts: 900, seconds: 5},
 ]);
 const saved = await putGoal(rider, {metric: 'p300', target: 340});
 expect(saved.status, saved.text).toBe(200);
 expect(saved.body.goal.metric).toBe('p300');
 expect(saved.body.goal.target).toBe(340);
 expect(saved.body.current).toBe(320);
 expect(saved.body.points.some((point: {value: number | null}) => point.value === 500)).toBe(true);
});

test('best W/kg divides each ride by the weight on its date', async () => {
 test.setTimeout(60_000);
 const rider = await register('Bea');
 seedRides(rider.email, [
  {daysAgo: 120, watts: 5000, seconds: 300},
  {daysAgo: 75, watts: 350, seconds: 300},
  {daysAgo: 3, watts: 346, seconds: 300},
  {daysAgo: 2, watts: 0, seconds: 300},
  {daysAgo: 1, watts: 300, seconds: 300},
 ], [
  'AthleteSetting.objects.create(athlete=athlete, field="weight_kg", value=70, effective_at=now - timedelta(days=80))',
  'AthleteSetting.objects.create(athlete=athlete, field="weight_kg", value=68, effective_at=now - timedelta(days=15))',
 ]);
 const saved = await putGoal(rider, {metric: 'w300', target: 5.5});
 expect(saved.status, saved.text).toBe(200);
 expect(saved.body.goal.metric).toBe('w300');
 expect(saved.body.goal.target).toBe(5.5);
 expect(saved.body.current).toBe(5.09);
 expect(saved.body.points.some((point: {value: number | null}) => point.value === 5)).toBe(true);
 // A later, easier ride stays under the best, and a ride from before any weight is not divided by a later one.
 expect(saved.body.points.every((point: {value: number | null}) => point.value === null || point.value <= 5.09)).toBe(true);
});

test('best W/kg needs a confirmed weight and best watts does not', async () => {
 test.setTimeout(60_000);
 const rider = await register('Cam');
 seedRides(rider.email, [{daysAgo: 2, watts: 346, seconds: 300}]);
 shell(rider.email, [
  'athlete.performance_data_confirmed = False',
  'athlete.save(update_fields=["performance_data_confirmed"])',
 ]);
 const perKg = await putGoal(rider, {metric: 'w300', target: 5.5});
 expect(perKg.status, perKg.text).toBe(200);
 expect(perKg.body.status).toBe('too_little_data');
 expect(perKg.body.reason).toBe('unconfirmed');
 expect(perKg.body.current).toBeNull();

 const watts = await putGoal(rider, {metric: 'p300', target: 400, revision: perKg.body.goal.revision});
 expect(watts.status, watts.text).toBe(200);
 expect(watts.body.current).toBe(346);
 expect(watts.body.status).toBe('too_little_data');
 expect(watts.body.reason).toBe('few_points');
});

test('a best power goal is reached only by an effort on or before the target date', async () => {
 test.setTimeout(60_000);
 const rider = await register('Dee');
 shell(rider.email, ['athlete.timezone = "UTC"', 'athlete.save(update_fields=["timezone"])']);
 const saved = await putGoal(rider, {metric: 'p5', target: 1200});
 expect(saved.status, saved.text).toBe(200);
 shell(rider.email, [
  'from datetime import timedelta',
  'from django.utils import timezone',
  'from training.models import Activity, PerformanceGoal',
  'now = timezone.now()',
  'goal = athlete.performance_goal',
  'PerformanceGoal.objects.filter(pk=goal.pk).update(updated_at=now - timedelta(days=3), target_date=(now + timedelta(days=2)).date())',
  'Activity.objects.create(athlete=athlete, sport_type="Ride", duration_seconds=60, avg_power_source="measured", started_at=now - timedelta(days=1), best_efforts={"power": {"5": {"value": 1210}}})',
 ]);
 const reached = await goalOf(rider);
 expect(reached.body.status).toBe('reached');
 expect(reached.body.current).toBe(1210);

 shell(rider.email, [
  'from datetime import timedelta',
  'from django.utils import timezone',
  'from training.models import PerformanceGoal',
  'now = timezone.now()',
  'PerformanceGoal.objects.filter(pk=athlete.performance_goal.pk).update(updated_at=now - timedelta(days=3), target_date=(now - timedelta(days=2)).date())',
 ]);
 const missed = await goalOf(rider);
 expect(missed.body.status).toBe('missed');
 expect(missed.body.current).toBe(1210);
});

test('each power profile duration has its own target range', async () => {
 test.setTimeout(60_000);
 const rider = await register('Eli');
 const rejected = [
  ['p5', 99, 'Choose a target between 100 and 2500 W.'],
  ['p60', 1501, 'Choose a target between 50 and 1500 W.'],
  ['p1200', 801, 'Choose a target between 50 and 800 W.'],
  ['w5', 0.4, 'Choose a target between 1 and 30 W/kg.'],
  ['w60', 21, 'Choose a target between 0.5 and 20 W/kg.'],
  ['w300', 11, 'Choose a target between 0.5 and 10 W/kg.'],
 ] as const;
 for (const [metric, target, detail] of rejected) {
  const reply = await putGoal(rider, {metric, target});
  expect(reply.status, reply.text).toBe(400);
  expect(reply.body.detail).toBe(detail);
 }
 expect((await goalOf(rider)).body.goal).toBeNull();

 const unknown = await putGoal(rider, {metric: 'vo2', target: 300});
 expect(unknown.status, unknown.text).toBe(400);
 expect((await goalOf(rider)).body.goal).toBeNull();

 const saved = await putGoal(rider, {metric: 'p5', target: 1500});
 expect(saved.status, saved.text).toBe(200);
 expect(saved.body.goal).toMatchObject({metric: 'p5', target: 1500});

 let revision = saved.body.goal.revision as string;
 for (const [metric, target] of [
  ['p5', 100], ['p5', 2500], ['p60', 1500], ['p300', 50], ['p1200', 800],
  ['w5', 1], ['w60', 0.5], ['w300', 10], ['w1200', 0.5],
 ] as const) {
  const reply = await putGoal(rider, {metric, target, revision});
  expect(reply.status, reply.text).toBe(200);
  expect(reply.body.goal).toMatchObject({metric, target});
  revision = reply.body.goal.revision;
 }
});

test('a rising best power series is on track or behind by the same projection rule', async () => {
 test.setTimeout(60_000);
 const rider = await register('Fay');
 seedRides(rider.email, [
  {daysAgo: 175, watts: 180, seconds: 60},
  {daysAgo: 130, watts: 260, seconds: 60},
  {daysAgo: 90, watts: 340, seconds: 60},
  {daysAgo: 50, watts: 430, seconds: 60},
  {daysAgo: 18, watts: 510, seconds: 60},
  {daysAgo: 6, watts: 560, seconds: 60},
  {daysAgo: 1, watts: 0, seconds: 60},
  {daysAgo: 1, watts: 2400, seconds: 5},
 ]);
 const today = (await goalOf(rider)).body.today as string;
 const onTrack = await putGoal(rider, {metric: 'p60', target: 561, target_date: plusDays(today, 600)});
 expect(onTrack.status, onTrack.text).toBe(200);
 expect(onTrack.body.current, JSON.stringify(onTrack.body.points)).toBe(560);
 expect(onTrack.body.trend.points).toBeGreaterThanOrEqual(3);
 expect(onTrack.body.trend.per_month).toBeGreaterThan(0);
 expect(onTrack.body.trend.projected).toBeGreaterThanOrEqual(561);
 expect(onTrack.body.status, JSON.stringify(onTrack.body.trend)).toBe('on_track');

 const behind = await putGoal(rider, {
  metric: 'p60', target: 1500, target_date: plusDays(today, 21), revision: onTrack.body.goal.revision,
 });
 expect(behind.status, behind.text).toBe(200);
 expect(behind.body.current).toBe(560);
 expect(behind.body.trend.projected).toBeLessThan(1500);
 expect(behind.body.status, JSON.stringify(behind.body.trend)).toBe('behind');
});

test('a limiter suggestion adds a modest gain 12 weeks out and saves nothing @smoke', async () => {
 test.setTimeout(60_000);
 const rider = await register('Gia');
 seedEfforts(rider.email, limiterRides);
 const today = (await goalOf(rider)).body.today as string;
 const reply = await read(await rider.ctx.get('/api/goal/suggestion/'));
 expect(reply.status, reply.text).toBe(200);
 expect(reply.body.reason).toBeNull();
 expect(reply.body.suggestion).toMatchObject({
  metric: 'w5', limiter: 5, best: 12.86, target: 13.24, gain_pct: 3, trend_per_month: null,
  target_date: plusDays(today, 84),
 });
 expect(reply.body.suggestion.basis).toBe(
  '5 s is the relative limiter. Best 5 s in the last 90 days: 12.86 W/kg. The target adds 3%, a modest gain for 12 weeks.',
 );
 expect(reply.body.suggestion.rule_confirmed).toBe(false);
 expect(reply.body.suggestion.how).toBe(
  'The target is the best 5 s in the last 90 days, 12.86 W/kg, plus 3% (0.39 W/kg): there are too few '
  + 'values for a trend yet, which could raise it to at most 10% (1.29 W/kg). The date is 12 weeks from today.',
 );
 expect((await goalOf(rider)).body.goal).toBeNull();
});

test('the power profile reply names each rule and says none is confirmed yet @smoke', async () => {
 test.setTimeout(60_000);
 const rider = await register('Nia');
 seedEfforts(rider.email, limiterRides);
 const reply = await read(await rider.ctx.get('/api/performance/power-profile/'));
 expect(reply.status, reply.text).toBe(200);
 expect(reply.body.rule_confirmed).toBe(false);
 expect(reply.body.train_limiter).toBe(true);
 expect(reply.body).toMatchObject({
  margin_pct: 10, min_rides: 3, min_durations: 3, window_days: 90,
  even_shape: [
   {seconds: 5, ratio: 3.9}, {seconds: 60, ratio: 1.95}, {seconds: 300, ratio: 1.12}, {seconds: 1200, ratio: 1},
  ],
 });
 expect(reply.body.limiter_rule).toEqual({
  sessions: [
   {seconds: 5, duration: '5 s', session: 'Sprints'},
   {seconds: 60, duration: '1 min', session: 'Anaerobic'},
   {seconds: 300, duration: '5 min', session: 'VO2max'},
   {seconds: 1200, duration: '20 min', session: 'Threshold'},
  ],
  weeks: ['Threshold development', 'VO2 development', 'Maintain fitness', 'Progressive overload'],
  confirmed: false,
 });
 expect(reply.body.periods[0].judged).toBe(true);
});

test('a limiter workout says how it was chosen, and an older one gets the rule alone @smoke', async () => {
 test.setTimeout(60_000);
 const rider = await register('Bea');
 shell(rider.email, [
  'from datetime import date',
  'from training.models import Workout',
  'Workout.objects.filter(athlete=athlete).delete()',
  'Workout.objects.create(athlete=athlete, name="Aimed", scheduled_date=date(2026, 12, 9), plan={"limiter": "Aimed at your limiter: 1 min", "limiter_how": "Your weakest is 1 min at 84"})',
  'Workout.objects.create(athlete=athlete, name="Older", scheduled_date=date(2026, 12, 10), plan={"limiter": "Aimed at your limiter"})',
  'Workout.objects.create(athlete=athlete, name="Easy", scheduled_date=date(2026, 12, 11), plan={"why": "Base miles"})',
 ]);
 const reply = await read(await rider.ctx.get('/api/workouts/'));
 expect(reply.status, reply.text).toBe(200);
 const byName = Object.fromEntries(reply.body.map((workout: {name: string}) => [workout.name, workout]));
 expect(byName.Aimed.plan.limiter_how).toBe('Your weakest is 1 min at 84');
 expect(byName.Aimed.plan.limiter_confirmed).toBe(false);
 expect(byName.Older.plan.limiter_how.startsWith('Your power profile sets each of your bests from the last 90 days')).toBe(true);
 expect(byName.Older.plan.limiter_how).toContain('5 s, Sprints');
 expect(byName.Older.plan.limiter_how).toContain('Only Threshold development, VO2 development, Maintain fitness and Progressive overload weeks');
 expect(byName.Older.plan.limiter_how).not.toContain('weakest');
 expect(byName.Older.plan.limiter_confirmed).toBe(false);
 expect(byName.Easy.plan.limiter_how).toBeUndefined();
 expect(byName.Easy.plan.limiter_confirmed).toBeUndefined();
});

test('this week says how a limiter session was chosen, and an older one gets the rule alone @smoke', async () => {
 test.setTimeout(60_000);
 const rider = await register('Lux');
 shell(rider.email, [
  'from datetime import date',
  'from training.models import TrainingWeek, Workout',
  'week = TrainingWeek.objects.create(athlete=athlete, week_start=date(2026, 12, 14), objective="progressive_overload", generator_version="test")',
  'Workout.objects.create(athlete=athlete, training_week=week, name="Aimed", workout_type="VO2max", scheduled_date=date(2026, 12, 16), plan={"limiter": "Aimed at your limiter: 1 min", "limiter_how": "Your weakest is 1 min at 84", "session_type": "anaerobic"})',
  'Workout.objects.create(athlete=athlete, training_week=week, name="Older", workout_type="VO2max", scheduled_date=date(2026, 12, 17), plan={"limiter": "Aimed at your limiter", "session_type": "sprint"})',
  'Workout.objects.create(athlete=athlete, training_week=week, name="Easy", workout_type="Endurance", scheduled_date=date(2026, 12, 18), plan={"why": "Base miles", "session_type": "endurance"})',
 ]);
 const reply = await read(await rider.ctx.get('/api/training-week/?start=2026-12-14'));
 expect(reply.status, reply.text).toBe(200);
 const sessions = reply.body.week.days.flatMap((day: {sessions: {title: string}[]}) => day.sessions);
 const byName = Object.fromEntries(sessions.map((session: {title: string}) => [session.title, session]));
 expect(byName.Aimed.limiter).toBe('Aimed at your limiter: 1 min');
 expect(byName.Aimed.limiter_how).toBe('Your weakest is 1 min at 84');
 expect(byName.Aimed.limiter_confirmed).toBe(false);
 expect(byName.Older.limiter_how.startsWith('Your power profile sets each of your bests from the last 90 days')).toBe(true);
 expect(byName.Older.limiter_how).toContain('5 s, Sprints');
 expect(byName.Older.limiter_how).toContain('Only Threshold development, VO2 development, Maintain fitness and Progressive overload weeks');
 expect(byName.Older.limiter_how).not.toContain('weakest');
 expect(byName.Older.limiter_confirmed).toBe(false);
 expect(byName.Easy.limiter).toBe('');
 expect(byName.Easy.limiter_how).toBe('');
 expect(byName.Easy.limiter_confirmed).toBe(false);
});

test('a steep rise caps the suggested gain at 10 percent, and a fall still adds the modest 3 percent', async () => {
 test.setTimeout(60_000);
 const rising = await register('Joy');
 seedEfforts(rising.email, [
  {daysAgo: 200, efforts: {5: 400}},
  {daysAgo: 150, efforts: {5: 550}},
  {daysAgo: 110, efforts: {5: 700}},
  ...limiterRides,
 ], [
  'athlete.performance_data_confirmed = False',
  'athlete.save(update_fields=["performance_data_confirmed"])',
 ]);
 const capped = await read(await rising.ctx.get('/api/goal/suggestion/'));
 expect(capped.status, capped.text).toBe(200);
 expect(capped.body.reason).toBeNull();
 expect(capped.body.suggestion).toMatchObject({metric: 'p5', limiter: 5, best: 900, target: 990, gain_pct: 10});
 expect(capped.body.suggestion.trend_per_month).toBeGreaterThan(0);
 expect(capped.body.suggestion.basis).toContain('900 W');
 expect(capped.body.suggestion.basis).toContain('capped at 10%');
 expect(capped.body.suggestion.rule_confirmed).toBe(false);
 expect(capped.body.suggestion.how).toContain('the larger of 3% (27 W) and the trend in this measure carried on for 12 weeks (+');
 expect(capped.body.suggestion.how).toContain('at most 10% (90 W)');
 expect(capped.body.suggestion.how).toContain('The date is 12 weeks from today.');
 expect((await goalOf(rising)).body.goal).toBeNull();

 const falling = await register('Ken');
 seedEfforts(falling.email, [
  {daysAgo: 200, efforts: {5: 1400}},
  {daysAgo: 150, efforts: {5: 1200}},
  {daysAgo: 110, efforts: {5: 1000}},
  ...limiterRides,
 ], [
  'athlete.performance_data_confirmed = False',
  'athlete.save(update_fields=["performance_data_confirmed"])',
 ]);
 const modest = await read(await falling.ctx.get('/api/goal/suggestion/'));
 expect(modest.status, modest.text).toBe(200);
 expect(modest.body.suggestion).toMatchObject({metric: 'p5', limiter: 5, best: 900, target: 927, gain_pct: 3});
 expect(modest.body.suggestion.trend_per_month).toBeLessThan(0);
 expect(modest.body.suggestion.basis).toContain('a modest gain');
 expect(modest.body.suggestion.basis).not.toContain('capped at 10%');
 expect(modest.body.suggestion.rule_confirmed).toBe(false);
 expect(modest.body.suggestion.how).toContain('the larger of 3% (27 W) and the trend in this measure carried on for 12 weeks (-');
 expect(modest.body.suggestion.how).toContain('at most 10% (90 W)');
});

test('a suggested gain past the goal limit says the target stays inside that range', async () => {
 test.setTimeout(60_000);
 const rider = await register('Ned');
 // 20 min is the only limiter, and 3% of 790 W would pass the 800 W goal limit.
 seedEfforts(rider.email, [
  {daysAgo: 3, efforts: {5: 4005, 60: 2003, 300: 1150, 1200: 790}},
  {daysAgo: 5, efforts: {5: 1000, 1200: 400}},
  {daysAgo: 8, efforts: {60: 500, 300: 400, 1200: 400}},
 ], [
  'athlete.performance_data_confirmed = False',
  'athlete.save(update_fields=["performance_data_confirmed"])',
 ]);
 const reply = await read(await rider.ctx.get('/api/goal/suggestion/'));
 expect(reply.status, reply.text).toBe(200);
 expect(reply.body.reason).toBeNull();
 expect(reply.body.suggestion).toMatchObject({
  metric: 'p1200', limiter: 1200, best: 790, target: 800, gain_pct: 1.3, trend_per_month: null, rule_confirmed: false,
 });
 expect(reply.body.suggestion.how).toBe(
  'The target is the best 20 min in the last 90 days, 790 W, plus 3% (24 W): there are too few '
  + 'values for a trend yet, which could raise it to at most 10% (79 W). The date is 12 weeks from today. '
  + 'Targets are kept between 50 W and 800 W.',
 );
 expect((await goalOf(rider)).body.goal).toBeNull();
});

test('the suggestion is in watts until weight is confirmed, and an edit saves through the goal', async () => {
 test.setTimeout(60_000);
 const rider = await register('Hal');
 seedEfforts(rider.email, limiterRides, [
  'athlete.performance_data_confirmed = False',
  'athlete.save(update_fields=["performance_data_confirmed"])',
 ]);
 const reply = await read(await rider.ctx.get('/api/goal/suggestion/'));
 expect(reply.status, reply.text).toBe(200);
 expect(reply.body.suggestion).toMatchObject({metric: 'p5', limiter: 5, best: 900, target: 927, gain_pct: 3});
 expect(reply.body.suggestion.basis).toContain('900 W');
 expect(reply.body.suggestion.basis).toContain('a modest gain');
 expect(reply.body.suggestion.rule_confirmed).toBe(false);
 expect(reply.body.suggestion.how).toContain('The target is the best 5 s in the last 90 days, 900 W, plus');
 expect(reply.body.suggestion.how).toContain('3% (27 W)');
 expect(reply.body.suggestion.how).toContain('at most 10% (90 W)');
 expect(reply.body.suggestion.how).toContain('The date is 12 weeks from today.');
 const saved = await send(rider.ctx, 'PUT', '/api/goal/', {
  metric: reply.body.suggestion.metric, target: 950, target_date: reply.body.suggestion.target_date, revision: null,
 });
 expect(saved.status, saved.text).toBe(200);
 expect(saved.body.goal).toMatchObject({metric: 'p5', target: 950, target_date: reply.body.suggestion.target_date});
 const again = await read(await rider.ctx.get('/api/goal/suggestion/'));
 expect(again.body.suggestion).toEqual(reply.body.suggestion);
});

test('there is no suggestion without enough rides, a limiter, or training data consent', async () => {
 test.setTimeout(60_000);
 const rider = await register('Ivy');
 const empty = await read(await rider.ctx.get('/api/goal/suggestion/'));
 expect(empty.status, empty.text).toBe(200);
 expect(empty.body).toEqual({suggestion: null, reason: 'few_rides'});

 seedEfforts(rider.email, [1, 2, 3].map(daysAgo => ({daysAgo, efforts: {5: 1170, 60: 585, 300: 336, 1200: 300}})));
 const even = await read(await rider.ctx.get('/api/goal/suggestion/'));
 expect(even.body, even.text).toEqual({suggestion: null, reason: 'no_limiter'});

 seedEfforts(rider.email, limiterRides);
 shell(rider.email, [
  'athlete.health_data_consent_at = None',
  'athlete.save(update_fields=["health_data_consent_at"])',
 ]);
 const withheld = await read(await rider.ctx.get('/api/goal/suggestion/'));
 expect(withheld.body, withheld.text).toEqual({suggestion: null, reason: 'no_consent'});
 expect((await goalOf(rider)).body.goal).toBeNull();
});

test('only the rider and an active coach can read the suggestion', async () => {
 test.setTimeout(60_000);
 const rider = await register('Ann');
 seedEfforts(rider.email, limiterRides, [
  'athlete.performance_data_confirmed = False',
  'athlete.save(update_fields=["performance_data_confirmed"])',
 ]);
 const coach = await register('Kim', 'coach');
 const outsider = await register('Pat', 'coach');
 const invited = await send(coach.ctx, 'POST', '/api/coach/athletes/', {email: rider.email});
 expect(invited.status, invited.text).toBe(201);
 const athleteId = invited.body.athlete_id as number;
 const url = `/api/coach/athletes/${athleteId}/goal/suggestion/`;
 expect((await read(await coach.ctx.get(url))).status).toBe(404);

 const mine = await read(await rider.ctx.get('/api/my-coaches/'));
 expect(mine.status, mine.text).toBe(200);
 const invitation = mine.body.invitations.find((row: {coach_name: string}) => row.coach_name === coach.name);
 expect(invitation, mine.text).toBeTruthy();
 const accepted = await send(rider.ctx, 'POST', `/api/my-coaches/${invitation.id}/`, {});
 expect(accepted.status, accepted.text).toBe(200);

 const own = await read(await rider.ctx.get('/api/goal/suggestion/'));
 expect(own.status, own.text).toBe(200);
 const coached = await read(await coach.ctx.get(url));
 expect(coached.status, coached.text).toBe(200);
 expect(coached.body.suggestion).toEqual(own.body.suggestion);
 expect(own.body.suggestion.metric).toBe('p5');
 expect((await read(await outsider.ctx.get(url))).status).toBe(404);
 expect((await read(await rider.ctx.get(url))).status).toBe(403);

 shell(rider.email, [
  'from training.models import CoachAthlete',
  'CoachAthlete.objects.filter(athlete=athlete).update(status="ended")',
 ]);
 expect((await read(await coach.ctx.get(url))).status).toBe(404);
});
