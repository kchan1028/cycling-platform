// @covers frontend/src/components/RideRaceMark.tsx
// @covers frontend/src/components/RideRaceType.tsx
// @covers frontend/src/utils/raceTypes.ts
// @covers frontend/src/api/rideAnalysis.ts
// @covers frontend/src/pages/RideAnalysis.tsx
// @covers frontend/src/pages/rideAnalysis.css
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const frontendDir = path.resolve(process.cwd(), 'frontend');
const dashboard = {
 athlete: {id: 7, name: 'Demo Athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete'},
 state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [],
 announcements: [],
};
const race = {
 id: 31, name: 'Unbound', source: 'strava', sport_type: 'GravelRide', started_at: '2026-12-13T18:11:22Z',
 duration_seconds: 11561, distance_km: 86.6, avg_power: 160, normalized_power: 169, training_load: 147,
 rpe: null, rider_comment: '', coach_feedback: [], feedback: [], is_race: true, race_type: '',
 race_type_suggestion: {race_type: 'gravel', source: 'sport_type', event: null} as unknown,
};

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

type Ride = typeof race;

async function stubRider(page: Page, activity: Ride, saves: string[], fail = false) {
 await page.route('http://localhost:8000/**', async route => {
  const request = route.request();
  const url = request.url();
  if (url.endsWith('/activities/31/race-type/') && request.method() === 'PUT') {
   const {race_type: raceType} = request.postDataJSON() as {race_type: string};
   if (fail) {
    await route.fulfill({status: 400, json: {detail: 'Only a ride marked as a race takes a race type.'}});
    return;
   }
   saves.push(raceType);
   await route.fulfill({json: {race_type: raceType, race_type_suggestion: raceType ? null : activity.race_type_suggestion}});
   return;
  }
  if (url.endsWith('/activities/31/timeline/')) {
   await route.fulfill({status: 404, json: {detail: 'No stream for this ride.'}});
   return;
  }
  const body = url.includes('/auth/session/') ? {user: {email: 'rider@example.com', username: 'rider', email_verified: true}, csrf_token: 'test'}
   : url.endsWith('/activities/31/') ? activity
   : url.includes('/dashboard/') ? dashboard
   : url.includes('/activities/') || url.includes('/workouts/') ? []
   : url.includes('/strava/status/') ? {connected: false}
   : {};
  await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
 });
}

test.beforeAll(async () => { await startVite(); });
test.afterAll(() => { devServer?.kill('SIGTERM'); });

test('the rider takes the suggested race type, changes it and clears it on a phone @smoke', async ({page}) => {
 await page.setViewportSize({width: 360, height: 800});
 const saves: string[] = [];
 await stubRider(page, race, saves);
 await page.goto(baseURL + '/activities/31');
 const select = page.getByLabel('Race type');
 await expect(select).toHaveValue('');
 await expect(page.getByText('Suggested: Gravel, from the Strava ride type.')).toBeVisible();
 // Nothing is saved until the rider chooses.
 expect(saves).toEqual([]);

 await page.getByRole('button', {name: 'Use Gravel'}).click();
 await expect(select).toHaveValue('gravel');
 await expect(page.getByRole('button', {name: 'Use Gravel'})).toHaveCount(0);
 await select.selectOption('criterium');
 await expect(select).toHaveValue('criterium');
 await select.selectOption('');
 await expect(page.getByText('Suggested: Gravel, from the Strava ride type.')).toBeVisible();
 expect(saves).toEqual(['gravel', 'criterium', '']);
 expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
});

test('a suggestion from the race on the calendar names it, and a failed save says why', async ({page}) => {
 const saves: string[] = [];
 await stubRider(page, {...race, race_type_suggestion: {race_type: 'road_race', source: 'event', event: 'Tour of the Hills'}}, saves, true);
 await page.goto(baseURL + '/activities/31');
 await expect(page.getByText('Suggested: Road race, from Tour of the Hills that day.')).toBeVisible();
 await page.getByRole('button', {name: 'Use Road race'}).click();
 await expect(page.getByRole('alert').filter({hasText: 'race type'})).toHaveText('Only a ride marked as a race takes a race type.');
 await expect(page.getByLabel('Race type')).toHaveValue('');
});

