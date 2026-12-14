// @covers frontend/src/utils/distance.ts
// @covers frontend/src/routes/AppRoutes.tsx
// @covers frontend/src/App.tsx
// @covers frontend/src/pages/Today.tsx
// @covers frontend/src/pages/today.css
// @covers frontend/src/components/WeeklyRideSummary.tsx
// @covers frontend/src/components/weeklyRideSummary.css
// @covers frontend/src/hooks/useDashboard.ts
// @covers frontend/src/pages/RideAnalysis.tsx
// @covers frontend/src/pages/PerformanceTrends.tsx
// @covers frontend/src/sections/TrainingCalendar.tsx
// @covers frontend/src/pages/Activities.tsx
// @covers frontend/src/components/RideDetailModal.tsx
import {expect, test, type Locator, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

// 25 km is 15.534 mi: two decimals on Today ("15.53 mi"), one on the calendar
// and trends ("15.5 mi"). 1,609.344 km is 1,000 mi, so grouping stays visible.
const TIMEZONE = 'America/Los_Angeles';
process.env.TZ = TIMEZONE;
const FIXED_NOW = new Date(2026, 11, 9, 12, 0, 0);
test.use({timezoneId: TIMEZONE});

const frontendDir = path.resolve(process.cwd(), 'frontend');
const signedInUser = {email: 'rider@example.com', username: 'rider', email_verified: true};
const dashboard = {
 athlete: {id: 7, name: 'Demo Athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete'},
 state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [],
 announcements: [],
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

function period(distance: number) {
 return {
  days: 30, ride_count: 4, total_distance_km: distance, total_duration_hours: 6.5,
  total_training_load: 80, elevation_m: null, rides_with_power: 0, best_5_min_watts: null, best_20_min_watts: null,
 };
}

async function stubApi(page: Page, activities: unknown[], distanceUnit: 'km' | 'mi') {
 const trends = {first: period(1609.344), second: period(25)};
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  const body = url.includes('/auth/session/') ? {user: signedInUser, csrf_token: 'test'}
   : url.includes('/performance/trends/') ? trends
   : url.endsWith('/recorded-intervals/') ? []
   : url.includes('/activities/') ? activities
   : url.includes('/workouts/') ? []
   : url.includes('/dashboard/') ? {...dashboard, athlete: {...dashboard.athlete, distance_unit: distanceUnit}}
   : url.includes('/training-plans/') || url.includes('/workout-templates/') ? []
   : url.includes('/strava/status/') ? {connected: false}
   : {};
  await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
 });
}

function ride(id: number, name: string, distance: number | null, seconds = 3600, power: number | null = 212) {
 return {
  id, name, source: 'fit', started_at: FIXED_NOW.toISOString(), duration_seconds: seconds,
  distance_km: distance, avg_power: power, normalized_power: power, training_load: 40,
 };
}

function summaryValue(page: Page, label: string) {
 return page.locator('article.card', {has: page.locator('span', {hasText: new RegExp('^' + label + '$')})}).locator('strong');
}

function stat(dialog: Locator, label: string) {
 return dialog.locator('dt', {hasText: new RegExp('^' + label + '$')}).locator('xpath=..').locator('dd');
}

test.beforeAll(async () => {
 await startVite();
});

test.afterAll(() => {
 devServer?.kill('SIGTERM');
});

test('a miles preference converts Today, the calendar, and performance trends @smoke', async ({page}) => {
 await page.clock.setFixedTime(FIXED_NOW);
 await stubApi(page, [ride(1, 'River Loop', 25)], 'mi');

 await page.goto(baseURL + '/today');
 await expect(page.getByRole('heading', {name: 'Synced Activities (1)'})).toBeVisible();
 await expect(page.getByText(/60 mins • 15\.53 mi/)).toBeVisible();
 await expect(page.getByText(/25 km/)).toHaveCount(0);

 await page.goto(baseURL + '/calendar');
 const chip = page.locator('section.calendar-today').getByRole('button', {name: 'Ride details: River Loop'});
 await expect(chip.locator('span')).toHaveText('1h 00m · 15.5 mi · 212 W');

 await page.goto(baseURL + '/performance/trends');
 await expect(page.getByRole('heading', {name: 'Performance Trends'})).toBeVisible();
 const distanceRow = page.getByRole('row', {name: /^Distance/});
 await expect(distanceRow.getByRole('cell').nth(0)).toHaveText('1,000 mi');
 await expect(distanceRow.getByRole('cell').nth(1)).toHaveText('15.5 mi');
 await expect(distanceRow.getByRole('cell').nth(2)).toHaveText('+984.5 mi');
});

