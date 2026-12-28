// @covers backend/training/views/drag_test.py
// @covers backend/training/services/drag_results.py
// @covers backend/training/models/drag_test.py
// @covers backend/training/services/analysis_rules.py
// @covers backend/training/services/account_export.py
// @covers backend/training/urls.py
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync} from 'node:fs';
import net from 'node:net';
import path from 'node:path';

// Names a position on each out-and-back pair through the drag-test API and checks the
// result: which pairs keep a name, how positions compare, and who is allowed to see them.

const backendDir = path.resolve(process.cwd(), 'backend');
const PASSWORD = 'Cycle-drag-positions-9';
const LIST_URL = '/api/performance/drag-tests/';

type Account = {ctx: APIRequestContext; email: string};
type Read = {status: number; text: string; body: any};
type Run = {start_seconds: number; end_seconds: number; problem: string | null};
type SeedRide = {
 name?: string; days?: number; sport?: string; power?: string; cda?: number; passes?: number;
 groups?: {cda: number; passes: number}[]; problem?: string; empty?: boolean;
};
type Seeded = {ride: number; name: string; runs: Run[]};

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

function shell(code: string, env: NodeJS.ProcessEnv = {}) {
 return runManage(djangoPython(), ['shell', '-c', code], {...serverEnv, ...env});
}

function shellLine(code: string, marker: string, env: NodeJS.ProcessEnv = {}): string {
 const stdout = shell(code, env);
 const line = stdout.split('\n').find(row => row.startsWith(marker));
 if (!line) throw new Error(`shell did not report ${marker}\n${stdout}`);
 return line.slice(marker.length);
}

function seedRides(email: string, rides: SeedRide[]): Seeded[] {
 const line = shellLine([
  'import json, os',
  'from datetime import timedelta',
  'from django.contrib.auth import get_user_model',
  'from django.utils import timezone',
  'from training.models import Activity',
  'from training.services.drag_test import drag_runs',
  'from training.tests.test_drag_test import ride as simulate',
  'user = get_user_model().objects.get(email=os.environ["SEED_EMAIL"])',
  'athlete = user.athlete',
  'athlete.weight_kg = 71',
  'athlete.performance_data_confirmed = True',
  'athlete.save(update_fields=["weight_kg", "performance_data_confirmed"])',
  'now = timezone.now()',
  'spec = json.loads(os.environ["RIDES"])',
  'seeded, next_id = [], (Activity.objects.order_by("-strava_id").values_list("strava_id", flat=True).first() or 0) + 1',
  'for item in spec:',
  '    runs, start = [], 0',
  '    if item.get("empty"):',
  '        runs = []',
  '    elif item.get("problem"):',
  '        runs = [{**run, "problem": item["problem"]} for run in drag_runs(simulate(passes=item.get("passes", 8)))]',
  '    else:',
  '        groups = item.get("groups") or [{"cda": item.get("cda", 0.30), "passes": item.get("passes", 8)}]',
  '        for group in groups:',
  '            found = drag_runs(simulate(cda=group["cda"], passes=group["passes"], start=start))',
  '            if not found:',
  '                raise RuntimeError("simulated ride had no pairs")',
  '            runs.extend(found)',
  '            start = found[-1]["end_seconds"] + 30',
  '    activity = Activity.objects.create(',
  '        athlete=athlete, source="strava", strava_id=next_id, sport_type=item.get("sport", "Ride"),',
  '        name=item.get("name") or ("Drag %s" % next_id), started_at=now - timedelta(days=item.get("days", 0)),',
  '        duration_seconds=2400, avg_power_source=item.get("power", "measured"),',
  '        best_efforts={"power": {}, "drag_runs": runs})',
  '    next_id += 1',
  '    seeded.append({"ride": activity.pk, "name": activity.name, "runs": runs})',
  'print("SEEDED " + json.dumps(seeded))',
 ].join('\n'), 'SEEDED ', {SEED_EMAIL: email, RIDES: JSON.stringify(rides)});
 return JSON.parse(line);
}

