// @covers frontend/src/components/RideDragTest.tsx
// @covers frontend/src/components/Aerodynamics.tsx
// @covers frontend/src/components/DragPositions.tsx
// @covers frontend/src/components/dragTest.css
// @covers frontend/src/api/dragTest.ts
// @covers frontend/src/utils/dragTest.ts
// @covers frontend/src/pages/Lab.tsx
// @covers frontend/src/pages/RideAnalysis.tsx
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const frontendDir = path.resolve(process.cwd(), 'frontend');
const user = {email: 'rider@example.com', username: 'rider', email_verified: true};
const dashboard = {
 athlete: {id: 7, name: 'Demo Athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Time trial', role: 'athlete'},
 state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10}, recommendation: null, upcoming: [], announcements: [],
};
const ride = {
 id: 31, name: 'Drag test', source: 'strava', strava_id: 31, sport_type: 'Ride', started_at: '2026-12-13T18:11:22Z',
 duration_seconds: 2400, distance_km: 20, avg_power: 220, training_load: 40, rpe: null, rider_comment: '', coach_feedback: [], feedback: [],
};
const timeline = {
 elapsed_seconds: 2400, bucket_seconds: 1200, intervals: [], best_efforts: {}, route: [],
 series: {power: [{average: 220, low: 200, high: 240}, {average: 221, low: 200, high: 240}]},
};
const rule = {min_pass_metres: 800, min_speed_kmh: 25, max_wind_ms: 4, min_pairs: 2, change_pct: 2};
type Pair = {start_seconds: number; end_seconds: number; setup: string | null; cda: number | null; wind_ms: number | null; problem: string | null};
const pair = (index: number, cda: number | null, problem: string | null = null): Pair => ({
 start_seconds: index * 600 + 20, end_seconds: index * 600 + 580, setup: null, cda, wind_ms: cda === null ? null : 1.5, problem});
const analysisOf = (pairs: Pair[]) => pairs.map(item => `${item.start_seconds}-${item.end_seconds}`).join();
const result = (changes: {pairs?: Pair[]; [field: string]: unknown} = {}) => ({
 saved: false, analysis: analysisOf(changes.pairs ?? [0, 1, 2, 3].map(index => pair(index, null))), inputs: {rider_kg: 71, bike_kg: 9, crr: 0.005} as {rider_kg: number | null; bike_kg: number; crr: number},
 pairs: [pair(0, 0.331), pair(1, 0.301), pair(2, 0.333), pair(3, null, 'uneven')], positions: [], comparisons: [],
 rule_confirmed: false, rule, ...changes});
const positions = [{name: 'Aero bars', pairs: 2, cda: 0.301, low: 0.3, high: 0.302}, {name: 'Hoods', pairs: 2, cda: 0.332, low: 0.331, high: 0.333}];
const comparisons = [{lower: 'Aero bars', higher: 'Hoods', cda: 0.031, pct: 9.3, status: 'lower'}];

let devServer: ChildProcess | undefined;
let baseURL = '';

function freePort(): Promise<number> {
 return new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
   const address = server.address();
   if (!address || typeof address === 'string') {
    server.close();
    reject(new Error('Could not reserve a port for the dev server'));
    return;
   }
   const {port} = address;
   server.close(error => error ? reject(error) : resolve(port));
  });
 });
}

async function startVite(): Promise<void> {
 const port = await freePort();
 const url = `http://127.0.0.1:${port}`;
 let log = '';
 const child = spawn(process.execPath, [
  path.join(frontendDir, 'node_modules/vite/bin/vite.js'),
  '--host', '127.0.0.1',
  '--port', String(port),
  '--strictPort',
 ], {
  cwd: frontendDir,
  stdio: ['ignore', 'pipe', 'pipe'],
  env: {...process.env, BROWSER: 'none'},
 });
 child.stdout?.on('data', chunk => { log += chunk; });
 child.stderr?.on('data', chunk => { log += chunk; });
 try {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
   if (child.exitCode != null) throw new Error(`Vite exited early\n${log}`);
   try {
    const response = await fetch(url);
    if (response.ok) {
     devServer = child;
     baseURL = url;
     return;
    }
   } catch {
    // The server is not accepting connections yet.
   }
   await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error(`Vite did not start\n${log}`);
 } catch (error) {
  child.kill('SIGTERM');
  throw error;
 }
}

type Reply = {status?: number; json: unknown; after?: Promise<void>};

async function stub(page: Page, drag: (method: string, body: any) => Reply, tests: Reply = {json: {tests: [], rule_confirmed: false}}, athlete: {role?: string; distance_unit?: 'km' | 'mi'} = {}) {
 await page.route('http://localhost:8000/**', async route => {
  const request = route.request();
  const pathname = new URL(request.url()).pathname;
  const reply: Reply = pathname.endsWith('/activities/31/drag-test/') ? drag(request.method(), request.postDataJSON())
   : pathname.endsWith('/performance/drag-tests/') ? tests
   : pathname.endsWith('/performance/') ? {status: 500, json: {detail: 'Not needed here.'}}
   : {json: pathname.includes('/auth/session/') ? {user, csrf_token: 'test'}
    : pathname.endsWith('/timeline/') ? timeline : pathname.endsWith('/activities/31/') || pathname.endsWith('/rides/31/') ? ride
    : pathname.includes('/dashboard/') ? {...dashboard, athlete: {...dashboard.athlete, ...athlete}}
    : pathname.includes('/activities/') || pathname.includes('/workouts/') ? []
    : pathname.includes('/strava/status/') ? {connected: true} : {}};
  await reply.after;
  await route.fulfill({status: reply.status ?? 200, json: reply.json}).catch(() => {});   // the page may have dropped it
 });
}

test.use({locale: 'en-US', timezoneId: 'America/Los_Angeles'});
test.beforeAll(async () => { await startVite(); });
test.afterAll(() => { devServer?.kill('SIGTERM'); });

