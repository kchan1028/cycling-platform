// @covers frontend/src/components/RecordedRideIntervals.tsx
// @covers frontend/src/components/RideRacePacingReview.tsx
// @covers frontend/src/components/RideTimelineCompare.tsx
// @covers frontend/src/components/RideTimeline.tsx
// @covers frontend/src/components/RouteCoverage.tsx
// @covers frontend/src/components/RideSensorCorrections.tsx
// @covers frontend/src/utils/rideDistance.ts
// @covers frontend/src/pages/RideAnalysis.tsx
// @covers frontend/src/pages/rideAnalysis.css
// @covers frontend/src/api/rideAnalysis.ts
import {expect, test, type Locator, type Page, type Route} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const TIMEZONE = 'America/Los_Angeles';
process.env.TZ = TIMEZONE;
test.use({locale: 'en-US', timezoneId: TIMEZONE});

const frontendDir = path.resolve(process.cwd(), 'frontend');
const dashboard = {
 athlete: {id: 7, name: 'Demo Athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete', timezone: TIMEZONE, distance_unit: 'km'},
 state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [], announcements: [],
};

type Bucket = {average: number; low: number; high: number} | null;

let devServer: ChildProcess | undefined;
let baseURL = '';

function freePort(): Promise<number> {
 return new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
   const address = server.address();
   if (!address || typeof address === 'string') { server.close(); reject(new Error('No port')); return; }
   const {port} = address;
   server.close(error => error ? reject(error) : resolve(port));
  });
 });
}

async function startVite(): Promise<void> {
 const port = await freePort();
 const url = `http://127.0.0.1:${port}`;
 let log = '';
 const child = spawn(process.execPath, [path.join(frontendDir, 'node_modules/vite/bin/vite.js'),
  '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
 {cwd: frontendDir, stdio: ['ignore', 'pipe', 'pipe'], env: {...process.env, BROWSER: 'none'}});
 child.stdout?.on('data', chunk => { log += chunk; });
 child.stderr?.on('data', chunk => { log += chunk; });
 const deadline = Date.now() + 20_000;
 while (Date.now() < deadline) {
  if (child.exitCode != null) throw new Error(`Vite exited early\n${log}`);
  try {
   if ((await fetch(url)).ok) { devServer = child; baseURL = url; return; }
  } catch {
   // Not accepting connections yet.
  }
  await new Promise(resolve => setTimeout(resolve, 200));
 }
 child.kill('SIGTERM');
 throw new Error(`Vite did not start\n${log}`);
}

async function json(route: Route, status: number, body: unknown) {
 await route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body)});
}

function activity(id: number, name: string) {
 return {
  id, name, source: 'strava', sport_type: 'Ride', strava_id: 8000 + id, started_at: '2026-12-09T20:00:00.000Z',
  duration_seconds: 90, distance_km: 5, elevation_m: 20, normalized_power: 210, avg_power: 190, avg_hr: 145,
  avg_cadence: 88, training_load: 20, description: '', rpe: null, rider_comment: '', coach_feedback: [],
 };
}

function timeline(series: Record<string, Bucket[]>, bucketSeconds = 1, elapsed = bucketSeconds * Math.max(1, ...Object.values(series).map(points => points.length))) {
 return {elapsed_seconds: elapsed, bucket_seconds: bucketSeconds, series, intervals: [], interval_note: null, workout_name: null, best_efforts: {}};
}

const openRide = timeline({
 power: [{average: 200, low: 180, high: 220}],
 heart_rate: [{average: 150, low: 140, high: 160}],
 cadence: [{average: 90, low: 85, high: 95}],
}, 1, 90);

const pastRides = [
 {id: 39, name: 'Trainer spin', date: '2026-11-20', duration_seconds: 3600, is_indoor: true},
 {id: 40, name: 'Hill repeats', date: '2026-12-01', duration_seconds: 5400, is_indoor: false},
 {id: 41, name: 'Speed only', date: '2026-12-08', duration_seconds: 90, is_indoor: null},
 {id: 42, name: 'Broken file', date: '2026-12-02', duration_seconds: 120, is_indoor: false},
];

// Six rides that share power, one that shares nothing, and one Strava refuses. Activity 53 only.
const cacheProbeRides = [
 {id: 60, name: 'Cache one', date: '2026-11-01', duration_seconds: 90, is_indoor: false},
 {id: 61, name: 'Cache two', date: '2026-11-02', duration_seconds: 90, is_indoor: false},
 {id: 62, name: 'Cache three', date: '2026-11-03', duration_seconds: 90, is_indoor: false},
 {id: 63, name: 'Cache four', date: '2026-11-04', duration_seconds: 90, is_indoor: false},
 {id: 64, name: 'Cache five', date: '2026-11-05', duration_seconds: 90, is_indoor: false},
 {id: 65, name: 'Cache six', date: '2026-11-06', duration_seconds: 90, is_indoor: false},
 {id: 66, name: 'Indoor spin', date: '2026-11-07', duration_seconds: 90, is_indoor: true},
 {id: 67, name: 'Missing file', date: '2026-11-08', duration_seconds: 90, is_indoor: false},
];

const compared: Record<number, {status: number; body: unknown}> = {
 39: {status: 200, body: timeline({power: [{average: 111, low: 100, high: 120}]})},
 40: {status: 200, body: timeline({
  power: [{average: 410.2, low: 400, high: 420}, null, {average: 250.4, low: 240, high: 260}],
  heart_rate: [{average: 95.2, low: 90, high: 100}, {average: 110, low: 100, high: 120}, {average: 130, low: 120, high: 140}],
  speed: [{average: 9, low: 8, high: 10}, null, {average: 8, low: 7, high: 9}],
 }, 30, 90)},
 41: {status: 200, body: timeline({speed: [{average: 12, low: 10, high: 14}]})},
 42: {status: 400, body: {detail: 'Strava is unavailable.'}},
 60: {status: 200, body: timeline({power: [{average: 160, low: 150, high: 170}]})},
 61: {status: 200, body: timeline({power: [{average: 161, low: 150, high: 170}]})},
 62: {status: 200, body: timeline({power: [{average: 162, low: 150, high: 170}]})},
 63: {status: 200, body: timeline({power: [{average: 163, low: 150, high: 170}]})},
 64: {status: 200, body: timeline({power: [{average: 164, low: 150, high: 170}]})},
 65: {status: 200, body: timeline({power: [{average: 165, low: 150, high: 170}]})},
 66: {status: 200, body: timeline({speed: [{average: 12, low: 10, high: 14}]})},
 67: {status: 400, body: {detail: 'Strava is unavailable.'}},
};

const value = (reading: number) => ({average: reading, low: reading, high: reading});
const routeDistance = {
 end_metres: 4000, bucket_metres: 1000, coverage: [true, false, true, true],
 series: {power: [value(190), null, value(210), value(240)]},
};
const earlierDistance = {
 end_metres: 3000, bucket_metres: 500, coverage: [true, true, false, false, true, true],
 series: {power: [value(250), value(250), null, null, value(270), value(270)]},
};

