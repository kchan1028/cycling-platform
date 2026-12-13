// @covers frontend/src/pages/MonthlyRecap.tsx
// @covers frontend/src/pages/monthlyRecap.css
// @covers frontend/src/api/trends.ts
// @covers frontend/src/routes/AppRoutes.tsx
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const TIMEZONE = 'America/Los_Angeles';
process.env.TZ = TIMEZONE;
test.use({locale: 'en-US', timezoneId: TIMEZONE});

const frontendDir = path.resolve(process.cwd(), 'frontend');
const signedInUser = {email: 'rider@example.com', username: 'rider', email_verified: true};
const dashboard = {
 athlete: {id: 7, name: 'Demo Athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete'},
 state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [], announcements: [],
};

const november = {
 month: '2026-11', start: '2026-11-01', end: '2026-11-30', complete: true,
 rides: 14, hours: 22.5, distance_km: 640, elevation_m: 5200, previous_hours: 18,
 biggest_ride: {id: 41, name: 'Gran fondo', date: '2026-11-20', hours: 4.5, distance_km: 120},
 new_bests: [
  {seconds: 60, watts: 450, previous_watts: null, ride_id: 33, ride_name: 'Hill repeats', ride_date: '2026-11-14'},
  {seconds: 300, watts: 312, previous_watts: 300, ride_id: 33, ride_name: 'Hill repeats', ride_date: '2026-11-14'},
 ],
 has_earlier_power: true,
 unanalyzed_rides: 0,
 fitness: {start: 42.4, end: 48.2},
};
const december = {...november, month: '2026-12', start: '2026-12-01', end: '2026-12-16', complete: false, rides: 5, hours: 7,
 previous_hours: 22.5, new_bests: [], biggest_ride: {...november.biggest_ride, id: 52, name: 'Coffee ride', date: '2026-12-06', hours: 2}};

// The Trends page's own comparison, so it renders around the recap link.
const comparison = {days: 30, ride_count: 4, total_distance_km: 100, total_duration_hours: 6, total_training_load: 180,
 elevation_m: 400, rides_with_power: 3, best_5_min_watts: 310, best_20_min_watts: 270};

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

// Months by query; no month means this month. Records each requested month.
async function stub(page: Page, months: Record<string, unknown>) {
 const requested: string[] = [];
 await page.route('http://localhost:8000/**', async route => {
  const url = new URL(route.request().url());
  if (url.pathname === '/api/performance/monthly-recap/') {
   const month = url.searchParams.get('month') ?? 'current';
   requested.push(month);
   await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(months[month])});
   return;
  }
  if (url.pathname.includes('/performance/trends/extremes/')) {
   await route.fulfill({status: 400, contentType: 'application/json', body: JSON.stringify({detail: 'Not enough history.'})});
   return;
  }
  const body = url.pathname.endsWith('/auth/session/') ? {user: signedInUser, csrf_token: 'test'}
   : url.pathname.includes('/performance/trends/compare/') ? {first: comparison, second: comparison}
   : url.pathname.includes('/activities/') ? []
   : url.pathname.includes('/dashboard/') ? dashboard
   : url.pathname.includes('/strava/status/') ? {connected: false}
   : {};
  await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
 });
 return requested;
}

// No system share sheet in the test browser: sharing falls back to the clipboard, recorded here.
async function recordClipboard(page: Page) {
 await page.addInitScript(() => {
  Object.defineProperty(navigator, 'share', {value: undefined, configurable: true});
  Object.defineProperty(navigator, 'clipboard', {value: {writeText: async (text: string) => { (window as unknown as {copied: string}).copied = text; }}, configurable: true});
 });
}

test.beforeAll(async () => { await startVite(); });
test.afterAll(() => { devServer?.kill('SIGTERM'); });

test('a finished month leads with its finding and shares as text @smoke', async ({page}) => {
 await recordClipboard(page);
 await stub(page, {'2026-11': november});
 await page.goto(baseURL + '/performance/recap?month=2026-11');
 await expect(page.getByRole('heading', {level: 1})).toHaveText('22.5 h on the bike in November, 4.5 h more than the month before');
 await expect(page.locator('.recap-stats dd')).toHaveText(['22.5 h', '14', '640 km', '5,200 m']);
 const bests = page.getByRole('region', {name: 'New power bests'});
 await expect(bests.getByRole('listitem')).toHaveText([
  '1 min: 450 W · Hill repeats, Nov 14',
  '5 min: 312 W (was 300 W) · Hill repeats, Nov 14',
 ]);
 await expect(page.getByRole('region', {name: 'Biggest ride'}).getByRole('link', {name: 'Gran fondo'})).toHaveAttribute('href', '/activities/41');
 await expect(page.getByRole('region', {name: 'Fitness'})).toContainText('42 → 48 (up 6)');

 await page.getByRole('button', {name: 'Share recap'}).click();
 await expect(page.getByRole('status')).toHaveText('Recap copied. Paste it wherever you share rides.');
 expect(await page.evaluate(() => (window as unknown as {copied: string}).copied)).toBe(
  'November 2026 on the bike: 22.5 h, 14 rides, 640 km. New power bests: 1 min 450 W, 5 min 312 W. Biggest ride: Gran fondo, 4.5 h. Fitness 42 → 48.');
});