test('a missing distance is an em dash and a recorded zero still shows in miles', async ({page}) => {
 await page.clock.setFixedTime(FIXED_NOW);
 await stubApi(page, [
  ride(2, 'Zero Spin', 0, 0, 0),
  ride(3, 'No Distance', null, 90, null),
 ], 'mi');

 await page.goto(baseURL + '/today');
 await expect(page.getByText(/0 mins • 0 mi/)).toBeVisible();
 await expect(page.getByText(/2 mins • —/)).toBeVisible();
 await expect(page.getByText(/null mi/)).toHaveCount(0);

 await page.goto(baseURL + '/activities');
 await expect(summaryValue(page, 'Total Distance')).toHaveText('0 mi');
 const list = page.getByRole('region', {name: 'Activities (2)'});
 await expect(list.getByText(/• 0 mi$/)).toBeVisible();
 await expect(list.getByText(/• —$/)).toBeVisible();
 await list.getByRole('button', {name: 'View ride details: Zero Spin'}).click();
 const dialog = page.getByRole('dialog');
 await expect(stat(dialog, 'Distance')).toHaveText('0.0 mi');
 await dialog.getByRole('button', {name: 'Close'}).click();
 await list.getByRole('button', {name: 'View ride details: No Distance'}).click();
 await expect(page.getByRole('dialog').locator('dt', {hasText: 'Distance'})).toHaveCount(0);

 await page.goto(baseURL + '/calendar');
 const todayCell = page.locator('section.calendar-today');
 await expect(todayCell.getByRole('button', {name: 'Ride details: Zero Spin'}).locator('span')).toHaveText('0 min · 0.0 mi · 0 W');
 await expect(todayCell.getByRole('button', {name: 'Ride details: No Distance'}).locator('span')).toHaveText('2 min');
});