// The earlier ride's response can be held so a test can switch away before it arrives.
async function install(page: Page, mode: 'athlete' | 'coach', hold?: (id: number) => Promise<void> | null) {
 const calls: string[] = [];
 const posts: {path: string; body: string}[] = [];
 await page.route('http://localhost:8000/**', async route => {
  const request = route.request();
  const pathname = new URL(request.url()).pathname;
  calls.push(`${request.method()} ${pathname}`);
  if (pathname.endsWith('/auth/session/')) {
   const user = mode === 'coach'
    ? {email: 'coach@example.com', username: 'coach', email_verified: true}
    : {email: 'rider@example.com', username: 'rider', email_verified: true};
   return json(route, 200, {user, csrf_token: 'test'});
  }
  const past = pathname.match(/^\/api\/activities\/(\d+)\/past-rides\/$/);
  if (past) {
   expect(request.method()).toBe('GET');
   if (mode === 'coach') {
    return json(route, 200, [{id: 1, name: 'Should not show', date: '2026-12-01', duration_seconds: 60, is_indoor: false}]);
   }
   const id = Number(past[1]);
   if (id === 52) return json(route, 500, {detail: 'past rides down'});
   if (id === 51) return json(route, 200, []);
   if (id === 53) return json(route, 200, cacheProbeRides);
   if (id === 54 && new URL(request.url()).searchParams.get('same_route') === '1') return json(route, 200, [
    {...pastRides[1], has_strava: false}, {...pastRides[0], has_strava: true},
   ]);
   if (id === 55 && new URL(request.url()).searchParams.get('same_route') === '1') return json(route, 200, [
    {...pastRides[1], has_strava: true},
   ]);
   return json(route, 200, pastRides);
  }
  // Activity 55 starts with no route; naming one on the page should reach the timeline's ride finder.
  if (pathname === '/api/activities/55/comparison-route/') {
   expect(request.method()).toBe('PUT');
   const label = String((request.postDataJSON() as {route_label: unknown}).route_label).trim();
   return json(route, 200, {
    workout: null, route: label ? {name: label, count: 2, recent: []} : null, route_options: label ? [label] : [],
   });
  }
  const samples = pathname.match(/^\/api\/(?:coach\/athletes\/11\/rides|activities)\/(\d+)\/timeline\/$/);
  if (samples) {
   expect(request.method()).toBe('POST');
   posts.push({path: pathname, body: request.postData() ?? ''});
   const id = Number(samples[1]);
   const pending = hold?.(id);
   if (pending) await pending;
   const routeReply = id === 54 ? {status: 200, body: {...openRide, distance: routeDistance}}
    : id === 40 && request.postData()?.includes('filename="old.fit"')
     ? {status: 200, body: {...openRide, distance: earlierDistance}} : undefined;
   const reply = routeReply ?? (id === 50 || id === 51 || id === 52 || id === 53 || id === 55 || (mode === 'coach' && id === 21) ? {status: 200, body: openRide}
    : compared[id] ?? {status: 404, body: {detail: 'No stream.'}});
   try {
    return await json(route, reply.status, reply.body);
   } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!/abort|closed|disposed/i.test(message)) throw error;
   }
   return;
  }
  const coachRide = pathname.match(/^\/api\/coach\/athletes\/11\/rides\/(\d+)\/$/);
  if (coachRide) return json(route, 200, {...activity(Number(coachRide[1]), 'Tempo'), coach_feedback: []});
  const one = pathname.match(/^\/api\/activities\/(\d+)\/$/);
  if (one) {
   const id = Number(one[1]);
   if (id === 54) return json(route, 200, {
    ...activity(id, 'River route'),
    repeat_sessions: {workout: null, route: {name: 'River loop', count: 3, recent: []}, route_options: ['River loop']},
   });
   if (id === 55) return json(route, 200, {
    ...activity(id, 'Unnamed route'), repeat_sessions: {workout: null, route: null, route_options: []},
   });
   const known = id === 50 || id === 51 || id === 52 || id === 53;
   const ride = id === 51 ? activity(51, 'Empty past') : id === 52 ? activity(52, 'Past failed') : id === 53 ? activity(53, 'Cache probe') : activity(50, 'River loop');
   return json(route, known ? 200 : 404, known ? ride : {detail: 'Not found.'});
  }
  const body = pathname.includes('/dashboard/')
   ? (mode === 'coach' ? {...dashboard, athlete: {...dashboard.athlete, id: 3, name: 'Coach Kim', role: 'coach'}} : dashboard)
   : pathname.includes('/strava/status/') ? {connected: false}
   : pathname === '/api/activities/' || pathname.includes('/workouts') || pathname.includes('/training-plans/') ? []
   : {};
  return json(route, 200, body);
 });
 return {calls, posts};
}

// Near-white pixels on a track's canvas: only the earlier ride's dashed line is drawn in that colour.
async function comparisonPixels(trackLocator: Locator) {
 return trackLocator.locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
  const context = canvas.getContext('2d');
  if (!context || !canvas.width || !canvas.height) return 0;
  const {data} = context.getImageData(0, 0, canvas.width, canvas.height);
  let count = 0;
  for (let index = 0; index < data.length; index += 4) {
   if (data[index] > 230 && data[index + 1] > 230 && data[index + 2] > 230 && data[index + 3] > 200) count++;
  }
  return count;
 });
}

function track(timeline: Locator, label: string) {
 // The inner locator must start at the page. A locator rooted at the timeline
 // region looks for that region inside each track and matches nothing.
 return timeline.locator('.ride-chart-track').filter({
  has: timeline.page().locator('strong', {hasText: new RegExp(`^${label}$`)}),
 });
}

async function nextPaint(page: Page) {
 await page.evaluate(() => new Promise(resolve => {
  requestAnimationFrame(() => requestAnimationFrame(() => resolve(undefined)));
 }));
}

async function scrub(timeline: Locator, seconds: number) {
 const slider = timeline.getByRole('slider', {name: 'Elapsed time'});
 await slider.fill(String(seconds));
 const remainder = String(seconds % 60).padStart(2, '0');
 await expect(slider).toHaveAttribute('aria-valuetext', `${Math.floor(seconds / 60)}:${remainder}`);
}

test.beforeAll(async () => { await startVite(); });
test.afterAll(() => { devServer?.kill('SIGTERM'); });