test('the rider names the position on each pair and sees which had less drag @smoke', async ({page}, testInfo) => {
 const saves: any[] = [];
 await stub(page, (method, body) => {
  if (method === 'PUT') { saves.push(body); return {json: result({saved: true, positions, comparisons,
   pairs: result().pairs.map((item, index) => ({...item, setup: ['Hoods', 'Aero bars', 'Hoods', null][index]}))})}; }
  return {json: result()};
 });
 await page.goto(baseURL + '/activities/31');
 const card = page.getByRole('region', {name: 'Drag test'});
 await expect(card.getByText('CdA 0.331 m²')).toBeVisible();
 await expect(card.getByText('Wind 5 km/h against you on the way out')).toHaveCount(3);
 await expect(card.getByText('Slowed down or coasted too much, as for traffic.')).toBeVisible();
 await expect(card.getByRole('combobox', {name: 'Position on pair 4'})).toHaveCount(0);
 const save = card.getByRole('button', {name: 'Save'});
 await expect(save).toBeDisabled();
 await expect(card.getByRole('button', {name: 'Remove names and bike details'})).toHaveCount(0);
 await card.getByRole('combobox', {name: 'Position on pair 1'}).fill('Hoods');
 await card.getByRole('combobox', {name: 'Position on pair 2'}).fill(' Aero bars ');
 await card.getByRole('combobox', {name: 'Position on pair 3'}).fill('Hoods');
 const suggestions = card.locator('datalist option');
 await expect(suggestions).toHaveCount(2);
 await expect(suggestions.nth(0)).toHaveJSProperty('value', 'Hoods');
 await expect(suggestions.nth(1)).toHaveJSProperty('value', 'Aero bars');
 await save.click();
 const named = page.getByRole('region', {name: 'Aero bars had 9.3% less drag than Hoods'});
 await expect(named.getByText('Saved.')).toBeVisible();
 await expect(named.getByText('Aero bars had 9.3% less drag than Hoods')).toHaveCount(1);   // said once, in the heading
 await expect(named.getByRole('row', {name: /Aero bars/})).toContainText('0.301');
 await expect(named.getByRole('row', {name: /Aero bars/})).toContainText('0.300–0.302');
 const table = named.getByRole('table', {name: 'Lowest drag first'});
 await expect(table.getByRole('columnheader', {name: 'Position'})).toBeVisible();
 await expect(table.getByRole('columnheader', {name: 'CdA (m²)'})).toBeVisible();
 await expect(table.getByRole('columnheader', {name: 'Range'})).toBeVisible();
 await expect(table.getByRole('columnheader', {name: 'Pairs'})).toBeVisible();
 await expect(table.getByRole('row', {name: /Hoods/}).getByRole('cell').last()).toHaveText('2');
 await expect(named.getByRole('button', {name: 'Save'})).toBeDisabled();
 expect(saves).toEqual([{shown: {bike_kg: 9, crr: 0.005}, setups: [{start_seconds: 20, end_seconds: 580, name: 'Hoods'}, {start_seconds: 620, end_seconds: 1180, name: 'Aero bars'},
  {start_seconds: 1220, end_seconds: 1780, name: 'Hoods'}]}]);
 await named.screenshot({path: testInfo.outputPath('drag-test.png')});
});

test('the first save sends the bike details the page showed, and the next save sends only the change @smoke', async ({page}) => {
 const saves: any[] = [];
 let stage = 0;
 const savedResult = () => result({
  saved: true,
  inputs: {rider_kg: 71, bike_kg: 8.5, crr: stage > 1 ? 0.006 : 0.004},
  pairs: result().pairs.map((item, index) => index === 0 ? {...item, setup: 'Hoods'} : item),
 });
 await stub(page, (method, body) => {
  if (method !== 'PUT') return {json: stage === 0 ? result() : savedResult()};
  saves.push(body);
  stage += 1;
  return {json: savedResult()};
 });
 await page.goto(baseURL + '/activities/31');
 const card = page.getByRole('region', {name: 'Drag test'});
 await card.getByRole('textbox', {name: 'Bike, kit and bottles (kg)'}).fill('8.5');
 await card.getByRole('textbox', {name: 'Rolling resistance (Crr)'}).fill('0.004');
 await card.getByRole('combobox', {name: 'Position on pair 1'}).fill('Hoods');
 await card.getByRole('button', {name: 'Save'}).click();
 await expect(card.getByText('Saved.')).toBeVisible();
 expect(saves).toEqual([{
  bike_kg: 8.5, crr: 0.004, shown: {bike_kg: 9, crr: 0.005},
  setups: [{start_seconds: 20, end_seconds: 580, name: 'Hoods'}],
 }]);
 await expect(card.getByRole('button', {name: 'Save'})).toBeDisabled();
 await card.getByRole('textbox', {name: 'Rolling resistance (Crr)'}).fill('0.006');
 await card.getByRole('button', {name: 'Save'}).click();
 await expect.poll(() => saves.length).toBe(2);
 expect(saves[1]).toEqual({crr: 0.006, setups: []});
});

test('wrong bike weight or tyres are explained and not sent, and a failed save keeps what was typed', async ({page}) => {
 let puts = 0;
 await stub(page, method => {
  if (method === 'PUT') { puts += 1; return {status: 400, json: {detail: 'Reload the page and try again.'}}; }
  return {json: result()};
 });
 await page.goto(baseURL + '/activities/31');
 const card = page.getByRole('region', {name: 'Drag test'});
 const bike = card.getByRole('textbox', {name: 'Bike, kit and bottles (kg)'});
 await bike.fill('90');
 await expect(card.getByText('Enter 4 to 30 kg.')).toBeVisible();
 await expect(card.getByRole('button', {name: 'Save'})).toBeDisabled();
 await bike.fill('8.5');
 await card.getByRole('combobox', {name: 'Position on pair 1'}).fill('Hoods');
 await card.getByRole('button', {name: 'Save'}).click();
 await expect(card.getByText('Reload the page and try again.')).toBeVisible();
 await expect(bike).toHaveValue('8.5');
 await expect(card.getByRole('combobox', {name: 'Position on pair 1'})).toHaveValue('Hoods');
 expect(puts).toBe(1);
});

async function loadFitFile(page: Page) {
 await page.locator('details:has(#ride-timeline-fit) > summary').click();
 await page.locator('#ride-timeline-fit').setInputFiles({name: 'ride.fit', mimeType: 'application/octet-stream', buffer: Buffer.from('fit')});
 await page.getByRole('button', {name: 'Load FIT timeline'}).click();
}

function gate() {
 let open = () => {};
 return {passed: new Promise<void>(resolve => { open = resolve; }), open: () => open()};
}

test('a new analysis hides the old pairs until its own arrive, and keeps what was typed', async ({page}) => {
 let reads = 0;
 const second = gate();
 await stub(page, () => {
  reads += 1;
  return reads === 1 ? {json: result()} : {json: result({pairs: [pair(0, 0.331), pair(4, 0.305)]}), after: second.passed};
 });
 await page.goto(baseURL + '/activities/31');
 const card = page.getByRole('region', {name: 'Drag test'});
 await card.getByRole('combobox', {name: 'Position on pair 1'}).fill('Hoods');
 await card.getByRole('combobox', {name: 'Position on pair 2'}).fill('Aero bars');
 await loadFitFile(page);
 await expect.poll(() => reads).toBe(2);
 await expect(page.getByText('CdA 0.331 m²')).toHaveCount(0);
 await expect(page.getByRole('combobox', {name: 'Position on pair 1'})).toHaveCount(0);
 second.open();
 await expect(card.getByRole('combobox', {name: 'Position on pair 1'})).toHaveValue('Hoods');
 await expect(card.getByRole('combobox', {name: 'Position on pair 2'})).toHaveValue('');   // another pair now
});