test('this month says so far, and the months step back and forward', async ({page}) => {
 const requested = await stub(page, {current: december, '2026-11': november, '2026-12': december});
 await page.goto(baseURL + '/performance/recap');
 await expect(page.getByRole('heading', {level: 1})).toHaveText('7 h on the bike in December so far');
 await expect(page.getByRole('button', {name: 'Next month'})).toBeDisabled();
 await expect(page.getByText('No new power bests this month.')).toBeVisible();
 await page.getByRole('button', {name: 'Previous month'}).click();
 await expect(page).toHaveURL(/month=2026-11$/);
 await expect(page.getByRole('heading', {level: 1})).toContainText('November');
 await page.getByRole('button', {name: 'Next month'}).click();
 await expect(page.getByRole('heading', {level: 1})).toHaveText('7 h on the bike in December so far');
 expect(requested).toEqual(['current', '2026-11', '2026-12']);
});

test('a first month of power sets marks rather than new bests', async ({page}) => {
 await stub(page, {'2026-11': {...november, has_earlier_power: false, new_bests: [november.new_bests[0]]}});
 await page.goto(baseURL + '/performance/recap?month=2026-11');
 const marks = page.getByRole('region', {name: 'Power marks'});
 await expect(marks.getByText('Your first month with power: these set the marks to beat.')).toBeVisible();
 await expect(page.locator('.recap-text')).not.toContainText('New power bests');
});

test('an empty month and miles read plainly', async ({page}) => {
 await stub(page, {'2026-08': {...november, month: '2026-08', rides: 0, hours: 0, distance_km: 0, elevation_m: null, previous_hours: 3,
  biggest_ride: null, new_bests: [], fitness: null}});
 await page.goto(baseURL + '/performance/recap?month=2026-08');
 await expect(page.getByRole('heading', {level: 1})).toHaveText('No rides in August');
 await expect(page.getByText('No rides this month.')).toBeVisible();
 await expect(page.getByText(/No training load to measure yet/)).toBeVisible();
});

test('the recap fits a 360 px phone and is linked from Trends', async ({page}) => {
 await page.setViewportSize({width: 360, height: 780});
 await stub(page, {'2026-11': november, current: december});
 await page.goto(baseURL + '/performance/recap?month=2026-11');
 await expect(page.getByRole('heading', {level: 1})).toBeVisible();
 expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
 await page.goto(baseURL + '/performance/trends');
 await page.getByRole('link', {name: 'Monthly recap'}).click();
 await expect(page).toHaveURL(/\/performance\/recap$/);
});

test('a ride opened from the recap links back to it', async ({page}) => {
 await stub(page, {'2026-11': november});
 await page.route('http://localhost:8000/api/activities/41/', route => route.fulfill({json: {
  id: 41, name: 'Gran fondo', sport_type: 'Ride', started_at: '2026-11-20T16:00:00Z', duration_seconds: 16200, distance_km: 120,
  elevation_m: 1500, normalized_power: null, avg_power: null, avg_hr: null, avg_cadence: null, training_load: 0, description: '',
  source: 'fit', strava_id: null, coach_feedback: []}}));
 await page.goto(baseURL + '/performance/recap?month=2026-11');
 await page.getByRole('region', {name: 'Biggest ride'}).getByRole('link', {name: 'Gran fondo'}).click();
 await expect(page.getByRole('heading', {name: 'Gran fondo', level: 1})).toBeVisible();
 await page.getByRole('link', {name: 'Monthly recap'}).click();
 await expect(page).toHaveURL(/\/performance\/recap\?month=2026-11$/);
});

test('the fitness change matches the rounded numbers shown', async ({page}) => {
 await stub(page, {'2026-11': {...november, fitness: {start: 42.4, end: 42.6}}});
 await page.goto(baseURL + '/performance/recap?month=2026-11');
 await expect(page.getByRole('region', {name: 'Fitness'})).toContainText('42 → 43 (up 1)');
});