test('lays an earlier ride over the timeline by elapsed time, then clears it @smoke', async ({page}) => {
 let release = () => {};
 let gate: Promise<void> | null = null;
 const {calls, posts} = await install(page, 'athlete', id => id === 40 ? gate : null);
 await page.goto(baseURL + '/activities/50');
 const timeline = page.getByRole('region', {name: 'Ride timeline'});
 const picker = timeline.locator('.ride-chart-compare');
 const earlier = picker.getByRole('combobox', {name: 'Compare with an earlier ride'});
 const status = picker.locator('p');
 await expect(earlier).toBeVisible();
 await expect(earlier.locator('option')).toHaveText([
  'None',
  'Trainer spin · Nov 20 · 1:00:00 · indoor',
  'Hill repeats · Dec 1 · 1:30:00',
  'Speed only · Dec 8 · 1:30',
  'Broken file · Dec 2 · 2:00',
 ]);
 await expect(status).toHaveAttribute('aria-live', 'polite');
 await expect(timeline.getByRole('button', {name: 'Power', exact: true})).toHaveAttribute('aria-pressed', 'true');

 gate = new Promise(resolve => { release = () => { resolve(); gate = null; }; });
 try {
  await earlier.selectOption('40');
  await expect(status).toHaveText('Loading Hill repeats…');
  await expect(timeline.locator('.ride-chart-compare-value')).toHaveCount(0);
  await expect(track(timeline, 'Power').locator('.ride-chart-value')).toHaveText('200 W');
 } finally {
  release();
 }

 const power = track(timeline, 'Power');
 const heart = track(timeline, 'Heart rate');
 await expect(status).toHaveText('Dashed line: Hill repeats, aligned by elapsed time.');
 await expect(earlier).toHaveValue('40');
 await expect(power.locator('.ride-chart-value')).toHaveText('200 W');
 await expect(power.locator('span').first()).toHaveText('0 W – 411 W');
 await expect(power.locator('.ride-chart-compare-value')).toHaveText('Hill repeats, Dec 1: 410 W');
 await expect(heart.locator('span').first()).toHaveText('95 bpm – 160 bpm');
 await expect(heart.locator('.ride-chart-compare-value')).toHaveText('Hill repeats, Dec 1: 95 bpm');
 await expect(track(timeline, 'Cadence').locator('.ride-chart-compare-value')).toHaveCount(0);
 // The dashed trace itself is drawn on the tracks both rides recorded, and only there.
 await nextPaint(page);
 await expect.poll(() => comparisonPixels(power)).toBeGreaterThan(0);
 await expect.poll(() => comparisonPixels(heart)).toBeGreaterThan(0);
 expect(await comparisonPixels(track(timeline, 'Cadence'))).toBe(0);
 await expect(timeline.getByRole('button', {name: 'Speed', exact: true})).toHaveCount(0);

 await scrub(timeline, 30);
 await expect(power.locator('.ride-chart-compare-value')).toHaveText('Hill repeats, Dec 1: —');
 await expect(heart.locator('.ride-chart-compare-value')).toHaveText('Hill repeats, Dec 1: 110 bpm');
 await expect(power.locator('.ride-chart-value')).toHaveText('200 W');
 await scrub(timeline, 60);
 await expect(power.locator('.ride-chart-compare-value')).toHaveText('Hill repeats, Dec 1: 250 W');
 await expect(heart.locator('.ride-chart-compare-value')).toHaveText('Hill repeats, Dec 1: 130 bpm');
 await scrub(timeline, 90);
 await expect(power.locator('.ride-chart-compare-value')).toHaveText('Hill repeats, Dec 1: —');

 await earlier.selectOption('');
 await expect(earlier).toHaveValue('');
 await expect(status).toHaveText('');
 await expect(timeline.locator('.ride-chart-compare-value')).toHaveCount(0);
 await expect(power.locator('span').first()).toHaveText('0 W – 220 W');
 await expect(heart.locator('span').first()).toHaveText('140 bpm – 160 bpm');
 await nextPaint(page);
 await expect.poll(() => comparisonPixels(power)).toBe(0);
 await expect.poll(() => comparisonPixels(heart)).toBe(0);

 // Choosing the same ride again draws it from the page's cache: Strava isn't asked a second time.
 await earlier.selectOption('40');
 await expect(status).toHaveText('Dashed line: Hill repeats, aligned by elapsed time.');
 await expect(power.locator('.ride-chart-compare-value')).toHaveText(/^Hill repeats, Dec 1: /);
 await earlier.selectOption('');

 const hill = posts.find(post => post.path === '/api/activities/40/timeline/');
 expect(hill?.body).toContain('name="source"');
 expect(hill?.body).toContain('strava');
 expect(calls.filter(call => call === 'GET /api/activities/50/past-rides/')).toEqual(['GET /api/activities/50/past-rides/']);
 expect(calls.filter(call => call === 'POST /api/activities/40/timeline/')).toHaveLength(1);
});

test('says when an earlier ride shares no sensor or its timeline will not load', async ({page}) => {
 const {posts} = await install(page, 'athlete');
 await page.goto(baseURL + '/activities/50');
 const timeline = page.getByRole('region', {name: 'Ride timeline'});
 const picker = timeline.locator('.ride-chart-compare');
 const earlier = picker.getByRole('combobox', {name: 'Compare with an earlier ride'});
 const status = picker.locator('p');
 await expect(earlier).toBeVisible();

 await earlier.selectOption('41');
 await expect(status).toHaveText('Speed only recorded none of the same sensors as this ride, so there is nothing to lay over it.');
 await expect(timeline.locator('.ride-chart-compare-value')).toHaveCount(0);
 await expect(track(timeline, 'Power').locator('span').first()).toHaveText('0 W – 220 W');
 await expect(timeline.getByRole('button', {name: 'Speed', exact: true})).toHaveCount(0);
 expect(posts.some(post => post.path === '/api/activities/41/timeline/')).toBe(true);

 await earlier.selectOption('42');
 await expect(status).toHaveText('Couldn’t load Broken file: Strava is unavailable.');
 await expect(timeline.locator('.ride-chart-compare-value')).toHaveCount(0);
 await expect(track(timeline, 'Power').locator('.ride-chart-value')).toHaveText('200 W');
 expect(posts.filter(post => post.path === '/api/activities/42/timeline/')).toHaveLength(1);
});

test('hides the comparison picker when there is no earlier ride or the list fails', async ({page}) => {
 await install(page, 'athlete');
 const empty = page.waitForResponse(response => response.url().includes('/activities/51/past-rides/'));
 await page.goto(baseURL + '/activities/51');
 expect((await empty).ok()).toBe(true);
 const timeline = page.getByRole('region', {name: 'Ride timeline'});
 await expect(timeline.getByRole('slider', {name: 'Elapsed time'})).toBeVisible();
 await nextPaint(page);
 await expect(timeline.locator('.ride-chart-compare')).toHaveCount(0);
 await expect(timeline.getByText('200 W', {exact: true})).toBeVisible();

 const failed = page.waitForResponse(response => response.url().includes('/activities/52/past-rides/'));
 await page.goto(baseURL + '/activities/52');
 expect((await failed).status()).toBe(500);
 await expect(page.getByRole('heading', {name: 'Past failed', level: 1})).toBeVisible();
 await nextPaint(page);
 await expect(page.getByRole('region', {name: 'Ride timeline'}).locator('select')).toHaveCount(0);
 await expect(page.getByText('past rides down')).toHaveCount(0);
 await expect(page.getByRole('region', {name: 'Ride timeline'}).getByText('200 W', {exact: true})).toBeVisible();
});

test('a coach sees the timeline without a picker and does not ask for earlier rides @smoke', async ({page}) => {
 const {calls} = await install(page, 'coach');
 await page.goto(baseURL + '/coaching/11/rides/21');
 const timeline = page.getByRole('region', {name: 'Ride timeline'});
 await expect(timeline.getByRole('slider', {name: 'Elapsed time'})).toBeVisible();
 await expect(timeline.getByText('200 W', {exact: true})).toBeVisible();
 const asked = await page.waitForRequest(request => request.url().includes('/past-rides/'), {timeout: 750})
  .then(() => true, () => false);
 expect(asked).toBe(false);
 expect(calls.filter(call => call.includes('past-rides'))).toEqual([]);
 expect(calls.filter(call => call.includes('/api/activities/21'))).toEqual([]);
 await expect(timeline.locator('.ride-chart-compare')).toHaveCount(0);
 await expect(page.getByText('Should not show')).toHaveCount(0);
 expect(calls).toContain('POST /api/coach/athletes/11/rides/21/timeline/');
});