test('after a new analysis, a field the rider left alone shows what was saved elsewhere', async ({page}) => {
 let reads = 0;
 const saves: any[] = [];
 const elsewhere = () => result({saved: true, inputs: {rider_kg: 71, bike_kg: 9, crr: 0.004},
  pairs: [{...pair(0, 0.331), setup: 'Hoods'}, {...pair(1, 0.301), setup: 'Aero bars'}]});
 await stub(page, (method, body) => {
  if (method === 'PUT') { saves.push(body); return {json: elsewhere()}; }
  reads += 1;
  return {json: reads === 1 ? result() : elsewhere()};
 });
 await page.goto(baseURL + '/activities/31');
 const card = page.getByRole('region', {name: 'Drag test'});
 await card.getByRole('textbox', {name: 'Bike, kit and bottles (kg)'}).fill('8.5');
 await card.getByRole('combobox', {name: 'Position on pair 1'}).fill('Aero bars');
 await card.getByRole('combobox', {name: 'Position on pair 1'}).fill('');   // changed back: left alone again
 const second = card.getByRole('combobox', {name: 'Position on pair 2'});
 await second.fill(' ');   // a space changes nothing either
 await expect(second).toHaveValue(' ');
 await loadFitFile(page);
 await expect(card.getByRole('combobox', {name: 'Position on pair 1'})).toHaveValue('Hoods');
 await expect(card.getByRole('textbox', {name: 'Bike, kit and bottles (kg)'})).toHaveValue('8.5');
 await card.getByRole('button', {name: 'Save'}).click();
 await expect(card.getByText('Saved.')).toBeVisible();
 expect(saves).toEqual([{bike_kg: 8.5, setups: []}]);   // only what the rider changed is sent
});

test('the same number typed another way is not a change, and gives way to a newer weight', async ({page}) => {
 let reads = 0;
 await stub(page, () => {
  reads += 1;
  return {json: reads === 1 ? result() : result({saved: true, inputs: {rider_kg: 71, bike_kg: 8.2, crr: 0.004}})};
 });
 await page.goto(baseURL + '/activities/31');
 const card = page.getByRole('region', {name: 'Drag test'});
 const bike = card.getByRole('textbox', {name: 'Bike, kit and bottles (kg)'});
 const tyres = card.getByRole('textbox', {name: 'Rolling resistance (Crr)'});
 await bike.fill('9.0');
 await tyres.fill('.0050');
 await expect(bike).toHaveValue('9.0');
 await expect(card.getByRole('button', {name: 'Save'})).toBeDisabled();
 await loadFitFile(page);
 await expect(bike).toHaveValue('8.2');
 await expect(tyres).toHaveValue('0.004');
});

test('an edit that was saved elsewhere gives way to what is saved after it', async ({page}) => {
 let reads = 0;
 const weights = [9, 8.5, 10];
 await stub(page, () => ({json: result({inputs: {rider_kg: 71, bike_kg: weights[Math.min(reads++, 2)], crr: 0.005}})}));
 await page.goto(baseURL + '/activities/31');
 const card = page.getByRole('region', {name: 'Drag test'});
 const bike = card.getByRole('textbox', {name: 'Bike, kit and bottles (kg)'});
 await bike.fill('8.5');
 await loadFitFile(page);
 await expect.poll(() => reads).toBe(2);
 await expect(bike).toHaveValue('8.5');
 await expect(card.getByRole('button', {name: 'Save'})).toBeDisabled();   // nothing left to save
 await page.getByRole('button', {name: 'Load FIT timeline'}).click();
 await expect(bike).toHaveValue('10');
});

test('a save keeps the name typed on a pair that is missing for now', async ({page}) => {
 let reads = 0;
 const one = {pairs: [pair(0, 0.331)]}, saved = {...pair(0, 0.331), setup: 'Hoods'};
 await stub(page, method => {
  if (method === 'PUT') return {json: result({saved: true, pairs: [saved]})};
  reads += 1;
  return {json: reads === 1 ? result() : reads === 2 ? result(one) : result({saved: true, pairs: [saved, pair(1, 0.301)]})};
 });
 await page.goto(baseURL + '/activities/31');
 const card = page.getByRole('region', {name: 'Drag test'});
 await card.getByRole('combobox', {name: 'Position on pair 1'}).fill('Hoods');
 await card.getByRole('combobox', {name: 'Position on pair 2'}).fill('Aero bars');
 await loadFitFile(page);
 await expect(card.getByRole('combobox')).toHaveCount(1);
 await card.getByRole('button', {name: 'Save'}).click();
 await expect(card.getByText('Saved.')).toBeVisible();
 await page.getByRole('button', {name: 'Load FIT timeline'}).click();
 await expect(card.getByRole('combobox', {name: 'Position on pair 2'})).toHaveValue('Aero bars');
 await expect(card.getByRole('button', {name: 'Save'})).toBeEnabled();
 await expect(card.getByText('Saved.')).toHaveCount(0);   // that name isn't
});

test('a new analysis that arrives during a save does not undo it', async ({page}) => {
 let reads = 0, saved = false;
 const reply = gate();
 const named = () => result({saved: true, positions, comparisons,
  pairs: result().pairs.map((item, index) => ({...item, setup: ['Hoods', 'Aero bars', 'Hoods', null][index]}))});
 await stub(page, method => {
  if (method === 'PUT') { saved = true; return {json: named(), after: reply.passed}; }
  reads += 1;
  return {json: saved && reads > 2 ? named() : result()};   // the second read is from before the save
 });
 await page.goto(baseURL + '/activities/31');
 const card = page.getByRole('region', {name: 'Drag test'});
 await card.getByRole('combobox', {name: 'Position on pair 1'}).fill('Hoods');
 await card.getByRole('button', {name: 'Save'}).click();
 await expect(card.getByRole('combobox', {name: 'Position on pair 1'})).toBeDisabled();
 await loadFitFile(page);
 await expect.poll(() => reads).toBe(2);
 reply.open();
 const after = page.getByRole('region', {name: 'Aero bars had 9.3% less drag than Hoods'});
 await expect(after.getByText('Saved.')).toBeVisible();
 await expect(after.getByRole('combobox', {name: 'Position on pair 2'})).toHaveValue('Aero bars');
 expect(reads).toBe(3);
});

for (const [action, done] of [['Save', 'Saved.'], ['Remove names and bike details', 'Names and bike details removed.']]) {
 test(`${action}: passes changed in another tab are not shown until this page analyses the ride again`, async ({page}) => {
  let analyses = 0, changed = false;
  const moved = () => result({saved: true, inputs: {rider_kg: 71, bike_kg: 8.5, crr: 0.005}, pairs: [pair(4, 0.305), pair(5, 0.309)]});
  await stub(page, method => {
   if (method !== 'GET') { changed = true; return {json: moved()}; }
   return {json: changed ? moved() : result({saved: true})};
  });
  await page.route('http://localhost:8000/api/activities/31/timeline/', async route => {
   analyses += 1;
   await route.fulfill({json: timeline});
  });
  await page.goto(baseURL + '/activities/31');
  const card = page.getByRole('region', {name: 'Drag test'});
  await card.getByRole('textbox', {name: 'Bike, kit and bottles (kg)'}).fill('8.5');
  await card.getByRole('button', {name: action, exact: true}).click();
  await expect(card.getByRole('alert')).toContainText(`${done} This ride was analysed again somewhere else`);
  await expect(card.getByRole('button', {name: /on the timeline/})).toHaveCount(0);   // neither the old passes nor the new ones
  expect(analyses).toBe(1);
  await card.getByRole('button', {name: 'Refresh analysis'}).click();
  await expect(card.getByRole('button', {name: '40:20–49:40, show pair 1 on the timeline'})).toBeVisible();
  await expect(card.getByRole('textbox', {name: 'Bike, kit and bottles (kg)'})).toHaveValue('8.5');
  expect(analyses).toBe(2);
 });
}

