// @covers backend/training/management/commands/create_first_admin.py
// @covers backend/training/auth.py
// @covers backend/training/services/invites.py
// @covers backend/training/views/invites.py
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync} from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const backendDir = path.resolve(process.cwd(), 'backend');
const PASSWORD = 'Unique-Ride-734!';
const KEPT_PASSWORD = 'Another-Pass-91!';
const RIDER_EMAIL = 'rider@example.com';
const ADMIN_EMAIL = 'owner@example.com';

type Read = {status: number; text: string; body: any};
type Run = {status: number | null; stdout: string; stderr: string};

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

function manage(args: string[], env: NodeJS.ProcessEnv, input = ''): Run {
 // detached drops the controlling terminal, so getpass reads this pipe instead of a keyboard.
 const result = spawnSync(djangoPython(), ['manage.py', ...args], {
  cwd: backendDir, env, input, encoding: 'utf8', detached: true, timeout: 60_000,
 });
 return {status: result.status, stdout: result.stdout || '', stderr: result.stderr || ''};
}

function output(run: Run): string {
 return `${run.stdout}\n${run.stderr}`;
}

function firstAdmin(env: NodeJS.ProcessEnv, email: string, name: string, typed: [string, string] = [PASSWORD, PASSWORD]): Run {
 return manage(['create_first_admin', '--email', email, '--name', name], env, `${typed[0]}\n${typed[1]}\n`);
}