test('a slower earlier ride does not replace the one the rider switched to', async ({page}) => {
 let release = () => {};
 let gate: Promise<void> | null = null;
 const {posts} = await install(page, 'athlete', id => id === 40 ? gate : null);
 await page.goto(baseURL + '/activities/50');
 const timeline = page.getByRole('region', {name: 'Ride timeline'});
 const picker = timeline.locator('.ride-chart-compare');
 const earlier = picker.getByRole('combobox', {name: 'Compare with an earlier ride'});
 const status = picker.locator('p');
 await expect(earlier).toBeVisible();

 let settled: Promise<void> = Promise.resolve();
 gate = new Promise(resolve => { release = () => { resolve(); gate = null; }; });
 try {
  await earlier.selectOption('40');
  await expect(status).toHaveText('Loading Hill repeats…');
  // The held Hill repeats request settles (aborted or answered) at some point after this;
  // listen now so the checks below run only once it has.
  settled = Promise.race([
   page.waitForEvent('requestfinished', request => request.url().includes('/activities/40/timeline/')),
   page.waitForEvent('requestfailed', request => request.url().includes('/activities/40/timeline/')),
  ]).then(() => undefined);
  await earlier.selectOption('39');
  await expect(status).toHaveText('Dashed line: Trainer spin, aligned by elapsed time.');
  await expect(track(timeline, 'Power').locator('.ride-chart-compare-value')).toHaveText('Trainer spin, Nov 20: 111 W');
  await expect(track(timeline, 'Heart rate').locator('.ride-chart-compare-value')).toHaveCount(0);
 } finally {
  release();
 }
 // The stale response has been handled before the page is checked.
 await settled;
 await nextPaint(page);
 await expect(status).toHaveText('Dashed line: Trainer spin, aligned by elapsed time.');
 await expect(track(timeline, 'Power').locator('.ride-chart-compare-value')).toHaveText('Trainer spin, Nov 20: 111 W');
 await expect(page.getByText(/Couldn.t load Hill repeats/)).toHaveCount(0);
 // The superseded Hill repeats request is aborted when the rider switches, sometimes before the mock
 // records it, so it shows at most once; it is never sent again.
 expect(posts.filter(post => post.path === '/api/activities/40/timeline/').length).toBeLessThanOrEqual(1);
 expect(posts.filter(post => post.path === '/api/activities/39/timeline/')).toHaveLength(1);
});

function timelinePosts(posts: {path: string}[], id: string) {
 return posts.filter(post => post.path === `/api/activities/${id}/timeline/`);
}

test('keeps five earlier-ride timelines and fetches again only after one is dropped @smoke', async ({page}) => {
 const {posts} = await install(page, 'athlete');
 await page.goto(baseURL + '/activities/53');
 const timeline = page.getByRole('region', {name: 'Ride timeline'});
 const picker = timeline.locator('.ride-chart-compare');
 const earlier = picker.getByRole('combobox', {name: 'Compare with an earlier ride'});
 const status = picker.locator('p');
 const power = track(timeline, 'Power');
 await expect(earlier).toBeVisible();
 await expect(earlier.locator('option')).toHaveCount(9);

 const five = [
  {id: '60', name: 'Cache one', label: 'Cache one, Nov 1: 160 W'},
  {id: '61', name: 'Cache two', label: 'Cache two, Nov 2: 161 W'},
  {id: '62', name: 'Cache three', label: 'Cache three, Nov 3: 162 W'},
  {id: '63', name: 'Cache four', label: 'Cache four, Nov 4: 163 W'},
  {id: '64', name: 'Cache five', label: 'Cache five, Nov 5: 164 W'},
 ];
 for (const ride of five) {
  await earlier.selectOption(ride.id);
  await expect(status).toHaveText(`Dashed line: ${ride.name}, aligned by elapsed time.`);
  await expect(power.locator('.ride-chart-compare-value')).toHaveText(ride.label);
  expect(timelinePosts(posts, ride.id)).toHaveLength(1);
 }

 // Using the oldest again makes it the newest, so the sixth ride drops Cache two, not Cache one.
 await earlier.selectOption('60');
 await expect(status).toHaveText('Dashed line: Cache one, aligned by elapsed time.');
 await expect(power.locator('.ride-chart-compare-value')).toHaveText('Cache one, Nov 1: 160 W');
 expect(timelinePosts(posts, '60')).toHaveLength(1);

 await earlier.selectOption('65');
 await expect(status).toHaveText('Dashed line: Cache six, aligned by elapsed time.');
 await expect(power.locator('.ride-chart-compare-value')).toHaveText('Cache six, Nov 6: 165 W');
 expect(timelinePosts(posts, '65')).toHaveLength(1);

 for (const ride of [five[0], five[2], five[3], five[4]]) {
  await earlier.selectOption(ride.id);
  await expect(status).toHaveText(`Dashed line: ${ride.name}, aligned by elapsed time.`);
  await expect(power.locator('.ride-chart-compare-value')).toHaveText(ride.label);
  expect(timelinePosts(posts, ride.id)).toHaveLength(1);
 }

 await earlier.selectOption('61');
 await expect(status).toHaveText('Dashed line: Cache two, aligned by elapsed time.');
 await expect(power.locator('.ride-chart-compare-value')).toHaveText('Cache two, Nov 2: 161 W');
 expect(timelinePosts(posts, '61')).toHaveLength(2);
 expect(timelinePosts(posts, '65')).toHaveLength(1);

 // A timeline with nothing to lay over is still kept, so the second pick does not ask Strava.
 await earlier.selectOption('66');
 await expect(status).toHaveText('Indoor spin recorded none of the same sensors as this ride, so there is nothing to lay over it.');
 await expect(timeline.locator('.ride-chart-compare-value')).toHaveCount(0);
 expect(timelinePosts(posts, '66')).toHaveLength(1);
 await earlier.selectOption('62');
 await expect(status).toHaveText('Dashed line: Cache three, aligned by elapsed time.');
 expect(timelinePosts(posts, '62')).toHaveLength(1);
 await earlier.selectOption('66');
 await expect(status).toHaveText('Indoor spin recorded none of the same sensors as this ride, so there is nothing to lay over it.');
 expect(timelinePosts(posts, '66')).toHaveLength(1);

 // A failed load is not kept: choosing it again asks Strava a second time.
 await earlier.selectOption('67');
 await expect(status).toHaveText('Couldn’t load Missing file: Strava is unavailable.');
 await expect(timeline.locator('.ride-chart-compare-value')).toHaveCount(0);
 expect(timelinePosts(posts, '67')).toHaveLength(1);
 await earlier.selectOption('62');
 await expect(status).toHaveText('Dashed line: Cache three, aligned by elapsed time.');
 await expect(power.locator('.ride-chart-compare-value')).toHaveText('Cache three, Nov 3: 162 W');
 expect(timelinePosts(posts, '62')).toHaveLength(1);
 await earlier.selectOption('67');
 await expect(status).toHaveText('Couldn’t load Missing file: Strava is unavailable.');
 expect(timelinePosts(posts, '67')).toHaveLength(2);
});