function patchRide(email: string, ride: number, patch: Record<string, unknown>) {
 shell([
  'import json, os',
  'from django.contrib.auth import get_user_model',
  'from django.utils import timezone',
  'from training.models import Activity, CoachAthlete',
  'user = get_user_model().objects.get(email=os.environ["SEED_EMAIL"])',
  'patch = json.loads(os.environ["PATCH"])',
  'if "consent" in patch:',
  '    user.athlete.health_data_consent_at = timezone.now() if patch["consent"] else None',
  '    user.athlete.save(update_fields=["health_data_consent_at"])',
  'if "confirmed" in patch:',
  '    user.athlete.performance_data_confirmed = bool(patch["confirmed"])',
  '    user.athlete.save(update_fields=["performance_data_confirmed"])',
  'if patch.get("coach"):',
  '    coach = get_user_model().objects.get(email=patch["coach"]).athlete',
  '    CoachAthlete.objects.create(coach=coach, athlete=user.athlete, status="active")',
  'if os.environ.get("RIDE_ID"):',
  '    ride = Activity.objects.get(pk=int(os.environ["RIDE_ID"]), athlete=user.athlete)',
  '    if "sport" in patch:',
  '        ride.sport_type = patch["sport"]',
  '    efforts = dict(ride.best_efforts or {})',
  '    runs = list(efforts.get("drag_runs") or [])',
  '    if "shift" in patch:',
  '        delta = patch["shift"]',
  '        runs = [{**run, "start_seconds": run["start_seconds"] + delta, "end_seconds": run["end_seconds"] + delta} for run in runs]',
  '    if patch.get("shorten"):',
  '        first = dict(runs[0])',
  '        first["end_seconds"] = (first["start_seconds"] + first["end_seconds"]) // 2',
  '        runs[0] = first',
  '    if "runs" in patch:',
  '        runs = patch["runs"]',
  '    efforts["drag_runs"] = runs',
  '    ride.best_efforts = efforts',
  '    ride.save()',
  'print("PATCHED")',
 ].join('\n'), {SEED_EMAIL: email, RIDE_ID: ride ? String(ride) : '', PATCH: JSON.stringify(patch)});
}

function storedTests(email: string): number {
 return Number(shellLine([
  'import os',
  'from training.models import DragTest',
  'print("COUNT " + str(DragTest.objects.filter(activity__athlete__user__email=os.environ["SEED_EMAIL"]).count()))',
 ].join('\n'), 'COUNT ', {SEED_EMAIL: email}));
}

async function read(response: APIResponse): Promise<Read> {
 const text = await response.text();
 let body: any = null;
 if (text) {
  try { body = JSON.parse(text); } catch { body = text; }
 }
 return {status: response.status(), text, body};
}

async function send(ctx: APIRequestContext, pathname: string, data?: unknown, method: 'post' | 'put' | 'delete' = 'post'): Promise<Read> {
 const session = await read(await ctx.get('/api/auth/session/'));
 expect(session.status, session.text).toBe(200);
 const headers = {Origin: baseURL, Referer: `${baseURL}/`, 'X-CSRFToken': session.body.csrf_token};
 return read(await ctx[method](pathname, data === undefined ? {headers} : {data, headers}));
}

async function register(name: string, role: 'athlete' | 'coach' = 'athlete'): Promise<Account> {
 const email = `rider.${name}.${Date.now()}.${contexts.length}@example.com`.toLowerCase();
 const ctx = await request.newContext({baseURL});
 contexts.push(ctx);
 const created = await send(ctx, '/api/auth/session/', {
  action: 'register', email, password: PASSWORD, name, role, health_consent: true, birth_year: 1990,
 });
 expect(created.status, created.text).toBe(200);
 return {ctx, email};
}

function dragUrl(ride: number) {
 return `/api/activities/${ride}/drag-test/`;
}

function named(runs: Run[], names: string[], fields: Record<string, unknown> = {}) {
 return {
  bike_kg: 9, crr: 0.005,
  setups: runs.map((run, index) => ({start_seconds: run.start_seconds, end_seconds: run.end_seconds, name: names[index] ?? ''})),
  ...fields,
 };
}

