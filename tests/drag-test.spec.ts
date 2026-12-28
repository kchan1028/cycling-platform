// @covers backend/training/services/drag_test.py
// @covers backend/training/services/ride_timeline.py
// @covers backend/training/services/ride_zones.py
// @covers backend/training/services/sensor_corrections.py
// @covers backend/training/services/correction_refresh.py
// @covers backend/training/services/analysis_rules.py
// @covers backend/training/views/__init__.py
// @covers backend/training/views/sensor_corrections.py
// @covers backend/training/services/drag_results.py
// @covers backend/training/views/drag_test.py
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync} from 'node:fs';
import net from 'node:net';
import path from 'node:path';

// Opens the real timeline API on a generated out-and-back and checks the passes
// saved on the ride. The timeline reply itself never includes them.

const backendDir = path.resolve(process.cwd(), 'backend');
const PASSWORD = 'Cycle-drag-test-9';
const analysed = {power: {'5': {value: 220, offset_seconds: 0}}};
const stalePair = {...analysed, drag_runs: [{problem: 'slow'}]};

type Account = {ctx: APIRequestContext; email: string};
type Read = {status: number; text: string; body: any};
type RideFields = {sport_type?: string; is_indoor?: boolean | null; avg_power_source?: string};
type SeedRide = {sim?: Record<string, number>; fields?: RideFields; efforts?: unknown; scene?: string; args?: Record<string, number>};
type Seeded = {ride: number; fit: Buffer};
type Saved = {best_efforts: any; answer: {cda: number | null; wind_ms: number | null; problem: string | null} | null};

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
 const result = spawnSync(python, ['manage.py', ...args], {cwd: backendDir, env, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024});
 if (result.status !== 0) throw new Error(`manage.py ${args.join(' ')} failed\n${result.stdout}\n${result.stderr}`);
 return result.stdout;
}

function shell(email: string, code: string, extra: NodeJS.ProcessEnv = {}) {
 return runManage(djangoPython(), ['shell', '-c', code], {...serverEnv, SEED_EMAIL: email, ...extra});
}