test('aligns a FIT route repeat by recorded distance and keeps its gaps and shorter ending @smoke', async ({page}) => {
 const {posts} = await install(page, 'athlete');
 await page.goto(baseURL + '/activities/54');
 const timeline = page.getByRole('region', {name: 'Ride timeline'});
 await timeline.getByRole('combobox', {name: 'Find a ride'}).selectOption('route');
 const picker = timeline.getByRole('combobox', {name: 'Compare with an earlier ride'});
 await expect(picker.locator('option')).toHaveCount(3);
 await picker.selectOption('40');
 await timeline.getByLabel('Original FIT file for Hill repeats').setInputFiles({
  name: 'old.fit', mimeType: 'application/octet-stream', buffer: Buffer.from('mocked FIT recording'),
 });
 await timeline.getByRole('button', {name: 'Load comparison FIT'}).click();
 const axis = timeline.getByRole('group', {name: 'Timeline axis'});
 await expect(axis.getByRole('button', {name: 'Distance'})).toHaveAttribute('aria-pressed', 'true');
 expect(posts.find(post => post.path === '/api/activities/40/timeline/')?.body).toContain('filename="old.fit"');
 const coverage = timeline.getByRole('region', {name: 'Recorded distance coverage'});
 await expect(coverage.getByText('Both rides · 2 km')).toBeVisible();
 await expect(coverage.getByText('Distance gap · 1 km')).toBeVisible();
 await expect(coverage.getByText('This ride only · 1 km')).toBeVisible();
 const slider = timeline.getByRole('slider', {name: 'Recorded distance'});
 const power = track(timeline, 'Power');
 await slider.fill('1200');
 await expect(power.locator('.ride-chart-value')).toHaveText('—');
 await expect(power.locator('.ride-chart-compare-value')).toHaveText(/: —$/);
 await slider.fill('2200');
 await expect(power.locator('.ride-chart-value')).toHaveText('210 W');
 await expect(power.locator('.ride-chart-compare-value')).toHaveText(/: 270 W$/);
 await slider.fill('3500');
 await expect(power.locator('.ride-chart-value')).toHaveText('240 W');
 await expect(power.locator('.ride-chart-compare-value')).toHaveText(/: —$/);
 await axis.getByRole('button', {name: 'Elapsed time'}).click();
 await expect(timeline.getByRole('slider', {name: 'Elapsed time'})).toBeVisible();
 await expect(coverage).toHaveCount(0);

 await picker.selectOption('39');
 await expect(timeline.getByText('Distance view needs recorded distance in both rides.')).toBeVisible();
 await expect(timeline.getByRole('slider', {name: 'Elapsed time'})).toBeVisible();
});

test('naming a route on the ride offers its earlier rides in the timeline, and removing it takes them away', async ({page}) => {
 await install(page, 'athlete');
 await page.goto(baseURL + '/activities/55');
 const timeline = page.getByRole('region', {name: 'Ride timeline'});
 const picker = timeline.getByRole('combobox', {name: 'Compare with an earlier ride'});
 await expect(picker.locator('option')).toHaveCount(5);
 const finder = timeline.getByRole('combobox', {name: 'Find a ride'});
 await expect(finder).toHaveCount(0);

 const repeats = page.getByRole('region', {name: 'Repeat comparisons'});
 await repeats.getByLabel('Route name').fill('Canal loop');
 await repeats.getByRole('button', {name: 'Save route'}).click();
 await expect(repeats.getByRole('status')).toHaveText('Route saved.');
 await expect(finder.locator('option', {hasText: 'Same route · Canal loop'})).toHaveCount(1);
 await finder.selectOption('route');
 await expect(picker.locator('option')).toHaveCount(2);
 await picker.selectOption('40');
 await expect(timeline.getByText('Dashed line: Hill repeats, aligned by elapsed time.')).toBeVisible();

 await repeats.getByRole('button', {name: 'Remove route'}).click();
 await expect(repeats.getByRole('status')).toHaveText('Route removed from this ride.');
 await expect(finder).toHaveCount(0);
 await expect(picker.locator('option')).toHaveCount(5);
 await expect(picker).toHaveValue('');
});

test('excludes a sensor range, labels a failed refresh, and restores the readings @smoke', async ({page}) => {
 await install(page, 'athlete');
 const key = 'strava:8050';
 const edit = {id: 'spike', sensor: 'power', start: 0, end: 15};
 let revision = 0;
 let exclusions: typeof edit[] = [];
 let failRefresh = false;
 function states(needsRefresh: boolean) {
  return revision ? [{recording_key: key, revision, needs_refresh: needsRefresh, exclusions}] : [];
 }
 await page.route(/\/api\/activities\/50\/sensor-corrections\/(?:spike\/)?$/, async route => {
  const request = route.request();
  if (request.method() === 'POST') {
   expect(request.postDataJSON()).toEqual({
    recording_token: 'loaded-recording', recording_key: key, sensor: 'power', start: 0, end: 15,
   });
   exclusions = [edit];
   revision++;
   failRefresh = true;
  } else if (request.method() === 'DELETE') {
   exclusions = [];
   revision++;
  }
  await json(route, 200, states(request.method() !== 'GET'));
 });
 await page.route('http://localhost:8000/api/activities/50/timeline/', async route => {
  if (failRefresh) {
   failRefresh = false;
   return json(route, 422, {detail: 'Strava could not share this ride.'});
  }
  return json(route, 200, {...openRide,
   sensor_correction: {recording_token: 'loaded-recording', recording_key: key, revision, exclusions},
   series: exclusions.length ? {...openRide.series, power: [null, value(150)]} : openRide.series,
  });
 });
 await page.goto(baseURL + '/activities/50');
 const timeline = page.getByRole('region', {name: 'Ride timeline'});
 const power = track(timeline, 'Power');
 const heart = track(timeline, 'Heart rate');
 await expect(power.locator('.ride-chart-value')).toHaveText('200 W');
 await timeline.locator('summary').filter({hasText: 'Sensor corrections'}).click();
 const form = timeline.getByRole('form', {name: 'Exclude sensor readings'});
 await form.getByLabel('Exclude until').fill('0:15');
 await form.getByRole('button', {name: 'Exclude readings'}).click();
 await expect(timeline.getByText('Load the original recording to refresh the analysis.')).toBeVisible();
 await expect(power).toHaveCount(0);

 await timeline.getByRole('button', {name: 'Refresh analysis'}).click();
 await expect(power.locator('.ride-chart-value')).toHaveText('—');
 await expect(heart.locator('.ride-chart-value')).toHaveText('150 bpm');
 await expect(timeline.getByText('Load the original recording to refresh the analysis.')).toHaveCount(0);
 await timeline.getByRole('button', {name: 'Restore power readings'}).click();
 await expect(power.locator('.ride-chart-value')).toHaveText('200 W');
 await expect(timeline.getByRole('button', {name: 'Restore power readings'})).toHaveCount(0);
});

