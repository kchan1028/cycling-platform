// @covers backend/training/views/__init__.py
// @covers backend/core/settings.py
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync} from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const backendDir = path.resolve(process.cwd(), 'backend');
const VERIFY = 'verify-me';
const RIDE_ID = 5;

type Read = {status: number; text: string; body: any};
type Rider = {rides: number[]; token: string | null; refresh: string | null; queued: number};
type Backend = {child?: ChildProcess; baseURL: string; env: NodeJS.ProcessEnv; dbDir: string};

const backends: Backend[] = [];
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

function statusFor(port: number, host: string): Promise<number> {
 return new Promise(resolve => {
  const req = http.get({host: '127.0.0.1', port, path: '/api/auth/session/', headers: {Host: host}}, res => { res.resume(); resolve(res.statusCode ?? 0); });
  req.on('error', () => resolve(0));
  req.setTimeout(2_000, () => { req.destroy(); resolve(0); });
 });
}

function seed(python: string, env: NodeJS.ProcessEnv) {
 runManage(python, ['shell', '-c', [
  'import os',
  'from datetime import timedelta',
  'from django.contrib.auth import get_user_model',
  'from django.utils import timezone',
  'from training.models import Activity, Athlete',
  'user = get_user_model().objects.create_user("rider", password="Cycle-webhook-9")',
  'now = timezone.now()',
  'connected = os.environ["SEED_CONNECTED"] == "yes"',
  'athlete = Athlete.objects.create(',
  ' user=user, name="Rider", strava_athlete_id=77, health_data_consent_at=now,',
  ' strava_access_token="live-token" if connected else None,',
  ' strava_refresh_token="live-refresh" if connected else None,',
  ' strava_token_expires_at=now + timedelta(days=1) if connected else None)',
  'Activity.objects.create(athlete=athlete, strava_id=5, name="Kept", started_at=now,',
  ' duration_seconds=60, source="strava")',
 ].join('\n')], env);
}

function rider(backend: Backend): Rider {
 const out = runManage(djangoPython(), ['shell', '-c', [
  'import json',
  'from training.models import Athlete',
  'athlete = Athlete.objects.get(strava_athlete_id=77)',
  'print("STATE " + json.dumps({',
  ' "rides": sorted(athlete.activities.values_list("strava_id", flat=True)),',
  ' "token": athlete.strava_access_token,',
  ' "refresh": athlete.strava_refresh_token,',
  ' "queued": athlete.queued_strava_rides.count()}))',
 ].join('\n')], backend.env);
 const line = out.trim().split('\n').filter(part => part.startsWith('STATE ')).pop();
 if (!line) throw new Error(`Could not read the rider\n${out}`);
 return JSON.parse(line.slice('STATE '.length));
}

async function startBackend(label: string, debug: boolean): Promise<Backend> {
 const dbDir = mkdtempSync(path.join(os.tmpdir(), `strava-webhook-${label}-`));
 const backend: Backend = {baseURL: '', env: {}, dbDir};
 backends.push(backend);
 const runHost = `${path.basename(dbDir).toLowerCase().replace(/[^a-z0-9-]/g, '')}.localhost`;
 const python = djangoPython();
 const baseEnv: NodeJS.ProcessEnv = {
  ...process.env,
  DJANGO_DEBUG: debug ? 'true' : 'false',
  DJANGO_SECRET_KEY: 'strava-webhook-e2e-secret',
  DJANGO_SSL_REDIRECT: 'false',
  DJANGO_ALLOWED_HOSTS: `127.0.0.1,localhost,${runHost}`,
  DATABASE_SSL_REQUIRE: 'false',
  DATABASE_URL: `sqlite:///${path.join(dbDir, 'db.sqlite3')}`,
  EMAIL_BACKEND: 'django.core.mail.backends.locmem.EmailBackend',
  STRAVA_CLIENT_ID: '',
  STRAVA_CLIENT_SECRET: '',
  STRAVA_WEBHOOK_VERIFY_TOKEN: VERIFY,
  // Empty on purpose: the id is what a deployed backend refuses events without.
  STRAVA_WEBHOOK_SUBSCRIPTION_ID: '',
  SEED_CONNECTED: debug ? 'no' : 'yes',
 };
 backend.env = baseEnv;
 runManage(python, ['migrate', '--verbosity', '0'], baseEnv);
 runManage(python, ['createcachetable'], baseEnv);
 seed(python, baseEnv);
 let log = '';
 for (let attempt = 0; attempt < 3; attempt++) {
  const port = await freePort();
  backend.baseURL = `http://127.0.0.1:${port}`;
  backend.env = {...baseEnv, FRONTEND_URL: backend.baseURL};
  log = '';
  const child = spawn(python, ['manage.py', 'runserver', `127.0.0.1:${port}`, '--noreload'], {
   cwd: backendDir, env: backend.env, stdio: ['ignore', 'pipe', 'pipe'],
  });
  backend.child = child;
  child.stdout?.on('data', chunk => { log += chunk; });
  child.stderr?.on('data', chunk => { log += chunk; });
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline && child.exitCode == null) {
   try {
    if (await statusFor(port, `${runHost}:${port}`) === 200 && child.exitCode == null) return backend;
   } catch {
    // Not accepting connections yet.
   }
   await new Promise(resolve => setTimeout(resolve, 200));
  }
  child.kill('SIGTERM');
  backend.child = undefined;
  if (!/already in use/i.test(log)) break;
 }
 throw new Error(`${label} API server did not start\n${log}`);
}