test('passes from a later analysis are not shown on the first load either', async ({page}) => {
 let analyses = 0;
 await stub(page, () => ({json: result({pairs: [pair(4, 0.305)]})}));   // another tab analysed the ride after this timeline
 await page.route('http://localhost:8000/api/activities/31/timeline/', async route => {
  analyses += 1;
  await route.fulfill({json: {...timeline, drag_analysis: analyses === 1 ? '20-580' : '2420-2980'}});
 });
 await page.goto(baseURL + '/activities/31');
 const card = page.getByRole('region', {name: 'Drag test'});
 await expect(card.getByRole('alert')).toContainText('This ride was analysed again somewhere else');
 await expect(card.getByText('CdA 0.305 m²')).toHaveCount(0);
 await card.getByRole('button', {name: 'Refresh analysis'}).click();
 await expect(card.getByText('CdA 0.305 m²')).toBeVisible();
 await expect(card.getByRole('alert')).toHaveCount(0);
 expect(analyses).toBe(2);
});

test('a pair another analysis judged differently is not shown, though its times are the same', async ({page}) => {
 let corrected = false;
 await stub(page, method => {
  if (method === 'PUT') corrected = true;   // power was excluded in another tab before this save
  return {json: corrected ? result({saved: true, analysis: 'without power', pairs: [pair(0, null, 'gaps')]}) : result({pairs: [pair(0, 0.331)]})};
 });
 await page.goto(baseURL + '/activities/31');
 const card = page.getByRole('region', {name: 'Drag test'});
 await card.getByRole('textbox', {name: 'Bike, kit and bottles (kg)'}).fill('8.5');
 await card.getByRole('button', {name: 'Save'}).click();
 await expect(card.getByRole('alert')).toContainText('Saved. This ride was analysed again somewhere else');
 await expect(card.getByText('Part of the recording is missing.')).toHaveCount(0);
});

test('another recording of the ride does not show passes from its own one, and going back does', async ({page}) => {
 const hoods = result({saved: true, pairs: [{...pair(0, 0.331), setup: 'Hoods'}]});
 await stub(page, () => ({json: hoods}));
 await page.route('http://localhost:8000/api/activities/31/timeline/', async route => {
  const uploaded = (route.request().postData() ?? '').includes('ride.fit');
  await route.fulfill({json: {...timeline, drag_analysis: uploaded ? null : '20-580'}});
 });
 await page.goto(baseURL + '/activities/31');
 const card = page.getByRole('region', {name: 'Drag test'});
 await expect(card.getByText('CdA 0.331 m²')).toBeVisible();
 await card.getByRole('combobox', {name: 'Position on pair 1'}).fill('Aero bars');
 await loadFitFile(page);
 await expect(card.getByRole('note')).toContainText('go back to the ride’s own recording');
 await expect(card.getByRole('button')).toHaveText(['Refresh analysis']);   // nothing to focus, edit or save
 await expect(card.getByRole('combobox')).toHaveCount(0);
 await page.getByRole('button', {name: 'Use Strava instead'}).click();
 await expect(card.getByText('CdA 0.331 m²')).toBeVisible();
 await expect(card.getByRole('combobox', {name: 'Position on pair 1'})).toHaveValue('Aero bars');
});

test('an analysis that could not be saved can be refreshed to show the drag test', async ({page}) => {
 let analyses = 0;
 await stub(page, () => ({json: result({saved: true, pairs: [{...pair(0, 0.331), setup: 'Hoods'}]})}));
 await page.route('http://localhost:8000/api/activities/31/timeline/', async route => {
  analyses += 1;
  await route.fulfill({json: {...timeline, drag_analysis: analyses === 1 ? null : '20-580'}});
 });
 await page.goto(baseURL + '/activities/31');
 const card = page.getByRole('region', {name: 'Drag test'});
 await expect(card.getByRole('note')).toContainText('Refresh the analysis');
 await card.getByRole('button', {name: 'Refresh analysis'}).click();
 await expect(card.getByRole('combobox', {name: 'Position on pair 1'})).toHaveValue('Hoods');
 expect(analyses).toBe(2);
});

test('a first drag test on a ride whose analysis is not saved yet says so, and shows after a refresh', async ({page}) => {
 let analyses = 0;
 await stub(page, () => ({json: result({pairs: analyses === 1 ? [] : [pair(0, 0.331)]})}));
 await page.route('http://localhost:8000/api/activities/31/timeline/', async route => {
  analyses += 1;
  await route.fulfill({json: {...timeline, ...(analyses === 1 ? {drag_analysis: null, drag_waiting: true} : {drag_analysis: '20-580', drag_waiting: false})}});
 });
 await page.goto(baseURL + '/activities/31');
 const card = page.getByRole('region', {name: 'Drag test'});
 await expect(card.getByRole('note')).toContainText('the drag test isn’t ready');
 await card.getByRole('button', {name: 'Refresh analysis'}).click();
 await expect(card.getByText('CdA 0.331 m²')).toBeVisible();
 await expect(card.getByText('the drag test isn’t ready')).toHaveCount(0);
});

test('another recording says nothing about drag on a ride that has no test', async ({page}) => {
 let reads = 0;
 await stub(page, () => { reads += 1; return {json: result({pairs: [pair(0, null, 'slow')]})}; });
 await page.route('http://localhost:8000/api/activities/31/timeline/', route => route.fulfill({json: {...timeline, drag_analysis: null}}));
 const reply = page.waitForResponse('**/activities/31/drag-test/');
 await page.goto(baseURL + '/activities/31');
 await (await reply).finished();
 await expect(page.getByText('Analysis from Strava streams')).toBeVisible();
 await expect(page.getByText(/comes from another analysis|Out-and-back passes/)).toHaveCount(0);
 expect(reads).toBe(1);
});

test('a named pair that can no longer be used keeps its name when something else is saved', async ({page}) => {
 const saves: any[] = [];
 const reply = result({saved: true, pairs: [{...pair(0, 0.331), setup: 'Hoods'}, {...pair(1, null, 'gaps'), setup: 'Aero bars'}]});
 await stub(page, (method, body) => { if (method === 'PUT') saves.push(body); return {json: reply}; });
 await page.goto(baseURL + '/activities/31');
 const card = page.getByRole('region', {name: 'Drag test'});
 await expect(card.getByRole('combobox', {name: 'Position on pair 2'})).toHaveValue('Aero bars');
 await card.getByRole('textbox', {name: 'Bike, kit and bottles (kg)'}).fill('8.5');
 await card.getByRole('button', {name: 'Save'}).click();
 await expect(card.getByText('Saved.')).toBeVisible();
 expect(saves).toEqual([{bike_kg: 8.5, setups: []}]);   // names left out are kept by the server
 await card.getByRole('combobox', {name: 'Position on pair 2'}).fill('');
 await card.getByRole('button', {name: 'Save'}).click();
 await expect.poll(() => saves.length).toBe(2);
 expect(saves[1]).toEqual({setups: [{start_seconds: 620, end_seconds: 1180, name: ''}]});
});

