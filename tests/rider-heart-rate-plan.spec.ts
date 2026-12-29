// A rider's threshold heart rate becomes the plan's heart-rate targets. Fewer or more than five
// zones (Strava can send either) are ignored, and the plan is by effort.
// Deleting Strava's data records when that happened. An import that loaded the rider before then
// is refused even when the Strava account id is the same afterwards, and one loaded after is saved.
// @covers backend/training/migrations/0100_strava_purged_at.py
// @covers backend/training/services/rider_heart_rate_zones.py
// @covers backend/training/services/analysis_rules.py
// @covers backend/training/services/coaching/persist.py
// @covers backend/training/services/coaching/sessions.py
// @covers backend/training/services/coaching/state.py
// @covers backend/training/services/strava.py
// @covers backend/training/serializers/__init__.py
// @covers backend/training/models/__init__.py
// @covers backend/training/views/account.py
// @covers backend/training/management/commands/import_strava_activities.py
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const backendDir = path.resolve(process.cwd(), 'backend');
const PASSWORD = 'Cycle-hr-zones-9';
const WEEK = '2027-01-04';
const GAP = 'No heart-rate zones, so HR targets are not used. Add your threshold heart rate in Profile to get them.';
// The plan's heart-rate ranges for a threshold of 165, one per kind of ride.
const FOR_165 = ['<133', '<141', '134\u2013142', '134\u2013158', '138\u2013154', '149\u2013158', '154\u2013164']
 .map(bpm => `${bpm} bpm (from your heart-rate zones)`);
const OWN = [
 {zone: 'Z1', min: 0, max: 133}, {zone: 'Z2', min: 134, max: 148}, {zone: 'Z3', min: 149, max: 164},
 {zone: 'Z4', min: 165, max: 174}, {zone: 'Z5', min: 175, max: null},
];
const STRAVA = [[0, 120], [121, 150], [151, 165], [166, 180], [181, null]];
const NEWER = [[0, 125], [121, 150], [151, 165], [166, 180], [181, null]];
const TWO = [[0, 120], [121, null]];
const SIX = [[0, 120], [121, 150], [151, 165], [166, 180], [181, 190], [191, null]];
const START = {longest_minutes: 90, rides_per_week: 3, ride_minutes: 60};

type Account = {ctx: APIRequestContext; email: string; id: number};
type Read = {status: number; text: string; body: any};
type Session = {session_type?: string; workout_type?: string; guidance?: {hr?: string; primary?: string}};

let server: ChildProcess | undefined;
let baseURL = '';
let tempDir = '';   // private to this run: exports and the database
let serverEnv: NodeJS.ProcessEnv = {};
let activityId = 800000;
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

function runManage(args: string[], env: NodeJS.ProcessEnv = serverEnv) {
 const result = spawnSync(djangoPython(), ['manage.py', ...args], {cwd: backendDir, env, encoding: 'utf8'});
 return {status: result.status, output: `${result.stdout}\n${result.stderr}`};
}

function manage(args: string[], env: NodeJS.ProcessEnv = serverEnv) {
 const result = runManage(args, env);
 if (result.status !== 0) throw new Error(`manage.py ${args.join(' ')} failed\n${result.output}`);
 return result.output;
}

async function read(response: APIResponse): Promise<Read> {
 const text = await response.text();
 let body: any = null;
 if (text) {
  try { body = JSON.parse(text); } catch { body = text; }
 }
 return {status: response.status(), text, body};
}

async function send(ctx: APIRequestContext, method: 'POST' | 'PATCH', pathname: string, data?: unknown): Promise<Read> {
 const session = await read(await ctx.get('/api/auth/session/'));
 expect(session.status, session.text).toBe(200);
 const headers = {Origin: baseURL, Referer: `${baseURL}/`, 'X-CSRFToken': session.body.csrf_token};
 const response = method === 'POST' ? await ctx.post(pathname, {data, headers}) : await ctx.patch(pathname, {data, headers});
 return read(response);
}

