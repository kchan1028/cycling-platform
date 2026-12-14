// @covers backend/training/views/workout_templates.py
// @covers backend/training/urls.py
// @covers backend/training/services/workout_import.py
// @covers backend/training/services/safe_xml.py
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync} from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const backendDir = path.resolve(process.cwd(), 'backend');
const PASSWORD = 'Cycle-workout-import-9';
const IMPORT_URL = '/api/saved-workouts/import/';

const ZWO = Buffer.from(`<workout_file><name>Morning ride</name><workout>
<Warmup Duration="300" PowerLow="0.4" PowerHigh="0.7" Cadence="90"/>
<SteadyState Duration="600" Power="0.7"/>
<IntervalsT Repeat="3" OnDuration="60" OffDuration="60" OnPower="1.2" OffPower="0.5"/>
<FreeRide Duration="180"/>
<MaxEffort Duration="60"/>
<Ramp Duration="60" PowerLow="0.6" PowerHigh="0.8"/>
<Cooldown Duration="240" PowerLow="0.6" PowerHigh="0.3"/>
</workout></workout_file>`);

function course(unit: string, start: number, middle: number, end: number): Buffer {
 return Buffer.from(`[COURSE HEADER]
DESCRIPTION = Power changes
MINUTES ${unit}
[END COURSE HEADER]
[COURSE DATA]
0 ${start}
1 ${start}
1 ${middle}
2 ${end}
3 ${start}
[END COURSE DATA]
`);
}

type Account = {ctx: APIRequestContext; email: string};
type Read = {status: number; text: string; body: any};

let server: ChildProcess | undefined;
let baseURL = '';
let dbFile = '';
let fitFile = '';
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

function writeFit(python: string, env: NodeJS.ProcessEnv): string {
 const dest = path.join('/tmp', `workout-import-${process.pid}.fit`);
 runManage(python, ['shell', '-c', [
  'import os',
  'from training.services.exporters import fit',
  'from training.services.workout_structure import validate_structure',
  'structure = validate_structure({"version": 1, "steps": [',
  '    {"kind": "work", "duration": {"type": "time", "seconds": 120},',
  '     "target": {"type": "power_ftp", "low": 70, "high": 70}},',
  ']})',
  'open(os.environ["FIT_OUT"], "wb").write(fit.render({"name": "FIT intervals", **structure}))',
 ].join('\n')], {...env, FIT_OUT: dest});
 return dest;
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
  body.append('files', new File([new Uint8Array(file.buffer)], file.name, {type: 'application/octet-stream'}));
 }
 return body;
}

