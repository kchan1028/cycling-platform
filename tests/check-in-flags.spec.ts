// @covers backend/training/services/check_in_flags.py
// @covers backend/training/views/coach.py
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync} from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const backendDir = path.resolve(process.cwd(), 'backend');
const PASSWORD = 'Cycle-check-in-flags-9';

type Account = {ctx: APIRequestContext; email: string; name: string};
type Flag = {kind: string; message: string};
type Read = {status: number; text: string; body: any};
type Pair = {coach: Account; athlete: Account; today: string};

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

async function send(ctx: APIRequestContext, method: 'POST' | 'PUT' | 'DELETE', pathname: string, data?: unknown): Promise<Read> {
 const session = await read(await ctx.get('/api/auth/session/'));
 expect(session.status, session.text).toBe(200);
 const headers = {Origin: baseURL, Referer: `${baseURL}/`, 'X-CSRFToken': session.body.csrf_token};
 const response = method === 'POST' ? await ctx.post(pathname, {data, headers})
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

function daysBefore(today: string, days: number): string {
 const [year, month, day] = today.split('-').map(Number);
 const date = new Date(Date.UTC(year, month - 1, day));
 date.setUTCDate(date.getUTCDate() - days);
 return date.toISOString().slice(0, 10);
}

async function saveCheckIn(athlete: Account, day: string, fields: Record<string, unknown>) {
 const saved = await send(athlete.ctx, 'PUT', `/api/check-ins/${day}/`, fields);
 expect(saved.status, saved.text).toBe(200);
}

async function removeCheckIn(athlete: Account, day: string) {
 const removed = await send(athlete.ctx, 'DELETE', `/api/check-ins/${day}/`);
 expect(removed.status, removed.text).toBe(204);
}

async function logUsual(athlete: Account, today: string, fields: Record<string, unknown>) {
 for (const daysAgo of [8, 10, 12, 14, 16]) await saveCheckIn(athlete, daysBefore(today, daysAgo), fields);
}

async function flagsOf(coach: Account, start?: string): Promise<Flag[]> {
 const roster = await read(await coach.ctx.get('/api/coach/roster/' + (start ? `?start=${start}` : '')));
 expect(roster.status, roster.text).toBe(200);
 expect(roster.body.athletes).toHaveLength(1);
 return roster.body.athletes[0].check_in_flags;
}

function clearConsent(email: string) {
 runManage(djangoPython(), ['shell', '-c', [
  'import os',
  'from django.contrib.auth import get_user_model',
  'user = get_user_model().objects.get(email=os.environ["RIDER_EMAIL"])',
  'athlete = user.athlete',
  'athlete.health_data_consent_at = None',
  'athlete.health_data_consent_version = ""',
  'athlete.save(update_fields=["health_data_consent_at", "health_data_consent_version"])',
 ].join('\n')], {...serverEnv, RIDER_EMAIL: email});
}

async function pair(name: string): Promise<Pair> {
 const coach = await register('coach', `Coach ${name}`);
 const athlete = await register('athlete', name);
 await link(coach, athlete);
 const listed = await read(await athlete.ctx.get('/api/check-ins/?days=1'));
 expect(listed.status, listed.text).toBe(200);
 return {coach, athlete, today: listed.body.today as string};
}

test.beforeAll(async () => {
 test.setTimeout(180_000);
 const port = await freePort();
 baseURL = `http://127.0.0.1:${port}`;
 dbFile = path.join('/tmp', `check-in-flags-${process.pid}.sqlite3`);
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

test('the roster shows sustained heart rate and HRV changes, and hides them without consent @smoke', async () => {
 test.setTimeout(60_000);
 const {coach, athlete, today} = await pair('Ada');
 expect(await flagsOf(coach)).toEqual([]);

 await logUsual(athlete, today, {resting_hr: 48, hrv_ms: 80});
 for (const daysAgo of [0, 1, 3]) {
  await saveCheckIn(athlete, daysBefore(today, daysAgo), {resting_hr: 54, hrv_ms: 66});
 }
 const flags = [
  {kind: 'resting_hr', message: 'Resting heart rate 54, 54, 54 bpm on the last 3 readings, against a usual 48 bpm.'},
  {kind: 'hrv', message: 'HRV 66, 66, 66 ms on the last 3 readings, against a usual 80 ms.'},
 ];
 expect(await flagsOf(coach)).toEqual(flags);
 // Flags follow the athlete's recent check-ins, not the week the coach is viewing.
 expect(await flagsOf(coach, '2020-01-06')).toEqual(flags);

 clearConsent(athlete.email);
 expect(await flagsOf(coach)).toEqual([]);

 const restored = await send(athlete.ctx, 'POST', '/api/account/health-consent/', {consent: true});
 expect(restored.status, restored.text).toBe(200);
 expect(restored.body.health_consent).toBe(true);
 expect(await flagsOf(coach)).toEqual(flags);
});

test('a check-in that leaves a reading blank does not break the run', async () => {
 test.setTimeout(60_000);
 const {coach, athlete, today} = await pair('Bea');
 await logUsual(athlete, today, {resting_hr: 48});
 await saveCheckIn(athlete, today, {sleep_hours: 7});
 for (const daysAgo of [1, 2, 3]) await saveCheckIn(athlete, daysBefore(today, daysAgo), {resting_hr: 55});
 expect(await flagsOf(coach)).toEqual([{
  kind: 'resting_hr',
  message: 'Resting heart rate 55, 55, 55 bpm on the last 3 readings, against a usual 48 bpm.',
 }]);
});

test('a short run, a small change, a thin baseline, or an old reading is not flagged', async () => {
 test.setTimeout(60_000);
 const {coach, athlete, today} = await pair('Nia');
 for (const daysAgo of [8, 10, 12, 14]) {
  await saveCheckIn(athlete, daysBefore(today, daysAgo), {resting_hr: 48, hrv_ms: 80});
 }
 for (const daysAgo of [0, 1, 2]) {
  await saveCheckIn(athlete, daysBefore(today, daysAgo), {resting_hr: 60, hrv_ms: 60});
 }
 expect(await flagsOf(coach)).toEqual([]);

 await saveCheckIn(athlete, daysBefore(today, 16), {resting_hr: 48, hrv_ms: 80});
 expect((await flagsOf(coach)).map(flag => flag.kind)).toEqual(['resting_hr', 'hrv']);

 await saveCheckIn(athlete, daysBefore(today, 1), {resting_hr: 49, hrv_ms: 79});
 expect(await flagsOf(coach)).toEqual([]);

 for (const daysAgo of [0, 1, 2]) {
  await saveCheckIn(athlete, daysBefore(today, daysAgo), {resting_hr: 52, hrv_ms: 70});
 }
 expect(await flagsOf(coach)).toEqual([]);

 for (const daysAgo of [0, 1, 2]) await removeCheckIn(athlete, daysBefore(today, daysAgo));
 for (const daysAgo of [5, 6, 7]) {
  await saveCheckIn(athlete, daysBefore(today, daysAgo), {resting_hr: 60, hrv_ms: 60, sleep_hours: 4, soreness: 5});
 }
 expect(await flagsOf(coach)).toEqual([]);
});

test('flags short sleep, high soreness, and a sick or injured check-in at once', async () => {
 test.setTimeout(60_000);
 const {coach, athlete, today} = await pair('Cy');
 await saveCheckIn(athlete, daysBefore(today, 2), {status: 'sick'});
 expect(await flagsOf(coach)).toEqual([]);

 const yesterday = daysBefore(today, 1);
 await saveCheckIn(athlete, yesterday, {status: 'injured'});
 expect(await flagsOf(coach)).toEqual([{kind: 'injured', message: `Marked injured on ${yesterday}.`}]);
 await saveCheckIn(athlete, today, {status: 'well'});
 expect(await flagsOf(coach)).toEqual([]);

 for (const daysAgo of [0, 1, 2]) {
  await saveCheckIn(athlete, daysBefore(today, daysAgo), {
   sleep_hours: 5.5, soreness: 4, status: daysAgo === 0 ? 'sick' : 'well',
  });
 }
 expect(await flagsOf(coach)).toEqual([
  {kind: 'sick', message: `Marked sick on ${today}.`},
  {kind: 'sleep', message: "Under 6 hours' sleep on the last 3 readings."},
  {kind: 'soreness', message: 'Soreness 4 or higher on the last 3 readings.'},
 ]);
 await saveCheckIn(athlete, today, {sleep_hours: 5.5, soreness: 4, status: 'well'});
 expect(await flagsOf(coach)).toEqual([
  {kind: 'sleep', message: "Under 6 hours' sleep on the last 3 readings."},
  {kind: 'soreness', message: 'Soreness 4 or higher on the last 3 readings.'},
 ]);
});
