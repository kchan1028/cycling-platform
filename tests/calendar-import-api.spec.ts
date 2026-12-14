// @covers backend/training/services/calendar_import.py
// @covers backend/training/views/calendar_import.py
// @covers backend/training/urls.py
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync} from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const backendDir = path.resolve(process.cwd(), 'backend');
const PASSWORD = 'Cycle-calendar-import-9';
const IMPORT_URL = '/api/calendar/import/';

const OWN = [
 'scheduled_date,name,workout_type,duration_minutes,notes,target_intensity',
 '2026-01-15,Long ride,Endurance,120,"Easy, seated",0.70',
 '2026-02-30,Bad date,Endurance,60,,',
 '2026-01-16,Bad minutes,Endurance,60.5,,',
 '2026-01-15,Long ride,Endurance,120,"Easy, seated",0.70',
].join('\n') + '\n';

const TRAINING_PEAKS = Buffer.from(
 '\ufeffWorkoutDay,Title,WorkoutType,PlannedDuration,WorkoutDescription,TimeTotalInHours,IF\r\n'
 + '12/20/2026,Long ride,Bike,1.5,"Warm up.\r\nRide seated.",1.75,0.9\r\n'
 + '2026-12-21,Recovery day,Day Off,,,0,\r\n'
 + '2026-12-22,Unplanned ride,Bike,,,1.25,0.8\r\n'
 + '2026-12-23,Pool,Swim,1,,,\r\n'
 + '2026-12-24,Gym,Strength,0.5,,,\r\n',
);

type Account = {ctx: APIRequestContext; email: string};
type Read = {status: number; text: string; body: any};

let server: ChildProcess | undefined;
let baseURL = '';
let dbFile = '';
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

async function sessionHeaders(ctx: APIRequestContext): Promise<Record<string, string>> {
 const session = await read(await ctx.get('/api/auth/session/'));
 expect(session.status, session.text).toBe(200);
 return {Origin: baseURL, Referer: `${baseURL}/`, 'X-CSRFToken': session.body.csrf_token};
}

function form(files: {name: string; buffer: Buffer}[], extra: Record<string, string> = {}): FormData {
 const body = new FormData();
 for (const [key, value] of Object.entries(extra)) body.append(key, value);
 for (const file of files) {
  body.append('file', new File([new Uint8Array(file.buffer)], file.name, {type: 'text/csv'}));
 }
 return body;
}

async function postCalendar(ctx: APIRequestContext, files: {name: string; buffer: Buffer}[], extra: Record<string, string> = {}): Promise<Read> {
 return read(await ctx.post(IMPORT_URL, {multipart: form(files, extra), headers: await sessionHeaders(ctx)}));
}

async function register(name: string): Promise<Account> {
 const email = `rider.${name}.${Date.now()}.${contexts.length}@example.com`.toLowerCase();
 const ctx = await request.newContext({baseURL});
 contexts.push(ctx);
 const headers = await sessionHeaders(ctx);
 const created = await read(await ctx.post('/api/auth/session/', {
  data: {action: 'register', email, password: PASSWORD, name, role: 'athlete', health_consent: true, birth_year: 1990},
  headers,
 }));
 expect(created.status, created.text).toBe(200);
 expect(created.body.user.email).toBe(email);
 return {ctx, email};
}

async function workouts(account: Account): Promise<any[]> {
 const response = await read(await account.ctx.get('/api/workouts/'));
 expect(response.status, response.text).toBe(200);
 expect(Array.isArray(response.body)).toBe(true);
 return response.body;
}