function seedRides(email: string, rides: SeedRide[]): Seeded[] {
 const stdout = shell(email, [
  'import base64, hashlib, json, os',
  'from django.contrib.auth import get_user_model',
  'from training.models import Activity',
  'from math import cos, radians, sin',
  'from training.services import analysis_rules as rules',
  'from training.tests.test_drag_test import LAT, LNG, along, ride as simulate',
  'from training.tests.test_fit_import import START',
  'from training.tests.test_interval_analysis import recording',
  'def semicircles(degrees):',
  '    return round(degrees * 2 ** 31 / 180)',
  'def build(item):',
  '    name, args = item.get("scene"), item.get("args") or {}',
  '    stops, starts = [], []',
  '    if name == "bend":',
  '        sweep = args["sweep"]',
  '        samples = []',
  '        for row in along(2500, 0):',
  '            place = round((row[5][0] - LAT) * 111_320)',
  '            turn = radians(sweep) * place / 2500',
  '            radius = 2500 / radians(sweep) if sweep else 0',
  '            x = radius * sin(turn) if sweep else place',
  '            y = radius * (1 - cos(turn)) if sweep else 0',
  '            point = [LAT + x / 111_320, LNG + y / (111_320 * cos(radians(LAT)))]',
  '            samples.append((*row[:5], point, row[6]))',
  '    elif name == "zigzag":',
  '        advance, swing_every = args["advance"], args["swing"]',
  '        side = (1 - advance ** 2) ** 0.5',
  '        samples = []',
  '        for row in along(2500, 0):',
  '            place = round((row[5][0] - LAT) * 111_320)',
  '            across = side * abs((place + swing_every / 2) % swing_every - swing_every / 2)',
  '            point = [LAT + advance * place / 111_320, LNG + across / (111_320 * cos(radians(LAT)))]',
  '            samples.append((*row[:5], point, row[6]))',
  '    elif name == "opposite":',
  '        whole = simulate()',
  '        turned = next(index for index, row in enumerate(whole) if row[1] >= 2500)',
  '        share, column = args["share"], int(args["column"])',
  '        samples, metres = [], 0',
  '        for index, row in enumerate(whole):',
  '            scale = 1 + share if index < turned else 1 - share',
  '            metres += (row[1] - whole[index - 1][1]) * scale if index else 0',
  '            samples.append((row[0], metres, *row[2:]) if column == 1 else (*row[:3], row[3] * scale, *row[4:]))',
  '    elif name == "split_scale":',
  '        share = args["share"]',
  '        samples = [(row[0], row[1] * share, row[2], row[3] * (1 + share) / 2, *row[4:]) for row in simulate()]',
  '    elif name == "high_distance":',
  '        samples = [(row[0], row[1] * args["share"], *row[2:]) for row in simulate()]',
  '    elif name == "turn_stop":',
  '        every, extra = int(args["every"]), int(args["extra"])',
  '        whole = simulate(turn_stop=rules.DRAG_MAX_TURN_SECONDS + extra)',
  '        turned = next(index for index, pair in enumerate(zip(whole, whole[1:])) if pair[1][0] - pair[0][0] > 5)',
  '        samples = whole[turned::-every][::-1] + whole[turned + 1::every]',
  '    elif name == "held":',
  '        seconds = int(args["seconds"])',
  '        whole = simulate()',
  '        turned = next(index for index, row in enumerate(whole) if row[1] >= 2500)',
  '        at = whole[turned]',
  '        still = [(at[0] + second, *at[1:]) for second in range(seconds)]',
  '        samples = whole[:turned] + still + [(row[0] + seconds, *row[1:]) for row in whole[turned:]]',
  '    elif name == "gap":',
  '        seconds = int(args["seconds"])',
  '        whole = [row for row in simulate() if row[0] % 5 == 0]',
  '        turned = next(index for index, row in enumerate(whole) if row[1] >= 2500)',
  '        samples = whole[:turned + 1] + [(row[0] + seconds, *row[1:]) for row in whole[turned:]]',
  '    elif name == "pause":',
  '        seconds, every = int(args["seconds"]), int(args["every"])',
  '        whole = [row for row in simulate() if row[0] % every == 0]',
  '        turned = next(index for index, row in enumerate(whole) if row[1] >= 2500)',
  '        stop = whole[turned][0]',
  '        samples = whole[:turned + 1] + [(row[0] + seconds, *row[1:]) for row in whole[turned + 1:]]',
  '        stops, starts = [stop], [stop + seconds]',
  '    elif name == "speed_limit":',
  '        speed, road = int(args["mm"]) / 1000, args["road"]',
  '        samples, metres = [], 0.0',
  '        while metres <= 2 * road:',
  '            place = metres if metres < road else 2 * road - metres',
  '            samples.append((len(samples), metres, 120, speed, 100, [LAT + place / 111_320, LNG], 15))',
  '            metres += speed',
  '    elif name == "shared":',
  '        samples = along(int(args["turn"]), int(args["finish"]))',
  '    else:',
  '        samples = simulate(**(item.get("sim") or {}))',
  '    return samples, stops, starts',
  'user = get_user_model().objects.get(email=os.environ["SEED_EMAIL"])',
  'seeded = []',
  'for item in json.loads(os.environ["RIDES"]):',
  '    samples, stops, starts = build(item)',
  '    records = []',
  '    for second, metres, watts, speed, altitude, point, temperature in samples:',
  '        lat, lng = point',
  '        records.append((int(second), {',
  '            "power": watts, "enhanced_speed": speed, "speed": speed,',
  '            "enhanced_altitude": altitude, "altitude": altitude, "distance": metres,',
  '            "temperature": temperature,',
  '            "position_lat": semicircles(lat), "position_long": semicircles(lng),',
  '        }))',
  '    elapsed = int(samples[-1][0]) + 1',
  '    data = recording(*records, start=START, elapsed=elapsed, timer_stops=tuple(stops), timer_starts=tuple(starts))',
  '    digest = hashlib.sha256(data).hexdigest()',
  '    fields = item.get("fields") or {}',
  '    activity = Activity.objects.create(',
  '        athlete=user.athlete, name="Drag test", source="fit", started_at=START,',
  '        duration_seconds=elapsed, sport_type=fields.get("sport_type", "Ride"),',
  '        is_indoor=fields.get("is_indoor"), avg_power_source=fields.get("avg_power_source", "measured"),',
  '        best_efforts=item.get("efforts"), source_file_sha256=digest)',
  '    seeded.append({"ride": activity.pk, "fit": base64.b64encode(data).decode()})',
  'print("SEEDED " + json.dumps(seeded))',
 ].join('\n'), {RIDES: JSON.stringify(rides)});
 const line = stdout.split('\n').find(row => row.startsWith('SEEDED '));
 if (!line) throw new Error(`seed did not report a ride\n${stdout}`);
 return (JSON.parse(line.slice('SEEDED '.length)) as {ride: number; fit: string}[]).map(item => ({
  ride: item.ride, fit: Buffer.from(item.fit, 'base64'),
 }));
}