test('sensor corrections load only when opened and a bad response stays inside the panel', async ({page}) => {
 await install(page, 'athlete');
 await page.route('http://localhost:8000/api/activities/50/recorded-intervals/', route => json(route, 200, []));
 let requests = 0;
 await page.route(/\/api\/activities\/50\/sensor-corrections\/$/, async route => {
  requests++;
  // The first answer is malformed (missing fields); the retry is a valid empty list.
  await json(route, 200, requests === 1 ? [{recording_key: 'strava:8050'}] : []);
 });
 await page.route('http://localhost:8000/api/activities/50/timeline/', route => json(route, 200, {...openRide,
  sensor_correction: {recording_token: 'loaded-recording', recording_key: 'strava:8050', revision: 0, exclusions: []},
 }));
 await page.goto(baseURL + '/activities/50');
 const timeline = page.getByRole('region', {name: 'Ride timeline'});
 const power = track(timeline, 'Power');
 await expect(power.locator('.ride-chart-value')).toHaveText('200 W');
 await expect(timeline.getByRole('alert')).toHaveCount(0);
 expect(requests).toBe(0);

 await timeline.locator('summary').filter({hasText: 'Sensor corrections'}).click();
 await expect(timeline.getByRole('alert')).toHaveText('Couldn’t read sensor exclusions.');
 await expect(timeline.getByRole('form', {name: 'Exclude sensor readings'})).toHaveCount(0);
 await expect(power.locator('.ride-chart-value')).toHaveText('200 W');

 await timeline.getByRole('button', {name: 'Retry corrections'}).click();
 await expect(timeline.getByRole('form', {name: 'Exclude sensor readings'})).toBeVisible();
 await expect(timeline.getByRole('alert')).toHaveCount(0);
 expect(requests).toBe(2);
});

test('riders see the duration and can save or dismiss a suggested interval directly @smoke', async ({page}) => {
 await install(page, 'athlete');
 const metric = {average: null, recorded_seconds: 0};
 await page.route('http://localhost:8000/api/activities/50/recorded-intervals/', async route => {
  if (route.request().method() === 'GET') return json(route, 200, []);
  const body = route.request().postData() ?? '';
  expect(body).toMatch(/name="start_seconds"\r\n\r\n15\r\n/);
  expect(body).toMatch(/name="end_seconds"\r\n\r\n45\r\n/);
  expect(body).toMatch(/name="name"\r\n\r\nWork\r\n/);
  return json(route, 201, {id: 1, name: 'Work', start_seconds: 15, end_seconds: 45,
   source: 'strava', metrics: {power: {average: 258, recorded_seconds: 30}, heart_rate: metric, cadence: metric}});
 });
 await page.route('http://localhost:8000/api/activities/50/timeline/', route => json(route, 200, {...timeline({power: [value(782), value(200), value(220), value(180), value(110), value(112)]}, 15, 90),
  suggested_intervals: [
   {start: 15, end: 45, kind: 'work', average_w: 260},
   {start: 45, end: 75, kind: 'recovery', average_w: 110},
  ],
 }));
 await page.goto(baseURL + '/activities/50');
 await page.getByText('Suggested intervals (2)', {exact: true}).click();
 const work = page.getByRole('listitem').filter({hasText: '260 W average'});
 await expect(work).toContainText('30 s · 260 W average');
 await expect(work).not.toContainText('0:15');
 const rideTimeline = page.getByRole('region', {name: 'Ride timeline'});
 const power = track(rideTimeline, 'Power');
 await expect(power.locator('.ride-chart-track-head')).toContainText('0 W – 782 W');
 await work.getByRole('button', {name: 'Show on timeline'}).click();
 const cursor = rideTimeline.getByRole('slider', {name: 'Elapsed time'});
 await expect(cursor).toHaveAttribute('min', '15');
 await expect(cursor).toHaveAttribute('max', '45');
 await expect(power.locator('.ride-chart-track-head')).toContainText('198 W – 222 W');
 await rideTimeline.getByRole('button', {name: 'Full ride'}).click();
 await expect(power.locator('.ride-chart-track-head')).toContainText('0 W – 782 W');
 await work.getByRole('button', {name: 'Save interval'}).click();
 await expect(page.getByRole('form', {name: 'Add recorded interval'})).toHaveCount(0);
 await expect(page.getByRole('heading', {name: 'Work'})).toBeVisible();
 await expect(page.getByText('Suggested intervals (1)', {exact: true})).toBeVisible();
 await page.getByRole('button', {name: 'Dismiss', exact: true}).click();
 await expect(page.getByText('No interval suggestions.', {exact: false})).toBeVisible();
});

test('a suggestion of a minute or more shows clock time, and a shorter one shows seconds @smoke', async ({page}) => {
 await install(page, 'athlete');
 await page.route('http://localhost:8000/api/activities/50/recorded-intervals/', route => json(route, 200, []));
 await page.route('http://localhost:8000/api/activities/50/timeline/', route => json(route, 200, {...openRide,
  suggested_intervals: [
   {start: 0, end: 90, kind: 'work', average_w: 200},
   {start: 0, end: 59, kind: 'recovery', average_w: 120},
  ],
 }));
 await page.goto(baseURL + '/activities/50');
 await page.getByText('Suggested intervals (2)', {exact: true}).click();
 const work = page.getByRole('listitem').filter({hasText: '200 W average'});
 const recovery = page.getByRole('listitem').filter({hasText: '120 W average'});
 await expect(work).toContainText('1:30 · 200 W average');
 await expect(work).not.toContainText('90 s');
 await expect(recovery).toContainText('59 s · 120 W average');
 await expect(recovery).not.toContainText('0:59');
});

test('race sections show planned and recorded values and jump to the timeline on mobile @smoke', async ({page}) => {
 await page.setViewportSize({width: 360, height: 800});
 await install(page, 'athlete');
 await page.route('http://localhost:8000/api/activities/50/timeline/', route => json(route, 200, {...openRide,
  race_pacing_review: {status: 'matched', off_course: true, sections: [
   {start_m: 0, end_m: 1000, grade_pct: 4.7, time_s: 50, target_w: 240,
    time_recorded_s: 47, power_recorded_w: 250, power_recorded_s: 43,
    timeline_start_s: 5, timeline_end_s: 52, route_coverage_pct: 95},
  ]},
 }));
 await page.goto(baseURL + '/activities/50');
 const review = page.getByRole('region', {name: 'Race pacing review'});
 await expect(review.getByText('95% course coverage', {exact: false})).toBeVisible();
 await expect(review.getByText('240 W', {exact: true})).toBeVisible();
 await expect(review.getByText('250 W', {exact: true})).toBeVisible();
 await expect(review.getByText('Some GPS points fell off', {exact: false})).toBeVisible();
 const panelFits = await review.evaluate(panel => panel.scrollWidth <= panel.clientWidth);
 expect(panelFits).toBe(true);
 const pacingColumns = await review.locator('.ride-pacing-metrics').evaluate(node =>
  getComputedStyle(node).gridTemplateColumns.split(' ').filter(Boolean).length);
 expect(pacingColumns).toBe(2);
 await review.getByRole('button', {name: 'Show on timeline'}).click();
 await expect(page.getByRole('heading', {name: 'Ride timeline'})).toBeFocused();
 const cursor = page.getByRole('region', {name: 'Ride timeline'}).getByRole('slider');
 await expect(cursor).toHaveAttribute('min', '5');
 await expect(cursor).toHaveAttribute('max', '52');
});