async function postImport(ctx: APIRequestContext, files: {name: string; buffer: Buffer}[], extra: Record<string, string> = {}): Promise<Read> {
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

async function library(account: Account): Promise<any[]> {
 const response = await read(await account.ctx.get('/api/workout-library/'));
 expect(response.status, response.text).toBe(200);
 expect(Array.isArray(response.body)).toBe(true);
 return response.body;
}

test.beforeAll(async () => {
 test.setTimeout(180_000);
 const port = await freePort();
 baseURL = `http://127.0.0.1:${port}`;
 dbFile = path.join('/tmp', `workout-import-${process.pid}.sqlite3`);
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
 fitFile = writeFit(python, serverEnv);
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
 if (fitFile) rmSync(fitFile, {force: true});
});

test.afterEach(async () => {
 await Promise.all(contexts.splice(0).map(ctx => ctx.dispose()));
});

test('a batch saves readable ZWO, ERG, MRC and FIT files only in the uploader’s library @smoke', async () => {
 test.setTimeout(60_000);
 const rider = await register('Ada');
 const other = await register('Bea');
 const result = await postImport(rider.ctx, [
  {name: 'ride.zwo', buffer: ZWO},
  {name: 'watts.erg', buffer: course('WATTS', 150, 180, 200)},
  {name: 'percent.mrc', buffer: course('PERCENT', 60, 80, 100)},
  {name: 'intervals.fit', buffer: readFileSync(fitFile)},
  {name: 'broken.zwo', buffer: Buffer.from('<broken')},
  {name: 'large.zwo', buffer: Buffer.alloc(1024 * 1024 + 1, 0x20)},
  {name: 'unsafe.zwo', buffer: Buffer.from('<!DOCTYPE workout_file [<!ENTITY test "Ride">]><workout_file/>')},
  {name: 'notes.txt', buffer: Buffer.from('not a workout')},
 ], {athlete: '999999'});
 expect(result.status, result.text).toBe(200);
 expect(result.body.imported.map((item: {name: string}) => item.name)).toEqual([
  'Morning ride', 'Power changes', 'Power changes', 'FIT intervals',
 ]);
 expect(result.body.skipped.map((item: {file: string}) => item.file)).toEqual([
  'broken.zwo', 'large.zwo', 'unsafe.zwo', 'notes.txt',
 ]);
 expect(result.body.skipped[0].reason).toContain('readable ZWO');
 expect(result.body.skipped[1].reason).toContain('larger than 1 MB');
 expect(result.body.skipped[2].reason).toContain('document type');
 expect(result.body.skipped[3].reason).toContain('Choose a ZWO, ERG, MRC or FIT');

 const [morning, erg, mrc, fit] = result.body.imported;
 expect(morning).toMatchObject({workout_type: 'Endurance', duration_minutes: 30, notes: ''});
 expect(morning.target_intensity).toBeCloseTo(0.67, 2);
 expect(morning.structure.steps[0]).toMatchObject({
  kind: 'warmup', ramp: true, cadence: {low: 90, high: 90},
  target: {type: 'power_ftp', low: 40, high: 70},
 });
 expect(morning.structure.steps[2]).toMatchObject({kind: 'repeat', count: 3});
 expect(erg).toMatchObject({workout_type: 'Endurance', duration_minutes: 3, target_intensity: 0.65});
 expect(erg.structure.steps.map((step: {ramp: boolean; target: {type: string}}) => [step.ramp, step.target.type])).toEqual([
  [false, 'power_watts'], [true, 'power_watts'], [false, 'power_watts'],
 ]);
 expect(mrc).toMatchObject({workout_type: 'Tempo', duration_minutes: 3});
 expect(mrc.target_intensity).toBeCloseTo(0.77, 2);
 expect(mrc.structure.steps[0].target).toMatchObject({type: 'power_ftp', low: 60, high: 60});
 expect(fit).toMatchObject({workout_type: 'Endurance', duration_minutes: 2, target_intensity: 0.7});
 expect(fit.structure.steps).toEqual([expect.objectContaining({
  kind: 'work', duration: {type: 'time', seconds: 120},
  target: {type: 'power_ftp', low: 70, high: 70},
 })]);

 const mine = await library(rider);
 expect(mine.map(item => item.id).sort()).toEqual(result.body.imported.map((item: {id: number}) => item.id).sort());
 expect(await library(other)).toEqual([]);
 const planned = await read(await rider.ctx.get('/api/workouts/'));
 expect(planned.status, planned.text).toBe(200);
 expect(planned.body).toEqual([]);
});

test('an anonymous upload is refused and an empty upload saves nothing @smoke', async () => {
 test.setTimeout(60_000);
 const anon = await request.newContext({baseURL});
 contexts.push(anon);
 const refused = await postImport(anon, [{name: 'ride.zwo', buffer: ZWO}]);
 expect(refused.status, refused.text).toBe(403);
 expect(String(refused.body.detail ?? refused.text)).not.toContain('Morning ride');

 const rider = await register('Cara');
 const empty = await postImport(rider.ctx, []);
 expect(empty.status, empty.text).toBe(400);
 expect(empty.body.detail).toBe('Choose at least one workout file.');
 expect(await library(rider)).toEqual([]);
});