function savedEfforts(email: string): Record<string, Saved> {
 const stdout = shell(email, [
  'import json, os',
  'from training.models import Activity',
  'from training.services.drag_test import drag_area',
  'rows = {}',
  'for ride in Activity.objects.filter(athlete__user__email=os.environ["SEED_EMAIL"]):',
  '    efforts = ride.best_efforts',
  '    answer = None',
  '    runs = efforts.get("drag_runs") if isinstance(efforts, dict) else None',
  '    if isinstance(runs, list) and len(runs) == 1 and runs[0].get("problem") is None:',
  '        answer = drag_area(runs[0], 80, 0.005)',
  '    rows[str(ride.pk)] = {"best_efforts": efforts, "answer": answer}',
  'print("SAVED " + json.dumps(rows))',
 ].join('\n'));
 const line = stdout.split('\n').find(row => row.startsWith('SAVED '));
 if (!line) throw new Error(`No saved efforts in shell output\n${stdout}`);
 return JSON.parse(line.slice('SAVED '.length));
}

async function read(response: APIResponse): Promise<Read> {
 const text = await response.text();
 let body: any = null;
 if (text) {
  try { body = JSON.parse(text); } catch { body = text; }
 }
 return {status: response.status(), text, body};
}

async function headers(ctx: APIRequestContext) {
 const session = await read(await ctx.get('/api/auth/session/'));
 expect(session.status, session.text).toBe(200);
 return {Origin: baseURL, Referer: `${baseURL}/`, 'X-CSRFToken': session.body.csrf_token};
}

async function register(name: string): Promise<Account> {
 const email = `rider.${name}.${Date.now()}.${contexts.length}@example.com`.toLowerCase();
 const ctx = await request.newContext({baseURL});
 contexts.push(ctx);
 const created = await read(await ctx.post('/api/auth/session/', {
  headers: await headers(ctx),
  data: {action: 'register', email, password: PASSWORD, name, role: 'athlete', health_consent: true, birth_year: 1990},
 }));
 expect(created.status, created.text).toBe(200);
 return {ctx, email};
}

async function openTimeline(account: Account, seeded: Seeded): Promise<Read> {
 return read(await account.ctx.post(`/api/activities/${seeded.ride}/timeline/`, {
  headers: await headers(account.ctx),
  multipart: {file: {name: 'ride.fit', mimeType: 'application/octet-stream', buffer: seeded.fit}},
 }));
}

async function dragResult(account: Account, ride: number): Promise<Read> {
 return read(await account.ctx.get(`/api/activities/${ride}/drag-test/`));
}