test('a ride that is not a race has no race type', async ({page}) => {
 await stubRider(page, {...race, is_race: false, race_type_suggestion: null}, []);
 await page.goto(baseURL + '/activities/31');
 await expect(page.getByRole('heading', {name: 'Unbound'})).toBeVisible();
 await expect(page.getByLabel('Race type')).toHaveCount(0);
});

test('the rider marks a FIT ride as a race, which offers a race type, and unmarks it', async ({page}) => {
 await page.setViewportSize({width: 320, height: 800});
 await stubRider(page, {...race, source: 'fit', is_race: false, race_type_suggestion: null}, []);
 const marks: boolean[] = [];
 let fail = false;
 await page.route('http://localhost:8000/api/activities/31/race/', async route => {
  if (fail) {
   await route.fulfill({status: 400, json: {detail: 'Only rides can be marked as a race.'}});
   return;
  }
  const {is_race: isRace} = route.request().postDataJSON() as {is_race: boolean};
  marks.push(isRace);
  await route.fulfill({json: {is_race: isRace, race_type: '', race_type_suggestion: isRace ? race.race_type_suggestion : null}});
 });
 await page.goto(baseURL + '/activities/31');
 const mark = page.getByRole('checkbox', {name: 'This was a race'});
 await expect(mark).not.toBeChecked();
 await expect(page.getByLabel('Race type')).toHaveCount(0);

 await mark.click();
 await expect(mark).toBeChecked();
 await expect(page.getByRole('button', {name: 'Use Gravel'})).toBeVisible();
 expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);

 await mark.click();
 await expect(mark).not.toBeChecked();
 await expect(page.getByLabel('Race type')).toHaveCount(0);
 expect(marks).toEqual([true, false]);

 fail = true;
 await mark.click();
 await expect(page.getByRole('alert').filter({hasText: 'marked as a race'})).toBeVisible();
 await expect(mark).not.toBeChecked();
});

test('marking a race reads the open analysis again, so W′ balance appears', async ({page}) => {
 await stubRider(page, {...race, source: 'fit', is_race: false, race_type_suggestion: null,
  saved_recording: {filename: 'crit.fit', sha256: 'a', size_bytes: 2048, created_at: '2026-12-13T20:00:00Z'}} as Ride, []);
 let marked = false;
 await page.route('http://localhost:8000/api/activities/31/race/', async route => {
  marked = true;
  await route.fulfill({json: {is_race: true, race_type: '', race_type_suggestion: null}});
 });
 await page.route('http://localhost:8000/api/activities/31/timeline/', route => route.fulfill({json: {
  elapsed_seconds: 60, bucket_seconds: 1, series: {power: [{average: 200, min: 200, max: 200}]}, route: [],
  intervals: [], lap_starts: [], lap_ranges: [], workout_name: null, best_efforts: {}, highlights: [],
  w_prime_balance: marked ? {cp_watts: 250, capacity_kj: 20, minimum_kj: 8, buckets: [20, 8]} : null,
 }}));
 await page.goto(baseURL + '/activities/31');
 const mark = page.getByRole('checkbox', {name: 'This was a race'});
 await expect(mark).toBeEnabled();
 await expect(page.getByText('Analysis from')).toBeVisible();
 await expect(page.getByLabel('Estimated W′ balance')).toHaveCount(0);
 await mark.click();
 await expect(page.getByText('Lowest balance 8 kJ')).toBeVisible();
});

