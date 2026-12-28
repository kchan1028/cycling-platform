// @covers backend/training/urls.py
// @covers backend/training/views/__init__.py
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync} from 'node:fs';
import os from 'node:os';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';

const backendDir = path.resolve(process.cwd(), 'backend');
const PASSWORD = 'Cycle-states-api-9';
const FORGED_DAY = '1999-01-01';
const FORGED_READINESS = 99;

type Account = {ctx: APIRequestContext; email: string};
type Read = {status: number; text: string; body: any};
type StoredState = {id: number; date: string; readiness: number};

let server: ChildProcess | undefined;
let baseURL = '';
let dbDir = '';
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

async function call(ctx: APIRequestContext, method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', pathname: string, data?: unknown): Promise<Read> {
 const session = await read(await ctx.get('/api/auth/session/'));
 expect(session.status, session.text).toBe(200);
 const headers = {Origin: baseURL, Referer: `${baseURL}/`, 'X-CSRFToken': session.body.csrf_token};
 return read(await ctx.fetch(pathname, {method, data, headers}));
}

async function register(name: string): Promise<Account> {
 const email = `rider.${name}.${Date.now()}.${contexts.length}@example.com`.toLowerCase();
 const ctx = await request.newContext({baseURL});
 contexts.push(ctx);
 const created = await call(ctx, 'POST', '/api/auth/session/', {
  action: 'register', email, password: PASSWORD, name, role: 'athlete', health_consent: true, birth_year: 1990,
 });
 expect(created.status, created.text).toBe(200);
 expect(created.body.user.email).toBe(email);
 // As the app does on a first visit: a day's numbers are only saved once the rider's time zone is known.
 const zone = await call(ctx, 'POST', '/api/account/timezone/default/', {timezone: 'America/Los_Angeles'});
 expect(zone.body.timezone, zone.text).toBe('America/Los_Angeles');
 return {ctx, email};
}

function forged(date: string) {
 return {
  date,
  readiness: FORGED_READINESS,
  acute_load: 1,
  chronic_load: 2,
  form: 3,
  sleep_score: 4,
  workout_completion: 0.1,
 };
}

function storedStates(email: string): StoredState[] {
 const out = runManage(djangoPython(), ['shell', '-c', [
  'import json, os',
  'from django.contrib.auth import get_user_model',
  'from training.models import DailyState',
  'user = get_user_model().objects.get(email=os.environ["RIDER_EMAIL"])',
  'rows = DailyState.objects.filter(athlete=user.athlete).order_by("id")',
  'print("STATES " + json.dumps([{"id": row.id, "date": row.date.isoformat(), "readiness": row.readiness} for row in rows]))',
 ].join('\n')], {...serverEnv, RIDER_EMAIL: email});
 const line = out.trim().split('\n').filter(part => part.startsWith('STATES ')).pop();
 if (!line) throw new Error(`Could not read daily states\n${out}`);
 return JSON.parse(line.slice('STATES '.length));
}

function statusFor(port: number, host: string): Promise<number> {
 return new Promise(resolve => {
  const req = http.get({host: '127.0.0.1', port, path: '/api/auth/session/', headers: {Host: host}}, res => { res.resume(); resolve(res.statusCode ?? 0); });
  req.on('error', () => resolve(0));
  // A process that accepts the connection but never answers must not stall setup.
  req.setTimeout(2_000, () => { req.destroy(); resolve(0); });
 });
}

