// @covers backend/training/services/coaching/persist.py
// @covers backend/training/services/coaching/sessions.py
// @covers backend/training/views/training_week.py
// @covers backend/training/views/coach.py
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync} from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const backendDir = path.resolve(process.cwd(), 'backend');
const PASSWORD = 'Cycle-ftp-targets-9';
const ESTIMATED = 200;
const OWN = 240;
const HR_ZONES = '[[0, 132], [133, 164], [165, 181], [182, 197], [198, None]]';
// Session type -> [low, high] percent of FTP. A 0 low is "below high".
const RANGE: Record<string, [number, number]> = {
 recovery: [0, 55],
 endurance: [60, 70],
 endurance_cadence: [60, 70],
 long_controlled: [55, 80],
 tempo: [76, 85],
 sweet_spot: [88, 93],
 threshold: [95, 100],
 vo2: [106, 115],
};
const HR_WATTS = /Power (<\d+|\d+\u2013\d+) W \([^)]*% FTP\) if it agrees with HR\./;
const DURATION_TYPES = ['recovery', 'endurance', 'endurance_cadence', 'long_controlled'];
const HEAT_CAMP = 'Heat camp: heart rate runs higher in the heat for the same effort, so ride by feel (RPE) and drink regularly.';
const RAISED = 260;
const STALE_FTP = 300;
const STALE_NOTE = ' — reference only: your This Week FTP may be out of date';

type Account = {ctx: APIRequestContext; email: string; name: string};
type Read = {status: number; text: string; body: any};
type Step = {kind: string; instruction?: string; target?: {type: string}; steps?: Step[]};
type Session = {
 id: number; title: string; status: string; session_type: string; date: string;
 duration_minutes: number; edited?: boolean;
 guidance: {power?: string; primary?: string; camp?: string}; structure: {steps: Step[]} | null;
};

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

function runManage(args: string[], env: NodeJS.ProcessEnv) {
 const result = spawnSync(djangoPython(), ['manage.py', ...args], {cwd: backendDir, env, encoding: 'utf8'});
 if (result.status !== 0) throw new Error(`manage.py ${args.join(' ')} failed\n${result.stdout}\n${result.stderr}`);
 return result.stdout;
}

function shell(email: string, lines: string[], extra: NodeJS.ProcessEnv = {}) {
 return runManage(['shell', '-c', [
  'import os',
  'from django.contrib.auth import get_user_model',
  'user = get_user_model().objects.get(email=os.environ["RIDER_EMAIL"])',
  'athlete = user.athlete',
  ...lines,
 ].join('\n')], {...serverEnv, RIDER_EMAIL: email, ...extra});
}

function span(low: number, high: number, unit: string): string {
 return (low ? `${low}\u2013${high}` : `<${high}`) + unit;
}

// Strava's estimated FTP, or one the rider entered on This Week (directly, from a suggestion or a coach's approval).
function powerGuidance(sessionType: string, ftp: number, source = ftp === ESTIMATED ? 'Strava' : 'This Week'): string {
 const [low, high] = RANGE[sessionType];
 const wattsLow = Math.round(low * ftp / 100);
 const wattsHigh = Math.round(high * ftp / 100);
 return `${span(low, high, '% FTP')} (${span(wattsLow, wattsHigh, ' W')}) from your ${source} FTP of ${ftp} W`;
}

function walk(steps: Step[] | undefined, visit: (step: Step) => void) {
 for (const step of steps || []) {
  if (step.kind === 'repeat') walk(step.steps, visit);
  else visit(step);
 }
}

function targetTypes(session: Session): Set<string> {
 const types = new Set<string>();
 walk(session.structure?.steps, step => { if (step.target?.type) types.add(step.target.type); });
 return types;
}

function instructions(session: Session): string[] {
 const lines: string[] = [];
 walk(session.structure?.steps, step => { if (step.instruction) lines.push(step.instruction); });
 return lines;
}

function allSessions(body: any): Session[] {
 return (body.week?.days || []).flatMap((day: {sessions: Session[]}) => day.sessions);
}

function rides(body: any): Session[] {
 return allSessions(body)
  .filter(session => session.session_type && !['rest', 'strength'].includes(session.session_type));
}

function offBike(body: any): Session[] {
 return allSessions(body).filter(session => session.session_type === 'rest' || session.session_type === 'strength');
}