test('a recording opened while the race mark saves is the one read again', async ({page}) => {
 // A FIT ride linked to Strava: it opens from the kept file, and Strava's recording is one click away.
 await stubRider(page, {...race, source: 'fit', strava_id: 9, is_race: false, race_type_suggestion: null,
  saved_recording: {filename: 'crit.fit', sha256: 'a', size_bytes: 2048, created_at: '2026-12-13T20:00:00Z'}} as Ride, []);
 let marked = false;
 let finishMark = () => {};
 let finishStrava = () => {};
 const markGate = new Promise<void>(resolve => { finishMark = resolve; });
 const stravaGate = new Promise<void>(resolve => { finishStrava = resolve; });
 const loads: string[] = [];
 await page.route('http://localhost:8000/api/activities/31/race/', async route => {
  await markGate;
  marked = true;
  await route.fulfill({json: {is_race: true, race_type: '', race_type_suggestion: null}});
 });
 await page.route('http://localhost:8000/api/activities/31/timeline/', async route => {
  const source = route.request().postData()?.includes('strava') ? 'strava' : 'saved';
  const race = marked;
  loads.push(source);
  // The first Strava read starts before the mark is saved and ends after it.
  if (source === 'strava' && !race) await stravaGate;
  await route.fulfill({json: {
   elapsed_seconds: 60, bucket_seconds: 1, series: {power: [{average: 200, min: 200, max: 200}]}, route: [],
   intervals: [], lap_starts: [], lap_ranges: [], workout_name: null, best_efforts: {}, highlights: [],
   w_prime_balance: race ? {cp_watts: 250, capacity_kj: 20, minimum_kj: source === 'strava' ? 7 : 8, buckets: [20, 7]} : null,
  }});
 });
 await page.goto(baseURL + '/activities/31');
 const mark = page.getByRole('checkbox', {name: 'This was a race'});
 await expect(page.getByText('Your saved FIT file')).toBeVisible();
 await expect(mark).toBeEnabled();
 await mark.click();
 await page.getByRole('button', {name: 'Use Strava instead'}).click();
 await expect.poll(() => loads).toEqual(['saved', 'strava']);
 finishMark();
 await expect(mark).toBeChecked();
 finishStrava();
 await expect(page.getByText('Lowest balance 7 kJ')).toBeVisible();
 await expect(page.getByText('Strava streams')).toBeVisible();
 expect(loads).toEqual(['saved', 'strava', 'strava']);
});

test('unmarking a race reads the open analysis again, so W′ balance goes away @smoke', async ({page}) => {
 await stubRider(page, {...race, source: 'fit', is_race: true, race_type: 'criterium', race_type_suggestion: null,
  saved_recording: {filename: 'crit.fit', sha256: 'a', size_bytes: 2048, created_at: '2026-12-13T20:00:00Z'}} as Ride, []);
 let marked = true;
 let releaseReload = () => {};
 const reloadGate = new Promise<void>(resolve => { releaseReload = resolve; });
 const bodies: {is_race: boolean}[] = [];
 let loads = 0;
 await page.route('http://localhost:8000/api/activities/31/race/', async route => {
  const body = route.request().postDataJSON() as {is_race: boolean};
  bodies.push(body);
  marked = body.is_race;
  await route.fulfill({json: {is_race: body.is_race, race_type: '', race_type_suggestion: null}});
 });
 await page.route('http://localhost:8000/api/activities/31/timeline/', async route => {
  loads += 1;
  if (loads > 1) await reloadGate;
  await route.fulfill({json: {
   elapsed_seconds: 60, bucket_seconds: 1, series: {power: [{average: 200, min: 200, max: 200}]}, route: [],
   intervals: [], lap_starts: [], lap_ranges: [], workout_name: null, best_efforts: {}, highlights: [],
   w_prime_balance: marked ? {cp_watts: 250, capacity_kj: 20, minimum_kj: 8, buckets: [20, 8]} : null,
  }});
 });
 await page.goto(baseURL + '/activities/31');
 const mark = page.getByRole('checkbox', {name: 'This was a race'});
 await expect(mark).toBeChecked();
 await expect(mark).toBeEnabled();
 await expect(page.getByText('Lowest balance 8 kJ')).toBeVisible();
 await expect(page.getByLabel('Race type')).toHaveValue('criterium');
 expect(loads).toBe(1);

 await mark.click();
 const loading = page.getByRole('status').filter({hasText: 'Loading ride samples'});
 await expect(loading).toBeVisible();
 await expect(mark).toBeDisabled();
 await expect(mark).not.toBeChecked();
 await expect(page.getByLabel('Race type')).toHaveCount(0);
 releaseReload();
 await expect(loading).toHaveCount(0);
 await expect(mark).toBeEnabled();
 await expect(page.getByLabel('Estimated W′ balance')).toHaveCount(0);
 expect(bodies).toEqual([{is_race: false}]);
 expect(loads).toBe(2);
});