function spawnAdmin(env: NodeJS.ProcessEnv, email: string, name: string): Promise<Run> {
 const python = djangoPython();
 return new Promise(resolve => {
  const child = spawn(python, ['manage.py', 'create_first_admin', '--email', email, '--name', name], {
   cwd: backendDir, env, detached: true, stdio: ['pipe', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  const timer = setTimeout(() => {
   try { process.kill(-child.pid!, 'SIGTERM'); } catch { child.kill('SIGTERM'); }
  }, 60_000);
  child.stdout?.setEncoding('utf8');
  child.stderr?.setEncoding('utf8');
  child.stdout?.on('data', chunk => { stdout += chunk; });
  child.stderr?.on('data', chunk => { stderr += chunk; });
  child.on('error', error => {
   clearTimeout(timer);
   resolve({status: 1, stdout, stderr: `${stderr}${error.message}`});
  });
  child.on('close', status => {
   clearTimeout(timer);
   resolve({status, stdout, stderr});
  });
  child.stdin?.on('error', () => {});
  child.stdin?.end(`${PASSWORD}\n${PASSWORD}\n`);
 });
}

function startFirstAdmin(env: NodeJS.ProcessEnv, email: string, name: string) {
 const child = spawn(djangoPython(), ['manage.py', 'create_first_admin', '--email', email, '--name', name], {
  cwd: backendDir, env: {...env, PYTHONUNBUFFERED: '1'}, detached: true, stdio: ['pipe', 'pipe', 'pipe'],
 });
 let stdout = '';
 let stderr = '';
 const result = new Promise<Run>(resolve => {
  const timer = setTimeout(() => {
   try { process.kill(-child.pid!, 'SIGTERM'); } catch { child.kill('SIGTERM'); }
  }, 60_000);
  child.stdout?.setEncoding('utf8');
  child.stderr?.setEncoding('utf8');
  child.stdout?.on('data', chunk => { stdout += chunk; });
  child.stderr?.on('data', chunk => { stderr += chunk; });
  child.on('error', error => {
   clearTimeout(timer);
   resolve({status: 1, stdout, stderr: `${stderr}${error.message}`});
  });
  child.on('close', status => {
   clearTimeout(timer);
   resolve({status, stdout, stderr});
  });
  child.stdin?.on('error', () => {});
 });
 return {
  text: () => `${stdout}\n${stderr}`,
  send(line: string) { child.stdin?.write(`${line}\n`); },
  close() { child.stdin?.end(); },
  stop() {
   try {
    if (child.pid) process.kill(-child.pid, 'SIGTERM');
   } catch {
    try { child.kill('SIGTERM'); } catch { /* already exited */ }
   }
  },
  result,
 };
}

async function untilPrompt(pending: {text: () => string; result: Promise<Run>}, needle: string) {
 const deadline = Date.now() + 30_000;
 let finished: Run | undefined;
 pending.result.then(run => { finished = run; });
 while (!pending.text().includes(needle) && !finished && Date.now() < deadline) {
  await new Promise(resolve => setTimeout(resolve, 50));
 }
 expect(pending.text(), finished ? output(finished) : pending.text()).toContain(needle);
}

function seedTakenAddress(env: NodeJS.ProcessEnv) {
 const run = manage(['shell', '-c', [
  'import os',
  'from django.contrib.auth import get_user_model',
  'from training.models import Athlete',
  'user = get_user_model().objects.create_user("rider", email="owner@example.com", password=os.environ["KEPT_PASSWORD"])',
  'Athlete.objects.create(user=user, name="Rider")',
  'print("SEEDED=" + user.username)',
 ].join('\n')], {...env, KEPT_PASSWORD});
 if (run.status !== 0 || !run.stdout.includes('SEEDED=rider')) throw new Error(`could not seed the taken address\n${output(run)}`);
}

function seedOtherAdmin(env: NodeJS.ProcessEnv) {
 const run = manage(['shell', '-c', [
  'import os',
  'from django.contrib.auth import get_user_model',
  'from training.models import Athlete',
  'user = get_user_model().objects.create_user("other", email="other@example.com", password=os.environ["KEPT_PASSWORD"])',
  'Athlete.objects.create(user=user, name="Other", role="admin")',
  'print("SEEDED=" + user.username)',
 ].join('\n')], {...env, KEPT_PASSWORD});
 if (run.status !== 0 || !run.stdout.includes('SEEDED=other')) throw new Error(`could not seed the other admin\n${output(run)}`);
}

function takenAccount(env: NodeJS.ProcessEnv) {
 const run = manage(['shell', '-c', [
  'import os',
  'from django.contrib.auth import get_user_model',
  'from training.models import Athlete',
  'user = get_user_model().objects.get()',
  'athlete = Athlete.objects.get()',
  'print("USERNAME=" + user.username)',
  'print("EMAIL=" + user.email)',
  'print("KEPT=" + str(user.check_password(os.environ["KEPT_PASSWORD"])).lower())',
  'print("TYPED=" + str(user.check_password(os.environ["TYPED_PASSWORD"])).lower())',
  'print("ROLE=" + athlete.role)',
  'print("NAME=" + athlete.name)',
  'print("USERS=" + str(get_user_model().objects.count()))',
  'print("ADMINS=" + str(Athlete.objects.filter(role="admin").count()))',
 ].join('\n')], {...env, KEPT_PASSWORD, TYPED_PASSWORD: PASSWORD});
 if (run.status !== 0) throw new Error(`shell failed\n${output(run)}`);
 const value = (key: string) => {
  const line = run.stdout.split('\n').find(row => row.startsWith(`${key}=`));
  if (line === undefined) throw new Error(`shell did not report ${key}\n${output(run)}`);
  return line.slice(key.length + 1);
 };
 return {
  username: value('USERNAME'),
  email: value('EMAIL'),
  kept: value('KEPT') === 'true',
  typed: value('TYPED') === 'true',
  role: value('ROLE'),
  name: value('NAME'),
  users: Number(value('USERS')),
  admins: Number(value('ADMINS')),
 };
}

async function boot(env: NodeJS.ProcessEnv): Promise<{url: string; stop: () => void}> {
 const port = await freePort();
 const url = `http://127.0.0.1:${port}`;
 let log = '';
 const child = spawn(djangoPython(), ['manage.py', 'runserver', `127.0.0.1:${port}`, '--noreload'], {
  cwd: backendDir, env: {...env, FRONTEND_URL: url, PYTHONUNBUFFERED: '1'}, stdio: ['ignore', 'pipe', 'pipe'],
 });
 child.stdout?.on('data', chunk => { log += chunk; });
 child.stderr?.on('data', chunk => { log += chunk; });
 const deadline = Date.now() + 30_000;
 while (Date.now() < deadline && child.exitCode == null) {
  if (await statusFor(port, `127.0.0.1:${port}`) === 200) return {url, stop: () => child.kill('SIGTERM')};
  await new Promise(resolve => setTimeout(resolve, 200));
 }
 child.kill('SIGTERM');
 throw new Error(`API server did not start\n${log}`);
}

function snapshot(env: NodeJS.ProcessEnv): {users: number; admins: string; rows: string} {
 const run = manage(['shell', '-c', [
  'from django.contrib.auth import get_user_model',
  'from training.models import Athlete',
  'print("USERS=" + str(get_user_model().objects.count()))',
  'print("ADMINS=" + ",".join(Athlete.objects.filter(role="admin").order_by("id").values_list("user__email", flat=True)))',
  'print("ROWS=" + ",".join(f"{athlete.user.email}:{athlete.role}:{athlete.name}" for athlete in Athlete.objects.select_related("user").order_by("id")))',
 ].join('\n')], env);
 if (run.status !== 0) throw new Error(`shell failed\n${output(run)}`);
 const value = (key: string) => {
  const line = run.stdout.split('\n').find(row => row.startsWith(`${key}=`));
  if (line === undefined) throw new Error(`shell did not report ${key}\n${output(run)}`);
  return line.slice(key.length + 1);
 };
 return {users: Number(value('USERS')), admins: value('ADMINS'), rows: value('ROWS')};
}

function seedRider(env: NodeJS.ProcessEnv) {
 const run = manage(['shell', '-c', [
  'from django.contrib.auth import get_user_model',
  'from training.models import Athlete',
  `user = get_user_model().objects.create_user("rider", email="${RIDER_EMAIL}", password="${KEPT_PASSWORD}")`,
  'Athlete.objects.create(user=user, name="Rider")',
  'print("SEEDED=" + user.email)',
 ].join('\n')], env);
 if (run.status !== 0 || !run.stdout.includes(`SEEDED=${RIDER_EMAIL}`)) throw new Error(`could not seed a rider\n${output(run)}`);
}

function expectRefused(run: Run, reason: string) {
 expect(run.status, output(run)).not.toBe(0);
 expect(output(run), output(run)).toContain(reason);
 expect(output(run)).not.toContain(PASSWORD);
 expect(output(run)).not.toContain(KEPT_PASSWORD);
}

async function read(response: APIResponse): Promise<Read> {
 const text = await response.text();
 let body: any = null;
 if (text) {
  try { body = JSON.parse(text); } catch { body = text; }
 }
 return {status: response.status(), text, body};
}

async function post(ctx: APIRequestContext, pathname: string, data: unknown): Promise<Read> {
 const session = await read(await ctx.get('/api/auth/session/'));
 expect(session.status, session.text).toBe(200);
 const headers = {Origin: baseURL, Referer: `${baseURL}/`, 'X-CSRFToken': session.body.csrf_token};
 return read(await ctx.post(pathname, {data, headers}));
}

function statusFor(port: number, host: string): Promise<number> {
 return new Promise(resolve => {
  const req = http.get({host: '127.0.0.1', port, path: '/api/auth/session/', headers: {Host: host}}, res => { res.resume(); resolve(res.statusCode ?? 0); });
  req.on('error', () => resolve(0));
  req.setTimeout(2_000, () => { req.destroy(); resolve(0); });
 });
}

test.beforeAll(async () => {
 test.setTimeout(180_000);
 dbDir = mkdtempSync(path.join(os.tmpdir(), 'create-first-admin-'));
 const runHost = `${path.basename(dbDir).toLowerCase().replace(/[^a-z0-9-]/g, '')}.localhost`;
 const python = djangoPython();
 const baseEnv = {
  ...process.env,
  DJANGO_DEBUG: 'true',
  DJANGO_SSL_REDIRECT: 'false',
  DJANGO_ALLOWED_HOSTS: `127.0.0.1,localhost,${runHost}`,
  DATABASE_SSL_REQUIRE: 'false',
  DATABASE_URL: `sqlite:///${path.join(dbDir, 'db.sqlite3')}`,
  ACCOUNTS_INVITE_ONLY: 'true',
  EMAIL_BACKEND: 'django.core.mail.backends.locmem.EmailBackend',
 };
 const migrated = manage(['migrate', '--verbosity', '0'], baseEnv);
 if (migrated.status !== 0) throw new Error(`migrate failed\n${output(migrated)}`);
 const cache = manage(['createcachetable'], baseEnv);
 if (cache.status !== 0) throw new Error(`createcachetable failed\n${output(cache)}`);
 let log = '';
 for (let attempt = 0; attempt < 3; attempt++) {
  const port = await freePort();
  baseURL = `http://127.0.0.1:${port}`;
  serverEnv = {...baseEnv, FRONTEND_URL: baseURL};
  log = '';
  const child = spawn(python, ['manage.py', 'runserver', `127.0.0.1:${port}`, '--noreload'], {
   cwd: backendDir, env: serverEnv, stdio: ['ignore', 'pipe', 'pipe'],
  });
  server = child;
  child.stdout?.on('data', chunk => { log += chunk; });
  child.stderr?.on('data', chunk => { log += chunk; });
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline && child.exitCode == null) {
   if (await statusFor(port, `${runHost}:${port}`) === 200 && child.exitCode == null) return;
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

test('the first admin can sign in and invite, and a bad or repeated run changes nothing @smoke', async () => {
 test.setTimeout(120_000);
 const anonymous = await request.newContext({baseURL});
 contexts.push(anonymous);
 const blocked = await post(anonymous, '/api/auth/session/', {
  action: 'register', email: 'new.rider@example.com', password: PASSWORD, name: 'New Rider', role: 'athlete',
  health_consent: true, birth_year: 1990,
 });
 expect(blocked.status, blocked.text).toBe(400);
 expect(blocked.body.code).toBe('invite_required');
 expect((await post(anonymous, '/api/admin/invites/', {email: 'friend@example.com'})).status).toBe(403);

 expectRefused(firstAdmin(serverEnv, 'not-an-email', 'Owner'), 'valid email');
 expectRefused(firstAdmin(serverEnv, ADMIN_EMAIL, '  '), '1 to 120');
 expectRefused(firstAdmin(serverEnv, ADMIN_EMAIL, 'A'.repeat(121)), '1 to 120');
 expectRefused(firstAdmin(serverEnv, ADMIN_EMAIL, 'Owner', ['short', 'short']), 'too short');
 expectRefused(firstAdmin(serverEnv, ADMIN_EMAIL, 'Owner', [PASSWORD, `${PASSWORD}x`]), "don't match");
 expect(snapshot(serverEnv).users).toBe(0);

 seedRider(serverEnv);
 const kept = firstAdmin(serverEnv, `  ${RIDER_EMAIL.toUpperCase()}  `, 'Taken');
 expectRefused(kept, 'already exists');
 const riderLogin = await post(anonymous, '/api/auth/session/', {action: 'login', email: RIDER_EMAIL, password: KEPT_PASSWORD});
 expect(riderLogin.status, riderLogin.text).toBe(200);
 expect(riderLogin.body.user.email).toBe(RIDER_EMAIL);
 expect(riderLogin.body.user.email_verified).toBe(false);
 expect(riderLogin.body.user.health_consent).toBe(false);
 const rider = await read(await anonymous.get('/api/athletes/'));
 expect(rider.status, rider.text).toBe(200);
 expect(rider.body).toEqual([expect.objectContaining({name: 'Rider', role: 'athlete'})]);
 const stolen = await post(anonymous, '/api/auth/session/', {action: 'login', email: RIDER_EMAIL, password: PASSWORD});
 expect(stolen.status, stolen.text).toBe(400);
 expect((await post(anonymous, '/api/admin/invites/', {email: 'friend@example.com'})).status).toBe(403);
 expect(snapshot(serverEnv)).toMatchObject({users: 1, admins: '', rows: `${RIDER_EMAIL}:athlete:Rider`});

 const created = firstAdmin(serverEnv, 'Owner@Example.com', '  Owner  ');
 expect(created.status, output(created)).toBe(0);
 expect(created.stdout).toContain(`Admin account created for ${ADMIN_EMAIL}.`);
 expect(created.stdout).toContain('confirm the email address in My profile');
 expect(created.stdout).toContain('processing of training data');
 expect(output(created)).not.toContain(PASSWORD);
 expect(output(created)).not.toContain(KEPT_PASSWORD);

 const adminCtx = await request.newContext({baseURL});
 contexts.push(adminCtx);
 const login = await post(adminCtx, '/api/auth/session/', {action: 'login', email: 'Owner@Example.com', password: PASSWORD});
 expect(login.status, login.text).toBe(200);
 expect(login.body.user).toMatchObject({email: ADMIN_EMAIL, email_verified: false, health_consent: false});
 const admin = await read(await adminCtx.get('/api/athletes/'));
 expect(admin.status, admin.text).toBe(200);
 expect(admin.body).toEqual([expect.objectContaining({name: 'Owner', role: 'admin'})]);
 const invite = await post(adminCtx, '/api/admin/invites/', {email: 'Friend@Example.com'});
 expect(invite.status, invite.text).toBe(201);
 expect(invite.body).toMatchObject({email: 'friend@example.com', status: 'unused', used_at: null});
 const list = await read(await adminCtx.get('/api/admin/invites/'));
 expect(list.status, list.text).toBe(200);
 expect(list.body.invite_only).toBe(true);
 expect(list.body.invites).toContainEqual(expect.objectContaining({email: 'friend@example.com', status: 'unused'}));
 expect(snapshot(serverEnv)).toMatchObject({users: 2, admins: ADMIN_EMAIL});

 const second = firstAdmin(serverEnv, 'second@example.com', 'Second');
 expectRefused(second, 'already exists');
 const absent = await post(anonymous, '/api/auth/session/', {action: 'login', email: 'second@example.com', password: PASSWORD});
 expect(absent.status, absent.text).toBe(400);
 expect(snapshot(serverEnv)).toMatchObject({users: 2, admins: ADMIN_EMAIL, rows: `${RIDER_EMAIL}:athlete:Rider,${ADMIN_EMAIL}:admin:Owner`});
});

test('only one of two racing creates becomes the admin', async () => {
 test.setTimeout(180_000);
 const raceDir = mkdtempSync(path.join(os.tmpdir(), 'create-first-admin-race-'));
 try {
  const raceEnv = {...serverEnv, DATABASE_URL: `sqlite:///${path.join(raceDir, 'db.sqlite3')}`};
  const migrated = manage(['migrate', '--verbosity', '0'], raceEnv);
  expect(migrated.status, output(migrated)).toBe(0);
  const [one, two] = await Promise.all([
   spawnAdmin(raceEnv, 'one@example.com', 'One'),
   spawnAdmin(raceEnv, 'two@example.com', 'Two'),
  ]);
  const runs = [one, two];
  const detail = runs.map(output).join('\n---\n');
  const won = runs.filter(run => run.status === 0);
  expect(won, detail).toHaveLength(1);
  // The loser must be turned away by the first one's admin or by the database lock, not by a timeout or a crash.
  const [lost] = runs.filter(run => run.status !== 0);
  expect(lost.status, detail).toBe(1);
  expect(output(lost), detail).toMatch(/An admin account already exists|database is locked/);
  for (const run of runs) expect(output(run)).not.toContain(PASSWORD);
  const created = won[0].stdout.match(/Admin account created for (\S+)\./);
  expect(created?.[1], detail).toMatch(/^(one|two)@example\.com$/);
  const state = snapshot(raceEnv);
  // SQLite reports the wait as "database is locked"; Postgres returns "already exists". Either way one account remains.
  expect(state, detail).toEqual({
   users: 1,
   admins: created?.[1],
   rows: `${created?.[1]}:admin:${created?.[1] === 'one@example.com' ? 'One' : 'Two'}`,
  });
 } finally {
  rmSync(raceDir, {recursive: true, force: true});
 }
});

test('an account created with that address while the password is typed is left alone', async () => {
 test.setTimeout(180_000);
 const takenDir = mkdtempSync(path.join(os.tmpdir(), 'create-first-admin-taken-'));
 const env = {...serverEnv, DATABASE_URL: `sqlite:///${path.join(takenDir, 'db.sqlite3')}`};
 let pending: ReturnType<typeof startFirstAdmin> | undefined;
 let site: {url: string; stop: () => void} | undefined;
 try {
  const migrated = manage(['migrate', '--verbosity', '0'], env);
  expect(migrated.status, output(migrated)).toBe(0);
  const cache = manage(['createcachetable'], env);
  expect(cache.status, output(cache)).toBe(0);
  pending = startFirstAdmin(env, 'Owner@Example.com', 'Owner');
  // The address is taken after the early checks, while the command waits to confirm the password.
  await untilPrompt(pending, 'Password:');
  pending.send(PASSWORD);
  await untilPrompt(pending, 'again');
  seedTakenAddress(env);
  pending.send(PASSWORD);
  pending.close();
  const run = await pending.result;
  expectRefused(run, 'An account with this email address already exists');
  expect(run.stdout).not.toContain('Admin account created');
  expect(takenAccount(env)).toEqual({
   username: 'rider',
   email: 'owner@example.com',
   kept: true,
   typed: false,
   role: 'athlete',
   name: 'Rider',
   users: 1,
   admins: 0,
  });

  site = await boot(env);
  const ctx = await request.newContext({baseURL: site.url});
  contexts.push(ctx);
  async function send(pathname: string, data: unknown): Promise<Read> {
   const session = await read(await ctx.get('/api/auth/session/'));
   expect(session.status, session.text).toBe(200);
   const headers = {Origin: site!.url, Referer: `${site!.url}/`, 'X-CSRFToken': session.body.csrf_token};
   return read(await ctx.post(pathname, {data, headers}));
  }
  const kept = await send('/api/auth/session/', {action: 'login', email: 'Owner@Example.com', password: KEPT_PASSWORD});
  expect(kept.status, kept.text).toBe(200);
  expect(kept.body.user).toMatchObject({email: 'owner@example.com', email_verified: false, health_consent: false});
  const profile = await read(await ctx.get('/api/athletes/'));
  expect(profile.status, profile.text).toBe(200);
  expect(profile.body).toEqual([expect.objectContaining({name: 'Rider', role: 'athlete'})]);
  expect((await send('/api/admin/invites/', {email: 'friend@example.com'})).status).toBe(403);

  const other = await request.newContext({baseURL: site.url});
  contexts.push(other);
  const otherSession = await read(await other.get('/api/auth/session/'));
  expect(otherSession.status, otherSession.text).toBe(200);
  const stolen = await read(await other.post('/api/auth/session/', {
   data: {action: 'login', email: 'owner@example.com', password: PASSWORD},
   headers: {Origin: site.url, Referer: `${site.url}/`, 'X-CSRFToken': otherSession.body.csrf_token},
  }));
  expect(stolen.status, stolen.text).toBe(400);
  expect(takenAccount(env)).toMatchObject({users: 1, admins: 0, role: 'athlete', kept: true, typed: false});
 } finally {
  site?.stop();
  pending?.stop();
  rmSync(takenDir, {recursive: true, force: true});
 }
});

test('an admin created while the password is typed is the one that remains', async () => {
 test.setTimeout(180_000);
 const otherDir = mkdtempSync(path.join(os.tmpdir(), 'create-first-admin-other-'));
 const env = {...serverEnv, DATABASE_URL: `sqlite:///${path.join(otherDir, 'db.sqlite3')}`};
 let pending: ReturnType<typeof startFirstAdmin> | undefined;
 let site: {url: string; stop: () => void} | undefined;
 try {
  const migrated = manage(['migrate', '--verbosity', '0'], env);
  expect(migrated.status, output(migrated)).toBe(0);
  const cache = manage(['createcachetable'], env);
  expect(cache.status, output(cache)).toBe(0);
  pending = startFirstAdmin(env, 'Owner@Example.com', 'Owner');
  // The other admin appears after the early checks, while the command waits to confirm the password.
  await untilPrompt(pending, 'Password:');
  pending.send(PASSWORD);
  await untilPrompt(pending, 'again');
  seedOtherAdmin(env);
  pending.send(PASSWORD);
  pending.close();
  const run = await pending.result;
  expectRefused(run, 'An admin account already exists');
  expect(output(run)).not.toContain('An account with this email address already exists');
  expect(run.stdout).not.toContain('Admin account created');
  expect(takenAccount(env)).toEqual({
   username: 'other',
   email: 'other@example.com',
   kept: true,
   typed: false,
   role: 'admin',
   name: 'Other',
   users: 1,
   admins: 1,
  });

  site = await boot(env);
  const ctx = await request.newContext({baseURL: site.url});
  contexts.push(ctx);
  async function send(pathname: string, data: unknown): Promise<Read> {
   const session = await read(await ctx.get('/api/auth/session/'));
   expect(session.status, session.text).toBe(200);
   const headers = {Origin: site!.url, Referer: `${site!.url}/`, 'X-CSRFToken': session.body.csrf_token};
   return read(await ctx.post(pathname, {data, headers}));
  }
  const kept = await send('/api/auth/session/', {action: 'login', email: 'other@example.com', password: KEPT_PASSWORD});
  expect(kept.status, kept.text).toBe(200);
  expect(kept.body.user).toMatchObject({email: 'other@example.com', email_verified: false, health_consent: false});
  const profile = await read(await ctx.get('/api/athletes/'));
  expect(profile.status, profile.text).toBe(200);
  expect(profile.body).toEqual([expect.objectContaining({name: 'Other', role: 'admin'})]);
  const invite = await send('/api/admin/invites/', {email: 'friend@example.com'});
  expect(invite.status, invite.text).toBe(201);
  expect(invite.body).toMatchObject({email: 'friend@example.com', status: 'unused'});

  const other = await request.newContext({baseURL: site.url});
  contexts.push(other);
  const otherSession = await read(await other.get('/api/auth/session/'));
  expect(otherSession.status, otherSession.text).toBe(200);
  const stolen = await read(await other.post('/api/auth/session/', {
   data: {action: 'login', email: 'owner@example.com', password: PASSWORD},
   headers: {Origin: site.url, Referer: `${site.url}/`, 'X-CSRFToken': otherSession.body.csrf_token},
  }));
  expect(stolen.status, stolen.text).toBe(400);
  const replaced = await read(await other.post('/api/auth/session/', {
   data: {action: 'login', email: 'other@example.com', password: PASSWORD},
   headers: {Origin: site.url, Referer: `${site.url}/`, 'X-CSRFToken': otherSession.body.csrf_token},
  }));
  expect(replaced.status, replaced.text).toBe(400);
  expect(takenAccount(env)).toMatchObject({users: 1, admins: 1, role: 'admin', name: 'Other', kept: true, typed: false});
 } finally {
  site?.stop();
  pending?.stop();
  rmSync(otherDir, {recursive: true, force: true});
 }
});