test('the first month the recap covers has no earlier month to step to', async ({page}) => {
 await stub(page, {'2000-01': {...november, month: '2000-01', start: '2000-01-01', end: '2000-01-31'}});
 await page.goto(baseURL + '/performance/recap?month=2000-01');
 await expect(page.getByRole('heading', {level: 1})).toContainText('January');
 await expect(page.getByRole('button', {name: 'Previous month'})).toBeDisabled();
});

test.describe('in a locale that puts the year first', () => {
 test.use({locale: 'ko-KR'});
 test('the headline names the month, not the year', async ({page}) => {
  await stub(page, {'2026-11': november});
  await page.goto(baseURL + '/performance/recap?month=2026-11');
  await expect(page.getByRole('heading', {level: 1})).toContainText('11월');
  await expect(page.getByRole('heading', {level: 1})).not.toContainText('2026');
 });
});

test('rides not yet analysed for power keep bests out of the shared text', async ({page}) => {
 await stub(page, {'2026-11': {...november, unanalyzed_rides: 3}});
 await page.goto(baseURL + '/performance/recap?month=2026-11');
 const bests = page.getByRole('region', {name: 'New power bests'});
 await expect(bests.getByText(/3 Strava rides haven’t been analysed for power yet, so these may change/)).toBeVisible();
 await expect(bests.getByRole('link', {name: 'Open Performance Trends'})).toHaveAttribute('href', '/performance/trends');
 await expect(page.locator('.recap-text')).not.toContainText('New power bests');
});

test('a long unbroken ride name wraps on a 320 px phone', async ({page}) => {
 await page.setViewportSize({width: 320, height: 780});
 const name = `${'A'.repeat(80)} 🚴‍♀️🔥`;
 await stub(page, {'2026-11': {...november, biggest_ride: {...november.biggest_ride, name}}});
 await page.goto(baseURL + '/performance/recap?month=2026-11');
 await expect(page.getByRole('link', {name})).toBeVisible();
 expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('a month the recap refuses offers a way back to this month', async ({page}) => {
 await stub(page, {current: december});
 await page.route('http://localhost:8000/api/performance/monthly-recap/?month=nonsense', route =>
  route.fulfill({status: 400, contentType: 'application/json', body: JSON.stringify({detail: 'Choose a month as YYYY-MM.'})}));
 await page.goto(baseURL + '/performance/recap?month=nonsense');
 await expect(page.getByRole('alert')).toHaveText('Choose a month as YYYY-MM.');
 await page.getByRole('link', {name: 'Go to this month'}).click();
 await expect(page.getByRole('heading', {level: 1})).toHaveText('7 h on the bike in December so far');
});

test('a future month still offers a way back after trying again @smoke', async ({page}) => {
 await stub(page, {current: december});
 await page.route(/\/api\/performance\/monthly-recap\/\?month=2027-01$/, route =>
  route.fulfill({status: 400, contentType: 'application/json', body: JSON.stringify({detail: 'That month is still ahead.'})}));
 await page.goto(baseURL + '/performance/recap?month=2027-01');
 await expect(page.getByRole('alert')).toHaveText('That month is still ahead.');
 // The retry must really ask again, so wait for its response before checking the page.
 const retried = page.waitForResponse(/\/api\/performance\/monthly-recap\/\?month=2027-01$/);
 await page.getByRole('button', {name: 'Try again'}).click();
 await retried;
 await expect(page.getByRole('alert')).toHaveText('That month is still ahead.');
 await expect(page.getByRole('link', {name: 'Go to this month'})).toHaveAttribute('href', '/performance/recap');
});

test('this month’s own failure offers another try and no link away', async ({page}) => {
 let failures = 0;
 await stub(page, {current: december});
 await page.route(/\/api\/performance\/monthly-recap\/$/, async route => {
  if (new URL(route.request().url()).searchParams.has('month')) {
   await route.fallback();
   return;
  }
  failures += 1;
  if (failures === 1) {
   await route.fulfill({status: 503, contentType: 'application/json', body: JSON.stringify({detail: 'The recap isn’t available right now.'})});
   return;
  }
  await route.fallback();
 });
 await page.goto(baseURL + '/performance/recap');
 await expect(page.getByRole('alert')).toHaveText('The recap isn’t available right now.');
 await expect(page.getByRole('link', {name: 'Go to this month'})).toHaveCount(0);
 await page.getByRole('button', {name: 'Try again'}).click();
 await expect(page.getByRole('heading', {level: 1})).toHaveText('7 h on the bike in December so far');
});