test('a refused race mark leaves the open analysis alone', async ({page}) => {
 await stubRider(page, {...race, source: 'fit', is_race: false, race_type_suggestion: null,
  saved_recording: {filename: 'crit.fit', sha256: 'a', size_bytes: 2048, created_at: '2026-12-13T20:00:00Z'}} as Ride, []);
 let loads = 0;
 await page.route('http://localhost:8000/api/activities/31/race/', route => route.fulfill({
  status: 400,
  json: {detail: 'This ride came from Strava. Mark it as a race there and it updates here.'},
 }));
 await page.route('http://localhost:8000/api/activities/31/timeline/', route => {
  loads += 1;
  return route.fulfill({json: {
   elapsed_seconds: 60, bucket_seconds: 1, series: {power: [{average: 200, min: 200, max: 200}]}, route: [],
   intervals: [], lap_starts: [], lap_ranges: [], workout_name: null, best_efforts: {}, highlights: [],
   w_prime_balance: null,
  }});
 });
 await page.goto(baseURL + '/activities/31');
 const mark = page.getByRole('checkbox', {name: 'This was a race'});
 await expect(mark).toBeEnabled();
 await expect(page.getByText('Analysis from')).toBeVisible();
 const loaded = loads;
 await mark.click();
 await expect(page.getByRole('alert').filter({hasText: 'Mark it as a race there'})).toHaveText(
  'This ride came from Strava. Mark it as a race there and it updates here.');
 await expect(mark).not.toBeChecked();
 await expect(mark).toBeEnabled();
 await expect(page.getByLabel('Estimated W′ balance')).toHaveCount(0);
 expect(loads).toBe(loaded);
});

test('an e-bike ride recorded in a FIT file can be marked as a race', async ({page}) => {
 await stubRider(page, {...race, source: 'fit', sport_type: 'EBikeRide', is_race: false, race_type_suggestion: null}, []);
 const bodies: {is_race: boolean}[] = [];
 await page.route('http://localhost:8000/api/activities/31/race/', async route => {
  bodies.push(route.request().postDataJSON());
  await route.fulfill({json: {is_race: true, race_type: '', race_type_suggestion: null}});
 });
 await page.goto(baseURL + '/activities/31');
 const mark = page.getByRole('checkbox', {name: 'This was a race'});
 const label = page.locator('label.ride-race-mark');
 await expect(mark).toBeEnabled();
 await expect(mark).not.toBeChecked();
 await expect(label).toBeVisible();
 const box = await label.boundingBox();
 expect(box?.height).toBeGreaterThanOrEqual(24);
 await mark.click();
 await expect(mark).toBeChecked();
 await expect(page.getByLabel('Race type')).toHaveValue('');
 expect(bodies).toEqual([{is_race: true}]);
});

test('a ride from Strava has no race checkbox, since Strava decides', async ({page}) => {
 await stubRider(page, race, []);
 await page.goto(baseURL + '/activities/31');
 await expect(page.getByLabel('Race type')).toBeVisible();
 await expect(page.getByRole('checkbox', {name: 'This was a race'})).toHaveCount(0);
});

test('a Wahoo ride is marked as a race, one save at a time, and the request sets only that @smoke', async ({page}) => {
 await stubRider(page, {...race, source: 'wahoo', is_race: false, race_type_suggestion: null}, []);
 const bodies: {is_race: boolean}[] = [];
 let release: () => void = () => {};
 const gate = new Promise<void>(resolve => { release = resolve; });
 await page.route('http://localhost:8000/api/activities/31/race/', async route => {
  bodies.push(route.request().postDataJSON());
  await gate;
  await route.fulfill({json: {is_race: true, race_type: '', race_type_suggestion: race.race_type_suggestion}});
 });
 await page.goto(baseURL + '/activities/31');
 const mark = page.getByRole('checkbox', {name: 'This was a race'});
 await expect(mark).toBeEnabled();
 await expect(mark).not.toBeChecked();
 await mark.click();
 await expect(mark).toBeDisabled();
 await expect.poll(() => bodies).toEqual([{is_race: true}]);
 release();
 await expect(mark).toBeChecked();
 await expect(mark).toBeEnabled();
 await expect(page.getByRole('button', {name: 'Use Gravel'})).toBeVisible();
});

test('a FIT ride that Strava also lists can still be marked here', async ({page}) => {
 await stubRider(page, {...race, source: 'fit', strava_id: 8, is_race: false, race_type_suggestion: null}, []);
 await page.goto(baseURL + '/activities/31');
 await expect(page.getByRole('heading', {name: 'Unbound'})).toBeVisible();
 await expect(page.getByRole('checkbox', {name: 'This was a race'})).toBeVisible();
 await expect(page.getByLabel('Race type')).toHaveCount(0);
});

