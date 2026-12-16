// @covers backend/training/services/team_report.py
// @covers backend/training/services/power_profile.py
// @covers backend/training/services/goals.py
// @covers backend/training/views/coach.py
// @covers backend/training/urls.py
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync} from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const backendDir = path.resolve(process.cwd(), 'backend');
const PASSWORD = 'Cycle-team-report-9';

type Account = {ctx: APIRequestContext; email: string; name: string};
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

async function read(response: APIResponse): Promise<Read> {
 const text = await response.text();
 let body: any = null;
 if (text) {
  try { body = JSON.parse(text); } catch { body = text; }
 }
 return {status: response.status(), text, body};
}

async function send(ctx: APIRequestContext, method: 'POST' | 'PATCH' | 'PUT' | 'DELETE', pathname: string, data?: unknown): Promise<Read> {
 const session = await read(await ctx.get('/api/auth/session/'));
 expect(session.status, session.text).toBe(200);
 const headers = {Origin: baseURL, Referer: `${baseURL}/`, 'X-CSRFToken': session.body.csrf_token};
 const response = method === 'POST' ? await ctx.post(pathname, {data, headers})
  : method === 'PATCH' ? await ctx.patch(pathname, {data, headers})
  : method === 'PUT' ? await ctx.put(pathname, {data, headers})
  : await ctx.delete(pathname, {headers});
 return read(response);
}

async function register(role: 'coach' | 'athlete', name: string): Promise<Account> {
 const email = `${role}.${name}.${Date.now()}.${contexts.length}@example.com`.toLowerCase().replace(/[^a-z0-9.@]/g, '').replace(/\.{2,}/g, '.');
 const ctx = await request.newContext({baseURL});
 contexts.push(ctx);
 const created = await send(ctx, 'POST', '/api/auth/session/', {
  action: 'register', email, password: PASSWORD, name, role, health_consent: true, birth_year: 1990,
 });
 expect(created.status, created.text).toBe(200);
 expect(created.body.user.email).toBe(email);
 return {ctx, email, name};
}

async function link(coach: Account, athlete: Account) {
 const invited = await send(coach.ctx, 'POST', '/api/coach/athletes/', {email: athlete.email});
 expect(invited.status, invited.text).toBe(201);
 const mine = await read(await athlete.ctx.get('/api/my-coaches/'));
 expect(mine.status, mine.text).toBe(200);
 const invitation = mine.body.invitations.find((row: {coach_name: string}) => row.coach_name === coach.name);
 expect(invitation, mine.text).toBeTruthy();
 const accepted = await send(athlete.ctx, 'POST', `/api/my-coaches/${invitation.id}/`, {});
 expect(accepted.status, accepted.text).toBe(200);
}

function shift(day: string, days: number): string {
 const [year, month, date] = day.split('-').map(Number);
 const next = new Date(Date.UTC(year, month - 1, date));
 next.setUTCDate(next.getUTCDate() + days);
 return next.toISOString().slice(0, 10);
}

async function profile(account: Account): Promise<{id: number}> {
 const listed = await read(await account.ctx.get('/api/athletes/'));
 expect(listed.status, listed.text).toBe(200);
 expect(listed.body).toHaveLength(1);
 return listed.body[0];
}