test('names and bike details can be removed', async ({page}) => {
 await stub(page, method => ({json: method === 'DELETE' ? result({pairs: [pair(0, 0.331)]}) : result({saved: true, positions, comparisons,
  inputs: {rider_kg: 71, bike_kg: 9, crr: 0.004},
  pairs: [{...pair(0, 0.331), setup: 'Hoods'}]})}));
 await page.goto(baseURL + '/activities/31');
 await page.getByRole('textbox', {name: 'Bike, kit and bottles (kg)'}).fill('8.5');
 await page.getByRole('button', {name: 'Remove names and bike details'}).click();
 const card = page.getByRole('region', {name: 'Drag test'});
 await expect(card.getByText('Names and bike details removed.')).toBeVisible();
 // The button says it removes the bike details too, so the form is back to where a new test starts.
 await expect(card.getByRole('textbox', {name: 'Bike, kit and bottles (kg)'})).toHaveValue('9');
 await expect(card.getByRole('textbox', {name: 'Rolling resistance (Crr)'})).toHaveValue('0.005');
 await expect(card.getByRole('combobox', {name: 'Position on pair 1'})).toHaveValue('');
});

test('a ride without a confirmed weight says so instead of giving a drag area', async ({page}) => {
 await stub(page, () => ({json: result({inputs: {rider_kg: null, bike_kg: 9, crr: 0.005},
  pairs: [{...pair(0, null), wind_ms: null}]})}));
 await page.goto(baseURL + '/activities/31');
 const card = page.getByRole('region', {name: 'Drag test'});
 await expect(card.getByRole('link', {name: 'Confirm your weight in My profile'})).toHaveAttribute('href', '/profile');
 await expect(card.getByText(/^CdA/)).toHaveCount(0);
 await card.getByText('How this is worked out').click();
 await expect(card.getByText('after tyres (0.005 Crr) and 9 kg of bike is spent on the air.')).toBeVisible();
 await expect(card.getByText(/you weighed/)).toHaveCount(0);
});

test('an ordinary ride shows no drag test, and one that only turned round a closed note', async ({page}) => {
 let pairs: Pair[] = [];
 await stub(page, () => ({json: result({pairs})}));
 const reply = page.waitForResponse('**/activities/31/drag-test/');
 await page.goto(baseURL + '/activities/31');
 await (await reply).finished();
 await expect(page.getByRole('heading', {name: 'Best efforts'})).toBeVisible();
 await expect(page.getByText(/drag test/i)).toHaveCount(1);   // the ride's own name
 pairs = [pair(0, null, 'slow')];
 await page.reload();
 const note = page.getByText('Out-and-back passes: none can be used for a drag test');
 await expect(note).toBeVisible();
 await expect(page.getByText('Too slow: air drag wasn’t most of the work.')).toBeHidden();
 await note.click();
 await expect(page.getByText('Too slow: air drag wasn’t most of the work.')).toBeVisible();
});

test('a failed check can be tried again', async ({page}) => {
 let fail = true;
 await stub(page, () => fail ? {status: 500, json: {detail: 'Down.'}} : {json: result()});
 await page.goto(baseURL + '/activities/31');
 await expect(page.getByText('Couldn’t check this ride for a drag test.')).toBeVisible();
 fail = false;
 await page.getByRole('region', {name: 'Drag test'}).getByRole('button', {name: 'Try again'}).click();
 await expect(page.getByText('CdA 0.331 m²')).toBeVisible();
});

test('a windy pair can still be named, bad tyres are refused, and the pair opens on the timeline', async ({page}) => {
 const pairs = [{...pair(0, 0.331), problem: 'windy' as const}];
 const only = [{name: 'Hoods', pairs: 1, cda: 0.331, low: 0.331, high: 0.331}];
 await stub(page, () => ({json: result({pairs, positions: only})}));
 await page.goto(baseURL + '/activities/31');
 const card = page.getByRole('region', {name: 'Hoods: CdA about 0.331 m²'});
 await expect(card.getByText('Too windy for a trustworthy answer.')).toBeVisible();
 await expect(card.getByRole('row', {name: /Hoods/})).toContainText('—');
 await expect(card.getByRole('combobox', {name: 'Position on pair 1'})).toBeVisible();
 const crr = card.getByRole('textbox', {name: 'Rolling resistance (Crr)'});
 await crr.fill('0.02');
 await expect(card.getByText('Enter 0.002 to 0.015. A road tyre is about 0.005.')).toBeVisible();
 await expect(card.getByRole('button', {name: 'Save'})).toBeDisabled();
 await crr.fill('0.001');
 await expect(card.getByRole('button', {name: 'Save'})).toBeDisabled();
 await crr.fill('0.005');
 const full = page.getByRole('button', {name: 'Full ride'});
 await expect(full).toBeDisabled();
 await card.getByRole('button', {name: '0:20–9:40, show pair 1 on the timeline'}).click();
 await expect(page.getByRole('heading', {name: 'Ride timeline'})).toBeFocused();
 await expect(full).toBeEnabled();
 await card.getByText('How this is worked out').click();
 await expect(card.getByText('Working estimate: the app’s own values, not a published standard.')).toBeVisible();
 await expect(card.getByText('Each way needs 800 m of road at 25 km/h or more.')).toBeVisible();
 await expect(card.getByText(/the 71 kg you weighed that day plus 9 kg/)).toBeVisible();
});

test('wind along the road uses miles when that is the rider’s unit', async ({page}) => {
 await stub(page, () => ({json: result()}), {json: {tests: [], rule_confirmed: false}}, {distance_unit: 'mi'});
 await page.goto(baseURL + '/activities/31');
 await expect(page.getByRole('region', {name: 'Drag test'}).getByText('Wind 3 mph against you on the way out')).toHaveCount(3);
});

test('a coach does not get the drag test on an athlete’s ride', async ({page}) => {
 await stub(page, () => ({json: result()}), {json: {tests: [], rule_confirmed: false}}, {role: 'coach'});
 const asked: string[] = [];
 page.on('request', request => { if (request.url().includes('/drag-test')) asked.push(request.url()); });
 await page.goto(baseURL + '/coaching/7/rides/31');
 await expect(page.getByRole('heading', {name: 'Ride timeline'})).toBeVisible();
 await expect(page.getByText('Analysis from Strava streams')).toBeVisible();   // the recording has arrived, when a rider's page would ask
 // The ride's own title is also "Drag test"; the form is the level-2 heading and its fields.
 await expect(page.getByRole('heading', {level: 2, name: 'Drag test'})).toHaveCount(0);
 await expect(page.getByText('You rode the same road both ways')).toHaveCount(0);
 await expect(page.getByRole('combobox', {name: 'Position on pair 1'})).toHaveCount(0);
 expect(asked).toEqual([]);
});