test('a run has no race checkbox', async ({page}) => {
 await stubRider(page, {...race, source: 'fit', sport_type: 'Run', is_race: false, race_type_suggestion: null}, []);
 await page.goto(baseURL + '/activities/31');
 await expect(page.getByRole('heading', {name: 'Unbound'})).toBeVisible();
 await expect(page.getByRole('checkbox', {name: 'This was a race'})).toHaveCount(0);
 await expect(page.getByLabel('Race type')).toHaveCount(0);
});

test('unmarking a race clears its type and sends only whether it was a race', async ({page}) => {
 await stubRider(page, {...race, source: 'fit', is_race: true, race_type: 'criterium', race_type_suggestion: null}, []);
 const bodies: unknown[] = [];
 await page.route('http://localhost:8000/api/activities/31/race/', async route => {
  const body = route.request().postDataJSON() as {is_race: boolean};
  bodies.push(body);
  await route.fulfill({json: {
   is_race: body.is_race, race_type: '',
   race_type_suggestion: body.is_race ? race.race_type_suggestion : null,
  }});
 });
 await page.goto(baseURL + '/activities/31');
 const mark = page.getByRole('checkbox', {name: 'This was a race'});
 await expect(mark).toBeChecked();
 await expect(page.getByLabel('Race type')).toHaveValue('criterium');
 await mark.click();
 await expect(mark).not.toBeChecked();
 await expect(page.getByLabel('Race type')).toHaveCount(0);
 await mark.click();
 await expect(page.getByLabel('Race type')).toHaveValue('');
 await expect(page.getByRole('button', {name: 'Use Gravel'})).toBeVisible();
 expect(bodies).toEqual([{is_race: false}, {is_race: true}]);
});

test('the race checkbox stays off until the open analysis finishes loading', async ({page}) => {
 await stubRider(page, {...race, source: 'fit', is_race: false, race_type_suggestion: null,
  saved_recording: {filename: 'crit.fit', sha256: 'a', size_bytes: 2048, created_at: '2026-12-13T20:00:00Z'}} as Ride, []);
 let release: () => void = () => {};
 const gate = new Promise<void>(resolve => { release = resolve; });
 await page.route('http://localhost:8000/api/activities/31/timeline/', async route => {
  await gate;
  await route.fulfill({json: {
   elapsed_seconds: 60, bucket_seconds: 1, series: {power: [{average: 200, min: 200, max: 200}]}, route: [],
   intervals: [], lap_starts: [], lap_ranges: [], workout_name: null, best_efforts: {}, highlights: [],
   w_prime_balance: null,
  }});
 });
 await page.goto(baseURL + '/activities/31');
 const mark = page.getByRole('checkbox', {name: 'This was a race'});
 await expect(page.getByRole('status').filter({hasText: 'Loading ride samples'})).toBeVisible();
 await expect(mark).toBeDisabled();
 release();
 await expect(page.getByRole('status').filter({hasText: 'Loading ride samples'})).toHaveCount(0);
 await expect(mark).toBeEnabled();
 await expect(mark).not.toBeChecked();
});

test('a coach reads the race type and cannot change it', async ({page}) => {
 await page.route('http://localhost:8000/**', async route => {
  const pathname = new URL(route.request().url()).pathname;
  if (pathname.endsWith('/auth/session/')) {
   await route.fulfill({json: {user: {email: 'coach@example.com', username: 'coach', email_verified: true}, csrf_token: 'test'}});
   return;
  }
  if (/^\/api\/coach\/athletes\/11\/rides\/31\/?$/.test(pathname)) {
   await route.fulfill({json: {...race, source: 'fit', race_type: 'criterium', race_type_suggestion: undefined}});
   return;
  }
  if (pathname.endsWith('/timeline/')) {
   await route.fulfill({status: 404, json: {detail: 'No stream for this ride.'}});
   return;
  }
  const body = pathname.includes('/dashboard/') ? {...dashboard, athlete: {...dashboard.athlete, id: 3, name: 'Coach Kim', role: 'coach'}}
   : pathname.includes('/activities/') || pathname.includes('/workouts/') ? []
   : pathname.includes('/strava/status/') ? {connected: false}
   : {};
  await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
 });
 await page.goto(baseURL + '/coaching/11/rides/31');
 await expect(page.getByText('Race type Criterium')).toBeVisible();
 await expect(page.getByRole('combobox', {name: 'Race type'})).toHaveCount(0);
 await expect(page.getByRole('checkbox', {name: 'This was a race'})).toHaveCount(0);
});