async function athlete(account: Account): Promise<any> {
 const listed = await read(await account.ctx.get('/api/athletes/'));
 expect(listed.status, listed.text).toBe(200);
 expect(listed.body).toHaveLength(1);
 return listed.body[0];
}

async function register(name: string): Promise<Account> {
 const email = `rider.${name}.${Date.now()}.${contexts.length}@example.com`.toLowerCase();
 const ctx = await request.newContext({baseURL});
 contexts.push(ctx);
 const created = await send(ctx, 'POST', '/api/auth/session/', {
  action: 'register', email, password: PASSWORD, name, role: 'athlete', health_consent: true, birth_year: 1990,
 });
 expect(created.status, created.text).toBe(200);
 const account = {ctx, email, id: 0};
 account.id = (await athlete(account)).id;
 return account;
}

async function saveThreshold(account: Account, threshold: number | null): Promise<any> {
 const saved = await send(account.ctx, 'PATCH', `/api/athletes/${account.id}/`, {threshold_hr: threshold});
 expect(saved.status, saved.text).toBe(200);
 return saved.body.heart_rate_zones;
}

function zonesOf(bounds: (number | null)[][]): {zone: string; min: number; max: number | null}[] {
 return bounds.map(([min, max], index) => ({zone: `Z${index + 1}`, min: min as number, max}));
}

function exportFile(zones: Record<string, unknown> | undefined, id: number): string {
 const file = path.join(tempDir, `export-${id}.json`);
 writeFileSync(file, JSON.stringify({
  pulled_at: '2026-10-05',
  ...(zones ? {zones} : {}),
  activities: [{
   id: String(id), name: 'Imported ride', sport_type: 'Ride', start_local: '2026-10-04T08:49:03',
   moving_time: 600, distance: 5000, has_heartrate: true, avg_hr: 140,
  }],
 }));
 return file;
}

function importExport(email: string, zones: Record<string, unknown> | undefined): string {
 const id = activityId++;
 const file = exportFile(zones, id);
 try {
  return manage(['import_strava_activities', '--email', email, '--file', file]);
 } finally {
  rmSync(file, {force: true});
 }
}

async function activities(account: Account): Promise<any[]> {
 const listed = await read(await account.ctx.get('/api/activities/'));
 expect(listed.status, listed.text).toBe(200);
 expect(Array.isArray(listed.body), listed.text).toBe(true);
 return listed.body;
}

async function generate(account: Account): Promise<any> {
 const response = await send(account.ctx, 'POST', '/api/training-week/generate/', {
  start: WEEK,
  preferences: {
   rest_days: [], ride_days: [], strength_per_week: 0, focus: 'auto', hours: null, long_day: null,
   starting_point: START,
  },
 });
 expect(response.status, response.text).toBe(200);
 return response.body.week;
}

function rides(week: {days: {sessions: Session[]}[]}): Session[] {
 return week.days.flatMap(day => day.sessions).filter(session =>
  session.workout_type !== 'Rest' && session.workout_type !== 'Strength'
  && !['vo2', 'anaerobic', 'sprint'].includes(session.session_type || ''));
}

test.beforeAll(async () => {
 test.setTimeout(180_000);
 const port = await freePort();
 baseURL = `http://127.0.0.1:${port}`;
 tempDir = mkdtempSync(path.join(os.tmpdir(), 'rider-heart-rate-plan-'));
 const python = djangoPython();
 serverEnv = {
  ...process.env,
  DJANGO_DEBUG: 'true',
  DJANGO_SSL_REDIRECT: 'false',
  DJANGO_ALLOWED_HOSTS: '127.0.0.1,localhost',
  DATABASE_SSL_REQUIRE: 'false',
  DATABASE_URL: `sqlite:///${path.join(tempDir, 'db.sqlite3')}`,
  FRONTEND_URL: baseURL,
  EMAIL_BACKEND: 'django.core.mail.backends.locmem.EmailBackend',
 };
 manage(['migrate', '--verbosity', '0'], serverEnv);
 manage(['createcachetable'], serverEnv);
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
   if ((await fetch(`${baseURL}/api/auth/session/`)).ok) { server = child; return; }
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
 if (tempDir) rmSync(tempDir, {recursive: true, force: true});
});