test('Today charts this local week’s cycling and links to the latest ride on mobile @smoke', async ({page}) => {
 await page.setViewportSize({width: 360, height: 800});
 await page.clock.setFixedTime(FIXED_NOW);
 const monday = {...ride(11, 'Monday spin', 16.09344, 1800), started_at: '2026-12-07T08:30:00Z'};
 const sunday = {...ride(12, 'Last Sunday', 80), started_at: '2026-12-07T07:30:00Z'};
 const latest = ride(13, 'Midweek spin', 32.18688, 3600);
 const run = {...ride(14, 'Wednesday run', 20, 3000), sport_type: 'Run'};
 await stubApi(page, [sunday, latest, run, monday], 'mi');
 await page.route('http://localhost:8000/api/activities/13/', route => route.fulfill({json: latest}));

 await page.goto(baseURL + '/today');
 const weekly = page.getByRole('region', {name: 'This week’s rides'});
 await expect(weekly.getByText('30 mi', {exact: true})).toBeVisible();
 await expect(weekly.getByText('1h 30m', {exact: true})).toBeVisible();
 const days = weekly.getByRole('list', {name: 'Ride time by day'}).getByRole('listitem');
 await expect(days).toHaveCount(7);
 await expect(days.first()).toContainText('Monday, December 7 · 30 min');
 await expect(days.nth(2)).toHaveAttribute('aria-current', 'date');
 await expect(days.last()).toContainText('Sunday, December 13 · Upcoming');
 expect(await weekly.evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(await weekly.evaluate(el => el.clientWidth));
 const chart = weekly.getByRole('list', {name: 'Ride time by day'});
 expect(await chart.evaluate(el => el.getBoundingClientRect().bottom)).toBeLessThanOrEqual(
  await weekly.getByRole('heading', {name: 'Latest ride'}).evaluate(el => el.getBoundingClientRect().top));

 await weekly.getByRole('link', {name: 'Review ride'}).click();
 await expect(page.getByRole('heading', {name: 'Midweek spin'})).toBeVisible();
 await page.getByRole('main').getByRole('link', {name: 'Today', exact: true}).click();
 await expect(weekly).toBeVisible();
});

test('Today can retry a failed activity load before showing the empty state', async ({page}) => {
 await page.clock.setFixedTime(FIXED_NOW);
 await stubApi(page, [], 'km');
 await page.route('http://localhost:8000/api/activities/', route => route.fulfill({
  status: 500, json: {detail: 'Unavailable'},
 }), {times: 1});
 await page.goto(baseURL + '/today');
 const weekly = page.getByRole('region', {name: 'This week’s rides'});
 await expect(weekly.getByRole('status')).toHaveText('Couldn’t load rides.');
 await expect(weekly.getByText('No rides recorded this week.')).toHaveCount(0);
 await expect(weekly.getByRole('heading', {level: 2, name: 'Couldn’t load this week’s rides'})).toBeVisible();
 await weekly.getByRole('button', {name: 'Try again'}).click();
 await expect(weekly.getByText('No rides recorded this week.')).toBeVisible();
 await expect(weekly.getByRole('heading', {level: 2, name: 'No rides yet this week'})).toBeVisible();
 await expect(weekly.getByRole('link', {name: 'Open Activities'})).toHaveAttribute('href', '/activities');
});

test('Today links a cycling activity to its review and opens the weekly plan @smoke', async ({page}) => {
 await page.setViewportSize({width: 360, height: 800});
 await page.clock.setFixedTime(FIXED_NOW);
 const spin = ride(21, 'Harbor loop', 10, 1800);
 const run = {...ride(22, 'Track run', 5, 1200), sport_type: 'Run'};
 await stubApi(page, [run, spin], 'km');
 await page.route('http://localhost:8000/api/activities/21/', route => route.fulfill({json: spin}));
 await page.route(/\/api\/training-week\/?/, route => route.fulfill({json: {
  week_start: '2026-12-07', week: null, scheduled: [], suggestions: [], has_activities: false, preferences: {},
 }}));

 await page.goto(baseURL + '/today');
 const weekly = page.getByRole('region', {name: 'This week’s rides'});
 const readiness = page.locator('section.today-readiness');
 const recent = page.locator('article', {has: page.getByRole('heading', {name: 'Synced Activities (2)'})});
 await expect(recent.getByRole('link', {name: 'Harbor loop'})).toBeVisible();
 await expect(recent.getByRole('link', {name: 'Track run'})).toHaveCount(0);
 await expect(recent.getByText('Track run', {exact: true})).toBeVisible();
 await expect(readiness).toBeVisible();
 expect((await readiness.evaluate(el => getComputedStyle(el).gridTemplateColumns)).split(' ').filter(Boolean)).toHaveLength(2);
 expect(await weekly.evaluate(el => el.getBoundingClientRect().top)).toBeLessThan(await readiness.evaluate(el => el.getBoundingClientRect().top));

 await recent.getByRole('link', {name: 'Harbor loop'}).click();
 await expect(page.getByRole('heading', {name: 'Harbor loop'})).toBeVisible();
 await page.getByRole('main').getByRole('link', {name: 'Today', exact: true}).click();
 await expect(weekly).toBeVisible();
 await weekly.getByRole('link', {name: 'View weekly plan'}).click();
 await expect(page.getByRole('heading', {name: 'Dec 7–13'})).toBeVisible();
 await expect(page.getByText('No plan for this week yet.')).toBeVisible();
});

test('Today totals only this week’s cycling, including a short ride and a ride with no distance', async ({page}) => {
 await page.clock.setFixedTime(FIXED_NOW);
 const nudge = {...ride(51, 'Shakeout', null, 30), started_at: '2026-12-07T16:00:00Z'};
 const long = {...ride(52, '', null, 7170), started_at: '2026-12-09T18:00:00Z'};
 const run = {...ride(53, 'Brick run', 15, 3600), sport_type: 'Run', started_at: '2026-12-09T19:30:00Z'};
 const future = {...ride(54, 'Tomorrow', 40, 7200), started_at: '2026-12-10T20:00:00Z'};
 await stubApi(page, [future, run, long, nudge], 'km');

 await page.goto(baseURL + '/today');
 const weekly = page.getByRole('region', {name: 'This week’s rides'});
 await expect(stat(weekly, 'Rides')).toHaveText('2');
 await expect(stat(weekly, 'Ride time')).toHaveText('2h');
 await expect(stat(weekly, 'Distance')).toHaveText('—');
 const days = weekly.getByRole('list', {name: 'Ride time by day'}).getByRole('listitem');
 await expect(days).toHaveCount(7);
 await expect(days.nth(0)).toContainText('Monday, December 7 · <1 min');
 await expect(days.nth(2)).toContainText('Wednesday, December 9 · 2h');
 await expect(days.nth(2)).toHaveAttribute('aria-current', 'date');
 await expect(days.nth(3)).toContainText('Thursday, December 10 · Upcoming');
 await expect(weekly.getByText('Activity #52', {exact: true})).toBeVisible();
 await expect(weekly.getByText('Brick run')).toHaveCount(0);
 await expect(weekly.getByText('Tomorrow')).toHaveCount(0);
 await expect(weekly.getByRole('link', {name: 'Review ride'})).toHaveAttribute('href', '/activities/52');
});

test('Today keeps the loading state until rides arrive, then shows an older ride when this week is empty', async ({page}) => {
 await page.clock.setFixedTime(FIXED_NOW);
 const older = {...ride(41, 'Previous Sunday', 12, 1800), started_at: '2026-12-06T18:00:00Z'};
 const future = {...ride(42, 'Thursday spin', 30, 3600), started_at: '2026-12-10T20:00:00Z'};
 const run = {...ride(43, 'Sunday jog', 8, 2400), sport_type: 'Run', started_at: '2026-12-07T16:00:00Z'};
 let releaseActivities = () => {};
 const activitiesArrived = new Promise<void>(resolve => { releaseActivities = resolve; });
 await stubApi(page, [], 'km');
 await page.route('http://localhost:8000/api/activities/', async route => {
  await activitiesArrived;
  await route.fulfill({json: [older, future, run]});
 });

 await page.goto(baseURL + '/today');
 const weekly = page.getByRole('region', {name: 'This week’s rides'});
 await expect(weekly.getByRole('status')).toHaveText('Loading rides…');
 await expect(weekly.getByText('No rides recorded this week.')).toHaveCount(0);
 await expect(weekly.getByText('Couldn’t load rides.')).toHaveCount(0);
 releaseActivities();
 await expect(weekly.getByText('No rides recorded this week.')).toBeVisible();
 await expect(stat(weekly, 'Rides')).toHaveText('0');
 await expect(stat(weekly, 'Ride time')).toHaveText('0 min');
 await expect(stat(weekly, 'Distance')).toHaveText('0 km');
 await expect(weekly.getByRole('heading', {name: 'Latest ride'})).toBeVisible();
 await expect(weekly.getByText('Previous Sunday', {exact: true})).toBeVisible();
 await expect(weekly.getByRole('link', {name: 'Review ride'})).toHaveAttribute('href', '/activities/41');
 await expect(weekly.getByRole('link', {name: 'Open Activities'})).toHaveCount(0);
 await expect(weekly.getByRole('status')).toHaveCount(0);
});

test('Today adds rides on the same day, keeps a zero distance, and drops a ride that has not started', async ({page}) => {
 await page.clock.setFixedTime(FIXED_NOW);
 const broken = {...ride(61, 'Broken timestamp', 99, 9999), started_at: 'not-a-time'};
 const tuesdayZero = {...ride(62, 'Zero commute', 0, 1200), started_at: '2026-12-08T16:00:00Z'};
 const tuesdayOpen = {...ride(63, 'No distance', null, 1500), started_at: '2026-12-08T18:00:00Z'};
 const morning = {...ride(64, 'Morning spin', null, 3600), started_at: '2026-12-09T18:00:00Z'};
 const noon = {...ride(65, 'Noon loop', null, 1800), started_at: FIXED_NOW.toISOString()};
 const evening = {...ride(66, 'Evening spin', 40, 7200), started_at: '2026-12-10T03:00:00Z'};
 await stubApi(page, [broken, tuesdayZero, tuesdayOpen, morning, noon, evening], 'km');

 await page.goto(baseURL + '/today');
 const weekly = page.getByRole('region', {name: 'This week’s rides'});
 await expect(weekly.getByText(/Dec 7\s*[–-]\s*13/)).toBeVisible();
 await expect(stat(weekly, 'Rides')).toHaveText('4');
 await expect(stat(weekly, 'Ride time')).toHaveText('2h 15m');
 await expect(stat(weekly, 'Distance')).toHaveText('0 km');
 const days = weekly.getByRole('list', {name: 'Ride time by day'}).getByRole('listitem');
 await expect(days.nth(0)).toContainText('Monday, December 7 · 0 min');
 await expect(days.nth(1)).toContainText('Tuesday, December 8 · 45 min');
 await expect(days.nth(2)).toContainText('Wednesday, December 9 · 1h 30m');
 await expect(days.nth(2)).toHaveAttribute('aria-current', 'date');
 expect(await days.evaluateAll(items => items.map(item =>
  (item.querySelector('.weekly-rides-bar') as HTMLElement).style.height,
 ))).toEqual(['0%', '50%', '100%', '0%', '0%', '0%', '0%']);
 await expect(weekly.getByText('Noon loop', {exact: true})).toBeVisible();
 await expect(weekly.getByText(/Dec 9\s*·\s*30 min/)).toBeVisible();
 await expect(weekly.getByRole('link', {name: 'Review ride'})).toHaveAttribute('href', '/activities/65');
 await expect(weekly.getByText('Broken timestamp')).toHaveCount(0);
 await expect(weekly.getByText('Evening spin')).toHaveCount(0);
 await expect(weekly.getByText('Morning spin')).toHaveCount(0);
});

test('Today counts a virtual ride and leaves a swim out of the week', async ({page}) => {
 await page.clock.setFixedTime(FIXED_NOW);
 const trainer = {...ride(71, 'Trainer hills', 10, 3600), sport_type: 'VirtualRide', started_at: '2026-12-09T18:00:00Z'};
 const commute = {...ride(72, 'Commute', null, 1800), started_at: '2026-12-08T17:00:00Z'};
 const swim = {...ride(73, 'Pool swim', 8, 2400), sport_type: 'Swim', started_at: '2026-12-09T19:00:00Z'};
 await stubApi(page, [swim, commute, trainer], 'km');

 await page.goto(baseURL + '/today');
 const weekly = page.getByRole('region', {name: 'This week’s rides'});
 await expect(stat(weekly, 'Rides')).toHaveText('2');
 await expect(stat(weekly, 'Ride time')).toHaveText('1h 30m');
 await expect(stat(weekly, 'Distance')).toHaveText('10 km');
 const days = weekly.getByRole('list', {name: 'Ride time by day'}).getByRole('listitem');
 await expect(days.nth(1)).toContainText('Tuesday, December 8 · 30 min');
 await expect(days.nth(2)).toContainText('Wednesday, December 9 · 1h');
 expect(await days.evaluateAll(items => items.map(item =>
  (item.querySelector('.weekly-rides-bar') as HTMLElement).style.height,
 ))).toEqual(['0%', '50%', '100%', '0%', '0%', '0%', '0%']);
 await expect(weekly.getByText('Trainer hills', {exact: true})).toBeVisible();
 await expect(weekly.getByText(/Dec 9\s*·\s*1h/)).toBeVisible();
 await expect(weekly.getByRole('link', {name: 'Review ride'})).toHaveAttribute('href', '/activities/71');
 await expect(weekly.getByText('Pool swim')).toHaveCount(0);

 const recent = page.locator('article', {has: page.getByRole('heading', {name: 'Synced Activities (3)'})});
 await expect(recent.getByRole('link', {name: 'Trainer hills'})).toHaveAttribute('href', '/activities/71');
 await expect(recent.getByRole('link', {name: 'Commute'})).toHaveAttribute('href', '/activities/72');
 await expect(recent.getByRole('link', {name: 'Pool swim'})).toHaveCount(0);
 await expect(recent.getByText('Pool swim', {exact: true})).toBeVisible();
});

test('Today offers an import when every activity is another sport', async ({page}) => {
 await page.clock.setFixedTime(FIXED_NOW);
 const swim = {...ride(81, 'Pool swim', 3, 2400), sport_type: 'Swim', started_at: '2026-12-09T18:00:00Z'};
 await stubApi(page, [swim], 'km');

 await page.goto(baseURL + '/today');
 const weekly = page.getByRole('region', {name: 'This week’s rides'});
 await expect(stat(weekly, 'Rides')).toHaveText('0');
 await expect(stat(weekly, 'Ride time')).toHaveText('0 min');
 await expect(stat(weekly, 'Distance')).toHaveText('0 km');
 await expect(weekly.getByText('No rides recorded this week.')).toBeVisible();
 await expect(weekly.getByRole('heading', {name: 'Latest ride'})).toHaveCount(0);
 await expect(weekly.getByText('Pool swim')).toHaveCount(0);
 await expect(weekly.getByText('Sync Strava or import a FIT recording to see your rides here.')).toBeVisible();
 await expect(weekly.getByRole('link', {name: 'Open Activities'})).toHaveAttribute('href', '/activities');
 await expect(weekly.getByRole('link', {name: 'Review ride'})).toHaveCount(0);

 const recent = page.locator('article', {has: page.getByRole('heading', {name: 'Synced Activities (1)'})});
 await expect(recent.getByRole('link', {name: 'Pool swim'})).toHaveCount(0);
 await expect(recent.getByText('Pool swim', {exact: true})).toBeVisible();
 const readiness = page.locator('section.today-readiness');
 await expect(readiness.getByText('76/100')).toBeVisible();
 await expect(readiness.getByText('250 W')).toBeVisible();
});
