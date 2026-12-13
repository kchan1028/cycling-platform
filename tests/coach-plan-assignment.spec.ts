// @covers backend/training/views/coach_plans.py
// @covers backend/training/views/coach.py
// @covers backend/training/views/__init__.py
// @covers backend/training/urls.py
// @covers backend/training/serializers/**
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync} from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const backendDir = path.resolve(process.cwd(), 'backend');
const MONDAY = '2026-12-14';
const PASSWORD = 'Cycle-plan-assign-9';
// é as one character, and a lowercase e followed by a combining accent.
const COMPOSED = 'JOS\u00c9';
const DECOMPOSED = 'jose\u0301';
// ΐ, and Ϊ plus a combining acute. These match only after normalizing again
// once case folding has run; the first normalize still leaves them different.
const IOTA = '\u0390';
const IOTA_AS_CAPITAL = '\u03aa\u0301';
const baseItems = [
 {day_offset: 1, title: 'Tempo', workout_type: 'Tempo', duration_minutes: 60, target_intensity: 0.85},
 {day_offset: 5, title: 'Long', workout_type: 'Endurance', duration_minutes: 180, target_intensity: 0.65},
];

type Account = {ctx: APIRequestContext; email: string; name: string};
type Plan = {key: string; name: string};
type Workout = {
 id: number; scheduled_date: string; name: string; duration_minutes: number;
 status: string; is_draft: boolean; assigned_by: number | null;
};
type Session = {id: number; date: string; name: string; duration_minutes: number};
type PreviewAthlete = {
 athlete: {id: number; name: string; label: string};
 add: Session[];
 replace: Session[];
 keep_edited: (Session & {changes: string[]})[];
 keep_completed: Session[];
 keep_other: Session[];
};
type Preview = {
 plan: {key: string; name: string};
 start: string; end: string; preview_token: string; athletes: PreviewAthlete[];
};
type Read = {status: number; text: string; body: any};

let server: ChildProcess | undefined;
let baseURL = '';
let dbFile = '';
let serverEnv: NodeJS.ProcessEnv = process.env;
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
 // Inside this checkout (not a shared /tmp path), keyed by the dependency list,
 // so it is private to the checkout and rebuilt when requirements change.
 const requirements = readFileSync(path.join(backendDir, 'requirements.txt'));
 const venv = path.join(process.cwd(), 'node_modules', '.cache', `e2e-venv-${createHash('sha256').update(requirements).digest('hex').slice(0, 12)}`);
 const python = path.join(venv, 'bin', 'python');
 if (existsSync(python)) return python;
 // Built in a private folder, then moved into place in one step, so a run
 // started at the same time never sees a half-installed environment.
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
  rmSync(building, {recursive: true, force: true});   // another run finished first; use its copy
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

