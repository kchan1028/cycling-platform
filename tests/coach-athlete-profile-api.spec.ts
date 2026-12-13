// @covers backend/training/views/athlete_profile.py
// @covers backend/training/views/coach.py
// @covers backend/training/models/__init__.py
// @covers backend/training/urls.py
// @covers backend/training/migrations/0048_coach_athlete_profile.py
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync} from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const backendDir = path.resolve(process.cwd(), 'backend');
const PASSWORD = 'Cycle-athlete-profile-9';
const PROFILE = {
 goals: 'Podium at the state crit',
 limiters: 'Sustained climbing',
 injury_history: 'Left knee, 2025',
 notes: 'Responds well to short blocks.',
};
const EMPTY = {goals: '', limiters: '', injury_history: '', notes: '', updated_at: null};

type Account = {ctx: APIRequestContext; email: string; name: string};
type Read = {status: number; text: string; body: any};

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

async function register(role: 'coach' | 'athlete', name: string): Promise<Account> {
 const email = `${role}.${name}.${Date.now()}.${contexts.length}@example.com`.toLowerCase().replace(/[^a-z0-9.@]/g, '').replace(/\.{2,}/g, '.');
 const ctx = await request.newContext({baseURL});
 contexts.push(ctx);
 const created = await call(ctx, 'POST', '/api/auth/session/', {
  action: 'register', email, password: PASSWORD, name, role, health_consent: true, birth_year: 1990,
 });
 expect(created.status, created.text).toBe(200);
 expect(created.body.user.email).toBe(email);
 return {ctx, email, name};
}

async function link(coach: Account, athlete: Account): Promise<number> {
 const invited = await call(coach.ctx, 'POST', '/api/coach/athletes/', {email: athlete.email});
 expect(invited.status, invited.text).toBe(201);
 expect(invited.body.status).toBe('pending');
 const athleteId = invited.body.athlete_id as number;
 const mine = await read(await athlete.ctx.get('/api/my-coaches/'));
 expect(mine.status, mine.text).toBe(200);
 const invitation = mine.body.invitations.find((row: {coach_name: string}) => row.coach_name === coach.name);
 expect(invitation, mine.text).toBeTruthy();
 const accepted = await call(athlete.ctx, 'POST', `/api/my-coaches/${invitation.id}/`, {});
 expect(accepted.status, accepted.text).toBe(200);
 return athleteId;
}