test.afterEach(async () => {
 await Promise.all(contexts.splice(0).map(ctx => ctx.dispose()));
});

test('a threshold of 165 saves five zones and the plan targets heart rate from them @smoke', async () => {
 const rider = await register('Ada');
 const saved = await saveThreshold(rider, 165);
 expect(saved).toEqual({source: 'rider', threshold_hr: 165, zones: OWN, confirmed: false});

 const week = await generate(rider);
 expect(week.analysis.target_mode).toBe('hr');
 expect(week.analysis.zones.hr_zones).toHaveLength(5);
 expect(week.analysis.data_gaps).not.toContain(GAP);
 const planned = rides(week);
 expect(planned.length).toBeGreaterThan(0);
 for (const session of planned) {
  expect(FOR_165, session.session_type).toContain(session.guidance?.hr);
  expect(session.guidance?.primary, session.session_type).toBe('Heart rate');
 }
});

for (const [count, zones] of [['two', TWO], ['six', SIX]] as const) test(`${count} Strava zones stay on the profile and the plan is by effort @smoke`, async () => {
 const rider = await register(`Bea-${count}`);
 expect(importExport(rider.email, {hr_zones: zones, hr_zone_source: 'custom'})).toContain('Imported 1 new');
 const profile = await athlete(rider);
 expect(profile.heart_rate_zones).toEqual({
  source: 'strava', threshold_hr: null, zones: zonesOf(zones), confirmed: false,
 });

 const week = await generate(rider);
 expect(week.analysis.target_mode).toBe('rpe');
 expect(week.analysis.zones.hr_zones).toBeNull();
 expect(week.analysis.data_gaps).toContain(GAP);
 const planned = rides(week);
 expect(planned.length).toBeGreaterThan(0);
 for (const session of planned) {
  expect(session.guidance?.hr, session.session_type).toBe('No heart-rate zones');
  expect(session.guidance?.primary, session.session_type).toBe('RPE (no device target)');
 }
});

test('clearing the threshold brings Strava zones back, an export that omits them leaves them, and null clears them', async () => {
 const rider = await register('Cara');
 importExport(rider.email, {hr_zones: STRAVA, hr_zone_source: 'rider', threshold_hr: 165});
 const claimed = await athlete(rider);
 expect(claimed.heart_rate_zones.source).toBe('strava');
 expect(claimed.heart_rate_zones.threshold_hr).toBeNull();
 expect(claimed.heart_rate_zones.zones).toEqual(zonesOf(STRAVA));

 expect(await saveThreshold(rider, 165)).toMatchObject({source: 'rider', threshold_hr: 165, zones: OWN});
 importExport(rider.email, {hr_zones: NEWER});
 expect((await athlete(rider)).heart_rate_zones).toMatchObject({source: 'rider', threshold_hr: 165, zones: OWN});
 importExport(rider.email, {ftp: 240});
 expect(await saveThreshold(rider, null)).toMatchObject({source: 'strava', threshold_hr: null, zones: zonesOf(NEWER)});
 expect((await athlete(rider)).ftp).toBe(240);

 importExport(rider.email, {hr_zones: null});
 expect((await athlete(rider)).heart_rate_zones).toEqual({
  source: null, threshold_hr: null, zones: [], confirmed: false,
 });
});