const unmatchedSection = {
 start_m: 0, end_m: 1000, grade_pct: 4.7, time_s: 50, target_w: 240,
 time_recorded_s: null, power_recorded_w: null, power_recorded_s: 0,
 timeline_start_s: null, timeline_end_s: null, route_coverage_pct: 0,
};

test('race review explains a missing plan or course and keeps planned intervals when the ride has them', async ({page}) => {
 await install(page, 'athlete');
 await page.route('http://localhost:8000/api/activities/50/recorded-intervals/', route => json(route, 200, []));
 let timelineBody: Record<string, unknown> = {...openRide, intervals: [], race_pacing_review: {status: 'no_saved_plan'}};
 await page.route('http://localhost:8000/api/activities/50/timeline/', route => json(route, 200, timelineBody));
 await page.goto(baseURL + '/activities/50');
 const review = page.getByRole('region', {name: 'Race pacing review'});
 await expect(review.getByText('This workout has no saved race-day targets.', {exact: false})).toBeVisible();
 await expect(review.getByRole('list')).toHaveCount(0);
 await expect(page.getByRole('heading', {name: 'Planned vs. actual intervals'})).toHaveCount(0);

 timelineBody = {...openRide, intervals: [], race_pacing_review: {
  status: 'no_course_route', off_course: false, sections: [unmatchedSection],
 }};
 await page.reload();
 await expect(review.getByText('The saved plan has no course coordinates.', {exact: false})).toBeVisible();
 await expect(review.getByText('Some GPS points fell off', {exact: false})).toHaveCount(0);
 await expect(review.getByText('0 km–1 km · 4.7% grade', {exact: true})).toBeVisible();
 await expect(review.getByText('No measured power', {exact: false})).toBeVisible();
 await expect(review.getByText('0:50', {exact: true})).toBeVisible();
 await expect(review.getByText('240 W', {exact: true})).toBeVisible();
 await expect(review.getByText('—', {exact: true})).toHaveCount(2);
 await expect(review.getByRole('button', {name: 'Show on timeline'})).toHaveCount(0);
 const pacingColumns = await review.locator('.ride-pacing-metrics').evaluate(node =>
  getComputedStyle(node).gridTemplateColumns.split(' ').filter(Boolean).length);
 expect(pacingColumns).toBe(4);

 timelineBody = {...openRide, intervals: [], race_pacing_review: {
  status: 'no_gps', off_course: false, sections: [unmatchedSection],
 }};
 await page.reload();
 await expect(review.getByText('This recording has no GPS samples.', {exact: false})).toBeVisible();

 timelineBody = {...openRide, intervals: [], race_pacing_review: {
  status: 'no_match', off_course: false, sections: [{
   ...unmatchedSection, timeline_start_s: 5, timeline_end_s: 5,
  }],
 }};
 await page.reload();
 await expect(review.getByText('No continuous part of the recording could be matched', {exact: false})).toBeVisible();
 await expect(review.getByRole('button', {name: 'Show on timeline'})).toHaveCount(0);

 timelineBody = {...openRide, workout_name: 'Race day plan', intervals: [{
  step: {kind: 'work', label: 'Climb', duration: {type: 'time', seconds: 150}, target: {type: 'none'}},
  start_seconds: 10,
  actual: {power: {average: 240, samples: 40}, heart_rate: null, cadence: null},
 }], race_pacing_review: {status: 'no_match', off_course: false, sections: [unmatchedSection]}};
 await page.reload();
 const planned = page.getByRole('region', {name: 'Planned vs. actual intervals'});
 await expect(planned.getByText('Race day plan', {exact: true})).toBeVisible();
 await expect(planned.getByRole('button', {name: '1. Climb'})).toBeVisible();

 timelineBody = {...openRide, series: {}, intervals: [], race_pacing_review: {
  status: 'matched', off_course: false, sections: [{
   ...unmatchedSection, time_recorded_s: 47, power_recorded_w: 250, power_recorded_s: 43,
   timeline_start_s: 5, timeline_end_s: 52, route_coverage_pct: 95,
  }],
 }};
 await page.reload();
 await expect(review.getByText('Recorded time and power cover the parts of each section matched by GPS.')).toBeVisible();
 await expect(review.getByRole('button', {name: 'Show on timeline'})).toHaveCount(0);
 await expect(page.getByText('No sensor samples were recorded for the timeline.')).toBeVisible();
 await expect(page.getByRole('heading', {name: 'Planned vs. actual intervals'})).toHaveCount(0);
});

test('focusing a race section leaves the distance axis and shows that section @smoke', async ({page}) => {
 await install(page, 'athlete');
 await page.route('http://localhost:8000/api/activities/54/recorded-intervals/', route => json(route, 200, []));
 await page.route('http://localhost:8000/api/activities/54/timeline/', route => json(route, 200, {...openRide,
  distance: routeDistance,
  race_pacing_review: {status: 'matched', off_course: false, sections: [{
   start_m: 0, end_m: 1000, grade_pct: 4.7, time_s: 50, target_w: 240,
   time_recorded_s: 47, power_recorded_w: 250, power_recorded_s: 43,
   timeline_start_s: 5, timeline_end_s: 52, route_coverage_pct: 95,
  }]},
 }));
 await page.goto(baseURL + '/activities/54');
 const timeline = page.getByRole('region', {name: 'Ride timeline'});
 await timeline.getByRole('combobox', {name: 'Find a ride'}).selectOption('route');
 await timeline.getByRole('combobox', {name: 'Compare with an earlier ride'}).selectOption('40');
 await timeline.getByLabel('Original FIT file for Hill repeats').setInputFiles({
  name: 'old.fit', mimeType: 'application/octet-stream', buffer: Buffer.from('mocked FIT recording'),
 });
 await timeline.getByRole('button', {name: 'Load comparison FIT'}).click();
 const axis = timeline.getByRole('group', {name: 'Timeline axis'});
 await expect(axis.getByRole('button', {name: 'Distance'})).toHaveAttribute('aria-pressed', 'true');
 await expect(timeline.getByRole('region', {name: 'Recorded distance coverage'})).toBeVisible();

 await page.getByRole('region', {name: 'Race pacing review'}).getByRole('button', {name: 'Show on timeline'}).click();
 await expect(page.getByRole('heading', {name: 'Ride timeline'})).toBeFocused();
 await expect(axis.getByRole('button', {name: 'Elapsed time'})).toHaveAttribute('aria-pressed', 'true');
 await expect(axis.getByRole('button', {name: 'Distance'})).toHaveAttribute('aria-pressed', 'false');
 await expect(timeline.getByRole('region', {name: 'Recorded distance coverage'})).toHaveCount(0);
 const cursor = timeline.getByRole('slider', {name: 'Elapsed time'});
 await expect(cursor).toHaveAttribute('min', '5');
 await expect(cursor).toHaveAttribute('max', '52');
});