test.beforeAll(async () => {
 test.setTimeout(180_000);
 // A database in a directory made for this run only, so nothing from another run is reused or deleted.
 dbDir = mkdtempSync(path.join(os.tmpdir(), 'states-api-removed-'));
 const runHost = `${path.basename(dbDir).toLowerCase().replace(/[^a-z0-9-]/g, '')}.localhost`;
 const python = djangoPython();
 const baseEnv = {
  ...process.env,
  DJANGO_DEBUG: 'true',
  DJANGO_SSL_REDIRECT: 'false',
  // This run's own host name: only the server started below accepts it.
  DJANGO_ALLOWED_HOSTS: `127.0.0.1,localhost,${runHost}`,
  DATABASE_SSL_REQUIRE: 'false',
  DATABASE_URL: `sqlite:///${path.join(dbDir, 'db.sqlite3')}`,
  EMAIL_BACKEND: 'django.core.mail.backends.locmem.EmailBackend',
 };
 serverEnv = baseEnv;
 runManage(python, ['migrate', '--verbosity', '0'], baseEnv);
 runManage(python, ['createcachetable'], baseEnv);
 // The port is chosen just before launch, and chosen again if another process took it first.
 let log = '';
 for (let attempt = 0; attempt < 3; attempt++) {
  const port = await freePort();
  baseURL = `http://127.0.0.1:${port}`;
  serverEnv = {...baseEnv, FRONTEND_URL: baseURL};
  log = '';
  const child = spawn(python, ['manage.py', 'runserver', `127.0.0.1:${port}`, '--noreload'], {
   cwd: backendDir, env: serverEnv, stdio: ['ignore', 'pipe', 'pipe'],
  });
  // Tracked at once, so teardown stops it even if setup times out.
  server = child;
  child.stdout?.on('data', chunk => { log += chunk; });
  child.stderr?.on('data', chunk => { log += chunk; });
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline && child.exitCode == null) {
   try {
    // Another Django on this port would refuse our run's host name, so a 200 is our own server.
    // fetch drops a custom Host header, so the check uses node:http.
    if (await statusFor(port, `${runHost}:${port}`) === 200 && child.exitCode == null) return;
   } catch {
    // Not accepting connections yet.
   }
   await new Promise(resolve => setTimeout(resolve, 200));
  }
  child.kill('SIGTERM');
  server = undefined;
  if (!/already in use/i.test(log)) break;
 }
 throw new Error(`API server did not start\n${log}`);
});

test.afterAll(() => {
 server?.kill('SIGTERM');
 if (dbDir) rmSync(dbDir, {recursive: true, force: true});
});

test.afterEach(async () => {
 await Promise.all(contexts.splice(0).map(ctx => ctx.dispose()));
});

test('a rider cannot read or write daily readiness, and the dashboard works it out @smoke', async () => {
 test.setTimeout(60_000);
 const anonymous = await request.newContext({baseURL});
 contexts.push(anonymous);
 expect((await read(await anonymous.get('/api/states/'))).status).toBe(404);

 const rider = await register('Ada');
 expect((await call(rider.ctx, 'GET', '/api/states/')).status).toBe(404);
 const posted = await call(rider.ctx, 'POST', '/api/states/', forged(FORGED_DAY));
 expect(posted.status, posted.text).toBe(404);
 expect(storedStates(rider.email)).toEqual([]);

 const dashboard = await call(rider.ctx, 'GET', '/api/dashboard/');
 expect(dashboard.status, dashboard.text).toBe(200);
 expect(dashboard.body.state.readiness).not.toBe(FORGED_READINESS);
 expect(dashboard.body.state.date).not.toBe(FORGED_DAY);
 const stored = storedStates(rider.email);
 expect(stored).toHaveLength(1);
 expect(stored[0].date).toBe(dashboard.body.state.date);
 expect(stored[0].readiness).toBe(dashboard.body.state.readiness);
 // The row exists now, so a 404 here means the detail route is gone, not that the row is missing.
 expect((await call(rider.ctx, 'GET', `/api/states/${stored[0].id}/`)).status).toBe(404);

 const overwrite = await call(rider.ctx, 'POST', '/api/states/', forged(dashboard.body.state.date));
 expect(overwrite.status, overwrite.text).toBe(404);
 expect(storedStates(rider.email)).toEqual(stored);
});

test('updating or deleting a day through /api/states/ leaves the dashboard number in place @smoke', async () => {
 test.setTimeout(60_000);
 const rider = await register('Bea');
 const dashboard = await call(rider.ctx, 'GET', '/api/dashboard/');
 expect(dashboard.status, dashboard.text).toBe(200);
 const before = storedStates(rider.email);
 expect(before).toHaveLength(1);
 expect(before[0].readiness).toBe(dashboard.body.state.readiness);

 for (const method of ['PUT', 'PATCH', 'DELETE'] as const) {
  const list = await call(rider.ctx, method, '/api/states/', forged(before[0].date));
  expect(list.status, list.text).toBe(404);
  const detail = await call(rider.ctx, method, `/api/states/${before[0].id}/`, forged(before[0].date));
  expect(detail.status, detail.text).toBe(404);
 }
 expect(storedStates(rider.email)).toEqual(before);
});