test('Lab shows the latest test, earlier ones, and how to do one, on a phone too @smoke', async ({page}, testInfo) => {
 const long = 'Aero bars with the narrow elbow pads up';
 const tests = [{ride: 31, name: 'Drag test', started_at: '2026-12-13T18:11:22Z',
  positions: [{...positions[0], name: long}, positions[1]], comparisons: [{...comparisons[0], lower: long}]},
 {ride: 12, name: '', started_at: '2026-11-01T18:00:00Z', positions: [positions[1]], comparisons: []}];
 await stub(page, () => ({json: result()}), {json: {tests, rule_confirmed: false}});
 await page.setViewportSize({width: 360, height: 800});
 await page.goto(baseURL + '/lab');
 const card = page.getByRole('article', {name: 'Aerodynamics'});
 await expect(card.getByRole('heading', {name: `${long} had 9.3% less drag than Hoods`})).toBeVisible();
 await expect(card.getByRole('link', {name: 'Drag test'})).toHaveAttribute('href', '/activities/31');
 await expect(card).toContainText('Dec 13, 2026');
 await card.getByText('Earlier tests (1)').click();
 await expect(card.getByText('compare positions within a test, not between tests')).toBeVisible();
 await expect(card.getByRole('link', {name: 'Ride'})).toHaveAttribute('href', '/activities/12');
 await expect(card.getByRole('region', {name: 'Drag test Nov 1, 2026'})).toContainText('0.332');
 await card.getByText('How to do a test').click();
 await expect(card.getByText('Ride it out and back at a steady effort')).toBeVisible();
 expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
 await card.screenshot({path: testInfo.outputPath('drag-lab-phone.png')});
});

test('Lab lists a named test that has no drag area', async ({page}) => {
 const tests = [{ride: 31, name: 'Drag test', started_at: '2026-12-13T18:11:22Z', positions: [], comparisons: []}];
 await stub(page, () => ({json: result()}), {json: {tests, rule_confirmed: false}});
 await page.goto(baseURL + '/lab');
 const card = page.getByRole('article', {name: 'Aerodynamics'});
 await expect(card.getByRole('heading', {name: 'No drag area from your latest test'})).toBeVisible();
 await expect(card.getByRole('link', {name: 'Drag test'})).toHaveAttribute('href', '/activities/31');
 await expect(card.getByText('No drag area could be worked out. Open the ride to see why.')).toBeVisible();
 await expect(card.getByRole('table')).toHaveCount(0);
});

test('Lab states a comparison the summary does not already say', async ({page}) => {
 const tests = [{ride: 31, name: 'Drag test', started_at: '2026-12-13T18:11:22Z', positions,
  comparisons: [{lower: 'Aero bars', higher: 'Hoods', cda: 0.01, pct: 1, status: 'too_few'}]}];
 await stub(page, () => ({json: result()}), {json: {tests, rule_confirmed: false}});
 await page.goto(baseURL + '/lab');
 const card = page.getByRole('article', {name: 'Aerodynamics'});
 await expect(card.getByRole('heading', {name: 'Too few pairs to compare your positions yet'})).toBeVisible();
 await expect(card.getByText('Too few pairs to compare Aero bars with Hoods', {exact: true})).toBeVisible();
});

test('Lab without a test explains how to do one, and a failed load can be tried again', async ({page}) => {
 await stub(page, () => ({json: result()}));
 await page.goto(baseURL + '/lab');
 const card = page.getByRole('article', {name: 'Aerodynamics'});
 await expect(card.getByRole('heading', {name: 'No drag test yet'})).toBeVisible();
 await expect(card.getByText('Which position is fastest for the same power?')).toBeVisible();
 await expect(card.getByRole('listitem')).toHaveCount(4);
 await expect(card.getByRole('listitem')).toHaveText([
  'Pick a quiet, flat, straight road at least 1.5 km long, on a calm day.',
  'Ride it out and back at a steady effort above 25 km/h, holding one position. Don’t coast.',
  'Change position and repeat. Three pairs in each position tell far more than one.',
  'Open the ride here and name the position on each pair.',
 ]);
 await page.unrouteAll();
 const failed: Reply = {status: 500, json: {detail: 'Down.'}};
 await stub(page, () => ({json: result()}), failed);
 await page.reload();
 await expect(card.getByRole('status')).toContainText('Couldn’t load your drag tests.');
 failed.status = 200;
 failed.json = {tests: [], rule_confirmed: false};
 await card.getByRole('button', {name: 'Try again'}).click();
 await expect(card.getByRole('heading', {name: 'No drag test yet'})).toBeVisible();
 await expect(card.getByRole('listitem')).toHaveCount(4);
 await expect(card.getByRole('listitem')).toHaveText([
  'Pick a quiet, flat, straight road at least 1.5 km long, on a calm day.',
  'Ride it out and back at a steady effort above 25 km/h, holding one position. Don’t coast.',
  'Change position and repeat. Three pairs in each position tell far more than one.',
  'Open the ride here and name the position on each pair.',
 ]);
});

test('the clearest difference is the heading and the other comparisons stay listed', async ({page}) => {
 const comparisons = [
  {lower: 'Aero bars', higher: 'Drops', cda: 0.012, pct: 4, status: 'lower'},
  {lower: 'Aero bars', higher: 'Hoods', cda: 0.031, pct: 9.3, status: 'lower'},
  {lower: 'Hoods', higher: 'Drops', cda: 0.001, pct: 0.4, status: 'unclear'},
 ];
 await stub(page, () => ({json: result({positions, comparisons})}));
 await page.goto(baseURL + '/activities/31');
 const card = page.getByRole('region', {name: 'Aero bars had 9.3% less drag than Hoods'});
 await expect(card.getByRole('heading', {level: 2, name: 'Aero bars had 9.3% less drag than Hoods'})).toHaveCount(1);
 await expect(card.getByRole('listitem').filter({hasText: 'Aero bars had 4% less drag than Drops'})).toBeVisible();
 await expect(card.getByRole('listitem').filter({hasText: 'No clear difference between Hoods and Drops'})).toBeVisible();
});

test('bike weight and rolling resistance accept only the stated range', async ({page}) => {
 await stub(page, () => ({json: result()}));
 await page.goto(baseURL + '/activities/31');
 const card = page.getByRole('region', {name: 'Drag test'});
 const bike = card.getByRole('textbox', {name: 'Bike, kit and bottles (kg)'});
 const crr = card.getByRole('textbox', {name: 'Rolling resistance (Crr)'});
 const save = card.getByRole('button', {name: 'Save'});
 await bike.fill('4');
 await expect(card.getByText('Enter 4 to 30 kg.')).toHaveCount(0);
 await expect(save).toBeEnabled();
 await bike.fill('30');
 await expect(save).toBeEnabled();
 await bike.fill('3.9');
 await expect(card.getByText('Enter 4 to 30 kg.')).toBeVisible();
 await expect(bike).toHaveAttribute('aria-invalid', 'true');
 await expect(save).toBeDisabled();
 await bike.fill('30.1');
 await expect(save).toBeDisabled();
 await bike.fill('');
 await expect(save).toBeDisabled();
 await bike.fill('9');
 await expect(bike).toHaveAttribute('aria-invalid', 'false');
 await expect(save).toBeDisabled();
 await bike.fill('9kg');
 await expect(card.getByText('Enter 4 to 30 kg.')).toBeVisible();
 await expect(save).toBeDisabled();
 await bike.fill('9');
 await crr.fill('0.002');
 await expect(card.getByText('Enter 0.002 to 0.015. A road tyre is about 0.005.')).toHaveCount(0);
 await expect(save).toBeEnabled();
 await crr.fill('0.015');
 await expect(save).toBeEnabled();
 await crr.fill('0.0019');
 await expect(card.getByText('Enter 0.002 to 0.015. A road tyre is about 0.005.')).toBeVisible();
 await expect(crr).toHaveAttribute('aria-invalid', 'true');
 await expect(save).toBeDisabled();
 await crr.fill('0.0151');
 await expect(save).toBeDisabled();
 await crr.fill('fast');
 await expect(card.getByText('Enter 0.002 to 0.015. A road tyre is about 0.005.')).toBeVisible();
 await expect(save).toBeDisabled();
 await crr.fill('0.005');
 await expect(crr).toHaveAttribute('aria-invalid', 'false');
});