test('a saved range is omitted from suggestions and the remaining suggestion can be dismissed', async ({page}) => {
 await install(page, 'athlete');
 const metric = {average: null, recorded_seconds: 0};
 await page.route('http://localhost:8000/api/activities/50/recorded-intervals/', route => json(route, 200, [{
  id: 4, name: 'Saved climb', start_seconds: 15, end_seconds: 45, source: 'strava',
  metrics: {power: {average: 261, recorded_seconds: 30}, heart_rate: metric, cadence: metric},
 }]));
 await page.route('http://localhost:8000/api/activities/50/timeline/', route => json(route, 200, {...openRide,
  suggested_intervals: [
   {start: 15, end: 45, kind: 'work', average_w: 260},
   {start: 45, end: 75, kind: 'recovery', average_w: 110},
  ],
 }));
 await page.goto(baseURL + '/activities/50');
 await expect(page.getByRole('heading', {name: 'Saved climb'})).toBeVisible();
 await page.getByText('Suggested intervals (1)', {exact: true}).click();
 await expect(page.getByText('260 W average', {exact: false})).toHaveCount(0);
 const recovery = page.getByRole('listitem').filter({hasText: '110 W average'});
 await expect(recovery).toContainText('30 s · 110 W average');
 await recovery.getByRole('button', {name: 'Dismiss', exact: true}).click();
 await expect(page.getByText('No interval suggestions. Suggestions need sustained changes in measured power.')).toBeVisible();
});

test('a coach sees the race pacing review and not suggested intervals @smoke', async ({page}) => {
 await install(page, 'coach');
 await page.route('http://localhost:8000/api/coach/athletes/11/rides/21/timeline/', route => json(route, 200, {
  ...openRide,
  suggested_intervals: [{start: 15, end: 45, kind: 'work', average_w: 260}],
  race_pacing_review: {status: 'matched', off_course: false, sections: [{
   start_m: 0, end_m: 1000, grade_pct: 4.7, time_s: 50, target_w: 240,
   time_recorded_s: 47, power_recorded_w: 250, power_recorded_s: 43,
   timeline_start_s: 5, timeline_end_s: 52, route_coverage_pct: 95,
  }]},
 }));
 await page.goto(baseURL + '/coaching/11/rides/21');
 const review = page.getByRole('region', {name: 'Race pacing review'});
 await expect(review.getByText('0 km–1 km · 4.7% grade', {exact: true})).toBeVisible();
 await expect(review.getByText('0:43 of measured power', {exact: false})).toBeVisible();
 await expect(review.getByText('0:47', {exact: true})).toBeVisible();
 await expect(review.getByText('250 W', {exact: true})).toBeVisible();
 await expect(page.getByText('Suggested intervals', {exact: false})).toHaveCount(0);
 const timeline = page.getByRole('region', {name: 'Ride timeline'});
 await expect(timeline.locator('.ride-chart-compare')).toHaveCount(0);
 await review.getByRole('button', {name: 'Show on timeline'}).click();
 await expect(page.getByRole('heading', {name: 'Ride timeline'})).toBeFocused();
 const cursor = timeline.getByRole('slider', {name: 'Elapsed time'});
 await expect(cursor).toHaveAttribute('min', '5');
 await expect(cursor).toHaveAttribute('max', '52');
});

test('a failed direct save leaves the suggestion available to retry', async ({page}) => {
 await install(page, 'athlete');
 await page.route('http://localhost:8000/api/activities/50/recorded-intervals/', async route => {
  if (route.request().method() === 'GET') return json(route, 200, []);
  return json(route, 400, {detail: 'That interval could not be saved.'});
 });
 await page.route('http://localhost:8000/api/activities/50/timeline/', route => json(route, 200, {...openRide,
  suggested_intervals: [{start: 15, end: 45, kind: 'work', average_w: 260}],
 }));
 await page.goto(baseURL + '/activities/50');
 const intervals = page.getByRole('region', {name: 'Recorded intervals'});
 await intervals.getByText('Suggested intervals (1)', {exact: true}).click();
 await intervals.getByRole('button', {name: 'Save interval'}).click();
 await expect(intervals.getByRole('alert')).toHaveText('That interval could not be saved.');
 await expect(intervals.getByRole('button', {name: 'Save interval'})).toBeEnabled();
 await expect(intervals.getByText('Suggested intervals (1)', {exact: true})).toBeVisible();
 await expect(page.getByText('Interval saved.')).toHaveCount(0);
});

test('loading a FIT file replaces suggestions from the previous recording', async ({page}) => {
 await install(page, 'athlete');
 let saves = 0;
 await page.route('http://localhost:8000/api/activities/50/recorded-intervals/', async route => {
  if (route.request().method() === 'GET') return json(route, 200, []);
  saves += 1;
  return json(route, 500, {detail: 'should not save'});
 });
 await page.route('http://localhost:8000/api/activities/50/timeline/', route => {
  const fit = (route.request().postData() ?? '').includes('filename=');
  return json(route, 200, {...openRide, suggested_intervals: fit ? [] : [
   {start: 15, end: 45, kind: 'work', average_w: 260},
  ]});
 });
 await page.goto(baseURL + '/activities/50');
 const intervals = page.getByRole('region', {name: 'Recorded intervals'});
 await intervals.getByText('Suggested intervals (1)', {exact: true}).click();
 await expect(intervals.getByRole('button', {name: 'Save interval'})).toBeVisible();
 const timeline = page.getByRole('region', {name: 'Ride timeline'});
 await timeline.locator('summary').filter({hasText: 'Load route and timeline from a FIT file'}).click();
 await page.getByLabel('Original FIT recording').setInputFiles({
  name: 'race.fit', mimeType: 'application/octet-stream', buffer: Buffer.from('mocked FIT recording'),
 });
 await page.getByRole('button', {name: 'Load FIT timeline'}).click();
 await expect(intervals.getByRole('button', {name: 'Save interval'})).toHaveCount(0);
 await expect(intervals.getByText('No interval suggestions. Suggestions need sustained changes in measured power.')).toBeVisible();
 expect(saves).toBe(0);
});

test('a suggestion from the saved FIT recording can be saved without uploading the file again', async ({page}) => {
 await install(page, 'athlete');
 await page.route('http://localhost:8000/api/activities/50/', route => json(route, 200, {
  ...activity(50, 'Saved ride'), saved_recording: {filename: 'ride.fit', sha256: 'kept-fit', size_bytes: 1000},
 }));
 await page.route('http://localhost:8000/api/activities/50/timeline/', route => json(route, 200, {
  ...openRide, suggested_intervals: [{start: 20, end: 50, kind: 'work', average_w: 270}],
 }));
 await page.route('http://localhost:8000/api/activities/50/recorded-intervals/', route => {
  const request = route.request();
  if (request.method() === 'GET') return json(route, 200, []);
  expect(request.postData()).toMatch(/name="source"\r\n\r\nfit\r\n/);
  expect(request.postData()).not.toContain('filename=');
  const missing = {average: null, recorded_seconds: 0};
  return json(route, 201, {id: 3, name: 'Work', start_seconds: 20, end_seconds: 50, source: 'fit',
   metrics: {power: {average: 270, recorded_seconds: 30}, heart_rate: missing, cadence: missing}});
 });
 await page.goto(baseURL + '/activities/50');
 await expect(page.getByText('Your saved FIT file (ride.fit)', {exact: true})).toBeVisible();
 await page.getByText('Suggested intervals (1)', {exact: true}).click();
 await page.getByRole('button', {name: 'Save interval'}).click();
 await expect(page.getByRole('heading', {name: 'Work', exact: true})).toBeVisible();
 await expect(page.getByText('No interval suggestions.', {exact: false})).toBeVisible();
});