async function send(ctx: APIRequestContext, method: 'POST' | 'PATCH' | 'DELETE', pathname: string, data?: unknown): Promise<Read> {
 const session = await read(await ctx.get('/api/auth/session/'));
 expect(session.status, session.text).toBe(200);
 const headers = {Origin: baseURL, Referer: `${baseURL}/`, 'X-CSRFToken': session.body.csrf_token};
 const response = method === 'POST'
  ? await ctx.post(pathname, {data, headers})
  : method === 'PATCH'
   ? await ctx.patch(pathname, {data, headers})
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

async function createPlan(coach: Account, name: string, items = baseItems): Promise<Plan> {
 const created = await send(coach.ctx, 'POST', '/api/coach/templates/', {name, items});
 expect(created.status, created.text).toBe(201);
 return {key: created.body.key, name: created.body.name};
}

function assignment(plan: Plan, athleteIds: number[], extra: Record<string, unknown> = {}) {
 return {group_key: plan.key, week_start: MONDAY, athlete_ids: athleteIds, ...extra};
}

async function preview(coach: Account, plan: Plan, athleteIds: number[], extra: Record<string, unknown> = {}): Promise<Read & {body: Preview}> {
 return send(coach.ctx, 'POST', '/api/coach/plan-assignments/preview/', assignment(plan, athleteIds, extra));
}

async function publish(coach: Account, plan: Plan, athleteIds: number[], token: string, extra: Record<string, unknown> = {}) {
 return send(coach.ctx, 'POST', '/api/coach/plan-assignments/', assignment(plan, athleteIds, {preview_token: token, ...extra}));
}

async function workoutsOf(coach: Account, athleteId: number): Promise<Workout[]> {
 const response = await read(await coach.ctx.get(`/api/coach/athletes/${athleteId}/workouts/`));
 expect(response.status, response.text).toBe(200);
 return response.body.workouts;
}

function namesOn(workouts: Workout[]) {
 return workouts.map(workout => `${workout.scheduled_date} ${workout.name} ${workout.duration_minutes} draft=${workout.is_draft}`).sort();
}

function seedUnownedDraft(athleteId: number): number {
 // Drafts from before assigned_by existed cannot be created through the API.
 const script = [
  'from datetime import date',
  'from training.models import Athlete, Workout',
  `athlete = Athlete.objects.get(pk=${athleteId})`,
  'workout = Workout.objects.create(athlete=athlete, name="Old draft", scheduled_date=date(2026, 12, 17), workout_type="Endurance", duration_minutes=60, is_draft=True)',
  'print(workout.id)',
 ].join('\n');
 const result = spawnSync(djangoPython(), ['manage.py', 'shell', '-c', script], {
  cwd: backendDir, env: serverEnv, encoding: 'utf8',
 });
 if (result.status !== 0) throw new Error(`Could not seed an unowned draft\n${result.stdout}\n${result.stderr}`);
 const id = Number(result.stdout.trim().split('\n').pop());
 if (!id) throw new Error(`Could not read the seeded draft id\n${result.stdout}`);
 return id;
}

function labelKey(text: string): string {
 const folded = text.normalize('NFKC').split(/\s+/).filter(Boolean).join(' ').toLocaleLowerCase('en-US');
 return folded.normalize('NFKC');
}

let clearRateLimits = () => {};

test.beforeAll(async () => {
 test.setTimeout(180_000);
 const port = await freePort();
 baseURL = `http://127.0.0.1:${port}`;
 dbFile = path.join('/tmp', `coach-plan-assignment-${process.pid}.sqlite3`);
 const python = djangoPython();
 const env = {
  ...process.env,
  DJANGO_DEBUG: 'true',
  DJANGO_SSL_REDIRECT: 'false',
  DJANGO_ALLOWED_HOSTS: '127.0.0.1,localhost',
  DATABASE_SSL_REQUIRE: 'false',
  DATABASE_URL: `sqlite:///${dbFile}`,
  FRONTEND_URL: baseURL,
  EMAIL_BACKEND: 'django.core.mail.backends.locmem.EmailBackend',
 };
 serverEnv = env;
 runManage(python, ['migrate', '--verbosity', '0'], env);
 runManage(python, ['createcachetable'], env);
 clearRateLimits = () => runManage(python, ['shell', '-c', 'from django.core.cache import cache; cache.clear()'], env);
 let log = '';
 const child = spawn(python, ['manage.py', 'runserver', `127.0.0.1:${port}`, '--noreload'], {
  cwd: backendDir, env, stdio: ['ignore', 'pipe', 'pipe'],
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
 // Sign-ups are limited per IP in the cache; every test here registers several riders.
 clearRateLimits();
});

test('previews a plan for several athletes and publishes exactly that plan @smoke', async () => {
 const coach = await register('coach', 'Coach Kim');
 const ann = await register('athlete', 'Ann');
 const bo = await register('athlete', 'Bo');
 const annId = await link(coach, ann);
 const boId = await link(coach, bo);
 const plan = await createPlan(coach, 'Base week');

 const drafted = await send(coach.ctx, 'POST', `/api/coach/athletes/${annId}/assign-plan/`, {group_key: plan.key, week_start: MONDAY});
 expect(drafted.status, drafted.text).toBe(201);
 expect(drafted.body).toHaveLength(2);
 expect(drafted.body.every((workout: Workout) => workout.is_draft && workout.assigned_by)).toBe(true);
 const coachId = drafted.body[0].assigned_by as number;
 expect(namesOn(await workoutsOf(coach, annId))).toEqual(['2026-12-15 Tempo 60 draft=true', '2026-12-19 Long 180 draft=true']);

 const looked = await preview(coach, plan, [annId, boId]);
 expect(looked.status, looked.text).toBe(200);
 expect(looked.body.plan).toEqual({key: plan.key, name: 'Base week'});
 expect(looked.body.start).toBe('2026-12-15');
 expect(looked.body.end).toBe('2026-12-19');
 expect(looked.body.preview_token).toMatch(/^[a-f0-9]{64}$/);
 const [annPreview, boPreview] = looked.body.athletes;
 expect(annPreview.athlete).toEqual({id: annId, name: 'Ann', label: 'Ann'});
 expect(annPreview.add.map(session => session.name)).toEqual(['Tempo', 'Long']);
 expect(annPreview.replace.map(session => session.id).sort()).toEqual(drafted.body.map((workout: Workout) => workout.id).sort());
 expect(annPreview.keep_edited).toEqual([]);
 expect(annPreview.keep_completed).toEqual([]);
 expect(annPreview.keep_other).toEqual([]);
 expect(boPreview.replace).toEqual([]);
 expect(namesOn(await workoutsOf(coach, annId))).toEqual(['2026-12-15 Tempo 60 draft=true', '2026-12-19 Long 180 draft=true']);

 const published = await publish(coach, plan, [annId, boId], looked.body.preview_token);
 expect(published.status, published.text).toBe(201);
 expect(published.body.athletes).toEqual([
  {athlete: {id: annId, name: 'Ann', label: 'Ann'}, added: 2, replaced: 2, kept_edited: 0, kept_completed: 0},
  {athlete: {id: boId, name: 'Bo', label: 'Bo'}, added: 2, replaced: 0, kept_edited: 0, kept_completed: 0},
 ]);
 expect(published.body.wahoo_removals_failed).toBe(0);
 const annWeek = await workoutsOf(coach, annId);
 const boWeek = await workoutsOf(coach, boId);
 expect(namesOn(annWeek)).toEqual(['2026-12-15 Tempo 60 draft=false', '2026-12-19 Long 180 draft=false']);
 expect(namesOn(boWeek)).toEqual(['2026-12-15 Tempo 60 draft=false', '2026-12-19 Long 180 draft=false']);
 expect(annWeek.every(workout => workout.assigned_by === coachId && workout.status === 'planned')).toBe(true);
 expect(boWeek.every(workout => workout.assigned_by === coachId)).toBe(true);
});

test('keeps completed, own, and edited sessions, and replaces an edited one only when asked @smoke', async () => {
 const coach = await register('coach', 'Coach Kim');
 const ann = await register('athlete', 'Ann');
 const annId = await link(coach, ann);
 const plan = await createPlan(coach, 'Base week');
 const first = await preview(coach, plan, [annId]);
 expect(first.status, first.text).toBe(200);
 const published = await publish(coach, plan, [annId], first.body.preview_token);
 expect(published.status, published.text).toBe(201);

 const week = await workoutsOf(coach, annId);
 const tempo = week.find(workout => workout.name === 'Tempo');
 const long = week.find(workout => workout.name === 'Long');
 expect(tempo && long).toBeTruthy();

 const shortened = await send(ann.ctx, 'PATCH', `/api/workouts/${tempo!.id}/`, {duration_minutes: 45});
 expect(shortened.status, shortened.text).toBe(200);
 expect(shortened.body.duration_minutes).toBe(45);
 const own = await send(ann.ctx, 'POST', '/api/workouts/', {
  scheduled_date: '2026-12-18', name: 'Club ride', workout_type: 'Endurance',
  duration_minutes: 90, target_intensity: 0.7, status: 'planned', notes: '',
 });
 expect(own.status, own.text).toBe(201);
 expect(own.body.is_draft).toBe(false);
 expect(own.body.assigned_by).toBeNull();
 const done = await send(ann.ctx, 'PATCH', `/api/workouts/${long!.id}/`, {status: 'completed'});
 expect(done.status, done.text).toBe(200);
 expect(done.body.status).toBe('completed');

 const looked = await preview(coach, plan, [annId]);
 expect(looked.status, looked.text).toBe(200);
 const [row] = looked.body.athletes;
 expect(row.replace).toEqual([]);
 expect(row.keep_edited).toEqual([{
  id: tempo!.id, date: '2026-12-15', name: 'Tempo', workout_type: 'Tempo', duration_minutes: 45, changes: ['60 → 45 min'],
 }]);
 expect(row.keep_completed.map(session => session.id)).toEqual([long!.id]);
 expect(row.keep_other.map(session => session.id)).toEqual([own.body.id]);

 const kept = await publish(coach, plan, [annId], looked.body.preview_token);
 expect(kept.status, kept.text).toBe(201);
 expect(kept.body.athletes[0]).toMatchObject({added: 2, replaced: 0, kept_edited: 1, kept_completed: 1});
 let after = await workoutsOf(coach, annId);
 expect(after.find(workout => workout.id === tempo!.id)?.duration_minutes).toBe(45);
 expect(after.find(workout => workout.id === long!.id)?.status).toBe('completed');
 expect(after.find(workout => workout.id === own.body.id)?.name).toBe('Club ride');
 expect(after.filter(workout => workout.name === 'Tempo' && workout.duration_minutes === 60)).toHaveLength(1);

 const again = await preview(coach, plan, [annId]);
 expect(again.status, again.text).toBe(200);
 const approved = await publish(coach, plan, [annId], again.body.preview_token, {
  replace_edited_ids: [tempo!.id, long!.id, own.body.id],
 });
 expect(approved.status, approved.text).toBe(201);
 expect(approved.body.athletes[0].kept_edited).toBe(0);
 after = await workoutsOf(coach, annId);
 expect(after.find(workout => workout.id === tempo!.id)).toBeUndefined();
 expect(after.find(workout => workout.id === long!.id)?.status).toBe('completed');
 expect(after.find(workout => workout.id === own.body.id)?.name).toBe('Club ride');
});

test('an athlete cannot hide a published change or claim a coach wrote their own session @smoke', async () => {
 const coach = await register('coach', 'Coach Kim');
 const ann = await register('athlete', 'Ann');
 const annId = await link(coach, ann);
 const plan = await createPlan(coach, 'Base week');
 const first = await preview(coach, plan, [annId]);
 expect(first.status, first.text).toBe(200);
 const published = await publish(coach, plan, [annId], first.body.preview_token);
 expect(published.status, published.text).toBe(201);

 const tempo = (await workoutsOf(coach, annId)).find(workout => workout.name === 'Tempo');
 expect(tempo?.assigned_by).toBeTruthy();
 const coachId = tempo!.assigned_by;
 const current = await read(await ann.ctx.get(`/api/workouts/${tempo!.id}/`));
 expect(current.status, current.text).toBe(200);
 expect(current.body.assigned_snapshot.duration_minutes).toBe(60);

 const hidden = await send(ann.ctx, 'PATCH', `/api/workouts/${tempo!.id}/`, {
  duration_minutes: 45,
  assigned_by: null,
  assigned_snapshot: {...current.body.assigned_snapshot, duration_minutes: 45},
 });
 expect(hidden.status, hidden.text).toBe(200);
 expect(hidden.body.duration_minutes).toBe(45);
 expect(hidden.body.assigned_by).toBe(coachId);
 expect(hidden.body.assigned_snapshot.duration_minutes).toBe(60);

 const claimed = await send(ann.ctx, 'POST', '/api/workouts/', {
  scheduled_date: '2026-12-16', name: 'My ride', workout_type: 'Endurance',
  duration_minutes: 60, target_intensity: 0.65, status: 'planned', notes: '',
  assigned_by: coachId,
  assigned_snapshot: {
   date: '2026-12-16', name: 'My ride', duration_minutes: 60, structure: null,
   workout_type: 'Endurance', target_intensity: 0.65, notes: '',
  },
 });
 expect(claimed.status, claimed.text).toBe(201);
 expect(claimed.body.assigned_by).toBeNull();
 expect(claimed.body.assigned_snapshot).toBeNull();

 const roster = await read(await coach.ctx.get(`/api/coach/roster/?start=${MONDAY}`));
 expect(roster.status, roster.text).toBe(200);
 const athlete = roster.body.athletes.find((row: {athlete: {id: number}}) => row.athlete.id === annId);
 const sessions = Object.fromEntries(athlete.sessions.map((session: {id: number}) => [session.id, session]));
 expect(sessions[tempo!.id].from_coach).toBe(true);
 expect(sessions[tempo!.id].changes).toEqual(['60 → 45 min']);
 expect(sessions[claimed.body.id].from_coach).toBe(false);
 expect(sessions[claimed.body.id].changes).toEqual([]);
});

test('refuses a publish when the plan, the dates, or the calendars changed after the preview', async () => {
 const coach = await register('coach', 'Coach Kim');
 const ann = await register('athlete', 'Ann');
 const bo = await register('athlete', 'Bo');
 const annId = await link(coach, ann);
 const boId = await link(coach, bo);
 const plan = await createPlan(coach, 'Base week');
 const looked = await preview(coach, plan, [annId, boId]);
 expect(looked.status, looked.text).toBe(200);
 const token = looked.body.preview_token;

 const added = await send(ann.ctx, 'POST', '/api/workouts/', {
  scheduled_date: '2026-12-16', name: 'Club ride', workout_type: 'Endurance',
  duration_minutes: 90, target_intensity: 0.7, status: 'planned', notes: '',
 });
 expect(added.status, added.text).toBe(201);
 const stale = await publish(coach, plan, [annId, boId], token);
 expect(stale.status, stale.text).toBe(409);
 expect(stale.body.detail).toBe('These calendars changed after the preview. Preview again before publishing.');
 expect(namesOn(await workoutsOf(coach, annId))).toEqual(['2026-12-16 Club ride 90 draft=false']);
 expect(await workoutsOf(coach, boId)).toEqual([]);

 const current = await preview(coach, plan, [annId, boId]);
 expect(current.status, current.text).toBe(200);
 const rebound = current.body.preview_token;
 for (const extra of [{week_start: '2026-12-21'}, {athlete_ids: [annId]}]) {
  const refused = await publish(coach, plan, [annId, boId], rebound, extra);
  expect(refused.status, refused.text).toBe(409);
  expect(refused.body.detail).toBe('These calendars changed after the preview. Preview again before publishing.');
 }
 const twin = await createPlan(coach, 'Twin week');
 const otherPlan = await publish(coach, twin, [annId, boId], rebound);
 expect(otherPlan.status, otherPlan.text).toBe(409);
 expect(namesOn(await workoutsOf(coach, annId))).toEqual(['2026-12-16 Club ride 90 draft=false']);

 const fresh = await preview(coach, plan, [annId, boId]);
 const ok = await publish(coach, plan, [annId, boId], fresh.body.preview_token);
 expect(ok.status, ok.text).toBe(201);
 expect(namesOn(await workoutsOf(coach, annId))).toEqual([
  '2026-12-15 Tempo 60 draft=false',
  '2026-12-16 Club ride 90 draft=false',
  '2026-12-19 Long 180 draft=false',
 ]);
 expect(namesOn(await workoutsOf(coach, boId))).toEqual(['2026-12-15 Tempo 60 draft=false', '2026-12-19 Long 180 draft=false']);
});

test('leaves another coach\'s unpublished drafts out of the preview and off the calendar', async () => {
 const coach = await register('coach', 'Coach Kim');
 const other = await register('coach', 'Coach Lee');
 const ann = await register('athlete', 'Ann');
 const annId = await link(coach, ann);
 const alsoAnn = await link(other, ann);
 expect(alsoAnn).toBe(annId);
 const plan = await createPlan(coach, 'Base week');
 const secret = await createPlan(other, 'Private', [
  {day_offset: 2, title: 'Secret', workout_type: 'Endurance', duration_minutes: 45, target_intensity: 0.6},
 ]);
 const drafted = await send(other.ctx, 'POST', `/api/coach/athletes/${annId}/assign-plan/`, {group_key: secret.key, week_start: MONDAY});
 expect(drafted.status, drafted.text).toBe(201);
 const secretId = drafted.body[0].id as number;

 const looked = await preview(coach, plan, [annId]);
 expect(looked.status, looked.text).toBe(200);
 const listed = looked.body.athletes[0];
 const shown = [...listed.replace, ...listed.keep_edited, ...listed.keep_completed, ...listed.keep_other];
 expect(shown.map(session => session.id)).not.toContain(secretId);
 expect(shown.map(session => session.name)).not.toContain('Secret');

 const published = await publish(coach, plan, [annId], looked.body.preview_token);
 expect(published.status, published.text).toBe(201);
 const stillThere = (await workoutsOf(other, annId)).find(workout => workout.id === secretId);
 expect(stillThere?.name).toBe('Secret');
 expect(stillThere?.is_draft).toBe(true);
});

test('hides another coach\'s drafts from the roster and the calendar, and still publishes an unowned draft @smoke', async () => {
 const coach = await register('coach', 'Coach Kim');
 const other = await register('coach', 'Coach Lee');
 const ann = await register('athlete', 'Ann');
 const annId = await link(coach, ann);
 expect(await link(other, ann)).toBe(annId);
 const plan = await createPlan(coach, 'Base week');
 const minePlan = await createPlan(coach, 'Mine', [
  {day_offset: 4, title: 'A draft', workout_type: 'Endurance', duration_minutes: 60, target_intensity: 0.65},
 ]);
 const theirsPlan = await createPlan(other, 'Theirs', [
  {day_offset: 5, title: 'B draft', workout_type: 'Endurance', duration_minutes: 60, target_intensity: 0.65},
 ]);
 const mine = await send(coach.ctx, 'POST', `/api/coach/athletes/${annId}/assign-plan/`, {group_key: minePlan.key, week_start: MONDAY});
 expect(mine.status, mine.text).toBe(201);
 const mineId = mine.body[0].id as number;
 const coachId = mine.body[0].assigned_by as number;
 const theirs = await send(other.ctx, 'POST', `/api/coach/athletes/${annId}/assign-plan/`, {group_key: theirsPlan.key, week_start: MONDAY});
 expect(theirs.status, theirs.text).toBe(201);
 const theirsId = theirs.body[0].id as number;
 const otherId = theirs.body[0].assigned_by as number;
 const legacyId = seedUnownedDraft(annId);

 async function rosterIds(account: Account) {
  const roster = await read(await account.ctx.get(`/api/coach/roster/?start=${MONDAY}`));
  expect(roster.status, roster.text).toBe(200);
  const row = roster.body.athletes.find((athlete: {athlete: {id: number}}) => athlete.athlete.id === annId);
  expect(row.totals.drafts).toBe(2);
  return row.sessions as {id: number; status: string; from_coach: boolean}[];
 }
 const ownSessions = await rosterIds(coach);
 expect(ownSessions.map(session => session.id).sort()).toEqual([legacyId, mineId].sort());
 expect(ownSessions.find(session => session.id === mineId)).toMatchObject({status: 'draft', from_coach: true});
 expect(ownSessions.find(session => session.id === legacyId)).toMatchObject({status: 'draft', from_coach: false});
 expect((await rosterIds(other)).map(session => session.id).sort()).toEqual([legacyId, theirsId].sort());

 expect((await workoutsOf(coach, annId)).map(workout => workout.id).sort()).toEqual([legacyId, mineId].sort());
 expect((await workoutsOf(other, annId)).map(workout => workout.id).sort()).toEqual([legacyId, theirsId].sort());

 const looked = await preview(coach, plan, [annId]);
 expect(looked.status, looked.text).toBe(200);
 const row = looked.body.athletes[0];
 expect(row.replace.map(session => session.id)).toEqual([mineId]);
 expect(row.keep_other.map(session => session.id)).toEqual([legacyId]);
 expect(row.keep_edited).toEqual([]);
 expect(row.keep_completed).toEqual([]);
 const shown = [...row.replace, ...row.keep_edited, ...row.keep_completed, ...row.keep_other];
 expect(shown.map(session => session.id)).not.toContain(theirsId);

 const removed = await send(coach.ctx, 'DELETE', `/api/coach/athletes/${annId}/workouts/${theirsId}/`);
 expect(removed.status, removed.text).toBe(404);
 expect(removed.body.detail).toBe('Draft workout not found. Published workouts cannot be removed this way.');
 const blocked = await send(other.ctx, 'DELETE', `/api/coach/athletes/${annId}/workouts/${mineId}/`);
 expect(blocked.status, blocked.text).toBe(404);
 expect(blocked.body.detail).toBe('Draft workout not found. Published workouts cannot be removed this way.');
 expect((await workoutsOf(other, annId)).map(workout => workout.id)).toContain(theirsId);
 expect((await workoutsOf(coach, annId)).map(workout => workout.id)).toContain(mineId);

 const published = await send(coach.ctx, 'POST', `/api/coach/athletes/${annId}/publish-drafts/`);
 expect(published.status, published.text).toBe(200);
 expect(published.body.map((workout: Workout) => workout.id)).toEqual([legacyId, mineId]);
 expect(published.body.every((workout: Workout) => workout.is_draft === false)).toBe(true);
 expect(published.body.find((workout: Workout) => workout.id === legacyId).assigned_by).toBe(coachId);
 const hidden = (await workoutsOf(other, annId)).find(workout => workout.id === theirsId);
 expect(hidden).toMatchObject({name: 'B draft', is_draft: true, assigned_by: otherId});
 expect((await workoutsOf(coach, annId)).map(workout => workout.id)).not.toContain(theirsId);
 const claimed = (await workoutsOf(coach, annId)).find(workout => workout.id === legacyId);
 expect(claimed).toMatchObject({is_draft: false, assigned_by: coachId});
});

test('rejects a coach who does not own the plan, a bad week, or a publish with no preview', async () => {
 const coach = await register('coach', 'Coach Kim');
 const other = await register('coach', 'Coach Lee');
 const ann = await register('athlete', 'Ann');
 const bo = await register('athlete', 'Bo');
 const pat = await register('athlete', 'Pat');
 const annId = await link(coach, ann);
 const boId = await link(coach, bo);
 const invited = await send(coach.ctx, 'POST', '/api/coach/athletes/', {email: pat.email});
 expect(invited.status, invited.text).toBe(201);
 const patId = invited.body.athlete_id as number;
 const plan = await createPlan(coach, 'Base week');
 const foreign = await createPlan(other, 'Not yours');
 const valid = assignment(plan, [annId, boId]);

 for (const pathname of ['/api/coach/plan-assignments/preview/', '/api/coach/plan-assignments/']) {
  const denied = await send(ann.ctx, 'POST', pathname, valid);
  expect(denied.status, denied.text).toBe(403);
  expect(denied.body.detail).toBe('Only coach accounts can assign training plans.');
 }
 const cases: [Record<string, unknown>, number, string][] = [
  [{group_key: 'missing'}, 404, 'Unknown training plan.'],
  [{group_key: 'base\u0000week'}, 404, 'Unknown training plan.'],
  [{group_key: foreign.key}, 404, 'Unknown training plan.'],
  [{week_start: '2026-12-15'}, 400, 'week_start must be a Monday.'],
  [{week_start: 'soon'}, 400, 'week_start must be an ISO date (YYYY-MM-DD).'],
  [{week_start: '9999-12-31'}, 400, 'week_start must be an ISO date (YYYY-MM-DD).'],
  [{athlete_ids: []}, 400, 'Choose at least one athlete.'],
  [{athlete_ids: [true]}, 400, 'Choose at least one athlete.'],
  [{athlete_ids: [0]}, 400, 'Choose at least one athlete.'],
  [{athlete_ids: [-1]}, 400, 'Choose at least one athlete.'],
  [{athlete_ids: [2 ** 63]}, 400, 'Choose at least one athlete.'],
  [{athlete_ids: Array.from({length: 51}, (_, index) => index + 1)}, 400, 'Choose up to 50 athletes at a time.'],
  [{athlete_ids: [annId, patId]}, 404, 'You do not coach one or more of these athletes.'],
  [{group_key: 'base\ud800week'}, 404, 'Unknown training plan.'],
  [{group_key: 'a'.repeat(49)}, 404, 'Unknown training plan.'],
 ];
 for (const [extra, status, detail] of cases) {
  const response = await send(coach.ctx, 'POST', '/api/coach/plan-assignments/preview/', {...valid, ...extra});
  expect(response.status, response.text).toBe(status);
  expect(response.body.detail).toBe(detail);
 }
 const badIds = await send(coach.ctx, 'POST', '/api/coach/plan-assignments/', {...valid, replace_edited_ids: 'all'});
 expect(badIds.status, badIds.text).toBe(400);
 expect(badIds.body.detail).toBe('replace_edited_ids must be a list of workout ids.');
 for (const ids of [[2 ** 63], [true], [0], [-1]]) {
  const refused = await send(coach.ctx, 'POST', '/api/coach/plan-assignments/', {...valid, replace_edited_ids: ids});
  expect(refused.status, refused.text).toBe(400);
  expect(refused.body.detail).toBe('replace_edited_ids must be a list of workout ids.');
 }
 const noToken = await send(coach.ctx, 'POST', '/api/coach/plan-assignments/', {...valid, preview_token: ''});
 expect(noToken.status, noToken.text).toBe(400);
 expect(noToken.body.detail).toBe('Preview the assignment before publishing it.');
 expect(await workoutsOf(coach, annId)).toEqual([]);
 expect(await workoutsOf(coach, boId)).toEqual([]);
});

test('publishes a repeated athlete once, and refuses a dropped athlete or a deleted plan', async () => {
 const coach = await register('coach', 'Coach Kim');
 const other = await register('coach', 'Coach Lee');
 const ann = await register('athlete', 'Ann');
 const bo = await register('athlete', 'Bo');
 const annId = await link(coach, ann);
 const boId = await link(coach, bo);
 const plan = await createPlan(coach, 'Base week');
 const templates = await read(await coach.ctx.get('/api/coach/templates/'));
 expect(templates.status, templates.text).toBe(200);
 const saved = templates.body.find((row: {key: string}) => row.key === plan.key);
 expect(saved?.id).toEqual(expect.any(Number));

 const denied = await send(other.ctx, 'DELETE', `/api/coach/templates/${saved.id}/`);
 expect(denied.status, denied.text).toBe(404);
 expect(denied.body.detail).toBe('Template not found, or it is not one you created.');
 const stillThere = await preview(coach, plan, [annId, boId]);
 expect(stillThere.status, stillThere.text).toBe(200);

 const dropped = await send(coach.ctx, 'DELETE', `/api/coach/athletes/${boId}/`);
 expect(dropped.status, dropped.text).toBe(204);
 const refused = await publish(coach, plan, [annId, boId], stillThere.body.preview_token);
 expect(refused.status, refused.text).toBe(404);
 expect(refused.body.detail).toBe('You do not coach one or more of these athletes.');
 expect(await workoutsOf(coach, annId)).toEqual([]);
 const boCalendar = await read(await bo.ctx.get('/api/workouts/'));
 expect(boCalendar.status, boCalendar.text).toBe(200);
 expect(boCalendar.body).toEqual([]);

 const looked = await preview(coach, plan, [annId, annId]);
 expect(looked.status, looked.text).toBe(200);
 expect(looked.body.athletes.map(row => row.athlete)).toEqual([{id: annId, name: 'Ann', label: 'Ann'}]);
 const published = await publish(coach, plan, [annId, annId], looked.body.preview_token);
 expect(published.status, published.text).toBe(201);
 expect(published.body.athletes).toEqual([
  {athlete: {id: annId, name: 'Ann', label: 'Ann'}, added: 2, replaced: 0, kept_edited: 0, kept_completed: 0},
 ]);
 expect(published.body.wahoo_removals_failed).toBe(0);
 expect(namesOn(await workoutsOf(coach, annId))).toEqual(['2026-12-15 Tempo 60 draft=false', '2026-12-19 Long 180 draft=false']);

 const removed = await send(coach.ctx, 'DELETE', `/api/coach/templates/${saved.id}/`);
 expect(removed.status, removed.text).toBe(204);
 expect(namesOn(await workoutsOf(coach, annId))).toEqual(['2026-12-15 Tempo 60 draft=false', '2026-12-19 Long 180 draft=false']);
 const gone = await preview(coach, plan, [annId]);
 expect(gone.status, gone.text).toBe(404);
 expect(gone.body.detail).toBe('Unknown training plan.');
});

test('labels athletes whose names match only after Unicode normalization, and leaves a pending invite as a name @smoke', async () => {
 const coach = await register('coach', 'Coach Kim');
 const composed = await register('athlete', COMPOSED);
 const decomposed = await register('athlete', DECOMPOSED);
 const bo = await register('athlete', 'Bo');
 const pending = await register('athlete', 'Bo');
 const composedId = await link(coach, composed);
 const decomposedId = await link(coach, decomposed);
 const boId = await link(coach, bo);
 const invited = await send(coach.ctx, 'POST', '/api/coach/athletes/', {email: pending.email});
 expect(invited.status, invited.text).toBe(201);
 expect(invited.body).toEqual({id: expect.any(Number), athlete_id: expect.any(Number), name: 'Bo', status: 'pending'});
 expect(JSON.stringify(invited.body)).not.toContain('@');

 const listed = await read(await coach.ctx.get('/api/coach/athletes/'));
 expect(listed.status, listed.text).toBe(200);
 const byId = new Map(listed.body.map((row: {id: number; name: string; label: string}) => [row.id, row]));
 expect([...byId.keys()].sort()).toEqual([composedId, decomposedId, boId].sort());
 // The invite date depends on when the test runs (and the two invites may straddle
 // midnight), so check the label's shape, then use the labels as given everywhere else.
 const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
 const shape = (name: string, id: number) => new RegExp(`^${escape(name)} \\(invited \\d{1,2} [A-Z][a-z]{2} \\d{4}\\)( #${id})?$`);
 const composedLabel = byId.get(composedId)!.label;
 const decomposedLabel = byId.get(decomposedId)!.label;
 expect(composedLabel).toMatch(shape(COMPOSED, composedId));
 expect(decomposedLabel).toMatch(shape(DECOMPOSED, decomposedId));
 expect(byId.get(composedId)).toMatchObject({id: composedId, name: COMPOSED});
 expect(byId.get(decomposedId)).toMatchObject({id: decomposedId, name: DECOMPOSED});
 expect(byId.get(boId)).toMatchObject({id: boId, name: 'Bo', label: 'Bo'});
 expect(new Set([...byId.values()].map(row => labelKey(row.label))).size).toBe(byId.size);
 expect(JSON.stringify(listed.body)).not.toContain(composed.email);
 expect(JSON.stringify(listed.body)).not.toContain(decomposed.email);

 const roster = await read(await coach.ctx.get(`/api/coach/roster/?start=${MONDAY}`));
 expect(roster.status, roster.text).toBe(200);
 const rosterById = new Map(roster.body.athletes.map((row: {athlete: {id: number; name: string; label: string}}) => [row.athlete.id, row.athlete]));
 expect(rosterById.get(composedId)).toEqual({id: composedId, name: COMPOSED, label: composedLabel});
 expect(rosterById.get(decomposedId)).toEqual({id: decomposedId, name: DECOMPOSED, label: decomposedLabel});
 expect(rosterById.get(boId)).toEqual({id: boId, name: 'Bo', label: 'Bo'});

 for (const [id, name, label] of [[composedId, COMPOSED, composedLabel], [decomposedId, DECOMPOSED, decomposedLabel], [boId, 'Bo', 'Bo']] as const) {
  const calendar = await read(await coach.ctx.get(`/api/coach/athletes/${id}/workouts/`));
  expect(calendar.status, calendar.text).toBe(200);
  expect(calendar.body.athlete).toMatchObject({id, name, label});
 }

 const waiting = await read(await coach.ctx.get('/api/coach/invitations/'));
 expect(waiting.status, waiting.text).toBe(200);
 expect(waiting.body).toEqual([{id: invited.body.id, athlete_id: invited.body.athlete_id, name: 'Bo'}]);

 const plan = await createPlan(coach, 'Base week');
 const looked = await preview(coach, plan, [composedId, decomposedId]);
 expect(looked.status, looked.text).toBe(200);
 expect(looked.body.athletes.map(row => row.athlete)).toEqual([
  {id: composedId, name: COMPOSED, label: composedLabel},
  {id: decomposedId, name: DECOMPOSED, label: decomposedLabel},
 ]);
 const published = await publish(coach, plan, [composedId, decomposedId], looked.body.preview_token);
 expect(published.status, published.text).toBe(201);
 expect(published.body.athletes).toEqual([
  {athlete: {id: composedId, name: COMPOSED, label: composedLabel}, added: 2, replaced: 0, kept_edited: 0, kept_completed: 0},
  {athlete: {id: decomposedId, name: DECOMPOSED, label: decomposedLabel}, added: 2, replaced: 0, kept_edited: 0, kept_completed: 0},
 ]);

 // A later athlete whose name is an existing label makes that label clash again, so both gain an id.
 const echo = await register('athlete', composedLabel);
 const echoId = await link(coach, echo);
 const again = await read(await coach.ctx.get('/api/coach/athletes/'));
 expect(again.status, again.text).toBe(200);
 const relabelled = new Map(again.body.map((row: {id: number; name: string; label: string}) => [row.id, row]));
 expect(relabelled.get(decomposedId)).toMatchObject({name: DECOMPOSED, label: decomposedLabel});
 expect(relabelled.get(boId)).toMatchObject({name: 'Bo', label: 'Bo'});
 expect(relabelled.get(composedId)).toMatchObject({name: COMPOSED, label: `${composedLabel} #${composedId}`});
 expect(relabelled.get(echoId)).toMatchObject({name: composedLabel, label: `${composedLabel} #${echoId}`});
 expect(new Set([...relabelled.values()].map(row => labelKey(row.label))).size).toBe(relabelled.size);
});

test('labels athletes whose names match only after normalizing again past case folding', async () => {
 const coach = await register('coach', 'Coach Kim');
 const iota = await register('athlete', IOTA);
 const capital = await register('athlete', IOTA_AS_CAPITAL);
 const bo = await register('athlete', 'Bo');
 const iotaId = await link(coach, iota);
 const capitalId = await link(coach, capital);
 const boId = await link(coach, bo);

 const listed = await read(await coach.ctx.get('/api/coach/athletes/'));
 expect(listed.status, listed.text).toBe(200);
 const byId = new Map(listed.body.map((row: {id: number; name: string; label: string}) => [row.id, row]));
 expect([...byId.keys()].sort()).toEqual([iotaId, capitalId, boId].sort());
 const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
 const shape = (name: string, id: number) => new RegExp(`^${escape(name)} \\(invited \\d{1,2} [A-Z][a-z]{2} \\d{4}\\)( #${id})?$`);
 const iotaLabel = byId.get(iotaId)!.label;
 const capitalLabel = byId.get(capitalId)!.label;
 expect(iotaLabel).toMatch(shape(IOTA, iotaId));
 expect(capitalLabel).toMatch(shape(IOTA_AS_CAPITAL, capitalId));
 expect(byId.get(iotaId)).toMatchObject({id: iotaId, name: IOTA});
 expect(byId.get(capitalId)).toMatchObject({id: capitalId, name: IOTA_AS_CAPITAL});
 expect(byId.get(boId)).toMatchObject({id: boId, name: 'Bo', label: 'Bo'});
 expect(labelKey(iotaLabel)).not.toBe(labelKey(capitalLabel));
 expect(JSON.stringify(listed.body)).not.toContain(iota.email);
 expect(JSON.stringify(listed.body)).not.toContain(capital.email);

 const roster = await read(await coach.ctx.get(`/api/coach/roster/?start=${MONDAY}`));
 expect(roster.status, roster.text).toBe(200);
 const rosterById = new Map(roster.body.athletes.map((row: {athlete: {id: number; name: string; label: string}}) => [row.athlete.id, row.athlete]));
 expect(rosterById.get(iotaId)).toEqual({id: iotaId, name: IOTA, label: iotaLabel});
 expect(rosterById.get(capitalId)).toEqual({id: capitalId, name: IOTA_AS_CAPITAL, label: capitalLabel});
 expect(rosterById.get(boId)).toEqual({id: boId, name: 'Bo', label: 'Bo'});

 for (const [id, name, label] of [[iotaId, IOTA, iotaLabel], [capitalId, IOTA_AS_CAPITAL, capitalLabel]] as const) {
  const calendar = await read(await coach.ctx.get(`/api/coach/athletes/${id}/workouts/`));
  expect(calendar.status, calendar.text).toBe(200);
  expect(calendar.body.athlete).toMatchObject({id, name, label});
 }
});