test('an impossible pair can still be named, and wind behind you or none is said plainly', async ({page}) => {
 const pairs = [
  {...pair(0, 0.331), wind_ms: -1.5},
  {...pair(1, 0.301), wind_ms: -0.05},
  {...pair(2, null, 'impossible'), wind_ms: null},
 ];
 const saves: any[] = [];
 await stub(page, (method, body) => {
  if (method === 'PUT') { saves.push(body); return {json: result({saved: true, pairs})}; }
  return {json: result({pairs})};
 });
 await page.goto(baseURL + '/activities/31');
 const card = page.getByRole('region', {name: 'Drag test'});
 await expect(card.getByText('Wind 5 km/h behind you on the way out')).toBeVisible();
 await expect(card.getByText('No wind along the road')).toBeVisible();
 await expect(card.getByText('The numbers don’t add up. Check your weight, bike weight and tyres.')).toBeVisible();
 const third = card.getByRole('combobox', {name: 'Position on pair 3'});
 await third.fill(' '.repeat(3));
 await expect(card.getByRole('button', {name: 'Save'})).toBeDisabled();
 await third.fill('A'.repeat(50));
 await expect(third).toHaveValue('A'.repeat(40));
 await third.fill('Aero bars');
 await card.getByRole('button', {name: 'Save'}).click();
 await expect(card.getByText('Saved.')).toBeVisible();
 expect(saves).toEqual([{shown: {bike_kg: 9, crr: 0.005}, setups: [
  {start_seconds: 1220, end_seconds: 1780, name: 'Aero bars'},
 ]}]);
 await card.getByRole('textbox', {name: 'Bike, kit and bottles (kg)'}).fill('8.5');
 await expect(card.getByText('Saved.')).toHaveCount(0);
});

test('the note and the too-few line use this ride’s rule, and a confirmed rule drops the estimate', async ({page}) => {
 const custom = {min_pass_metres: 900, min_speed_kmh: 28, max_wind_ms: 3, min_pairs: 3, change_pct: 4};
 const compared = [{lower: 'Aero bars', higher: 'Hoods', cda: 0.01, pct: 3, status: 'too_few' as const}];
 await stub(page, () => ({json: result({rule: custom, rule_confirmed: true, positions, comparisons: compared})}));
 await page.goto(baseURL + '/activities/31');
 const card = page.getByRole('region', {name: 'Too few pairs to compare your positions yet'});
 await expect(card.getByText('Too few pairs to compare Aero bars with Hoods: each needs 3')).toBeVisible();
 await card.getByText('How this is worked out').click();
 await expect(card.getByText('Working estimate: the app’s own values, not a published standard.')).toHaveCount(0);
 await expect(card.getByText('Each way needs 900 m of road at 28 km/h or more.')).toBeVisible();
 await expect(card.getByText('only with 3 or more pairs each, a difference of 4% or more')).toBeVisible();
});

test('a missing weight keeps the plain heading even when a comparison came back', async ({page}) => {
 await stub(page, () => ({json: result({
  inputs: {rider_kg: null, bike_kg: 9, crr: 0.005}, positions, comparisons,
 })}));
 await page.goto(baseURL + '/activities/31');
 const card = page.getByRole('region', {name: 'Drag test'});
 await expect(card.getByRole('heading', {level: 2, name: 'Aero bars had 9.3% less drag than Hoods'})).toHaveCount(0);
 await expect(card.getByRole('table')).toHaveCount(0);
 await expect(card.getByText(/^CdA|^Wind/)).toHaveCount(0);
 await expect(card.getByRole('link', {name: 'Confirm your weight in My profile'})).toBeVisible();
});

test('a drag check with no pairs list stays quiet', async ({page}) => {
 await stub(page, () => ({json: {saved: false}}));
 await page.goto(baseURL + '/activities/31');
 await expect(page.getByRole('heading', {name: 'Best efforts'})).toBeVisible();
 // The ride's title is also "Drag test"; the form is the level-2 heading.
 await expect(page.getByRole('heading', {level: 2, name: 'Drag test'})).toHaveCount(0);
 await expect(page.getByText('You rode the same road both ways')).toHaveCount(0);
 await expect(page.getByText('Couldn’t check this ride for a drag test.')).toHaveCount(0);
 await expect(page.getByText(/drag test/i)).toHaveCount(1);
});

test('a failed removal keeps the names and says why', async ({page}) => {
 let deletes = 0;
 await stub(page, method => {
  if (method === 'DELETE') { deletes += 1; return {status: 400, json: {detail: 'Reload the page and try again.'}}; }
  return {json: result({saved: true, pairs: [{...pair(0, 0.331), setup: 'Hoods'}]})};
 });
 await page.goto(baseURL + '/activities/31');
 const card = page.getByRole('region', {name: 'Drag test'});
 await expect(card.getByRole('combobox', {name: 'Position on pair 1'})).toHaveValue('Hoods');
 await card.getByRole('button', {name: 'Remove names and bike details'}).click();
 await expect(card.getByText('Reload the page and try again.')).toBeVisible();
 await expect(card.getByRole('combobox', {name: 'Position on pair 1'})).toHaveValue('Hoods');
 await expect(card.getByRole('button', {name: 'Remove names and bike details'})).toBeEnabled();
 expect(deletes).toBe(1);
});

test('an outdated analysis hides the drag test until the new one arrives, and keeps what was typed', async ({page}) => {
 const key = 'strava:31';
 let timelinePosts = 0;
 const refresh = gate();
 const exclusions = [{id: 'spike', sensor: 'power', start: 0, end: null}];
 await stub(page, () => ({json: result()}));
 await page.route('http://localhost:8000/api/activities/31/timeline/', async route => {
  timelinePosts += 1;
  const refreshing = timelinePosts > 1;
  if (refreshing) await refresh.passed;
  await route.fulfill({json: {...timeline, sensor_correction: {
   recording_key: key, recording_token: 'token', revision: refreshing ? 1 : 0, exclusions: refreshing ? exclusions : [],
  }}});
 });
 await page.route('http://localhost:8000/api/activities/31/sensor-corrections/', async route => {
  if (route.request().method() === 'POST') {
   await route.fulfill({json: [{recording_key: key, revision: 1, needs_refresh: true, exclusions}]});
   return;
  }
  await route.fulfill({json: []});
 });
 await page.goto(baseURL + '/activities/31');
 const card = page.getByRole('region', {name: 'Drag test'});
 await expect(card.getByText('CdA 0.331 m²')).toBeVisible();
 await card.getByRole('combobox', {name: 'Position on pair 1'}).fill('Hoods');
 await page.locator('summary').filter({hasText: 'Sensor corrections'}).click();
 const form = page.getByRole('form', {name: 'Exclude sensor readings'});
 await form.getByLabel('Scope').selectOption('whole');
 await form.getByRole('button', {name: 'Exclude readings'}).click();
 try {
  await expect.poll(() => timelinePosts).toBe(2);
  await expect(page.getByText('CdA 0.331 m²')).toHaveCount(0);
  await expect(page.getByRole('combobox', {name: 'Position on pair 1'})).toHaveCount(0);
 } finally {
  refresh.open();
 }
 await expect(card.getByRole('combobox', {name: 'Position on pair 1'})).toHaveValue('Hoods');
});