test('withdrawing consent deletes the zones and a later Strava import is refused', async () => {
 const rider = await register('Dia');
 await saveThreshold(rider, 165);
 expect(importExport(rider.email, {hr_zones: STRAVA})).toContain('Imported 1 new');
 expect(await activities(rider)).toHaveLength(1);

 const withdrawn = await send(rider.ctx, 'POST', '/api/account/health-consent/', {consent: false, consent_stamp: (await athlete(rider)).consent_stamp});
 expect(withdrawn.status, withdrawn.text).toBe(200);
 expect((await athlete(rider)).heart_rate_zones).toEqual({
  source: null, threshold_hr: null, zones: [], confirmed: false,
 });
 expect(await activities(rider)).toEqual([]);

 const id = activityId++;
 const file = exportFile({hr_zones: STRAVA}, id);
 const refused = runManage(['import_strava_activities', '--email', rider.email, '--file', file]);
 rmSync(file, {force: true});
 expect(refused.status, refused.output).not.toBe(0);
 expect(refused.output).toContain('has not consented');
 expect(refused.output).toContain('Nothing was imported.');
 expect(await activities(rider)).toEqual([]);
 expect((await athlete(rider)).heart_rate_zones.zones).toEqual([]);
});

test('a disconnect keeps the rider\'s zones, and an import that already loaded the rider saves nothing after a disconnect or a consent change', async () => {
 const rider = await register('Eve');
 importExport(rider.email, {hr_zones: STRAVA});
 await saveThreshold(rider, 165);
 const disconnected = await send(rider.ctx, 'POST', '/api/strava/disconnect/', {});
 expect(disconnected.status, disconnected.text).toBe(200);
 expect((await athlete(rider)).heart_rate_zones).toMatchObject({source: 'rider', threshold_hr: 165, zones: OWN});
 expect(await activities(rider)).toEqual([]);

 const id = activityId++;
 const file = exportFile({hr_zones: STRAVA, ftp: 250}, id);
 const payload = readFileSync(file, 'utf8');
 rmSync(file, {force: true});
 // Loaded before the change: consent and the Strava account are compared with the row as it was handed over.
 const out = manage(['shell', '-c', [
  'import json, os',
  'from django.contrib.auth import get_user_model',
  'from django.utils import timezone',
  'from training.models import Athlete',
  'from training.services.coaching.persist import ImportRefused, import_strava',
  'from training.services.strava import purge_strava_data',
  'athlete = get_user_model().objects.get(email=os.environ["RIDER_EMAIL"]).athlete',
  'payload = json.loads(os.environ["EXPORT_JSON"])',
  'saved = lambda: Athlete.objects.values("ftp", "weight_kg", "training_zones").get(pk=athlete.pk)',
  'early = Athlete.objects.get(pk=athlete.pk)',
  'Athlete.objects.filter(pk=athlete.pk).update(health_data_consent_at=None)',
  'before = saved()',
  'try:',
  '    import_strava(early, payload)',
  '    print("CONSENT IMPORTED")',
  'except ImportRefused as exc:',
  '    print("CONSENT REFUSED", exc)',
  'print("CONSENT UNCHANGED", saved() == before and not athlete.activities.exists())',
  'Athlete.objects.filter(pk=athlete.pk).update(health_data_consent_at=timezone.now(), strava_athlete_id=77)',
  'early = Athlete.objects.get(pk=athlete.pk)',
  'purge_strava_data(Athlete.objects.get(pk=athlete.pk))',
  'before = saved()',
  'try:',
  '    import_strava(early, payload)',
  '    print("DISCONNECT IMPORTED")',
  'except ImportRefused as exc:',
  '    print("DISCONNECT REFUSED", exc)',
  'print("DISCONNECT UNCHANGED", saved() == before and not athlete.activities.exists())',
 ].join('\n')], {...serverEnv, RIDER_EMAIL: rider.email, EXPORT_JSON: payload});
 expect(out).toContain('CONSENT REFUSED');
 expect(out).toContain('has not consented');
 expect(out).not.toContain('CONSENT IMPORTED');
 expect(out).toContain('CONSENT UNCHANGED True');
 expect(out).toContain('DISCONNECT REFUSED');
 expect(out).toContain('disconnected Strava');
 expect(out).not.toContain('DISCONNECT IMPORTED');
 expect(out).toContain('DISCONNECT UNCHANGED True');
 expect(await activities(rider)).toEqual([]);
 // The disconnect in the shell removed Strava's data and left the zones the rider entered.
 expect((await athlete(rider)).heart_rate_zones).toMatchObject({source: 'rider', threshold_hr: 165, zones: OWN});
});