test.beforeAll(async () => {
 test.setTimeout(180_000);
 const port = await freePort();
 baseURL = `http://127.0.0.1:${port}`;
 dbFile = path.join('/tmp', `calendar-import-${process.pid}.sqlite3`);
 const python = djangoPython();
 const serverEnv = {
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

test('a calendar CSV keeps original dates for the uploader and skips bad or repeated rows @smoke', async () => {
 test.setTimeout(60_000);
 const ada = await register('Ada');
 const bea = await register('Bea');
 const own = Buffer.from(OWN);
 const beaImport = await postCalendar(bea.ctx, [{name: 'Plan.CSV', buffer: own}]);
 expect(beaImport.status, beaImport.text).toBe(200);
 expect(beaImport.body.imported_count).toBe(1);
 expect(beaImport.body.first_date).toBe('2026-01-15');
 expect(beaImport.body.skipped).toEqual([
  {row: 3, reason: 'Use a workout date in YYYY-MM-DD.'},
  {row: 4, reason: 'Use whole minutes for duration.'},
  {row: 5, reason: 'An identical workout is already on your calendar.'},
 ]);

 const adaImport = await postCalendar(ada.ctx, [{name: 'plan.csv', buffer: own}], {athlete: '999999'});
 expect(adaImport.status, adaImport.text).toBe(200);
 expect(adaImport.body.imported_count).toBe(1);
 expect(adaImport.body.first_date).toBe('2026-01-15');
 expect(adaImport.body.skipped.map((item: {row: number}) => item.row)).toEqual([3, 4, 5]);

 const again = await postCalendar(ada.ctx, [{name: 'plan.csv', buffer: own}]);
 expect(again.status, again.text).toBe(200);
 expect(again.body.imported_count).toBe(0);
 expect(again.body.first_date).toBeNull();
 expect(again.body.skipped).toEqual([
  {row: 2, reason: 'An identical workout is already on your calendar.'},
  {row: 3, reason: 'Use a workout date in YYYY-MM-DD.'},
  {row: 4, reason: 'Use whole minutes for duration.'},
  {row: 5, reason: 'An identical workout is already on your calendar.'},
 ]);

 const peaks = await postCalendar(ada.ctx, [{name: 'workouts.csv', buffer: TRAINING_PEAKS}]);
 expect(peaks.status, peaks.text).toBe(200);
 expect(peaks.body.imported_count).toBe(3);
 expect(peaks.body.first_date).toBe('2026-12-20');
 expect(peaks.body.skipped).toEqual([
  {row: 5, reason: 'This row has no planned duration.'},
  {row: 6, reason: 'This TrainingPeaks row is not a bike, strength, or rest session.'},
 ]);

 const adaWorkouts = (await workouts(ada)).sort((left, right) => String(left.scheduled_date).localeCompare(right.scheduled_date));
 expect(adaWorkouts.map(item => [item.scheduled_date, item.name, item.workout_type, item.duration_minutes])).toEqual([
  ['2026-01-15', 'Long ride', 'Endurance', 120],
  ['2026-12-20', 'Long ride', 'Ride', 90],
  ['2026-12-21', 'Recovery day', 'Rest', 0],
  ['2026-12-24', 'Gym', 'Strength', 30],
 ]);
 const [endurance, ride, rest, strength] = adaWorkouts;
 expect(endurance).toMatchObject({
  status: 'planned', notes: 'Easy, seated', is_draft: false, assigned_by: null, completion_confirmed: false,
 });
 expect(endurance.target_intensity).toBeCloseTo(0.7, 5);
 expect(ride.notes).toBe('Warm up.\r\nRide seated.');
 expect(ride.target_intensity).toBeCloseTo(0.65, 5);
 expect(rest).toMatchObject({status: 'planned', notes: '', target_intensity: 0.65});
 expect(strength).toMatchObject({status: 'planned', notes: '', duration_minutes: 30});
 expect(strength.target_intensity).toBeCloseTo(0.65, 5);

 const beaWorkouts = await workouts(bea);
 expect(beaWorkouts).toHaveLength(1);
 expect(beaWorkouts[0].id).not.toBe(endurance.id);
 expect(beaWorkouts[0]).toMatchObject({scheduled_date: '2026-01-15', name: 'Long ride', notes: 'Easy, seated', status: 'planned'});

 const library = await read(await ada.ctx.get('/api/workout-library/'));
 expect(library.status, library.text).toBe(200);
 expect(library.body).toEqual([]);
 const activities = await read(await ada.ctx.get('/api/activities/'));
 expect(activities.status, activities.text).toBe(200);
 expect(activities.body).toEqual([]);
});

test('an anonymous or unreadable calendar upload saves nothing @smoke', async () => {
 test.setTimeout(60_000);
 const anon = await request.newContext({baseURL});
 contexts.push(anon);
 const refused = await postCalendar(anon, [{name: 'plan.csv', buffer: Buffer.from(OWN)}]);
 expect(refused.status, refused.text).toBe(403);

 const rider = await register('Cara');
 const text = await postCalendar(rider.ctx, [{name: 'plan.txt', buffer: Buffer.from(OWN)}]);
 expect(text.status, text.text).toBe(400);
 expect(text.body.detail).toBe('Choose one calendar CSV file.');
 const two = await postCalendar(rider.ctx, [
  {name: 'one.csv', buffer: Buffer.from(OWN)},
  {name: 'two.csv', buffer: Buffer.from(OWN)},
 ]);
 expect(two.status, two.text).toBe(400);
 expect(two.body.detail).toBe('Choose one calendar CSV file.');
 const columns = await postCalendar(rider.ctx, [{name: 'plan.csv', buffer: Buffer.from('date,title\n')}]);
 expect(columns.status, columns.text).toBe(400);
 expect(columns.body.detail).toBe('Use a TrainingPeaks Workout Summary CSV or the calendar CSV columns shown.');
 const empty = await postCalendar(rider.ctx, [{name: 'plan.csv', buffer: Buffer.from(OWN.split('\n')[0] + '\n')}]);
 expect(empty.status, empty.text).toBe(400);
 expect(empty.body.detail).toBe('The calendar file has no workout rows.');
 const broken = await postCalendar(rider.ctx, [{name: 'plan.csv', buffer: Buffer.from(OWN.split('\n')[0] + '\n"unterminated')}]);
 expect(broken.status, broken.text).toBe(400);
 expect(broken.body.detail).toContain('could not be read near row');
 const large = await postCalendar(rider.ctx, [{name: 'plan.csv', buffer: Buffer.alloc(1024 * 1024 + 1, 0x78)}]);
 expect(large.status, large.text).toBe(400);
 expect(large.body.detail).toBe('The calendar file is larger than 1 MB.');
 expect(await workouts(rider)).toEqual([]);
});