test('Lab says it is loading, and a reply with no test list is an error', async ({page}) => {
 const held = gate();
 await stub(page, () => ({json: result()}), {json: {tests: [], rule_confirmed: false}, after: held.passed});
 await page.goto(baseURL + '/lab');
 const card = page.getByRole('article', {name: 'Aerodynamics'});
 await expect(card.getByRole('status')).toHaveText('Loading drag tests…');
 held.open();
 await expect(card.getByRole('heading', {name: 'No drag test yet'})).toBeVisible();
 await page.unrouteAll();
 await stub(page, () => ({json: result()}), {json: {rule_confirmed: false}});
 await page.reload();
 await expect(card.getByRole('status')).toHaveText('Couldn’t load your drag tests. The reply had no tests.');
});

test('Lab hides the working-estimate line once the rule is confirmed', async ({page}) => {
 const tests = [{ride: 31, name: 'Drag test', started_at: '2026-12-13T18:11:22Z', positions, comparisons}];
 await stub(page, () => ({json: result()}), {json: {tests, rule_confirmed: true}});
 await page.goto(baseURL + '/lab');
 const card = page.getByRole('article', {name: 'Aerodynamics'});
 await card.getByText('How this is worked out').click();
 await expect(card.getByText('Working estimate')).toHaveCount(0);
 await expect(card.getByText('side wind and drafting can’t be seen in the data.')).toBeVisible();
});

test('a pair that can’t be used says why, and has no position to name', async ({page}) => {
 const reasons: [string, string][] = [
  ['short', 'Turned back too soon for a full pass.'],
  ['gaps', 'Part of the recording is missing.'],
  ['lengths', 'The recorded speed doesn’t match the distance ridden. Check the speed sensor’s wheel size.'],
  ['bends', 'The road bends too much, so the wind changes along it.'],
  ['long_stop', 'Stopped too long at the turn: the wind may have changed.'],
  ['no_altitude', 'No altitude was recorded.'],
  ['hilly', 'The road is too steep.'],
 ];
 const pairs = [pair(0, 0.331), ...reasons.map(([problem], index) => pair(index + 1, null, problem))];
 await stub(page, () => ({json: result({pairs})}));
 await page.goto(baseURL + '/activities/31');
 const card = page.getByRole('region', {name: 'Drag test'});
 await expect(card.getByRole('combobox')).toHaveCount(1);
 await expect(card.getByRole('combobox', {name: 'Position on pair 1'})).toBeVisible();
 await expect(card.getByRole('button', {name: '10:20–19:40, show pair 2 on the timeline'})).toBeVisible();
 for (const [index, [, message]] of reasons.entries()) {
  await expect(card.getByText(message)).toBeVisible();
  await expect(card.getByRole('combobox', {name: `Position on pair ${index + 2}`})).toHaveCount(0);
 }
});

test('when nothing is clearly lower, that is the heading and each comparison stays listed', async ({page}) => {
 const compared = [
  {lower: 'Aero bars', higher: 'Hoods', cda: 0.001, pct: 0.4, status: 'unclear' as const},
  {lower: 'Aero bars', higher: 'Drops', cda: 0.002, pct: 1, status: 'too_few' as const},
 ];
 const drops = {name: 'Drops', pairs: 2, cda: 0.34, low: 0.339, high: 0.341};
 await stub(page, () => ({json: result({positions: [...positions, drops], comparisons: compared})}));
 await page.goto(baseURL + '/activities/31');
 const card = page.getByRole('region', {name: 'No clear difference between your positions'});
 await expect(card.getByRole('heading', {level: 2, name: 'No clear difference between your positions'})).toBeVisible();
 await expect(card.getByRole('listitem').filter({hasText: 'No clear difference between Aero bars and Hoods'})).toBeVisible();
 await expect(card.getByRole('listitem').filter({hasText: 'Too few pairs to compare Aero bars with Drops: each needs 2'})).toBeVisible();
 await expect(card.getByRole('listitem').filter({hasText: 'No clear difference between your positions'})).toHaveCount(0);
});

test('a saved test whose pairs can no longer be named still offers removal, and does not save an empty list', async ({page}) => {
 const saves: any[] = [];
 const pairs = [pair(0, null, 'short'), pair(1, null, 'hilly')];
 await stub(page, (method, body) => {
  if (method === 'PUT') { saves.push(body); return {json: result({saved: true, pairs})}; }
  if (method === 'DELETE') return {json: result({pairs: [pair(0, 0.331), pair(1, 0.301)]})};   // the same passes, now usable
  return {json: result({saved: true, pairs})};
 });
 await page.goto(baseURL + '/activities/31');
 const card = page.getByRole('region', {name: 'Drag test'});
 await expect(card.getByText('Turned back too soon for a full pass.')).toBeVisible();
 await expect(card.getByText('The road is too steep.')).toBeVisible();
 await expect(card.getByRole('combobox')).toHaveCount(0);
 await card.getByRole('textbox', {name: 'Bike, kit and bottles (kg)'}).fill('8.5');
 await expect(card.getByRole('button', {name: 'Save'})).toBeDisabled();
 expect(saves).toEqual([]);
 await card.getByRole('button', {name: 'Remove names and bike details'}).click();
 await expect(card.getByText('Names and bike details removed.')).toBeVisible();
 await expect(card.getByRole('combobox', {name: 'Position on pair 1'})).toBeVisible();
});

test('an earlier Lab test with no drag area says to open that ride', async ({page}) => {
 const tests = [
  {ride: 31, name: 'Drag test', started_at: '2026-12-13T18:11:22Z', positions, comparisons},
  {ride: 12, name: 'Morning', started_at: '2026-11-01T18:00:00Z', positions: [], comparisons: []},
 ];
 await stub(page, () => ({json: result()}), {json: {tests, rule_confirmed: false}});
 await page.goto(baseURL + '/lab');
 const card = page.getByRole('article', {name: 'Aerodynamics'});
 await expect(card.getByRole('heading', {name: 'Aero bars had 9.3% less drag than Hoods'})).toBeVisible();
 await card.getByText('Earlier tests (1)').click();
 const earlier = card.getByRole('region', {name: 'Drag test Nov 1, 2026'});
 await expect(earlier.getByRole('link', {name: 'Morning'})).toHaveAttribute('href', '/activities/12');
 await expect(earlier.getByText('No drag area could be worked out. Open the ride to see why.')).toBeVisible();
 await expect(earlier.getByRole('table')).toHaveCount(0);
});