test.beforeAll(async () => {
 test.setTimeout(180_000);
 const port = await freePort();
 baseURL = `http://127.0.0.1:${port}`;
 dbFile = path.join('/tmp', `team-report-${process.pid}.sqlite3`);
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

const DAY_MS = 86_400_000;
const MIDNIGHT_MARGIN_MS = 120_000;

test('compares active athletes over the chosen weeks, and hides training numbers without consent @smoke', async () => {
 test.setTimeout(200_000);
 // The live server's clock can't be frozen, so the test never runs across UTC
 // midnight: near it, wait until just after. The whole test takes seconds.
 const untilMidnight = DAY_MS - (Date.now() % DAY_MS);
 if (untilMidnight < MIDNIGHT_MARGIN_MS) await new Promise(resolve => setTimeout(resolve, untilMidnight + 5_000));
 const coach = await register('coach', 'Coach Kim');
 const ada = await register('athlete', 'Ada');
 const bea = await register('athlete', 'Bea');
 const cy = await register('athlete', 'Cy');
 const dee = await register('athlete', 'Dee');
 const invited = await send(coach.ctx, 'POST', '/api/coach/athletes/', {email: dee.email});
 expect(invited.status, invited.text).toBe(201);
 const empty = await read(await coach.ctx.get('/api/coach/team/'));
 expect(empty.status, empty.text).toBe(200);
 expect(empty.body).toEqual({weeks: 4, athletes: []});

 await link(coach, ada);
 await link(coach, bea);
 await link(coach, cy);
 const adaProfile = await profile(ada);
 const saved = await send(ada.ctx, 'PATCH', `/api/athletes/${adaProfile.id}/`, {timezone: 'UTC', weight_kg: 60});
 expect(saved.status, saved.text).toBe(200);
 expect(saved.body.weight_kg).toBe(60);

 const todayResponse = await read(await ada.ctx.get('/api/check-ins/?days=1'));
 expect(todayResponse.status, todayResponse.text).toBe(200);
 const today = todayResponse.body.today as string;
 const session = {workout_type: 'Endurance', duration_minutes: 60};
 const workouts: {name: string; scheduled_date: string; status?: string; workout_type?: string}[] = [
  {name: 'Done', scheduled_date: shift(today, -3), status: 'completed'},
  {name: 'Missed', scheduled_date: shift(today, -2)},
  {name: 'Ten days', scheduled_date: shift(today, -10)},
  {name: 'Too old', scheduled_date: shift(today, -28)},
  {name: 'Done today', scheduled_date: today, status: 'completed'},
  {name: 'Still to ride today', scheduled_date: today},
  {name: 'Later', scheduled_date: shift(today, 1)},
  {name: 'Rest', scheduled_date: shift(today, -1), workout_type: 'Rest'},
 ];
 for (const workout of workouts) {
  const created = await send(ada.ctx, 'POST', '/api/workouts/', {...session, ...workout});
  expect(created.status, created.text).toBe(201);
 }
 const nationals = await send(ada.ctx, 'POST', '/api/events/', {
  title: 'Nationals', event_type: 'race', priority: 'A', event_date: shift(today, 40),
 });
 expect(nationals.status, nationals.text).toBe(201);
 const soonerB = await send(ada.ctx, 'POST', '/api/events/', {
  title: 'Tune-up', event_type: 'race', priority: 'B', event_date: shift(today, 10),
 });
 expect(soonerB.status, soonerB.text).toBe(201);
 const pastA = await send(ada.ctx, 'POST', '/api/events/', {
  title: 'Old Nationals', event_type: 'race', priority: 'A', event_date: shift(today, -5),
 });
 expect(pastA.status, pastA.text).toBe(201);

 // Rides come in only through imports (the activities API is read-only), and a draft
 // cannot be created through the workout API, so both are seeded here. Withdrawing consent
 // through the account API would also delete the ride, so this only clears the flag.
 runManage(djangoPython(), ['shell', '-c', [
  'import os',
  'from datetime import date, datetime, time, timedelta, timezone',
  'from django.contrib.auth import get_user_model',
  'from training.models import Activity, Workout',
  'User = get_user_model()',
  'today = date.fromisoformat(os.environ["TODAY"])',
  'noon = lambda days: datetime.combine(today + timedelta(days=days), time(12), timezone.utc)',
  'ada = User.objects.get(email=os.environ["ADA_EMAIL"]).athlete',
  'Activity.objects.create(athlete=ada, name="Ride", sport_type="Ride", started_at=noon(-2), duration_seconds=5400, distance_km=40, training_load=80, power_bests={"20min": 270})',
  'Activity.objects.create(athlete=ada, name="Old", sport_type="Ride", started_at=noon(-120), duration_seconds=3600, distance_km=30, power_bests={"20min": 330})',
  'Workout.objects.create(athlete=ada, name="Draft", scheduled_date=today - timedelta(days=1), workout_type="Endurance", duration_minutes=60, is_draft=True)',
  'bea = User.objects.get(email=os.environ["BEA_EMAIL"]).athlete',
  'Activity.objects.create(athlete=bea, name="Ride", sport_type="Ride", started_at=noon(-1), duration_seconds=3600, distance_km=28, training_load=60)',
  'bea.health_data_consent_at = None',
  'bea.health_data_consent_version = ""',
  'bea.save(update_fields=["health_data_consent_at", "health_data_consent_version"])',
 ].join('\n')], {...serverEnv, TODAY: today, ADA_EMAIL: ada.email, BEA_EMAIL: bea.email});

 const stillThere = await read(await bea.ctx.get('/api/activities/'));
 expect(stillThere.status, stillThere.text).toBe(200);
 expect(stillThere.body).toHaveLength(1);

 const report = await read(await coach.ctx.get('/api/coach/team/'));
 expect(report.status, report.text).toBe(200);
 expect(report.body.weeks).toBe(4);
 expect(report.body.athletes.map((athlete: {athlete: {name: string}}) => athlete.athlete.name)).toEqual(['Ada', 'Bea', 'Cy']);
 const [adaRow, beaRow, cyRow] = report.body.athletes;
 expect(adaRow.athlete.label).toBe('Ada');
 expect(adaRow.compliance).toEqual({completed: 2, planned: 4});
 expect(adaRow.next_a_race).toEqual({title: 'Nationals', date: shift(today, 40)});
 expect(adaRow.consent).toBe(true);
 expect(adaRow.performance.hours).toBe(1.5);
 expect(adaRow.performance.best_20min_watts).toBe(270);
 expect(adaRow.performance.best_20min_wkg).toBe(4.5);
 expect(adaRow.performance.fitness).toBeGreaterThan(0);
 expect(adaRow.performance.fatigue).toBeGreaterThan(0);
 expect(adaRow.goal).toBeNull();
 expect(adaRow.power_profile).toEqual({judged: false, reason: 'few_rides'});
 expect(beaRow).toMatchObject({consent: false, performance: null, next_a_race: null, compliance: {completed: 0, planned: 0}});
 expect(beaRow.goal).toBeNull();
 expect(beaRow.power_profile).toBeNull();
 expect(cyRow).toMatchObject({
  consent: true, next_a_race: null, compliance: {completed: 0, planned: 0},
  performance: {hours: 0, fitness: null, fatigue: null, form: null, best_20min_watts: null, best_20min_wkg: null},
 });
 expect(cyRow.goal).toBeNull();
 expect(cyRow.power_profile).toEqual({judged: false, reason: 'few_rides'});

 const oneWeek = await read(await coach.ctx.get('/api/coach/team/?weeks=1'));
 expect(oneWeek.status, oneWeek.text).toBe(200);
 expect(oneWeek.body.athletes[0].compliance).toEqual({completed: 2, planned: 3});
 const wide = await read(await coach.ctx.get('/api/coach/team/?weeks=12'));
 expect(wide.status, wide.text).toBe(200);
 expect(wide.body.weeks).toBe(12);
 expect(wide.body.athletes[0].compliance).toEqual({completed: 2, planned: 5});

 for (const weeks of ['0', '13', 'month', '1.5']) {
  const bad = await read(await coach.ctx.get(`/api/coach/team/?weeks=${encodeURIComponent(weeks)}`));
  expect(bad.status, bad.text).toBe(400);
  expect(bad.body).toEqual({detail: 'weeks must be a whole number from 1 to 12.'});
 }
 const denied = await read(await ada.ctx.get('/api/coach/team/'));
 expect(denied.status, denied.text).toBe(403);
 expect(denied.body).toEqual({detail: 'Only coach accounts can view a team report.'});
});

test('reports the same goal and power profile as the athlete pages, and hides both without consent @smoke', async () => {
 test.setTimeout(120_000);
 const coach = await register('coach', 'Coach Kim');
 const ada = await register('athlete', 'Ada');
 const bea = await register('athlete', 'Bea');
 const cid = await register('athlete', 'Cid');
 await link(coach, ada);
 await link(coach, bea);
 await link(coach, cid);
 const adaProfile = await profile(ada);
 const saved = await send(ada.ctx, 'PATCH', `/api/athletes/${adaProfile.id}/`, {timezone: 'UTC', weight_kg: 60});
 expect(saved.status, saved.text).toBe(200);

 const todayResponse = await read(await ada.ctx.get('/api/check-ins/?days=1'));
 expect(todayResponse.status, todayResponse.text).toBe(200);
 const today = todayResponse.body.today as string;
 const targetDate = shift(today, 90);
 for (const athlete of [ada, bea]) {
  const created = await send(athlete.ctx, 'PUT', '/api/goal/', {
   metric: 'p1200', target: 320, target_date: targetDate, revision: null,
  });
  expect(created.status, created.text).toBe(200);
  expect(created.body.goal).toMatchObject({metric: 'p1200', target: 320, target_date: targetDate});
 }

 // Rides are seeded because the activities API is read-only. Clearing the consent flag
 // (instead of the account API) keeps Bea's goal and ride, which the report must still hide.
 runManage(djangoPython(), ['shell', '-c', [
  'import os',
  'from datetime import timedelta',
  'from django.contrib.auth import get_user_model',
  'from django.utils import timezone',
  'from training.models import Activity',
  'User = get_user_model()',
  'now = timezone.now()',
  'def rides(email, rows):',
  '    athlete = User.objects.get(email=email).athlete',
  '    for days, efforts in rows:',
  '        Activity.objects.create(athlete=athlete, name="Ride", sport_type="Ride", duration_seconds=3600, avg_power_source="measured", started_at=now - timedelta(days=days), best_efforts={"power": {str(seconds): {"value": watts} for seconds, watts in efforts.items()}})',
  'rides(os.environ["ADA_EMAIL"], [(3, {5: 900, 60: 480}), (5, {300: 340, 1200: 300}), (8, {1200: 250}), (120, {5: 2000})])',
  'rides(os.environ["BEA_EMAIL"], [(2, {5: 1000, 1200: 280})])',
  'bea = User.objects.get(email=os.environ["BEA_EMAIL"]).athlete',
  'bea.health_data_consent_at = None',
  'bea.health_data_consent_version = ""',
  'bea.save(update_fields=["health_data_consent_at", "health_data_consent_version"])',
 ].join('\n')], {...serverEnv, ADA_EMAIL: ada.email, BEA_EMAIL: bea.email});

 const report = await read(await coach.ctx.get('/api/coach/team/'));
 expect(report.status, report.text).toBe(200);
 expect(report.body.athletes.map((row: {athlete: {name: string}}) => row.athlete.name)).toEqual(['Ada', 'Bea', 'Cid']);
 const [adaRow, beaRow, cidRow] = report.body.athletes;
 const goalPage = await read(await coach.ctx.get(`/api/coach/athletes/${adaProfile.id}/goal/`));
 expect(goalPage.status, goalPage.text).toBe(200);
 expect(adaRow.goal).toEqual({
  metric: 'p1200', target: 320, target_date: targetDate, status: goalPage.body.status,
 });
 expect(goalPage.body.status).not.toBe('no_consent');

 const profilePage = await read(await coach.ctx.get(`/api/coach/athletes/${adaProfile.id}/power-profile/`));
 expect(profilePage.status, profilePage.text).toBe(200);
 const latest = profilePage.body.periods[0];
 const durations = profilePage.body.durations as {seconds: number; duration: string}[];
 expect(adaRow.power_profile).toEqual({
  judged: true,
  type: latest.type,
  type_label: latest.type_label,
  limiters: latest.limiters.map((seconds: number) => ({
   seconds, duration: durations.find(item => item.seconds === seconds)?.duration,
  })),
 });
 expect(adaRow.power_profile).toEqual({
  judged: true, type: 'time_trial', type_label: 'Time trial or climbing',
  limiters: [{seconds: 5, duration: '5 s'}],
 });
 expect(beaRow).toMatchObject({consent: false, performance: null, goal: null, power_profile: null});
 expect(cidRow.goal).toBeNull();
 expect(cidRow.power_profile).toEqual({judged: false, reason: 'few_rides'});
 expect(cidRow.consent).toBe(true);
});
