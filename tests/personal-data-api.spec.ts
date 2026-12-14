// @covers backend/training/views/personal_data.py
// @covers backend/training/services/account_export.py
// @covers backend/training/views/account.py
// @covers backend/training/urls.py
// @covers backend/training/models/__init__.py
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync} from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const backendDir = path.resolve(process.cwd(), 'backend');
const PASSWORD = 'Cycle-personal-data-9';
const TOKEN_URL = '/api/account/personal-access-token/';
const DATA_URL = '/api/account/personal-data/';
const EXPORT_URL = '/api/account/export/';

type Account = {ctx: APIRequestContext; email: string};
type Read = {status: number; text: string; body: any; headers: Record<string, string>};
type Method = 'post' | 'put' | 'patch' | 'delete';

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

function shell(code: string, env: NodeJS.ProcessEnv = {}) {
 return runManage(djangoPython(), ['shell', '-c', code], {...serverEnv, ...env});
}

function shellLine(code: string, marker: string, env: NodeJS.ProcessEnv = {}): string {
 const stdout = shell(code, env);
 const line = stdout.split('\n').find(row => row.startsWith(marker));
 if (!line) throw new Error(`shell did not report ${marker}\n${stdout}`);
 return line.slice(marker.length);
}

async function read(response: APIResponse): Promise<Read> {
 const text = await response.text();
 let body: any = null;
 if (text) {
  try { body = JSON.parse(text); } catch { body = text; }
 }
 return {status: response.status(), text, body, headers: response.headers()};
}

