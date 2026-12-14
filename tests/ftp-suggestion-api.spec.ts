// @covers backend/training/services/ftp_suggestion.py
// @covers backend/training/views/training_week.py
// @covers backend/training/urls.py
// @covers backend/training/views/coach.py
// @covers backend/training/models/__init__.py
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync} from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const backendDir = path.resolve(process.cwd(), 'backend');
const PASSWORD = 'Cycle-ftp-suggest-9';
const WEEK = '2026-12-07';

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

function shell(email: string, lines: string[]) {
 runManage(djangoPython(), ['shell', '-c', [
  'import os',
  'from django.contrib.auth import get_user_model',
  'user = get_user_model().objects.get(email=os.environ["RIDER_EMAIL"])',
  'athlete = user.athlete',
  ...lines,
 ].join('\n')], {...serverEnv, RIDER_EMAIL: email});
}

function seedRides(email: string, ftp = 250) {
 shell(email, [
  'from datetime import timedelta',
  'from django.utils import timezone',
  'from training.models import Activity',
  `athlete.ftp = ${ftp}`,
  'athlete.performance_data_confirmed = True',
  'athlete.timezone = "UTC"',
  'athlete.save(update_fields=["ftp", "performance_data_confirmed", "timezone"])',
  'Activity.objects.filter(athlete=athlete).delete()',
  'now = timezone.now()',
  'Activity.objects.create(athlete=athlete, name="Trainer VO2", sport_type="Ride", duration_seconds=3600,',
  ' started_at=now - timedelta(days=10), is_indoor=True,',
  ' best_efforts={"power": {"180": {"value": 391}, "300": {"value": 347}}})',
  'Activity.objects.create(athlete=athlete, name="Hill repeats", sport_type="Ride", duration_seconds=3600,',
  ' started_at=now - timedelta(days=5), is_indoor=False,',
  ' best_efforts={"power": {"600": {"value": 313}, "1200": {"value": 297}}})',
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

async function send(ctx: APIRequestContext, pathname: string, data?: unknown): Promise<Read> {
 const session = await read(await ctx.get('/api/auth/session/'));
 expect(session.status, session.text).toBe(200);
 const headers = {Origin: baseURL, Referer: `${baseURL}/`, 'X-CSRFToken': session.body.csrf_token};
 return read(await ctx.post(pathname, {data, headers}));
}

async function register(role: 'coach' | 'athlete', name: string): Promise<Account> {
 const email = `${role}.${name}.${Date.now()}.${contexts.length}@example.com`.toLowerCase().replace(/[^a-z0-9.@]/g, '').replace(/\.{2,}/g, '.');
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

async function weekOf(account: Account): Promise<any> {
 const response = await read(await account.ctx.get(`/api/training-week/?start=${WEEK}`));
 expect(response.status, response.text).toBe(200);
 return response.body;
}

function effortRows(suggestion: {efforts: {seconds: number; watts: number; ride: string; indoor: boolean | null; ride_id: number; date: string}[]}) {
 for (const effort of suggestion.efforts) {
  expect(effort.ride_id).toEqual(expect.any(Number));
  expect(effort.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
 }
 return suggestion.efforts.map(effort => [effort.seconds, effort.watts, effort.ride, effort.indoor]);
}

const fitted = [
 [180, 391, 'Trainer VO2', true],
 [300, 347, 'Trainer VO2', true],
 [600, 313, 'Hill repeats', false],
 [1200, 297, 'Hill repeats', false],
];

test.beforeAll(async () => {
 test.setTimeout(180_000);
 const port = await freePort();
 baseURL = `http://127.0.0.1:${port}`;
 dbFile = path.join('/tmp', `ftp-suggestion-${process.pid}.sqlite3`);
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

test('suggests the critical power and the indoor and outdoor rides behind it', async () => {
 test.setTimeout(60_000);
 const rider = await register('athlete', 'Ada');
 seedRides(rider.email);
 const week = await weekOf(rider);
 expect(week.ftp_suggestion.watts).toBe(280);
 expect(week.ftp_suggestion.current_ftp).toBe(250);
 expect(week.ftp_suggestion.revision).toMatch(/^[0-9a-f]{16}$/);
 expect(effortRows(week.ftp_suggestion)).toEqual(fitted);
 expect(week.ftp).toBeNull();
 expect(week.profile_ftp).toBe(250);
 expect(week.ftp_proposal ?? null).toBeNull();
});

test('hides the suggestion for a small change, without consent, or without a long effort', async () => {
 test.setTimeout(60_000);
 const rider = await register('athlete', 'Bea');
 seedRides(rider.email);
 const shown = await weekOf(rider);
 expect(shown.ftp_suggestion.watts).toBe(280);

 shell(rider.email, ['athlete.ftp = 275', 'athlete.save(update_fields=["ftp"])']);
 const small = await weekOf(rider);
 expect(small.ftp_suggestion).toBeNull();
 const refused = await send(rider.ctx, '/api/training-week/ftp/suggestion/', {start: WEEK, revision: shown.ftp_suggestion.revision});
 expect(refused.status, refused.text).toBe(409);
 expect(refused.body.detail).toBe('Your rides now point to a different FTP. Reload the page to see it.');
 expect((await weekOf(rider)).ftp).toBeNull();

 shell(rider.email, [
  'athlete.ftp = 250',
  'athlete.health_data_consent_at = None',
  'athlete.save(update_fields=["ftp", "health_data_consent_at"])',
 ]);
 expect((await weekOf(rider)).ftp_suggestion).toBeNull();

 shell(rider.email, [
  'from django.utils import timezone',
  'from training.models import Activity',
  'athlete.health_data_consent_at = timezone.now()',
  'athlete.save(update_fields=["health_data_consent_at"])',
  'Activity.objects.filter(athlete=athlete, name="Hill repeats").delete()',
 ]);
 expect((await weekOf(rider)).ftp_suggestion).toBeNull();
 expect((await weekOf(rider)).ftp).toBeNull();
});

test('saves the suggested FTP only for the revision the rider was shown', async () => {
 test.setTimeout(60_000);
 const rider = await register('athlete', 'Cam');
 const other = await register('athlete', 'Dee');
 seedRides(rider.email);
 const shown = (await weekOf(rider)).ftp_suggestion;
 expect(shown.watts).toBe(280);

 const stolen = await send(other.ctx, '/api/training-week/ftp/suggestion/', {start: WEEK, revision: shown.revision, watts: 999});
 expect(stolen.status, stolen.text).toBe(409);
 expect((await weekOf(rider)).ftp).toBeNull();

 const badDate = await send(rider.ctx, '/api/training-week/ftp/suggestion/', {start: 'not-a-date', revision: shown.revision});
 expect(badDate.status, badDate.text).toBe(400);
 expect(badDate.body.detail).toBe('start must be a date (YYYY-MM-DD).');

 const stale = await send(rider.ctx, '/api/training-week/ftp/suggestion/', {start: WEEK, revision: 'not-the-one', watts: 999});
 expect(stale.status, stale.text).toBe(409);
 expect((await weekOf(rider)).ftp).toBeNull();

 shell(rider.email, [
  'from training.models import Activity',
  'Activity.objects.filter(athlete=athlete, name="Hill repeats").update(name="Hill repeats, renamed")',
 ]);
 const renamed = await weekOf(rider);
 expect(renamed.ftp_suggestion.watts).toBe(280);
 expect(renamed.ftp_suggestion.revision).not.toBe(shown.revision);
 expect(effortRows(renamed.ftp_suggestion).map(row => row[2])).toContain('Hill repeats, renamed');
 const unseen = await send(rider.ctx, '/api/training-week/ftp/suggestion/', {start: WEEK, revision: shown.revision});
 expect(unseen.status, unseen.text).toBe(409);
 expect((await weekOf(rider)).ftp).toBeNull();

 const saved = await send(rider.ctx, '/api/training-week/ftp/suggestion/', {
  start: WEEK, revision: renamed.ftp_suggestion.revision, watts: 999,
 });
 expect(saved.status, saved.text).toBe(200);
 expect(saved.body.ftp).toBe(280);
 expect(saved.body.ftp_suggestion).toBeNull();
 expect(saved.body.profile_ftp).toBe(250);
 expect(saved.body.ftp_proposal ?? null).toBeNull();
 const again = await send(rider.ctx, '/api/training-week/ftp/suggestion/', {start: WEEK, revision: renamed.ftp_suggestion.revision});
 expect(again.status, again.text).toBe(409);
 expect((await weekOf(rider)).ftp).toBe(280);
});

test('a coached rider sends the rides to the coach, who can decline or approve', async () => {
 test.setTimeout(90_000);
 const coach = await register('coach', 'Coach Kim');
 const rider = await register('athlete', 'Eve');
 await link(coach, rider);
 seedRides(rider.email);
 const shown = (await weekOf(rider)).ftp_suggestion;
 expect(shown.watts).toBe(280);

 const sent = await send(rider.ctx, '/api/training-week/ftp/suggestion/', {start: WEEK, revision: shown.revision, watts: 310});
 expect(sent.status, sent.text).toBe(200);
 expect(sent.body.ftp).toBeNull();
 expect(sent.body.ftp_suggestion).toBeNull();
 expect(sent.body.has_coach).toBe(true);
 expect(sent.body.ftp_proposal.source).toBe('suggestion');
 expect(sent.body.ftp_proposal.watts).toBe(280);
 expect(effortRows(sent.body.ftp_proposal)).toEqual(fitted);

 const waiting = await send(rider.ctx, '/api/training-week/ftp/suggestion/', {start: WEEK, revision: shown.revision});
 expect(waiting.status, waiting.text).toBe(409);

 const roster = await read(await coach.ctx.get('/api/coach/roster/'));
 expect(roster.status, roster.text).toBe(200);
 const row = roster.body.athletes.find((athlete: {athlete: {name: string}}) => athlete.athlete.name === 'Eve');
 expect(row.ftp_proposal.watts).toBe(280);
 expect(row.ftp_proposal.current_ftp).toBe(250);
 expect(row.ftp_proposal.source).toBe('suggestion');
 expect(effortRows(row.ftp_proposal)).toEqual(fitted);
 const athleteId = row.athlete.id;

 const declined = await send(coach.ctx, `/api/coach/athletes/${athleteId}/ftp-proposal/`, {approve: false, proposal_id: sent.body.ftp_proposal.id});
 expect(declined.status, declined.text).toBe(200);
 expect(declined.body).toMatchObject({approved: false, ftp: 250});
 const afterDecline = await weekOf(rider);
 expect(afterDecline.ftp).toBeNull();
 expect(afterDecline.ftp_proposal ?? null).toBeNull();
 expect(afterDecline.ftp_suggestion.watts).toBe(280);

 const resent = await send(rider.ctx, '/api/training-week/ftp/suggestion/', {start: WEEK, revision: afterDecline.ftp_suggestion.revision});
 expect(resent.status, resent.text).toBe(200);
 expect(resent.body.ftp_proposal.watts).toBe(280);
 const approved = await send(coach.ctx, `/api/coach/athletes/${athleteId}/ftp-proposal/`, {approve: true, proposal_id: resent.body.ftp_proposal.id});
 expect(approved.status, approved.text).toBe(200);
 expect(approved.body).toMatchObject({approved: true, ftp: 280});
 const done = await weekOf(rider);
 expect(done.ftp).toBe(280);
 expect(done.profile_ftp).toBe(250);
 expect(done.ftp_proposal ?? null).toBeNull();
 expect(done.ftp_suggestion).toBeNull();
});