function expectUsablePair(saved: Saved) {
 const run = saved.best_efforts.drag_runs[0];
 expect(saved.best_efforts.drag_runs).toHaveLength(1);
 expect(run.problem).toBeNull();
 expect(run.start_seconds).toBeLessThan(run.end_seconds);
 expect(run.out).toBeDefined();
 expect(run.back).toBeDefined();
 for (const pass of [run.out, run.back]) {
  expect(pass.metres).toBeGreaterThanOrEqual(800);
  expect(pass.joules).toBeGreaterThan(0);
  expect(pass.temperature).toBe(15);
  expect(pass).toEqual(expect.objectContaining({
   seconds: expect.any(Number), square: expect.any(Number), cube: expect.any(Number),
   speed_change: expect.any(Number), rise: expect.any(Number), altitude: expect.any(Number),
  }));
 }
 expect(saved.answer?.problem).toBeNull();
 expect(Math.abs((saved.answer?.cda ?? 0) - 0.3)).toBeLessThan(0.01);
 expect(Math.abs(saved.answer?.wind_ms ?? 1)).toBeLessThan(0.2);
}

test.beforeAll(async () => {
 test.setTimeout(180_000);
 const port = await freePort();
 baseURL = `http://127.0.0.1:${port}`;
 dbFile = path.join('/tmp', `drag-test-${process.pid}.sqlite3`);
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

test('opening an outdoor ride saves its out-and-back passes and leaves them off the timeline @smoke', async () => {
 test.setTimeout(90_000);
 const rider = await register('Ada');
 const [seeded] = seedRides(rider.email, [{sim: {cda: 0.3, wind: 0}, efforts: analysed}]);
 const opened = await openTimeline(rider, seeded);
 expect(opened.status, opened.text).toBe(200);
 expect(opened.body.drag_runs).toBeUndefined();
 expect(opened.body._drag_runs).toBeUndefined();
 expect(opened.body.series.power.length).toBeGreaterThan(0);
 expect(opened.body.route.length).toBeGreaterThan(0);

 const saved = savedEfforts(rider.email)[String(seeded.ride)];
 expect(saved.best_efforts.power['5']).toEqual({value: 220, offset_seconds: 0});
 expectUsablePair(saved);
 expect(opened.body.drag_waiting).toBe(false);
 const drag = await dragResult(rider, seeded.ride);
 expect(drag.status, drag.text).toBe(200);
 expect(opened.body.drag_analysis).toEqual(expect.any(String));
 expect(drag.body.analysis).toBe(opened.body.drag_analysis);
});

test('a ride whose power is not the rider\'s, or that has no pair, keeps no passes @smoke', async () => {
 test.setTimeout(180_000);
 const rider = await register('Bea');
 const cases: {name: string; ride: SeedRide; unanalysed?: boolean}[] = [
  {name: 'indoor', ride: {fields: {is_indoor: true}, efforts: stalePair}},
  {name: 'virtual', ride: {fields: {sport_type: 'VirtualRide'}, efforts: stalePair}},
  {name: 'estimated', ride: {fields: {avg_power_source: 'estimated'}, efforts: stalePair}},
  {name: 'e-bike', ride: {fields: {sport_type: 'EBikeRide'}, efforts: stalePair}},
  {name: 'one way', ride: {sim: {passes: 1}, efforts: stalePair}},
  {name: 'not analysed yet', ride: {efforts: null}, unanalysed: true},
 ];
 const seeded = seedRides(rider.email, cases.map(item => item.ride));
 for (let index = 0; index < cases.length; index += 1) {
  const opened = await openTimeline(rider, seeded[index]);
  expect(opened.status, `${cases[index].name}\n${opened.text}`).toBe(200);
  expect(opened.body.drag_runs, cases[index].name).toBeUndefined();
  if (cases[index].unanalysed) {
   expect(opened.body.drag_analysis, cases[index].name).toBeNull();
   expect(opened.body.drag_waiting, cases[index].name).toBe(true);
  }
  if (cases[index].name === 'one way') {
   expect(opened.body.drag_waiting, cases[index].name).toBe(false);
   const drag = await dragResult(rider, seeded[index].ride);
   expect(drag.status, drag.text).toBe(200);
   expect(drag.body.pairs, cases[index].name).toEqual([]);
   expect(opened.body.drag_analysis, cases[index].name).toEqual(expect.any(String));
   expect(drag.body.analysis, cases[index].name).toBe(opened.body.drag_analysis);
  }
 }
 const saved = savedEfforts(rider.email);
 for (let index = 0; index < cases.length; index += 1) {
  const efforts = saved[String(seeded[index].ride)].best_efforts;
  if (cases[index].unanalysed) {
   expect(efforts, cases[index].name).toBeNull();
  } else {
   expect(efforts.drag_runs, cases[index].name).toBeUndefined();
   expect(efforts.power['5'], cases[index].name).toEqual({value: 220, offset_seconds: 0});
  }
 }
});

test('a pass that was too slow is saved with the reason and without the sums', async () => {
 test.setTimeout(90_000);
 const rider = await register('Cara');
 const [seeded] = seedRides(rider.email, [{sim: {watts: 90}, efforts: analysed}]);
 const opened = await openTimeline(rider, seeded);
 expect(opened.status, opened.text).toBe(200);
 const runs = savedEfforts(rider.email)[String(seeded.ride)].best_efforts.drag_runs;
 expect(runs).toHaveLength(1);
 const run = runs[0];
 expect(run.problem).toBe('slow');
 expect(run.out).toBeUndefined();
 expect(run.back).toBeUndefined();
 expect(run.start_seconds).toBeLessThan(run.end_seconds);
});

test('excluding power drops the passes, and excluding cadence keeps them @smoke', async () => {
 test.setTimeout(180_000);
 const rider = await register('Dina');
 const [powerRide, cadenceRide] = seedRides(rider.email, [
  {sim: {cda: 0.3, wind: 0}, efforts: analysed},
  {sim: {cda: 0.3, wind: 0}, efforts: analysed},
 ]);

 const powerOpened = await openTimeline(rider, powerRide);
 expect(powerOpened.status, powerOpened.text).toBe(200);
 expect(powerOpened.body.drag_waiting).toBe(false);
 const powerBefore = savedEfforts(rider.email)[String(powerRide.ride)];
 expectUsablePair(powerBefore);
 const powerDrag = await dragResult(rider, powerRide.ride);
 expect(powerDrag.body.analysis).toBe(powerOpened.body.drag_analysis);
 const excludedPower = await read(await rider.ctx.post(`/api/activities/${powerRide.ride}/sensor-corrections/`, {
  headers: await headers(rider.ctx),
  data: {
   recording_key: powerOpened.body.sensor_correction.recording_key,
   recording_token: powerOpened.body.sensor_correction.recording_token,
   sensor: 'power', start: 0, end: null,
  },
 }));
 expect(excludedPower.status, excludedPower.text).toBe(200);
 const afterPower = savedEfforts(rider.email)[String(powerRide.ride)].best_efforts;
 expect(afterPower.drag_runs).toBeUndefined();
 expect(afterPower.power).toBeUndefined();
 expect(afterPower.corrected_sensors).toEqual(['power']);
 expect(afterPower.sensor_refresh_pending).toBe(true);
 const powerAgain = await openTimeline(rider, powerRide);
 expect(powerAgain.status, powerAgain.text).toBe(200);
 expect(powerAgain.body.drag_waiting).toBe(false);
 expect(powerAgain.body.drag_analysis).not.toBe(powerOpened.body.drag_analysis);
 const powerAfter = await dragResult(rider, powerRide.ride);
 expect(powerAfter.status, powerAfter.text).toBe(200);
 expect(powerAfter.body.analysis).toBe(powerAgain.body.drag_analysis);
 expect(powerAfter.body.pairs).toHaveLength(1);
 expect(powerAfter.body.pairs[0].problem).toBe('gaps');
 expect(powerAfter.body.pairs[0].start_seconds).toBe(powerBefore.best_efforts.drag_runs[0].start_seconds);
 expect(powerAfter.body.pairs[0].end_seconds).toBe(powerBefore.best_efforts.drag_runs[0].end_seconds);

 const cadenceOpened = await openTimeline(rider, cadenceRide);
 expect(cadenceOpened.status, cadenceOpened.text).toBe(200);
 expect(cadenceOpened.body.drag_waiting).toBe(false);
 const beforeCadence = savedEfforts(rider.email)[String(cadenceRide.ride)];
 expectUsablePair(beforeCadence);
 const excludedCadence = await read(await rider.ctx.post(`/api/activities/${cadenceRide.ride}/sensor-corrections/`, {
  headers: await headers(rider.ctx),
  data: {
   recording_key: cadenceOpened.body.sensor_correction.recording_key,
   recording_token: cadenceOpened.body.sensor_correction.recording_token,
   sensor: 'cadence', start: 0, end: null,
  },
 }));
 expect(excludedCadence.status, excludedCadence.text).toBe(200);
 const dropped = savedEfforts(rider.email)[String(cadenceRide.ride)].best_efforts;
 expect(dropped.drag_runs).toEqual(beforeCadence.best_efforts.drag_runs);
 expect(dropped.corrected_sensors).toEqual(['cadence']);

 const reopened = await openTimeline(rider, cadenceRide);
 expect(reopened.status, reopened.text).toBe(200);
 expect(reopened.body._drag_runs).toBeUndefined();
 expect(reopened.body.drag_waiting).toBe(false);
 expect(reopened.body.drag_analysis).toBe(cadenceOpened.body.drag_analysis);
 const cadenceDrag = await dragResult(rider, cadenceRide.ride);
 expect(cadenceDrag.body.analysis).toBe(reopened.body.drag_analysis);
 const refreshed = savedEfforts(rider.email)[String(cadenceRide.ride)];
 expectUsablePair(refreshed);
 expect(refreshed.best_efforts.corrected_sensors).toEqual(['cadence']);
});

function expectReason(saved: Saved, problem: string | null, name: string) {
 const runs = saved.best_efforts.drag_runs;
 expect(runs, name).toHaveLength(1);
 const run = runs[0];
 expect(run.problem, name).toBe(problem);
 expect(run.start_seconds, name).toBeLessThan(run.end_seconds);
 if (problem) {
  expect(run.out, name).toBeUndefined();
  expect(run.back, name).toBeUndefined();
 } else {
  expect(run.out.metres, name).toBeGreaterThanOrEqual(800);
  expect(run.back.metres, name).toBeGreaterThanOrEqual(800);
  expect(run.out.joules, name).toBeGreaterThan(0);
  expect(run.back.joules, name).toBeGreaterThan(0);
 }
 expect(saved.best_efforts.power['5'], name).toEqual({value: 220, offset_seconds: 0});
}

async function openScenes(account: Account, cases: {name: string; ride: SeedRide; problem?: string | null; absent?: boolean}[]) {
 const seeded = seedRides(account.email, cases.map(item => item.ride));
 for (let index = 0; index < cases.length; index += 1) {
  const opened = await openTimeline(account, seeded[index]);
  expect(opened.status, `${cases[index].name}\n${opened.text}`).toBe(200);
  expect(opened.body.drag_runs, cases[index].name).toBeUndefined();
  expect(opened.body._drag_runs, cases[index].name).toBeUndefined();
 }
 const saved = savedEfforts(account.email);
 for (let index = 0; index < cases.length; index += 1) {
  const item = cases[index];
  const efforts = saved[String(seeded[index].ride)];
  if (item.absent) {
   expect(efforts.best_efforts.drag_runs, item.name).toBeUndefined();
   expect(efforts.best_efforts.power['5'], item.name).toEqual({value: 220, offset_seconds: 0});
  } else {
   expectReason(efforts, item.problem ?? null, item.name);
  }
 }
}

test('a bend, disagreeing lengths, and a stop at the limit are saved with the reason @smoke', async () => {
 test.setTimeout(180_000);
 const rider = await register('Eve');
 await openScenes(rider, [
  {name: 'straight', ride: {scene: 'bend', args: {sweep: 0}, efforts: analysed}, problem: null},
  // A steady bend of 60° used to be refused. 120° is still inside the 80% straight limit; 160° is past it.
  {name: 'bend of 60 degrees', ride: {scene: 'bend', args: {sweep: 60}, efforts: analysed}, problem: null},
  {name: 'bend of 120 degrees', ride: {scene: 'bend', args: {sweep: 120}, efforts: analysed}, problem: null},
  {name: 'bend of 160 degrees', ride: {scene: 'bend', args: {sweep: 160}, efforts: analysed}, problem: 'bends'},
  {name: 'hairpin', ride: {scene: 'bend', args: {sweep: 180}, efforts: analysed}, problem: 'bends'},
  {name: 'lengths', ride: {scene: 'opposite', args: {share: 0.04, column: 3}, efforts: analysed}, problem: 'lengths'},
  {name: 'close lengths', ride: {scene: 'opposite', args: {share: 0.01, column: 3}, efforts: analysed}, problem: null},
  {name: 'exact stop', ride: {scene: 'turn_stop', args: {every: 1, extra: 0}, efforts: analysed}, problem: null},
  {name: 'long stop', ride: {scene: 'turn_stop', args: {every: 1, extra: 2}, efforts: analysed}, problem: 'long_stop'},
 ]);
});

test('standing still, a bent road, and the shared road are saved from the recording', async () => {
 test.setTimeout(240_000);
 const rider = await register('Fran');
 await openScenes(rider, [
  {name: 'swing within 100 m', ride: {scene: 'zigzag', args: {advance: 0.96, swing: 100}, efforts: analysed}, problem: null},
  {name: 'wide swings within the limit', ride: {scene: 'zigzag', args: {advance: 0.82, swing: 1000}, efforts: analysed}, problem: null},
  {name: 'wide swings past the limit', ride: {scene: 'zigzag', args: {advance: 0.78, swing: 1000}, efforts: analysed}, problem: 'bends'},
  {name: 'wheel a little high', ride: {scene: 'high_distance', args: {share: 1.03}, efforts: analysed}, problem: null},
  {name: 'speed and distance disagree', ride: {scene: 'split_scale', args: {share: 0.9}, efforts: analysed}, problem: 'lengths'},
  {name: 'held speed under the limit', ride: {scene: 'held', args: {seconds: 200}, efforts: analysed}, problem: null},
  {name: 'held speed over the limit', ride: {scene: 'held', args: {seconds: 400}, efforts: analysed}, problem: 'long_stop'},
  {name: 'gap under the limit', ride: {scene: 'gap', args: {seconds: 300}, efforts: analysed}, problem: null},
  {name: 'gap over the limit', ride: {scene: 'gap', args: {seconds: 304}, efforts: analysed}, problem: 'long_stop'},
  {name: 'pause under the limit', ride: {scene: 'pause', args: {seconds: 300, every: 1}, efforts: analysed}, problem: null},
  {name: 'pause over the limit', ride: {scene: 'pause', args: {seconds: 305, every: 1}, efforts: analysed}, problem: 'long_stop'},
  {name: 'shared road', ride: {scene: 'shared', args: {turn: 2000, finish: -80}, efforts: analysed}, problem: null},
  {name: 'short of a test', ride: {scene: 'shared', args: {turn: 1000, finish: 80}, efforts: stalePair}, absent: true},
  {name: 'slowest stored speed', ride: {scene: 'speed_limit', args: {mm: 6945, road: 2000}, efforts: analysed}, problem: null},
  {name: 'just under the slowest speed', ride: {scene: 'speed_limit', args: {mm: 6944, road: 2000}, efforts: analysed}, problem: 'slow'},
 ]);
});