test.beforeAll(async () => {
 test.setTimeout(180_000);
 const port = await freePort();
 baseURL = `http://127.0.0.1:${port}`;
 dbFile = path.join('/tmp', `drag-positions-${process.pid}.sqlite3`);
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

test('naming each pair groups the positions and a clear difference is lower @smoke', async () => {
 test.setTimeout(90_000);
 const rider = await register('Ada');
 const [seeded] = seedRides(rider.email, [{
  groups: [{cda: 0.33, passes: 6}, {cda: 0.30, passes: 6}],
 }]);
 const before = await read(await rider.ctx.get(dragUrl(seeded.ride)));
 expect(before.status, before.text).toBe(200);
 expect(before.body.saved).toBe(false);
 expect(before.body.inputs).toEqual({rider_kg: 71, bike_kg: 9, crr: 0.005});
 expect(before.body.pairs).toHaveLength(6);
 expect(before.body.pairs.every((pair: {setup: string | null}) => pair.setup === null)).toBe(true);
 expect(before.body.positions).toEqual([]);
 expect(before.body.comparisons).toEqual([]);
 expect(before.body.rule_confirmed).toBe(false);
 expect(before.body.rule).toMatchObject({min_pairs: 2, change_pct: 2});
 for (const [index, expected] of [0.33, 0.33, 0.33, 0.30, 0.30, 0.30].entries()) {
  expect(before.body.pairs[index].problem).toBeNull();
  expect(Math.abs(before.body.pairs[index].cda - expected)).toBeLessThan(0.01);
 }

 const names = ['Hoods', 'hoods', 'HOODS', 'Aero', 'aero', 'AERO'];
 const saved = await send(rider.ctx, dragUrl(seeded.ride), named(seeded.runs, names), 'put');
 expect(saved.status, saved.text).toBe(200);
 const again = await read(await rider.ctx.get(dragUrl(seeded.ride)));
 expect(again.status, again.text).toBe(200);
 expect(again.body).toEqual(saved.body);
 expect(again.body.saved).toBe(true);
 expect(again.body.pairs.map((pair: {setup: string}) => pair.setup)).toEqual(names);
 expect(again.body.positions.map((position: {name: string; pairs: number}) => [position.name, position.pairs])).toEqual([
  ['Aero', 3], ['Hoods', 3],
 ]);
 expect(again.body.positions[0].cda).toBeLessThan(again.body.positions[1].cda);
 expect(again.body.comparisons).toEqual([expect.objectContaining({
  lower: 'Aero', higher: 'Hoods', status: 'lower',
 })]);
 expect(again.body.comparisons[0].pct).toBeGreaterThanOrEqual(2);
 expect(again.body.comparisons[0].cda).toBeGreaterThan(0);
});

test('the same drag area under two names is not called a difference', async () => {
 test.setTimeout(60_000);
 const rider = await register('Bea');
 const [seeded] = seedRides(rider.email, [{passes: 8}]);
 const saved = await send(rider.ctx, dragUrl(seeded.ride), named(seeded.runs, ['Hoods', 'Aero', 'hoods', 'Aero']), 'put');
 expect(saved.status, saved.text).toBe(200);
 const positions = saved.body.positions.map((position: {name: string; pairs: number}) => [position.name, position.pairs]);
 expect(positions.sort((left: [string, number], right: [string, number]) => left[0].localeCompare(right[0]))).toEqual([
  ['Aero', 2], ['Hoods', 2],
 ]);
 expect(saved.body.comparisons).toHaveLength(1);
 expect(saved.body.comparisons[0].status).toBe('unclear');
 expect(saved.body.comparisons[0].pct).toBeLessThan(2);
});

test('a pair keeps its name only when both ends are still where they were @smoke', async () => {
 test.setTimeout(90_000);
 const rider = await register('Cara');
 const [seeded, fresh] = seedRides(rider.email, [{passes: 8}, {passes: 8}]);
 const saved = await send(rider.ctx, dragUrl(seeded.ride), named(seeded.runs, ['Hoods', '', ' ', 'Aero']), 'put');
 expect(saved.status, saved.text).toBe(200);
 expect(saved.body.pairs.map((pair: {setup: string | null}) => pair.setup)).toEqual(['Hoods', null, null, 'Aero']);

 patchRide(rider.email, seeded.ride, {shift: 2});
 const shifted = await read(await rider.ctx.get(dragUrl(seeded.ride)));
 expect(shifted.status, shifted.text).toBe(200);
 expect(shifted.body.pairs.map((pair: {setup: string | null}) => pair.setup)).toEqual(['Hoods', null, null, 'Aero']);

 const stale = await send(rider.ctx, dragUrl(seeded.ride), named(seeded.runs, ['Hoods', 'Aero', 'Hoods', 'Aero']), 'put');
 expect(stale.status, stale.text).toBe(400);
 expect(stale.text).toContain('The ride was analysed again and its passes changed. Reload the page and try again.');
 const kept = await read(await rider.ctx.get(dragUrl(seeded.ride)));
 expect(kept.body.pairs.map((pair: {setup: string | null}) => pair.setup)).toEqual(['Hoods', null, null, 'Aero']);

 patchRide(rider.email, fresh.ride, {shorten: true});
 const refused = await send(rider.ctx, dragUrl(fresh.ride), named(fresh.runs, ['Hoods', 'Aero', 'Hoods', 'Aero']), 'put');
 expect(refused.status, refused.text).toBe(400);
 expect(refused.text).toContain('The ride was analysed again and its passes changed. Reload the page and try again.');
 const untouched = await read(await rider.ctx.get(dragUrl(fresh.ride)));
 expect(untouched.body.saved).toBe(false);
 expect(untouched.body.pairs.every((pair: {setup: string | null}) => pair.setup === null)).toBe(true);
});

test('a saved name is not given to two pairs when one is split and two are joined', async () => {
 test.setTimeout(60_000);
 const rider = await register('Dina');
 const [seeded] = seedRides(rider.email, [{passes: 8}]);
 const saved = await send(rider.ctx, dragUrl(seeded.ride), named(seeded.runs, ['Hoods', 'Aero', 'Hoods', 'Aero']), 'put');
 expect(saved.status, saved.text).toBe(200);
 for (const share of [0.1, 0.5, 0.9]) {
  const first = seeded.runs[0];
  const cut = Math.round(first.start_seconds + share * (first.end_seconds - first.start_seconds));
  patchRide(rider.email, seeded.ride, {runs: [
   {...first, end_seconds: cut},
   {...first, start_seconds: cut},
   {...seeded.runs[1], end_seconds: seeded.runs[2].end_seconds},
   seeded.runs[3],
  ]});
  const opened = await read(await rider.ctx.get(dragUrl(seeded.ride)));
  expect(opened.status, opened.text).toBe(200);
  expect(opened.body.pairs.map((pair: {setup: string | null}) => pair.setup), `share ${share}`).toEqual([null, null, null, 'Aero']);
 }
});

test('a pair that matches two saved names keeps the one entered last', async () => {
 test.setTimeout(60_000);
 const rider = await register('Nia');
 const [seeded] = seedRides(rider.email, [{passes: 8}]);
 const first = seeded.runs[0];
 const at = (seconds: number) => ({
  start_seconds: first.start_seconds + seconds, end_seconds: first.end_seconds + seconds,
 });
 const place = (seconds: number) => {
  const moved = {...first, ...at(seconds)};
  patchRide(rider.email, seeded.ride, {runs: [moved, ...seeded.runs.slice(1)]});
 };
 const setup = async () => {
  const opened = await read(await rider.ctx.get(dragUrl(seeded.ride)));
  expect(opened.status, opened.text).toBe(200);
  return opened.body.pairs[0].setup as string | null;
 };
 const save = async (seconds: number, name: string) => {
  const saved = await send(rider.ctx, dragUrl(seeded.ride), {setups: [{...at(seconds), name}]}, 'put');
  expect(saved.status, saved.text).toBe(200);
 };

 place(0);
 await save(0, 'Hoods');
 place(20);
 expect(await setup()).toBeNull();
 await save(20, 'Aero');
 place(10);   // within a few seconds of both saved names
 expect(await setup()).toBe('Aero');
 await save(10, '');   // clears both, so the older name can't come back
 for (const seconds of [10, 0, 20]) {
  place(seconds);
  expect(await setup()).toBeNull();
 }
});

test('one low pair does not hide a difference between the well-measured positions', async () => {
 test.setTimeout(60_000);
 const rider = await register('Eve');
 const [seeded] = seedRides(rider.email, [{groups: [
  {cda: 0.28, passes: 2}, {cda: 0.30, passes: 4}, {cda: 0.33, passes: 4},
 ]}]);
 const saved = await send(rider.ctx, dragUrl(seeded.ride), named(seeded.runs, ['Tuck', 'Aero', 'Aero', 'Hoods', 'Hoods']), 'put');
 expect(saved.status, saved.text).toBe(200);
 expect(saved.body.positions.map((position: {name: string; pairs: number}) => [position.name, position.pairs])).toEqual([
  ['Tuck', 1], ['Aero', 2], ['Hoods', 2],
 ]);
 expect(saved.body.comparisons).toEqual([
  expect.objectContaining({lower: 'Tuck', higher: 'Aero', status: 'too_few'}),
  expect.objectContaining({lower: 'Aero', higher: 'Hoods', status: 'lower'}),
 ]);
 expect(saved.body.comparisons[1].pct).toBeGreaterThanOrEqual(2);
});

test('heavier tyres leave less drag for the air, and the next test starts from the last bike', async () => {
 test.setTimeout(60_000);
 const rider = await register('Fran');
 const [older, newer] = seedRides(rider.email, [{days: 5, passes: 4}, {days: 0, passes: 4}]);
 const saved = await send(rider.ctx, dragUrl(older.ride), named(older.runs, ['Hoods', 'Aero'], {bike_kg: 8.2, crr: 0.004}), 'put');
 expect(saved.status, saved.text).toBe(200);
 const started = await read(await rider.ctx.get(dragUrl(newer.ride)));
 expect(started.status, started.text).toBe(200);
 expect(started.body.saved).toBe(false);
 expect(started.body.inputs.rider_kg).toBe(71);
 expect(started.body.inputs.bike_kg).toBeCloseTo(8.2, 5);
 expect(started.body.inputs.crr).toBeCloseTo(0.004, 5);

 const light = await send(rider.ctx, dragUrl(newer.ride), named(newer.runs, ['Hoods', 'Aero'], {crr: 0.004}), 'put');
 const heavy = await send(rider.ctx, dragUrl(newer.ride), named(newer.runs, ['Hoods', 'Aero'], {crr: 0.006}), 'put');
 expect(light.status, light.text).toBe(200);
 expect(heavy.status, heavy.text).toBe(200);
 expect(light.body.pairs[0].cda).toBeGreaterThan(heavy.body.pairs[0].cda);
});

test('a later save changes only the pairs and details it mentions', async () => {
 test.setTimeout(90_000);
 const rider = await register('Lea');
 const [seeded] = seedRides(rider.email, [{passes: 8}]);
 const saved = await send(rider.ctx, dragUrl(seeded.ride), named(seeded.runs, ['Hoods', 'Aero', 'hoods', 'Aero'], {bike_kg: 8.2, crr: 0.004}), 'put');
 expect(saved.status, saved.text).toBe(200);

 const renamed = await send(rider.ctx, dragUrl(seeded.ride), {setups: [{
  start_seconds: seeded.runs[0].start_seconds, end_seconds: seeded.runs[0].end_seconds, name: 'Tops',
 }]}, 'put');
 expect(renamed.status, renamed.text).toBe(200);
 expect(renamed.body.inputs.bike_kg).toBeCloseTo(8.2, 5);
 expect(renamed.body.inputs.crr).toBeCloseTo(0.004, 5);
 expect(renamed.body.pairs.map((pair: {setup: string | null}) => pair.setup)).toEqual(['Tops', 'Aero', 'hoods', 'Aero']);

 const heavier = await send(rider.ctx, dragUrl(seeded.ride), {bike_kg: 9.5, setups: []}, 'put');
 expect(heavier.status, heavier.text).toBe(200);
 expect(heavier.body.inputs.bike_kg).toBeCloseTo(9.5, 5);
 expect(heavier.body.inputs.crr).toBeCloseTo(0.004, 5);
 expect(heavier.body.pairs.map((pair: {setup: string | null}) => pair.setup)).toEqual(['Tops', 'Aero', 'hoods', 'Aero']);

 const ignored = await send(rider.ctx, dragUrl(seeded.ride), {shown: {bike_kg: 12, crr: 0.01}, setups: []}, 'put');
 expect(ignored.status, ignored.text).toBe(200);
 expect(ignored.body.inputs.bike_kg).toBeCloseTo(9.5, 5);
 expect(ignored.body.inputs.crr).toBeCloseTo(0.004, 5);
 const nan = await send(rider.ctx, dragUrl(seeded.ride), {shown: {bike_kg: 'NaN', crr: 0.005}, setups: []}, 'put');
 expect(nan.status, nan.text).toBe(400);
 const kept = await read(await rider.ctx.get(dragUrl(seeded.ride)));
 expect(kept.body.inputs.bike_kg).toBeCloseTo(9.5, 5);
 expect(kept.body.pairs.map((pair: {setup: string | null}) => pair.setup)).toEqual(['Tops', 'Aero', 'hoods', 'Aero']);

 patchRide(rider.email, seeded.ride, {runs: seeded.runs.slice(0, 2)});
 const partial = await send(rider.ctx, dragUrl(seeded.ride), {setups: [
  {start_seconds: seeded.runs[0].start_seconds, end_seconds: seeded.runs[0].end_seconds, name: 'Drops'},
  {start_seconds: seeded.runs[1].start_seconds, end_seconds: seeded.runs[1].end_seconds, name: ''},
 ]}, 'put');
 expect(partial.status, partial.text).toBe(200);
 expect(partial.body.pairs.map((pair: {setup: string | null}) => pair.setup)).toEqual(['Drops', null]);
 patchRide(rider.email, seeded.ride, {runs: seeded.runs});
 const restored = await read(await rider.ctx.get(dragUrl(seeded.ride)));
 expect(restored.body.pairs.map((pair: {setup: string | null}) => pair.setup)).toEqual(['Drops', null, 'hoods', 'Aero']);

 const narrowed = await send(rider.ctx, dragUrl(seeded.ride), {setups: [
  {start_seconds: seeded.runs[0].start_seconds, end_seconds: seeded.runs[0].end_seconds, name: ''},
  {start_seconds: seeded.runs[1].start_seconds, end_seconds: seeded.runs[1].end_seconds, name: 'Tops'},
 ]}, 'put');
 expect(narrowed.status, narrowed.text).toBe(200);
 expect(narrowed.body.pairs.map((pair: {setup: string | null}) => pair.setup)).toEqual([null, 'Tops', 'hoods', 'Aero']);
});

test('the first save uses the bike details the page showed', async () => {
 test.setTimeout(90_000);
 const rider = await register('Noa');
 const [older, fresh] = seedRides(rider.email, [{days: 5, passes: 4}, {days: 0, passes: 4}]);
 const saved = await send(rider.ctx, dragUrl(older.ride), named(older.runs, ['Hoods', 'Aero'], {bike_kg: 9.5, crr: 0.004}), 'put');
 expect(saved.status, saved.text).toBe(200);

 const opened = await send(rider.ctx, dragUrl(fresh.ride), {
  crr: 0.006, shown: {bike_kg: 7.7, crr: 0.005}, setups: [],
 }, 'put');
 expect(opened.status, opened.text).toBe(200);
 expect(opened.body.saved).toBe(true);
 expect(opened.body.inputs.bike_kg).toBeCloseTo(7.7, 5);
 expect(opened.body.inputs.crr).toBeCloseTo(0.006, 5);
 expect(opened.body.pairs.every((pair: {setup: string | null}) => pair.setup === null)).toBe(true);

 const [again] = seedRides(rider.email, [{days: 1, passes: 4}]);
 const inherited = await send(rider.ctx, dragUrl(again.ride), {setups: [{
  start_seconds: again.runs[0].start_seconds, end_seconds: again.runs[0].end_seconds, name: 'Tops',
 }]}, 'put');
 expect(inherited.status, inherited.text).toBe(200);
 expect(inherited.body.inputs.bike_kg).toBeCloseTo(7.7, 5);
 expect(inherited.body.inputs.crr).toBeCloseTo(0.006, 5);
 expect(inherited.body.pairs[0].setup).toBe('Tops');
 expect(inherited.body.pairs.slice(1).every((pair: {setup: string | null}) => pair.setup === null)).toBe(true);
});

test('named tests are listed newest first, including one with no drag area @smoke', async () => {
 test.setTimeout(90_000);
 const rider = await register('Gia');
 const [newer, rough, older, blanks] = seedRides(rider.email, [
  {name: 'Newer', days: 0, passes: 8},
  {name: 'Rough', days: 2, passes: 8, problem: 'uneven'},
  {name: 'Older', days: 30, passes: 8},
  {name: 'Blank', days: 1, passes: 8},
 ]);
 expect((await send(rider.ctx, dragUrl(newer.ride), named(newer.runs, ['Hoods', 'Aero', 'hoods', 'Aero']), 'put')).status).toBe(200);
 expect((await send(rider.ctx, dragUrl(rough.ride), named(rough.runs, ['Hoods', 'Aero', 'Hoods', 'Aero']), 'put')).status).toBe(200);
 expect((await send(rider.ctx, dragUrl(older.ride), named(older.runs, ['Hoods', 'Aero', 'hoods', 'Aero']), 'put')).status).toBe(200);
 expect((await send(rider.ctx, dragUrl(blanks.ride), named(blanks.runs, ['', '', '', '']), 'put')).status).toBe(200);

 const listed = await read(await rider.ctx.get(LIST_URL));
 expect(listed.status, listed.text).toBe(200);
 expect(listed.body.rule_confirmed).toBe(false);
 expect(listed.body.tests.map((item: {name: string; positions: unknown[]}) => [item.name, item.positions.length])).toEqual([
  ['Newer', 2], ['Rough', 0], ['Older', 2],
 ]);
 expect(listed.body.tests[0].ride).toBe(newer.ride);
 expect(listed.body.tests[0].comparisons[0].status).toBe('unclear');

 patchRide(rider.email, 0, {confirmed: false});
 const unweighed = await read(await rider.ctx.get(dragUrl(newer.ride)));
 expect(unweighed.body.inputs.rider_kg).toBeNull();
 expect(unweighed.body.pairs.every((pair: {cda: number | null}) => pair.cda === null)).toBe(true);
 const stillListed = await read(await rider.ctx.get(LIST_URL));
 expect(stillListed.body.tests.map((item: {name: string; positions: unknown[]}) => [item.name, item.positions])).toEqual([
  ['Newer', []], ['Rough', []], ['Older', []],
 ]);
});

test('refuses a weight, a tyre, or a pair that does not belong to the ride', async () => {
 test.setTimeout(60_000);
 const rider = await register('Hana');
 const [seeded, empty] = seedRides(rider.email, [{passes: 4}, {empty: true}]);
 const first = {start_seconds: seeded.runs[0].start_seconds, end_seconds: seeded.runs[0].end_seconds, name: 'Aero'};
 const cases: {name: string; ride: number; body: Record<string, unknown>; detail?: string}[] = [
  {name: 'light bike', ride: seeded.ride, body: named(seeded.runs, ['Aero', 'Hoods'], {bike_kg: 3})},
  {name: 'not a number', ride: seeded.ride, body: named(seeded.runs, ['Aero', 'Hoods'], {bike_kg: 'NaN'})},
  {name: 'slick tyre', ride: seeded.ride, body: named(seeded.runs, ['Aero', 'Hoods'], {crr: 0.05})},
  {name: 'unknown pair', ride: seeded.ride, body: named(seeded.runs, ['Aero', 'Hoods'], {setups: [{...first, start_seconds: 1}]}), detail: 'passes changed'},
  {name: 'missing end', ride: seeded.ride, body: {bike_kg: 9, crr: 0.005, setups: [{start_seconds: first.start_seconds, name: 'Aero'}]}},
  {name: 'long name', ride: seeded.ride, body: named(seeded.runs, ['Aero', 'Hoods'], {setups: [{...first, name: 'x'.repeat(41)}]})},
  {name: 'twice', ride: seeded.ride, body: {bike_kg: 9, crr: 0.005, setups: [{...first, name: 'Aero'}, {...first, name: 'Hoods'}]}, detail: 'Name each pair once.'},
  {name: 'no passes', ride: empty.ride, body: {bike_kg: 9, crr: 0.005, setups: []}, detail: 'No out-and-back passes were found on this ride.'},
 ];
 for (const item of cases) {
  const refused = await send(rider.ctx, dragUrl(item.ride), item.body, 'put');
  expect(refused.status, item.name + '\n' + refused.text).toBe(400);
  if (item.detail) expect(refused.text, item.name).toContain(item.detail);
 }
 expect(storedTests(rider.email)).toBe(0);
 const opened = await read(await rider.ctx.get(dragUrl(seeded.ride)));
 expect(opened.body.saved).toBe(false);
});

test('a ride corrected to indoor or an e-bike is no longer a test', async () => {
 test.setTimeout(60_000);
 const rider = await register('Ivy');
 const [virtual, ebike] = seedRides(rider.email, [{name: 'Virtual', passes: 4}, {name: 'Electric', passes: 4}]);
 expect((await send(rider.ctx, dragUrl(virtual.ride), named(virtual.runs, ['Hoods', 'Aero']), 'put')).status).toBe(200);
 expect((await send(rider.ctx, dragUrl(ebike.ride), named(ebike.runs, ['Hoods', 'Aero']), 'put')).status).toBe(200);

 patchRide(rider.email, virtual.ride, {sport: 'VirtualRide'});
 const indoors = await read(await rider.ctx.get(dragUrl(virtual.ride)));
 expect(indoors.body.pairs).toEqual([]);
 let listed = await read(await rider.ctx.get(LIST_URL));
 expect(listed.body.tests.map((item: {ride: number}) => item.ride)).toEqual([ebike.ride]);
 const refusedVirtual = await send(rider.ctx, dragUrl(virtual.ride), named(virtual.runs, ['Hoods', 'Aero']), 'put');
 expect(refusedVirtual.status, refusedVirtual.text).toBe(400);

 patchRide(rider.email, ebike.ride, {sport: 'EBikeRide'});
 const motor = await read(await rider.ctx.get(dragUrl(ebike.ride)));
 expect(motor.body.pairs).toEqual([]);
 listed = await read(await rider.ctx.get(LIST_URL));
 expect(listed.body.tests).toEqual([]);
 const refusedEbike = await send(rider.ctx, dragUrl(ebike.ride), named(ebike.runs, ['Hoods', 'Aero']), 'put');
 expect(refusedEbike.status, refusedEbike.text).toBe(400);
});

test('deleting what was entered keeps the passes', async () => {
 test.setTimeout(60_000);
 const rider = await register('Jun');
 const [seeded] = seedRides(rider.email, [{passes: 8}]);
 expect((await send(rider.ctx, dragUrl(seeded.ride), named(seeded.runs, ['Hoods', 'Aero', 'Hoods', 'Aero']), 'put')).status).toBe(200);
 const removed = await send(rider.ctx, dragUrl(seeded.ride), undefined, 'delete');
 expect(removed.status, removed.text).toBe(200);
 expect(removed.body.saved).toBe(false);
 expect(removed.body.pairs).toHaveLength(4);
 expect(Math.abs(removed.body.pairs[0].cda - 0.3)).toBeLessThan(0.01);
 expect(removed.body.positions).toEqual([]);
 expect(removed.body.comparisons).toEqual([]);
 const again = await read(await rider.ctx.get(dragUrl(seeded.ride)));
 expect(again.body).toEqual(removed.body);
 expect(storedTests(rider.email)).toBe(0);
});

test('only the rider with consent can read or change a test, and withdrawing consent removes it', async () => {
 test.setTimeout(90_000);
 const rider = await register('Kay');
 const coach = await register('Kim', 'coach');
 const [seeded] = seedRides(rider.email, [{passes: 8}]);
 const saved = await send(rider.ctx, dragUrl(seeded.ride), named(seeded.runs, ['Hoods', 'Aero', 'Hoods', 'Aero']), 'put');
 expect(saved.status, saved.text).toBe(200);

 const exported = await read(await rider.ctx.get('/api/account/export/'));
 expect(exported.status, exported.text).toBe(200);
 expect(exported.body.drag_tests).toHaveLength(1);
 expect(exported.body.drag_tests[0].activity).toBe(seeded.ride);
 expect(exported.body.drag_tests[0].bike_kg).toBe(9);
 expect(exported.body.drag_tests[0].crr).toBeCloseTo(0.005, 5);
 expect(exported.body.drag_tests[0].setups.map((setup: {name: string}) => setup.name)).toEqual(['Hoods', 'Aero', 'Hoods', 'Aero']);

 patchRide(rider.email, 0, {coach: coach.email});
 for (const method of ['get', 'put', 'delete'] as const) {
  const reply = method === 'get'
   ? await read(await coach.ctx.get(dragUrl(seeded.ride)))
   : await send(coach.ctx, dragUrl(seeded.ride), method === 'put' ? named(seeded.runs, ['Hoods', 'Aero', 'Hoods', 'Aero']) : undefined, method);
  expect(reply.status, method + '\n' + reply.text).toBe(404);
 }
 const coachList = await read(await coach.ctx.get(LIST_URL));
 expect(coachList.status, coachList.text).toBe(200);
 expect(coachList.body.tests).toEqual([]);

 const stranger = await request.newContext({baseURL});
 contexts.push(stranger);
 const anonymous = await read(await stranger.get(dragUrl(seeded.ride)));
 expect([401, 403]).toContain(anonymous.status);
 expect((await read(await rider.ctx.get(dragUrl(seeded.ride)))).body.saved).toBe(true);

 patchRide(rider.email, 0, {consent: false});
 expect((await read(await rider.ctx.get(dragUrl(seeded.ride)))).status).toBe(403);
 expect((await send(rider.ctx, dragUrl(seeded.ride), named(seeded.runs, ['Hoods', 'Aero', 'Hoods', 'Aero']), 'put')).status).toBe(403);
 expect((await read(await rider.ctx.get(LIST_URL))).status).toBe(403);
 expect((await read(await rider.ctx.get('/api/account/export/'))).body.drag_tests).toHaveLength(1);

 const withdrawn = await send(rider.ctx, '/api/account/health-consent/', {consent: false});
 expect(withdrawn.status, withdrawn.text).toBe(200);
 expect(withdrawn.body.health_consent).toBe(false);
 expect(storedTests(rider.email)).toBe(0);
 expect((await read(await rider.ctx.get('/api/account/export/'))).body.drag_tests).toEqual([]);
 expect((await read(await rider.ctx.get(LIST_URL))).status).toBe(403);
 expect((await read(await rider.ctx.get(dragUrl(seeded.ride)))).status).toBe(404);
});