function profilePath(athleteId: number): string {
 return `/api/coach/athletes/${athleteId}/profile/`;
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
 dbDir = mkdtempSync(path.join(os.tmpdir(), 'coach-athlete-profile-'));
 const runHost = `${path.basename(dbDir).toLowerCase().replace(/[^a-z0-9-]/g, '')}.localhost`;
 const python = djangoPython();
 const baseEnv = {
  ...process.env,
  DJANGO_DEBUG: 'true',
  DJANGO_SSL_REDIRECT: 'false',
  DJANGO_ALLOWED_HOSTS: `127.0.0.1,localhost,${runHost}`,
  DATABASE_SSL_REQUIRE: 'false',
  DATABASE_URL: `sqlite:///${path.join(dbDir, 'db.sqlite3')}`,
  EMAIL_BACKEND: 'django.core.mail.backends.locmem.EmailBackend',
 };
 serverEnv = baseEnv;
 runManage(python, ['migrate', '--verbosity', '0'], baseEnv);
 runManage(python, ['createcachetable'], baseEnv);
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
   try {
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

test('a coach keeps a private profile beside the week, and the athlete and another coach never see it @smoke', async () => {
 test.setTimeout(60_000);
 const coach = await register('coach', 'Kim');
 const other = await register('coach', 'Sam');
 const ann = await register('athlete', 'Ann');
 const invited = await call(coach.ctx, 'POST', '/api/coach/athletes/', {email: ann.email});
 expect(invited.status, invited.text).toBe(201);
 const athleteId = invited.body.athlete_id as number;
 const path = profilePath(athleteId);

 const beforeAccept = await read(await coach.ctx.get(path));
 expect(beforeAccept.status, beforeAccept.text).toBe(404);
 expect(beforeAccept.body).toEqual({detail: 'You do not coach this athlete.'});
 const writeBeforeAccept = await call(coach.ctx, 'PUT', path, {...PROFILE, expected_updated_at: null});
 expect(writeBeforeAccept.status, writeBeforeAccept.text).toBe(404);

 const mine = await read(await ann.ctx.get('/api/my-coaches/'));
 const invitation = mine.body.invitations.find((row: {coach_name: string}) => row.coach_name === coach.name);
 const accepted = await call(ann.ctx, 'POST', `/api/my-coaches/${invitation.id}/`, {});
 expect(accepted.status, accepted.text).toBe(200);

 expect((await read(await coach.ctx.get(path))).body).toEqual(EMPTY);
 const saved = await call(coach.ctx, 'PUT', path, {
  goals: `  ${PROFILE.goals}  `,
  limiters: PROFILE.limiters,
  injury_history: PROFILE.injury_history,
  notes: PROFILE.notes,
  expected_updated_at: null,
 });
 expect(saved.status, saved.text).toBe(200);
 expect(saved.body.goals).toBe(PROFILE.goals);
 expect(saved.body.limiters).toBe(PROFILE.limiters);
 expect(saved.body.injury_history).toBe(PROFILE.injury_history);
 expect(saved.body.notes).toBe(PROFILE.notes);
 expect(saved.body.updated_at).toEqual(expect.any(String));

 const again = await read(await coach.ctx.get(path));
 expect(again.body).toEqual(saved.body);
 const week = await read(await coach.ctx.get(`/api/coach/athletes/${athleteId}/workouts/`));
 expect(week.status, week.text).toBe(200);
 expect(week.body.profile).toEqual(saved.body);
 expect(week.body.athlete.name).toBe('Ann');
 expect(week.body.athlete).not.toHaveProperty('goals');

 const stranger = await read(await other.ctx.get(path));
 expect(stranger.status, stranger.text).toBe(404);
 expect(stranger.text).not.toContain(PROFILE.goals);
 expect(stranger.text).not.toContain(PROFILE.notes);
 const strangerWeek = await read(await other.ctx.get(`/api/coach/athletes/${athleteId}/workouts/`));
 expect(strangerWeek.status, strangerWeek.text).toBe(404);
 expect(strangerWeek.text).not.toContain(PROFILE.limiters);

 const anonymous = await request.newContext({baseURL});
 contexts.push(anonymous);
 const unsigned = await read(await anonymous.get(path));
 expect(unsigned.status).toBe(403);
 expect(unsigned.text).not.toContain(PROFILE.goals);

 for (const method of ['GET', 'PUT'] as const) {
  const denied = await call(ann.ctx, method, path, {...PROFILE, expected_updated_at: saved.body.updated_at});
  expect(denied.status, denied.text).toBe(403);
  expect(denied.body).toEqual({detail: 'Only coach accounts keep athlete profiles.'});
 }
 const stillPrivate = await read(await coach.ctx.get(path));
 expect(stillPrivate.body).toEqual(saved.body);

 for (const pathname of ['/api/athletes/', '/api/my-coaches/', '/api/dashboard/', '/api/coach/invitations/']) {
  const page = await read(await ann.ctx.get(pathname));
  expect(page.text, pathname).not.toContain(PROFILE.goals);
  expect(page.text, pathname).not.toContain(PROFILE.limiters);
  expect(page.text, pathname).not.toContain(PROFILE.injury_history);
  expect(page.text, pathname).not.toContain(PROFILE.notes);
 }

 const otherId = await link(other, ann);
 expect(otherId).toBe(athleteId);
 expect((await read(await other.ctx.get(path))).body).toEqual(EMPTY);
 const otherWeek = await read(await other.ctx.get(`/api/coach/athletes/${athleteId}/workouts/`));
 expect(otherWeek.status, otherWeek.text).toBe(200);
 expect(otherWeek.body.profile).toEqual(EMPTY);
 expect(otherWeek.text).not.toContain(PROFILE.goals);
 expect((await read(await coach.ctx.get(path))).body).toEqual(saved.body);
});

test('a stale save is refused, over-long fields change nothing, and removing the athlete deletes the profile', async () => {
 test.setTimeout(60_000);
 const coach = await register('coach', 'Riley');
 const bo = await register('athlete', 'Bo');
 const athleteId = await link(coach, bo);
 const path = profilePath(athleteId);

 const first = await call(coach.ctx, 'PUT', path, {...PROFILE, expected_updated_at: null});
 expect(first.status, first.text).toBe(200);
 const stale = await call(coach.ctx, 'PUT', path, {...PROFILE, notes: 'Old tab', expected_updated_at: null});
 expect(stale.status, stale.text).toBe(409);
 expect(stale.body.detail).toBe('This profile changed in another window. Reload it before saving.');
 expect(stale.body.profile.notes).toBe(PROFILE.notes);
 expect(stale.body.profile.updated_at).toBe(first.body.updated_at);
 expect((await read(await coach.ctx.get(path))).body.notes).toBe(PROFILE.notes);

 const fresh = await call(coach.ctx, 'PUT', path, {...PROFILE, notes: 'Fresh note', expected_updated_at: first.body.updated_at});
 expect(fresh.status, fresh.text).toBe(200);
 expect(fresh.body.notes).toBe('Fresh note');
 const late = await call(coach.ctx, 'PUT', path, {...PROFILE, notes: 'Too late', expected_updated_at: first.body.updated_at});
 expect(late.status, late.text).toBe(409);
 expect(late.body.profile.notes).toBe('Fresh note');

 const limits: {field: keyof typeof PROFILE; length: number}[] = [
  {field: 'goals', length: 1001},
  {field: 'limiters', length: 501},
  {field: 'injury_history', length: 2001},
  {field: 'notes', length: 4001},
 ];
 for (const {field, length} of limits) {
  const rejected = await call(coach.ctx, 'PUT', path, {...PROFILE, notes: 'Fresh note', [field]: 'x'.repeat(length), expected_updated_at: fresh.body.updated_at});
  expect(rejected.status, rejected.text).toBe(400);
  expect(rejected.body).toHaveProperty(field);
 }
 const partial = await call(coach.ctx, 'PUT', path, {goals: 'Only goals', expected_updated_at: fresh.body.updated_at});
 expect(partial.status, partial.text).toBe(400);
 const kept = await read(await coach.ctx.get(path));
 expect(kept.body).toEqual(fresh.body);

 const removed = await call(coach.ctx, 'DELETE', `/api/coach/athletes/${athleteId}/`);
 expect(removed.status, removed.text).toBe(204);
 const gone = await read(await coach.ctx.get(path));
 expect(gone.status, gone.text).toBe(404);
 expect(gone.body).toEqual({detail: 'You do not coach this athlete.'});
 expect(gone.text).not.toContain('Fresh note');
 const writeGone = await call(coach.ctx, 'PUT', path, {...PROFILE, notes: 'Fresh note', expected_updated_at: fresh.body.updated_at});
 expect(writeGone.status, writeGone.text).toBe(404);

 const again = await link(coach, bo);
 expect(again).toBe(athleteId);
 expect((await read(await coach.ctx.get(profilePath(again)))).body).toEqual(EMPTY);
});