function expectEstimatedWatts(planned: Session[], ftp: number) {
 const paced = planned.filter(ride => ride.session_type !== 'ftp_test');
 expect(paced.length).toBeGreaterThan(0);
 for (const ride of paced) {
  expect(ride.guidance.power, ride.session_type).toBe(powerGuidance(ride.session_type, ftp));
  expect(ride.guidance.primary, ride.session_type).toBe(
   ride.session_type === 'vo2' ? 'RPE (no device target)' : 'Heart rate');
 }
 expect(paced.flatMap(instructions).some(line => HR_WATTS.test(line))).toBe(true);
}

function expectPowerTargets(ride: Session, ftp: number) {
 expect(targetTypes(ride).has('hr_bpm'), ride.title).toBe(false);
 expect(targetTypes(ride).has('power_ftp'), ride.title).toBe(true);
 if (ride.session_type === 'ftp_test') {
  expect(ride.guidance.power).toContain('No target in the test');
  return;
 }
 expect(ride.guidance.power, ride.session_type).toBe(powerGuidance(ride.session_type, ftp));
 expect(ride.guidance.primary).toBe('Power (% FTP)');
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
 const email = `${role}.${name}.${Date.now()}.${contexts.length}@example.com`.toLowerCase();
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

function openWeek(email: string, withHeartRate: boolean, extra: string[] = []): string {
 const hr = withHeartRate ? `, "hr_zones": ${HR_ZONES}` : '';
 const out = shell(email, [
  'from django.conf import settings',
  'from datetime import timedelta',
  'from django.utils import timezone',
  'from training.models import Activity',
  'from training.services.challenges import athlete_today',
  'from training.services.coaching.persist import week_start_for',
  'athlete.timezone = settings.TIME_ZONE',
  `athlete.training_zones = {"source": "strava", "ftp": ${ESTIMATED}, "ftp_is_estimated": True${hr}}`,
  'athlete.save()',
  ...extra,
  'Activity.objects.create(athlete=athlete, name="Seed ride", sport_type="Ride",',
  ' started_at=timezone.now() - timedelta(days=10), duration_seconds=3600, distance_km=30)',
  'print("WEEK " + week_start_for(athlete_today(athlete)).isoformat())',
 ]);
 const match = out.match(/WEEK (\d{4}-\d{2}-\d{2})/);
 if (!match) throw new Error(`No week start in shell output\n${out}`);
 return match[1];
}

function markWorkout(email: string, id: number, fields: {status?: string; name?: string}) {
 const lines = [
  'from training.models import Workout',
  'workout = Workout.objects.get(pk=int(os.environ["WORKOUT_ID"]), athlete__user__email=os.environ["RIDER_EMAIL"])',
 ];
 const updates: string[] = [];
 if (fields.status) {
  lines.push(`workout.status = ${JSON.stringify(fields.status)}`);
  updates.push('"status"');
 }
 if (fields.name) {
  lines.push(`workout.name = ${JSON.stringify(fields.name)}`);
  updates.push('"name"');
 }
 lines.push(`workout.save(update_fields=[${updates.join(', ')}])`);
 shell(email, lines, {WORKOUT_ID: String(id)});
}

function addDays(iso: string, days: number): string {
 const day = new Date(`${iso}T12:00:00Z`);
 day.setUTCDate(day.getUTCDate() + days);
 return day.toISOString().slice(0, 10);
}

function athleteToday(email: string): string {
 const out = shell(email, [
  'from training.services.challenges import athlete_today',
  'print("TODAY " + athlete_today(athlete).isoformat())',
 ]);
 const match = out.match(/TODAY (\d{4}-\d{2}-\d{2})/);
 if (!match) throw new Error(`No today in shell output\n${out}`);
 return match[1];
}

// 'Power 144–168 W (60–70% FTP).' — the watt line a feel-led step shows for this FTP.
function wattLine(sessionType: string, ftp: number): string {
 const [low, high] = RANGE[sessionType];
 const wattsLow = Math.round(low * ftp / 100);
 const wattsHigh = Math.round(high * ftp / 100);
 const watts = (low ? `${wattsLow}\u2013${wattsHigh}` : `<${wattsHigh}`) + ' W';
 const pct = (low ? `${low}\u2013${high}` : `<${high}`) + '% FTP';
 return `Power ${watts} (${pct}).`;
}

function hrWattLine(sessionType: string, ftp: number): string {
 return `${wattLine(sessionType, ftp).slice(0, -1)} if it agrees with HR.`;
}

function expectUnchanged(before: Session, after: Session) {
 expect(after.title).toBe(before.title);
 expect(after.date).toBe(before.date);
 expect(after.duration_minutes).toBe(before.duration_minutes);
 expect(after.session_type).toBe(before.session_type);
 expect(after.guidance).toEqual(before.guidance);
 expect(after.structure).toEqual(before.structure);
}

function linkRide(email: string, id: number) {
 shell(email, [
  'from django.utils import timezone',
  'from training.models import Activity, Workout',
  'workout = Workout.objects.get(pk=int(os.environ["WORKOUT_ID"]), athlete__user__email=os.environ["RIDER_EMAIL"])',
  'ride = Activity.objects.create(athlete=workout.athlete, name="Matched ride", sport_type="Ride",',
  ' started_at=timezone.now(), duration_seconds=max(workout.duration_minutes, 1) * 60, distance_km=20)',
  'workout.completed_activity = ride',
  'workout.save(update_fields=["completed_activity"])',
  'print("LINKED " + workout.status)',
 ], {WORKOUT_ID: String(id)});
}

function workoutStatus(email: string, id: number): string {
 const out = shell(email, [
  'from training.models import Workout',
  'workout = Workout.objects.get(pk=int(os.environ["WORKOUT_ID"]), athlete__user__email=os.environ["RIDER_EMAIL"])',
  'print("STATUS " + workout.status + " " + str(workout.completed_activity_id is not None))',
 ], {WORKOUT_ID: String(id)});
 const match = out.match(/STATUS (\S+) (True|False)/);
 if (!match) throw new Error(`No workout status in shell output\n${out}`);
 return `${match[1]} ${match[2]}`;
}

function seedDraft(email: string, id: number) {
 shell(email, [
  'from training.models import Workout',
  'source = Workout.objects.get(pk=int(os.environ["WORKOUT_ID"]), athlete__user__email=os.environ["RIDER_EMAIL"])',
  'Workout.objects.create(athlete=source.athlete, training_week=source.training_week,',
  ' scheduled_date=source.scheduled_date, name="Coach draft", workout_type=source.workout_type,',
  ' duration_minutes=source.duration_minutes, target_intensity=source.target_intensity,',
  ' notes=source.notes, structure=source.structure, plan=source.plan, is_draft=True, status="planned")',
 ], {WORKOUT_ID: String(id)});
}

test.beforeAll(async () => {
 test.setTimeout(180_000);
 const port = await freePort();
 baseURL = `http://127.0.0.1:${port}`;
 dbFile = path.join('/tmp', `ftp-target-refresh-${process.pid}.sqlite3`);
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
 runManage(['migrate', '--verbosity', '0'], serverEnv);
 runManage(['createcachetable'], serverEnv);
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

test('setting an FTP rebuilds sessions still to ride and shows watts beside heart-rate targets @smoke', async () => {
 test.setTimeout(60_000);
 const rider = await register('athlete', 'Ada');
 const start = openWeek(rider.email, true);
 const generated = await send(rider.ctx, '/api/training-week/generate/', {start});
 expect(generated.status, generated.text).toBe(200);
 expect(generated.body.week.analysis.targets).toMatchObject({mode: 'hr', ftp: ESTIMATED});
 expect(generated.body.week.analysis.target_mode).toBe('hr');
 const planned = rides(generated.body);
 expectEstimatedWatts(planned, ESTIMATED);

 const ahead = planned.filter(ride => ride.status === 'planned' && targetTypes(ride).has('hr_bpm'));
 const past = planned.filter(ride => ride.status === 'missed');
 expect(ahead.length).toBeGreaterThan(0);
 const kept = ahead.length > 1 ? ahead[0] : null;
 const flipping = kept ? ahead.slice(1) : ahead;
 if (kept) markWorkout(rider.email, kept.id, {status: 'completed'});
 markWorkout(rider.email, flipping[0].id, {name: 'My own title'});

 const saved = await send(rider.ctx, '/api/training-week/ftp/', {start, ftp: OWN});
 expect(saved.status, saved.text).toBe(200);
 expect(saved.body.ftp).toBe(OWN);
 expect(saved.body.week.analysis.targets).toMatchObject({mode: 'power', ftp: OWN});
 expect(saved.body.week.analysis.target_mode).toBe('power');
 const after = new Map(rides(saved.body).map(ride => [ride.id, ride]));
 if (kept) {
  const ridden = after.get(kept.id)!;
  expect(targetTypes(ridden).has('hr_bpm'), ridden.title).toBe(true);
  expect(ridden.guidance.power).toBe(powerGuidance(ridden.session_type, ESTIMATED));
 }
 for (const ride of past) {
  const same = after.get(ride.id)!;
  expect(same.guidance.power).toBe(ride.guidance.power);
  expect([...targetTypes(same)].sort()).toEqual([...targetTypes(ride)].sort());
 }
 for (const ride of flipping) expectPowerTargets(after.get(ride.id)!, OWN);
 expect(after.get(flipping[0].id)!.title).toBe('My own title');
});

test('feel-led sessions still show the watt range, without the heart-rate caveat', async () => {
 test.setTimeout(60_000);
 const rider = await register('athlete', 'Bea');
 const start = openWeek(rider.email, false);
 const generated = await send(rider.ctx, '/api/training-week/generate/', {start});
 expect(generated.status, generated.text).toBe(200);
 expect(generated.body.week.analysis.targets).toMatchObject({mode: 'rpe', ftp: ESTIMATED});
 const planned = rides(generated.body).filter(ride => ride.session_type !== 'ftp_test');
 expect(planned.length).toBeGreaterThan(0);
 const lines = planned.flatMap(instructions);
 for (const ride of planned) {
  expect(ride.guidance.primary, ride.session_type).toBe('RPE (no device target)');
  expect(ride.guidance.power, ride.session_type).toBe(powerGuidance(ride.session_type, ESTIMATED));
  expect(targetTypes(ride).has('hr_bpm')).toBe(false);
  expect(targetTypes(ride).has('power_ftp')).toBe(false);
 }
 expect(lines.some(line => /Power (<\d+|\d+\u2013\d+) W \([^)]*% FTP\)\./.test(line))).toBe(true);
 expect(lines.some(line => line.includes('if it agrees with HR'))).toBe(false);
});

test('a coach approval rebuilds unridden targets, and a decline leaves them @smoke', async () => {
 test.setTimeout(90_000);
 const coach = await register('coach', 'Kim');
 const rider = await register('athlete', 'Cam');
 await link(coach, rider);
 const start = openWeek(rider.email, true);
 const generated = await send(rider.ctx, '/api/training-week/generate/', {start});
 expect(generated.status, generated.text).toBe(200);
 const ahead = rides(generated.body).filter(ride => ride.status === 'planned' && targetTypes(ride).has('hr_bpm'));
 expect(ahead.length).toBeGreaterThan(0);
 expectEstimatedWatts([ahead[0]], ESTIMATED);
 if (ahead[1]) markWorkout(rider.email, ahead[1].id, {status: 'completed'});

 const proposed = await send(rider.ctx, '/api/training-week/ftp/', {start, ftp: 230});
 expect(proposed.status, proposed.text).toBe(200);
 expect(proposed.body.ftp).toBeNull();
 expect(proposed.body.ftp_proposal.watts).toBe(230);
 const waiting = rides(proposed.body).find(ride => ride.id === ahead[0].id)!;
 expect(waiting.guidance.power).toBe(ahead[0].guidance.power);
 expect([...targetTypes(waiting)].sort()).toEqual([...targetTypes(ahead[0])].sort());

 const roster = await read(await coach.ctx.get('/api/coach/roster/'));
 expect(roster.status, roster.text).toBe(200);
 const row = roster.body.athletes.find((athlete: {athlete: {name: string}}) => athlete.athlete.name === 'Cam');
 const athleteId = row.athlete.id;
 const declined = await send(coach.ctx, `/api/coach/athletes/${athleteId}/ftp-proposal/`, {
  approve: false, proposal_id: proposed.body.ftp_proposal.id,
 });
 expect(declined.status, declined.text).toBe(200);
 expect(declined.body).toMatchObject({approved: false, ftp: ESTIMATED});
 const afterDecline = await read(await rider.ctx.get(`/api/training-week/?start=${start}`));
 expect(afterDecline.status, afterDecline.text).toBe(200);
 expect(afterDecline.body.ftp).toBeNull();
 expect(afterDecline.body.week.analysis.targets.mode).toBe('hr');
 const still = rides(afterDecline.body).find(ride => ride.id === ahead[0].id)!;
 expect(still.guidance.power).toBe(ahead[0].guidance.power);

 const resent = await send(rider.ctx, '/api/training-week/ftp/', {start, ftp: OWN});
 expect(resent.status, resent.text).toBe(200);
 expect(resent.body.ftp_proposal.watts).toBe(OWN);
 const approved = await send(coach.ctx, `/api/coach/athletes/${athleteId}/ftp-proposal/`, {
  approve: true, proposal_id: resent.body.ftp_proposal.id,
 });
 expect(approved.status, approved.text).toBe(200);
 expect(approved.body).toMatchObject({approved: true, ftp: OWN});
 const done = await read(await rider.ctx.get(`/api/training-week/?start=${start}`));
 expect(done.status, done.text).toBe(200);
 expect(done.body.ftp).toBe(OWN);
 expect(done.body.week.analysis.targets).toMatchObject({mode: 'power', ftp: OWN});
 expectPowerTargets(rides(done.body).find(ride => ride.id === ahead[0].id)!, OWN);
 if (ahead[1]) {
  const ridden = rides(done.body).find(ride => ride.id === ahead[1].id)!;
  expect(targetTypes(ridden).has('hr_bpm'), ridden.title).toBe(true);
  expect(ridden.guidance.power).toBe(powerGuidance(ridden.session_type, ESTIMATED));
 }
});

test('accepting the suggested FTP rebuilds sessions still to ride onto that FTP', async () => {
 test.setTimeout(60_000);
 const rider = await register('athlete', 'Dee');
 const start = openWeek(rider.email, true, [
  'Activity.objects.create(athlete=athlete, name="Trainer VO2", sport_type="Ride", duration_seconds=3600,',
  ' started_at=timezone.now() - timedelta(days=10), is_indoor=True,',
  ' best_efforts={"power": {"180": {"value": 391}, "300": {"value": 347}}})',
  'Activity.objects.create(athlete=athlete, name="Hill repeats", sport_type="Ride", duration_seconds=3600,',
  ' started_at=timezone.now() - timedelta(days=5), is_indoor=False,',
  ' best_efforts={"power": {"600": {"value": 313}, "1200": {"value": 297}}})',
 ]);
 const generated = await send(rider.ctx, '/api/training-week/generate/', {start});
 expect(generated.status, generated.text).toBe(200);
 expect(generated.body.week.analysis.targets.mode).toBe('hr');
 expect(generated.body.ftp_suggestion.watts).toBe(280);
 const ahead = rides(generated.body).filter(ride => ride.status === 'planned' && targetTypes(ride).has('hr_bpm'));
 expect(ahead.length).toBeGreaterThan(0);

 const saved = await send(rider.ctx, '/api/training-week/ftp/suggestion/', {
  start, revision: generated.body.ftp_suggestion.revision,
 });
 expect(saved.status, saved.text).toBe(200);
 expect(saved.body.ftp).toBe(280);
 expect(saved.body.ftp_suggestion).toBeNull();
 expect(saved.body.week.analysis.targets).toMatchObject({mode: 'power', ftp: 280});
 for (const ride of ahead) expectPowerTargets(rides(saved.body).find(row => row.id === ride.id)!, 280);
});

test('setting an FTP rebuilds a later week, keeps an edit and a move, and leaves a camp day and a draft', async () => {
 test.setTimeout(90_000);
 const rider = await register('athlete', 'Eve');
 const start = openWeek(rider.email, true);
 // The edits happen in next week, so every day is still to ride whatever weekday the test runs on.
 const next = addDays(start, 7);
 const generated = await send(rider.ctx, '/api/training-week/generate/', {start});
 expect(generated.status, generated.text).toBe(200);
 const later = await send(rider.ctx, '/api/training-week/generate/', {start: next});
 expect(later.status, later.text).toBe(200);
 expect(later.body.week.analysis.targets).toMatchObject({mode: 'hr', ftp: ESTIMATED});

 const planned = rides(later.body).filter(ride => ride.status === 'planned' && targetTypes(ride).has('hr_bpm'));
 expect(planned.length).toBeGreaterThan(1);
 const durationRide = planned.find(ride => DURATION_TYPES.includes(ride.session_type));
 const campRide = planned.find(ride => ride.id !== durationRide?.id && ride.session_type !== 'ftp_test');
 expect(durationRide, 'a session whose length can change').toBeTruthy();
 expect(campRide, 'another session still to ride').toBeTruthy();
 const sized = durationRide!;
 const camped = campRide!;
 seedDraft(rider.email, camped.id);

 const camp = await send(rider.ctx, '/api/events/', {
  title: 'Heat block', event_type: 'heat_camp', event_date: camped.date,
 });
 expect(camp.status, camp.text).toBe(201);
 const destination = Array.from({length: 7}, (_, index) => addDays(next, index))
  .find(day => day !== sized.date && day !== camped.date);
 expect(destination).toBeTruthy();

 const resized = await send(rider.ctx, `/api/training-week/sessions/${sized.id}/`, {action: 'duration', value: 95});
 expect(resized.status, resized.text).toBe(200);
 expect(rides(resized.body).find(ride => ride.id === sized.id)!.edited).toBe(true);
 const moved = await send(rider.ctx, `/api/training-week/sessions/${sized.id}/`, {action: 'move', value: destination});
 expect(moved.status, moved.text).toBe(200);
 const afterMove = rides(moved.body).find(ride => ride.id === sized.id)!;
 expect(afterMove.date).toBe(destination);
 const laterAhead = rides(moved.body).filter(ride => ride.status === 'planned' && ride.id !== camped.id
  && targetTypes(ride).has('hr_bpm'));
 expect(laterAhead.length).toBeGreaterThan(0);

 const saved = await send(rider.ctx, '/api/training-week/ftp/', {start, ftp: OWN});
 expect(saved.status, saved.text).toBe(200);
 expect(saved.body.week.analysis.targets).toMatchObject({mode: 'power', ftp: OWN});

 const nextWeek = await read(await rider.ctx.get(`/api/training-week/?start=${next}`));
 expect(nextWeek.status, nextWeek.text).toBe(200);
 expect(nextWeek.body.week.analysis.targets).toMatchObject({mode: 'power', ftp: OWN});
 expect(nextWeek.body.week.analysis.target_mode).toBe('power');
 const week = rides(nextWeek.body);
 for (const ride of laterAhead) expectPowerTargets(week.find(row => row.id === ride.id)!, OWN);

 const updated = week.find(ride => ride.id === sized.id)!;
 expect(updated.date).toBe(destination);
 expect(updated.duration_minutes).toBe(afterMove.duration_minutes);
 expect(updated.title).toBe(afterMove.title);
 expect(updated.edited).toBe(true);
 expectPowerTargets(updated, OWN);

 const onCamp = week.find(ride => ride.id === camped.id)!;
 expect(onCamp.date).toBe(camped.date);
 expect(onCamp.title).toBe(camped.title);
 expect(targetTypes(onCamp).has('power_ftp'), onCamp.title).toBe(false);
 expect(targetTypes(onCamp).has('hr_bpm'), onCamp.title).toBe(false);
 expect(onCamp.guidance.primary).toBe('RPE (no device target)');
 expect(onCamp.guidance.camp).toBe(HEAT_CAMP);
 expect(onCamp.guidance.power).toBeUndefined();
 const campLines = instructions(onCamp);
 expect(campLines.some(line => line.includes(wattLine(onCamp.session_type, OWN)))).toBe(true);
 expect(campLines.some(line => line.includes(wattLine(onCamp.session_type, ESTIMATED)))).toBe(false);
 expect(campLines.some(line => line.includes('if it agrees with HR'))).toBe(false);

 // An unpublished coach draft stays hidden from the athlete, and an FTP change leaves its targets alone.
 expect(week.find(ride => ride.title === 'Coach draft')).toBeUndefined();
 const draftOut = shell(rider.email, [
  'import json',
  'from training.models import Workout',
  'draft = Workout.objects.get(athlete=athlete, name="Coach draft", is_draft=True)',
  'def kinds(steps):',
  ' for s in steps:',
  '  yield from kinds(s["steps"]) if s["kind"] == "repeat" else [s["target"]["type"]]',
  'print("DRAFT " + json.dumps({"types": sorted(set(kinds(draft.structure["steps"]))),',
  ' "power": (draft.plan or {}).get("guidance", {}).get("power")}))',
 ]);
 const draftMatch = draftOut.match(/DRAFT (.+)/);
 if (!draftMatch) throw new Error(`No draft in shell output\n${draftOut}`);
 const draft = JSON.parse(draftMatch[1]);
 expect(draft.types).toEqual([...targetTypes(camped)].sort());
 expect(draft.types).toContain('hr_bpm');
 expect(draft.power).toBe(camped.guidance.power);
});

test('accepting the suggested FTP with a coach leaves targets until the coach approves', async () => {
 test.setTimeout(90_000);
 const coach = await register('coach', 'Lou');
 const rider = await register('athlete', 'Fay');
 await link(coach, rider);
 const start = openWeek(rider.email, true, [
  'Activity.objects.create(athlete=athlete, name="Trainer VO2", sport_type="Ride", duration_seconds=3600,',
  ' started_at=timezone.now() - timedelta(days=10), is_indoor=True,',
  ' best_efforts={"power": {"180": {"value": 391}, "300": {"value": 347}}})',
  'Activity.objects.create(athlete=athlete, name="Hill repeats", sport_type="Ride", duration_seconds=3600,',
  ' started_at=timezone.now() - timedelta(days=5), is_indoor=False,',
  ' best_efforts={"power": {"600": {"value": 313}, "1200": {"value": 297}}})',
 ]);
 const generated = await send(rider.ctx, '/api/training-week/generate/', {start});
 expect(generated.status, generated.text).toBe(200);
 expect(generated.body.week.analysis.targets.mode).toBe('hr');
 expect(generated.body.ftp_suggestion.watts).toBe(280);
 const ahead = rides(generated.body).filter(ride => ride.status === 'planned' && targetTypes(ride).has('hr_bpm'));
 expect(ahead.length).toBeGreaterThan(0);

 const saved = await send(rider.ctx, '/api/training-week/ftp/suggestion/', {
  start, revision: generated.body.ftp_suggestion.revision,
 });
 expect(saved.status, saved.text).toBe(200);
 expect(saved.body.ftp).toBeNull();
 expect(saved.body.ftp_proposal.watts).toBe(280);
 expect(saved.body.week.analysis.targets).toMatchObject({mode: 'hr', ftp: ESTIMATED});
 for (const ride of ahead) {
  const same = rides(saved.body).find(row => row.id === ride.id)!;
  expect(same.guidance.power).toBe(ride.guidance.power);
  expect([...targetTypes(same)].sort()).toEqual([...targetTypes(ride)].sort());
 }
});

test('raising the plan FTP updates watt targets and leaves rest, strength and a matched ride @smoke', async () => {
 test.setTimeout(60_000);
 const rider = await register('athlete', 'Gus');
 // Next week, so that every session is still ahead: on a Sunday this week has only one left.
 const start = addDays(openWeek(rider.email, true), 7);
 const generated = await send(rider.ctx, '/api/training-week/generate/', {start, preferences: {strength_per_week: 1}});
 expect(generated.status, generated.text).toBe(200);
 const rests = offBike(generated.body).filter(session => session.session_type === 'rest');
 const strength = offBike(generated.body).filter(session => session.session_type === 'strength');
 expect(rests.length).toBeGreaterThan(0);
 expect(strength.length).toBeGreaterThan(0);

 const first = await send(rider.ctx, '/api/training-week/ftp/', {start, ftp: OWN});
 expect(first.status, first.text).toBe(200);
 expect(first.body.week.analysis.targets).toMatchObject({mode: 'power', ftp: OWN});
 const planned = rides(first.body).filter(ride => ride.status === 'planned' && targetTypes(ride).has('power_ftp'));
 const matched = planned.find(ride => ride.session_type !== 'ftp_test');
 const stillAhead = planned.filter(ride => ride.id !== matched?.id);
 expect(matched, 'a session still to ride').toBeTruthy();
 expect(stillAhead.length).toBeGreaterThan(0);
 linkRide(rider.email, matched!.id);

 const raised = await send(rider.ctx, '/api/training-week/ftp/', {start, ftp: RAISED});
 expect(raised.status, raised.text).toBe(200);
 expect(raised.body.ftp).toBe(RAISED);
 expect(raised.body.week.analysis.targets).toMatchObject({mode: 'power', ftp: RAISED});
 expect(raised.body.week.analysis.target_mode).toBe('power');
 const week = rides(raised.body);
 for (const ride of stillAhead) expectPowerTargets(week.find(row => row.id === ride.id)!, RAISED);

 const ridden = week.find(ride => ride.id === matched!.id)!;
 expect(ridden.status).toBe('completed');
 expect(ridden.title).toBe(matched!.title);
 expectPowerTargets(ridden, OWN);
 expect(ridden.guidance.power).not.toBe(powerGuidance(ridden.session_type, RAISED));
 expect(workoutStatus(rider.email, matched!.id)).toBe('planned True');

 const kept = offBike(raised.body);
 for (const session of [...rests, ...strength]) expectUnchanged(session, kept.find(row => row.id === session.id)!);
});

test('an FTP that looks out of date keeps heart-rate targets and shows the new watts', async () => {
 test.setTimeout(60_000);
 const rider = await register('athlete', 'Hal');
 const start = openWeek(rider.email, true, [
  'Activity.objects.create(athlete=athlete, name="Power check", sport_type="Ride",',
  ' started_at=timezone.now() - timedelta(days=10), duration_seconds=3600, distance_km=30,',
  ' power_bests={"5min": 210, "20min": 190})',
 ]);
 const generated = await send(rider.ctx, '/api/training-week/generate/', {start});
 expect(generated.status, generated.text).toBe(200);
 expect(generated.body.week.analysis.targets).toMatchObject({mode: 'hr', ftp: ESTIMATED});
 const ahead = rides(generated.body).filter(ride => ride.status === 'planned' && ride.session_type !== 'ftp_test');
 expect(ahead.length).toBeGreaterThan(0);

 const saved = await send(rider.ctx, '/api/training-week/ftp/', {start, ftp: STALE_FTP});
 expect(saved.status, saved.text).toBe(200);
 expect(saved.body.ftp).toBe(STALE_FTP);
 expect(saved.body.week.analysis.ftp_status).toBe('possibly_stale');
 expect(saved.body.week.analysis.target_mode).toBe('hr');
 expect(saved.body.week.analysis.targets).toMatchObject({mode: 'hr', ftp: STALE_FTP, ftp_status: 'possibly_stale'});
 const paced = rides(saved.body).filter(ride => ahead.some(row => row.id === ride.id));
 expect(paced.length).toBe(ahead.length);
 for (const ride of paced) {
  expect(ride.guidance.power, ride.session_type).toBe(powerGuidance(ride.session_type, STALE_FTP) + STALE_NOTE);
  expect(ride.guidance.primary, ride.session_type).toBe(
   ride.session_type === 'vo2' ? 'RPE (no device target)' : 'Heart rate');
  expect(targetTypes(ride).has('hr_bpm'), ride.title).toBe(true);
  expect(targetTypes(ride).has('power_ftp'), ride.title).toBe(false);
  expect(ride.guidance.power).not.toContain(powerGuidance(ride.session_type, ESTIMATED));
 }
 expect(paced.some(ride => instructions(ride).some(line => line.includes(hrWattLine(ride.session_type, STALE_FTP))))).toBe(true);
 expect(paced.some(ride => instructions(ride).some(line => line.includes(wattLine(ride.session_type, ESTIMATED))))).toBe(false);
});

test('a past week keeps the targets it was planned with', async () => {
 test.setTimeout(60_000);
 const rider = await register('athlete', 'Ivy');
 const start = openWeek(rider.email, true, [
  'Activity.objects.create(athlete=athlete, name="Older ride", sport_type="Ride",',
  ' started_at=timezone.now() - timedelta(days=30), duration_seconds=3600, distance_km=30)',
 ]);
 const previous = addDays(start, -7);
 const generated = await send(rider.ctx, '/api/training-week/generate/', {start});
 expect(generated.status, generated.text).toBe(200);
 const earlier = await send(rider.ctx, '/api/training-week/generate/', {start: previous});
 expect(earlier.status, earlier.text).toBe(200);
 expect(earlier.body.week.analysis.targets).toMatchObject({mode: 'hr', ftp: ESTIMATED});
 const before = rides(earlier.body);
 expect(before.length).toBeGreaterThan(0);

 const saved = await send(rider.ctx, '/api/training-week/ftp/', {start, ftp: OWN});
 expect(saved.status, saved.text).toBe(200);
 expect(saved.body.week.analysis.targets).toMatchObject({mode: 'power', ftp: OWN});

 const past = await read(await rider.ctx.get(`/api/training-week/?start=${previous}`));
 expect(past.status, past.text).toBe(200);
 expect(past.body.week.analysis.targets).toMatchObject({mode: 'hr', ftp: ESTIMATED});
 expect(past.body.week.analysis.target_mode).toBe('hr');
 const after = rides(past.body);
 for (const ride of before) {
  const same = after.find(row => row.id === ride.id)!;
  expect(same.guidance.power).toBe(ride.guidance.power);
  expect([...targetTypes(same)].sort()).toEqual([...targetTypes(ride)].sort());
  expect(same.title).toBe(ride.title);
 }
});