test('a purge is recorded, and an import loaded before it is refused when the Strava account id is unchanged @smoke', async () => {
 const rider = await register('Fay');
 await saveThreshold(rider, 165);
 const id = activityId++;
 const file = exportFile({hr_zones: STRAVA, ftp: 261}, id);
 const payload = readFileSync(file, 'utf8');
 rmSync(file, {force: true});
 // Never linked, and linked again to the same account: the account id matches what the import loaded.
 const out = manage(['shell', '-c', [
  'import json, os',
  'from django.contrib.auth import get_user_model',
  'from training.models import Activity, Athlete',
  'from training.services.coaching.persist import ImportRefused, import_strava',
  'from training.services.strava import purge_strava_data',
  'athlete = get_user_model().objects.get(email=os.environ["RIDER_EMAIL"]).athlete',
  'payload = json.loads(os.environ["EXPORT_JSON"])',
  'row = Athlete.objects.filter(pk=athlete.pk)',
  'for label, linked, again in (("UNLINKED", None, None), ("RELINKED", 77, 77)):',
  '    row.update(strava_athlete_id=linked, strava_purged_at=None)',
  '    early = row.get()',
  '    purge_strava_data(row.get())',
  '    print(label, "STAMPED", row.get().strava_purged_at is not None)',
  '    row.update(strava_athlete_id=again)',
  '    print(label, "SAMEID", row.get().strava_athlete_id == early.strava_athlete_id)',
  '    before = Athlete.objects.values("ftp", "training_zones").get(pk=athlete.pk)',
  '    try:',
  '        import_strava(early, payload)',
  '        print(label, "IMPORTED")',
  '    except ImportRefused as exc:',
  '        print(label, "REFUSED", exc)',
  '    after = Athlete.objects.values("ftp", "training_zones").get(pk=athlete.pk)',
  '    print(label, "UNCHANGED", after == before and not Activity.objects.filter(athlete_id=athlete.pk).exists())',
  'result = import_strava(row.get(), payload)',
  'print("LATER", result["created"])',
 ].join('\n')], {...serverEnv, RIDER_EMAIL: rider.email, EXPORT_JSON: payload});
 expect(out).toContain('UNLINKED STAMPED True');
 expect(out).toContain('UNLINKED SAMEID True');
 expect(out).toContain('UNLINKED REFUSED The rider disconnected Strava during the import. Nothing was imported.');
 expect(out).not.toContain('UNLINKED IMPORTED');
 expect(out).toContain('UNLINKED UNCHANGED True');
 expect(out).toContain('RELINKED STAMPED True');
 expect(out).toContain('RELINKED SAMEID True');
 expect(out).toContain('RELINKED REFUSED The rider disconnected Strava during the import. Nothing was imported.');
 expect(out).not.toContain('RELINKED IMPORTED');
 expect(out).toContain('RELINKED UNCHANGED True');
 expect(out).toContain('LATER 1');
 const imported = await activities(rider);
 expect(imported).toHaveLength(1);
 expect(imported[0].name).toBe('Imported ride');
 const profile = await athlete(rider);
 expect(profile.ftp).toBe(261);
 expect(profile.heart_rate_zones).toMatchObject({source: 'rider', threshold_hr: 165, zones: OWN});
});