async function contextFor(backend: Backend): Promise<APIRequestContext> {
 const ctx = await request.newContext({baseURL: backend.baseURL});
 contexts.push(ctx);
 return ctx;
}

test.beforeAll(async () => {
 test.setTimeout(360_000);
 await startBackend('deployed', false);
 await startBackend('local', true);
});

test.afterAll(() => {
 for (const backend of backends) {
  backend.child?.kill('SIGTERM');
  if (backend.dbDir) rmSync(backend.dbDir, {recursive: true, force: true});
 }
});

test.afterEach(async () => {
 await Promise.all(contexts.splice(0).map(ctx => ctx.dispose()));
});

test('a deployed backend ignores webhook events until the subscription id is set @smoke', async () => {
 test.setTimeout(60_000);
 const deployed = backends[0];
 const ctx = await contextFor(deployed);
 const events = [
  {object_type: 'activity', aspect_type: 'create', object_id: 6},
  {object_type: 'activity', aspect_type: 'delete', object_id: RIDE_ID},
  {object_type: 'athlete', aspect_type: 'update', object_id: 77, updates: {authorized: 'false'}},
 ];
 for (const subscriptionId of [42, '', undefined] as const) {
  for (const event of events) {
   const data = subscriptionId === undefined
    ? {owner_id: 77, ...event}
    : {subscription_id: subscriptionId, owner_id: 77, ...event};
   const response = await read(await ctx.post('/api/strava/webhook/', {data}));
   expect(response.status, response.text).toBe(200);
   expect(response.body, response.text).toEqual({status: 'ignored'});
  }
 }
 expect(rider(deployed)).toEqual({rides: [RIDE_ID], token: 'live-token', refresh: 'live-refresh', queued: 0});

 const challenge = await read(await ctx.get('/api/strava/webhook/', {
  params: {'hub.mode': 'subscribe', 'hub.verify_token': VERIFY, 'hub.challenge': 'abc'},
 }));
 expect(challenge.status, challenge.text).toBe(200);
 expect(challenge.body, challenge.text).toEqual({'hub.challenge': 'abc'});

 const refused = await read(await ctx.get('/api/strava/webhook/', {
  params: {'hub.mode': 'subscribe', 'hub.verify_token': 'wrong', 'hub.challenge': 'abc'},
 }));
 expect(refused.status, refused.text).toBe(403);
 expect(rider(deployed)).toEqual({rides: [RIDE_ID], token: 'live-token', refresh: 'live-refresh', queued: 0});
});

test('a local backend still reads webhook events when the subscription id is unset @smoke', async () => {
 test.setTimeout(60_000);
 const local = backends[1];
 const ctx = await contextFor(local);
 // No Strava tokens, so a read event answers without calling Strava.
 const processed = await read(await ctx.post('/api/strava/webhook/', {data: {
  owner_id: 77, object_type: 'activity', aspect_type: 'create', object_id: 6,
 }}));
 expect(processed.status, processed.text).toBe(200);
 expect(processed.body, processed.text).toEqual({status: 'event processed'});
 expect(rider(local)).toEqual({rides: [RIDE_ID], token: null, refresh: null, queued: 0});

 const unknown = await read(await ctx.post('/api/strava/webhook/', {data: {
  subscription_id: 9, owner_id: 999, object_type: 'activity', aspect_type: 'create', object_id: 8,
 }}));
 expect(unknown.status, unknown.text).toBe(200);
 expect(unknown.body, unknown.text).toEqual({status: 'ignored'});

 const challenge = await read(await ctx.get('/api/strava/webhook/', {
  params: {'hub.mode': 'subscribe', 'hub.verify_token': VERIFY, 'hub.challenge': 'local-ok'},
 }));
 expect(challenge.status, challenge.text).toBe(200);
 expect(challenge.body, challenge.text).toEqual({'hub.challenge': 'local-ok'});
});