async function send(ctx: APIRequestContext, pathname: string, data?: unknown, method: Method = 'post'): Promise<Read> {
 const session = await read(await ctx.get('/api/auth/session/'));
 expect(session.status, session.text).toBe(200);
 const headers = {Origin: baseURL, Referer: `${baseURL}/`, 'X-CSRFToken': session.body.csrf_token};
 return read(await ctx[method](pathname, data === undefined ? {headers} : {data, headers}));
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

function seedArchive(email: string) {
 shell([
  'import os',
  'from datetime import date',
  'from django.contrib.auth import get_user_model',
  'from training.models import (Athlete, AthleteSetting, Event, HeartRateZoneSetting, Workout,',
  ' WorkoutTemplateGroup, WorkoutTemplateGroupItem)',
  'user = get_user_model().objects.get(email=os.environ["RIDER_EMAIL"])',
  'athlete = user.athlete',
  'athlete.strava_access_token = "provider-secret"',
  'athlete.save(update_fields=["strava_access_token"])',
  'other = Athlete.objects.create(name="Other rider")',
  'Workout.objects.create(athlete=athlete, name="Mine", workout_type="Endurance", scheduled_date=date(2026, 12, 14))',
  'Workout.objects.create(athlete=athlete, name="Unpublished", workout_type="Endurance", scheduled_date=date(2026, 12, 14), is_draft=True)',
  'Workout.objects.create(athlete=other, name="Other rider workout", workout_type="Endurance", scheduled_date=date(2026, 12, 14))',
  'plan = WorkoutTemplateGroup.objects.create(created_by=athlete, key="rider-plan-%s" % athlete.pk, name="My plan")',
  'WorkoutTemplateGroupItem.objects.create(group=plan, title="Workout in plan", workout_type="Endurance")',
  'AthleteSetting.objects.filter(athlete=athlete).delete()',
  'AthleteSetting.objects.create(athlete=athlete, field="ftp", value=280)',
  'HeartRateZoneSetting.objects.filter(athlete=athlete).delete()',
  'HeartRateZoneSetting.objects.create(athlete=athlete, zones=[[120, 140]])',
  'Event.objects.create(athlete=athlete, created_by=athlete, title="My race", event_date=date(2026, 12, 21))',
  'Event.objects.create(athlete=other, created_by=athlete, title="Private race for someone else", visibility="assigned", event_date=date(2026, 12, 21))',
  'print("SEEDED")',
 ].join('\n'), {RIDER_EMAIL: email});
}

function storedSecrets(email: string): {digest: string; password: string} {
 return JSON.parse(shellLine([
  'import json, os',
  'from django.contrib.auth import get_user_model',
  'from training.models import PersonalAccessToken',
  'user = get_user_model().objects.get(email=os.environ["RIDER_EMAIL"])',
  'credential = PersonalAccessToken.objects.get(athlete=user.athlete)',
  'print("SECRETS " + json.dumps({"digest": credential.digest, "password": user.password}))',
 ].join('\n'), 'SECRETS ', {RIDER_EMAIL: email}));
}

function serverYear(): number {
 return Number(shellLine('from django.utils import timezone\nprint("YEAR " + str(timezone.now().year))', 'YEAR '));
}

function setBirthYear(email: string, year: number | null) {
 shell([
  'import os',
  'from django.contrib.auth import get_user_model',
  'user = get_user_model().objects.get(email=os.environ["RIDER_EMAIL"])',
  'raw = os.environ.get("BIRTH_YEAR", "")',
  'user.athlete.birth_year = int(raw) if raw else None',
  'user.athlete.save(update_fields=["birth_year"])',
 ].join('\n'), {RIDER_EMAIL: email, BIRTH_YEAR: year == null ? '' : String(year)});
}

function expireToken(email: string) {
 shell([
  'import os',
  'from datetime import timedelta',
  'from django.contrib.auth import get_user_model',
  'from django.utils import timezone',
  'from training.models import PersonalAccessToken',
  'user = get_user_model().objects.get(email=os.environ["RIDER_EMAIL"])',
  'updated = PersonalAccessToken.objects.filter(athlete=user.athlete).update(expires_at=timezone.now() - timedelta(seconds=1))',
  'assert updated == 1',
 ].join('\n'), {RIDER_EMAIL: email});
}

function changePassword(email: string, password: string) {
 shell([
  'import os',
  'from django.contrib.auth import get_user_model',
  'user = get_user_model().objects.get(email=os.environ["RIDER_EMAIL"])',
  'user.set_password(os.environ["NEW_PASSWORD"])',
  'user.save(update_fields=["password"])',
 ].join('\n'), {RIDER_EMAIL: email, NEW_PASSWORD: password});
}

async function issue(account: Account, password: unknown = PASSWORD): Promise<Read> {
 return send(account.ctx, TOKEN_URL, {password});
}

async function withBearer(pathname: string, token: string, method: 'get' | 'post' | 'delete' = 'get', account?: Account): Promise<Read> {
 const ctx = account?.ctx ?? await request.newContext({baseURL});
 if (!account) contexts.push(ctx);
 const headers = {Authorization: `Bearer ${token}`};
 return read(await ctx[method](pathname, method === 'post' ? {headers, data: {anything: true}} : {headers}));
}

function withoutStamp(body: any) {
 const copy = {...body};
 delete copy.exported_at;
 return copy;
}

test.beforeAll(async () => {
 test.setTimeout(180_000);
 const port = await freePort();
 baseURL = `http://127.0.0.1:${port}`;
 dbFile = path.join('/tmp', `personal-data-${process.pid}.sqlite3`);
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

test('a bearer token downloads the same archive as the browser and leaves secrets out @smoke', async () => {
 test.setTimeout(60_000);
 const rider = await register('Ada');
 seedArchive(rider.email);
 const issued = await issue(rider);
 expect(issued.status, issued.text).toBe(201);
 expect(issued.headers['cache-control']).toContain('no-store');
 expect(issued.body.token).toMatch(/^siq_[1-9]\d*_[A-Za-z0-9_-]{43}$/);
 const status = await read(await rider.ctx.get(TOKEN_URL));
 expect(status.body).toMatchObject({eligible: true});
 expect(status.body.expires_at).toEqual(expect.any(String));
 expect(status.text).not.toContain(issued.body.token);
 expect(status.headers['cache-control']).toContain('no-store');

 const downloaded = await withBearer(DATA_URL, issued.body.token);
 const browser = await read(await rider.ctx.get(EXPORT_URL));
 expect(downloaded.status, downloaded.text).toBe(200);
 expect(browser.status, browser.text).toBe(200);
 expect(downloaded.headers['cache-control']).toContain('no-store');
 expect(browser.headers['cache-control']).toContain('no-store');
 expect(downloaded.headers['content-disposition']).toContain('filename="surgeiq-lab-data.json"');
 expect(browser.headers['content-disposition']).toContain('filename="surgeiq-lab-data.json"');
 expect(typeof downloaded.body.exported_at).toBe('string');
 expect(withoutStamp(downloaded.body)).toEqual(withoutStamp(browser.body));
 expect(downloaded.body.account.email).toBe(rider.email);
 expect(downloaded.body.workouts.map((row: {name: string}) => row.name)).toEqual(['Mine']);
 expect(downloaded.body.events.map((row: {title: string}) => row.title)).toEqual(['My race']);
 expect(downloaded.body.events_created.map((row: {title: string}) => row.title)).toEqual(['My race']);
 expect(downloaded.body.training_plans[0].items[0].title).toBe('Workout in plan');
 expect(downloaded.body.settings_history[0].value).toBe(280);
 expect(downloaded.body.heart_rate_zone_history[0].zones).toEqual([[120, 140]]);
 expect(downloaded.body.strava_connected).toBe(true);
 expect(downloaded.body.garmin_connected).toBe(false);
 expect(downloaded.body.wahoo_connected).toBe(false);
 expect(downloaded.body.profile.strava_access_token).toBeUndefined();
 const secrets = storedSecrets(rider.email);
 for (const secret of [issued.body.token, 'provider-secret', secrets.digest, secrets.password, PASSWORD]) {
  expect(downloaded.text).not.toContain(secret);
  expect(browser.text).not.toContain(secret);
 }
});

test('the token reads only its own export, including over another session', async () => {
 test.setTimeout(60_000);
 const rider = await register('Bea');
 const issued = await issue(rider);
 expect(issued.status, issued.text).toBe(201);
 const token = issued.body.token;
 const owner = await withBearer(DATA_URL, token);
 expect(owner.status, owner.text).toBe(200);
 const ownerId = owner.body.profile.id;

 expect((await read(await rider.ctx.get(DATA_URL))).status).toBe(401);
 const anon = await request.newContext({baseURL});
 contexts.push(anon);
 expect((await read(await anon.get(`${DATA_URL}?token=${encodeURIComponent(token)}`))).status).toBe(401);
 expect((await withBearer('/api/workouts/', token)).status).toBe(403);
 expect((await withBearer(TOKEN_URL, token)).status).toBe(403);
 expect((await withBearer(TOKEN_URL, token, 'delete')).status).toBe(403);
 expect((await withBearer(DATA_URL, token, 'post')).status).toBe(405);
 expect((await withBearer(`${DATA_URL}?athlete=999`, token)).body.profile.id).toBe(ownerId);
 expect((await withBearer(DATA_URL, 'siq_1_not-a-real-token')).status).toBe(401);

 const other = await register('Cara');
 const crossed = await withBearer(DATA_URL, token, 'get', other);
 expect(crossed.status, crossed.text).toBe(200);
 expect(crossed.body.profile.id).toBe(ownerId);
 expect(crossed.body.account.email).toBe(rider.email);
 const otherExport = await read(await other.ctx.get(EXPORT_URL));
 expect(otherExport.status, otherExport.text).toBe(200);
 expect(otherExport.body.profile.id).not.toBe(ownerId);
 expect(otherExport.text).not.toContain(token);
});

test('a token needs the password, confirmed age, and stops working when age no longer qualifies', async () => {
 test.setTimeout(60_000);
 const rider = await register('Dana');
 const weird = await issue(rider, 12345);
 expect(weird.status, weird.text).toBe(400);
 expect(weird.body.detail).toBe('Your password is incorrect.');
 const issued = await issue(rider);
 expect(issued.status, issued.text).toBe(201);
 const token = issued.body.token;
 const year = serverYear();
 for (const birthYear of [null, year - 17, year - 18]) {
  setBirthYear(rider.email, birthYear);
  const status = await read(await rider.ctx.get(TOKEN_URL));
  expect(status.body.eligible).toBe(false);
  expect(status.body.expires_at).toBeNull();
  const denied = await issue(rider);
  expect(denied.status, denied.text).toBe(403);
  expect(denied.body.detail).toBe('Personal access tokens require a birth year that confirms you are 18 or older.');
  expect((await withBearer(DATA_URL, token)).status).toBe(401);
  expect((await read(await rider.ctx.get(EXPORT_URL))).status).toBe(200);
 }
 setBirthYear(rider.email, year - 19);
 expect((await read(await rider.ctx.get(TOKEN_URL))).body.eligible).toBe(true);
 expect((await withBearer(DATA_URL, token)).status).toBe(200);
});

test('replacing, revoking, expiring, or changing the password kills the previous token', async () => {
 test.setTimeout(60_000);
 const rider = await register('Eve');
 const first = await issue(rider);
 const second = await issue(rider);
 expect(first.status, first.text).toBe(201);
 expect(second.status, second.text).toBe(201);
 expect(second.body.token).not.toBe(first.body.token);
 expect((await withBearer(DATA_URL, first.body.token)).status).toBe(401);
 expect((await withBearer(DATA_URL, second.body.token)).status).toBe(200);
 const removed = await send(rider.ctx, TOKEN_URL, undefined, 'delete');
 expect(removed.status, removed.text).toBe(204);
 expect((await read(await rider.ctx.get(TOKEN_URL))).body.expires_at).toBeNull();
 expect((await withBearer(DATA_URL, second.body.token)).status).toBe(401);
 const third = await issue(rider);
 expect(third.status, third.text).toBe(201);
 expireToken(rider.email);
 expect((await read(await rider.ctx.get(TOKEN_URL))).body.expires_at).toBeNull();
 expect((await withBearer(DATA_URL, third.body.token)).status).toBe(401);
 const fourth = await issue(rider);
 expect(fourth.status, fourth.text).toBe(201);
 changePassword(rider.email, 'A-new-account-password956');
 expect((await withBearer(DATA_URL, fourth.body.token)).status).toBe(401);
});

test('five wrong passwords block the next attempt, and a missing CSRF token creates nothing', async () => {
 test.setTimeout(60_000);
 const locked = await register('Fay');
 for (let attempt = 0; attempt < 5; attempt += 1) {
  const wrong = await issue(locked, 'wrong-password');
  expect(wrong.status, wrong.text).toBe(400);
  expect(wrong.body.detail).toBe('Your password is incorrect.');
 }
 const blocked = await issue(locked);
 expect(blocked.status, blocked.text).toBe(429);
 expect(blocked.body.detail).toBe('Too many attempts. Wait a few minutes and try again.');
 expect((await read(await locked.ctx.get(TOKEN_URL))).body.expires_at).toBeNull();

 const rider = await register('Gia');
 const bare = await read(await rider.ctx.post(TOKEN_URL, {
  data: {password: PASSWORD},
  headers: {Origin: baseURL, Referer: `${baseURL}/`},
 }));
 expect(bare.status).toBe(403);
 expect((await read(await rider.ctx.get(TOKEN_URL))).body).toEqual({eligible: true, expires_at: null});
 const anon = await request.newContext({baseURL});
 contexts.push(anon);
 expect((await read(await anon.post(TOKEN_URL, {data: {password: PASSWORD}}))).status).toBe(403);
});
