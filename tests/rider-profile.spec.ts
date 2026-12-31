// @covers frontend/src/components/RiderProfileComparison.tsx
// @covers frontend/src/components/riderProfile.css
// @covers frontend/src/utils/riderProfile.ts
// @covers frontend/src/utils/raceTypes.ts
// @covers frontend/src/api/performance.ts
// @covers frontend/src/pages/Lab.tsx
// @covers frontend/src/pages/CoachAthleteCalendar.tsx
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import {emptyPowerProfile} from './support/emptyPowerProfile';
import {riderProfile} from './support/riderProfile';

const TIMEZONE = 'America/Los_Angeles';
test.use({locale: 'en-US', timezoneId: TIMEZONE});

const frontendDir = path.resolve(process.cwd(), 'frontend');
const rider = {
 id: 7, name: 'Demo Athlete', ftp: 250, weight_kg: 70, weekly_hours: 8,
 primary_goal: 'Criterium', role: 'athlete', timezone: TIMEZONE, performance_data_confirmed: true,
};
const metrics = {
 athlete: rider, w_kg: 3.6, power_curve_window_days: 90,
 power_curve_rides: {in_window: 4, with_power: 4}, power_curve: [], power_zones: [], peak_performances: [],
 training_load: {ctl: 40, atl: 35, tsb: 5},
 hr_vs_power: {efficiency_factor: null, avg_hr: null, avg_np: null, rides: 0},
 cadence: {avg_rpm: null, rides: 0}, durability: {rides_analysed: 0, levels: []},
};
const ann = {id: 11, name: 'Ann', role: 'athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium'};
const dashboardFor = (role: 'athlete' | 'coach') => ({
 athlete: role === 'coach'
  ? {id: 3, name: 'Coach Kim', ftp: 280, weekly_hours: 10, primary_goal: 'Coaching', role: 'coach', timezone: TIMEZONE}
  : rider,
 state: {readiness: 76, acute_load: 55, chronic_load: 42, form: 4},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [], announcements: [],
});

// No races of the outdoor kind, and a last 90 days too thin to judge.
const outdoorProfile = {
 ...riderProfile,
 ride_type: 'outdoor',
 series: riderProfile.series.map(series => series.key !== 'races' ? series
  : {...series, rides: 0, rides_with_power: 0, axes: series.axes.map(axis => ({axis: axis.axis, label: axis.label, tests: axis.tests, value: null, reason: 'no_effort'}))}),
 weakest: {judged: false, reason: 'few_rides', rides_with_power: 2},
};

// Outdoor criteriums only, with two outdoor races that have no race type yet.
const criteriumProfile = {...outdoorProfile, race_type: 'criterium', untyped_races: 2};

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
  '--host', '127.0.0.1', '--port', String(port), '--strictPort',
 ], {cwd: frontendDir, stdio: ['ignore', 'pipe', 'pipe'], env: {...process.env, BROWSER: 'none'}});
 child.stdout?.on('data', chunk => { log += chunk; });
 child.stderr?.on('data', chunk => { log += chunk; });
 try {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
   if (child.exitCode != null) throw new Error(`Vite exited early\n${log}`);
   try {
    const response = await fetch(url);
    if (response.ok) { devServer = child; baseURL = url; return; }
   } catch { /* not accepting connections yet */ }
   await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error(`Vite did not start\n${log}`);
 } catch (error) {
  child.kill('SIGTERM');
  throw error;
 }
}

async function install(page: Page, role: 'athlete' | 'coach', options: {failFirst?: boolean; refuseOutdoor?: boolean} = {}) {
 const requests: string[] = [];
 let failed = false;
 const user = role === 'coach'
  ? {email: 'coach@example.com', username: 'coach', email_verified: true}
  : {email: 'rider@example.com', username: 'rider', email_verified: true};
 await page.route('http://localhost:8000/**', async route => {
  const url = new URL(route.request().url());
  const json = (body: unknown, status = 200) => route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body)});
  if (url.pathname.endsWith('/auth/session/')) return json({user, csrf_token: 'test'});
  if (url.pathname.includes('/rider-profile/')) {
   requests.push(url.pathname + url.search);
   if (options.failFirst && !failed) { failed = true; return json({detail: 'The profile service is down.'}, 503); }
   if (options.refuseOutdoor && url.searchParams.get('ride_type') === 'outdoor') {
    return json({detail: 'This athlete hasn’t given training data consent, so their rider profile isn’t shared.'}, 403);
   }
   if (url.searchParams.get('race_type') === 'criterium') return json(criteriumProfile);
   return json(url.searchParams.get('ride_type') === 'outdoor' ? outdoorProfile : riderProfile);
  }
  if (url.pathname.includes('/power-profile/')) return json(emptyPowerProfile);
  if (url.pathname.includes('/performance/')) return json(metrics);
  if (url.pathname.endsWith('/coach/athletes/11/workouts/')) {
   return json({athlete: ann, profile: {goals: '', limiters: '', injury_history: '', notes: '', updated_at: null}, workouts: [], events: []});
  }
  if (url.pathname.endsWith('/dashboard/')) return json(dashboardFor(role));
  if (url.pathname.includes('/strava/status/')) return json({connected: false});
  if (url.pathname.includes('/garmin/status/')) return json({configured: false, connected: false});
  return json([]);
 });
 return requests;
}

const card = (page: Page) => page.getByRole('article', {name: 'Race demands', exact: true});

test.beforeAll(async () => { await startVite(); });
test.afterAll(() => { devServer?.kill('SIGTERM'); });

test('compares the rider profile with earlier periods and races on a 360 px phone @smoke', async ({page}) => {
 await page.setViewportSize({width: 360, height: 800});
 const requests = await install(page, 'athlete');
 await page.goto(baseURL + '/lab');
 const demands = card(page);
 await expect(demands.getByRole('heading')).toHaveText('5 s is your weakest axis');
 await expect(demands).toContainText('Over the last 90 days your 5 s power (sprint) is 85 against your own average of 100, your lowest relative limiter.');

 // The chart is labelled and points at the table; every series is named in the key with its own line style.
 await expect(demands.getByRole('img', {name: /Five-axis chart of Last 90 days, The 90 days before, All-time best, Your races/})).toBeVisible();
 await expect(demands.getByRole('list', {name: 'Chart key'}).getByRole('listitem')).toHaveText(
  ['Last 90 days', 'The 90 days before', 'All-time best', 'Your races']);
 const dashes = await demands.locator('path.rider-profile-line').evaluateAll(paths => paths.map(p => p.getAttribute('stroke-dasharray')));
 expect(new Set(dashes).size).toBe(dashes.length);

 const table = demands.getByRole('table', {name: 'Every value on the chart'});
 await expect(table.getByRole('columnheader')).toHaveText(['Axis', 'Last 90 days', 'The 90 days before', 'All-time best', 'Your races']);
 const five = table.getByRole('row', {name: /^5 s/});
 await expect(five.getByRole('rowheader')).toContainText('Weakest');
 await expect(five.getByRole('cell').first()).toContainText('12.9 W/kg903 W at 70 kg · 2026-12-01 · Town sign');
 await expect(five.getByRole('link', {name: 'Town sign'})).toHaveAttribute('href', '/activities/41');
 const durability = table.getByRole('row', {name: /^Durability/});
 await expect(durability.getByRole('cell')).toHaveText([
  /^89%280 W of 315 W fresh/, 'No 20-minute effort after 2,000 kJ on a ride with a fresh 20-minute best.', /^92%296 W of 322 W fresh/, 'No 20-minute effort after 2,000 kJ on a ride with a fresh 20-minute best.',
 ]);
 await expect(table.getByRole('row', {name: /^1 min/}).getByRole('cell').nth(1)).toHaveText('No 1 min effort in these 90 days.');
 await expect(table.getByRole('row', {name: /^20 min/}).getByRole('cell').nth(3)).toHaveText('No 20 min effort in a race.');

 // The wide table scrolls inside its own region; the page itself never scrolls sideways.
 await expect(demands.getByRole('region', {name: 'Every value on the chart'})).toBeVisible();
 expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);

 await expect(demands.locator('.rider-profile-untyped')).toHaveCount(0);
 await demands.getByLabel('Indoor or outdoor').selectOption('outdoor');
 await expect(demands.getByRole('heading')).toHaveText('Not enough efforts to name your weakest axis yet');
 await expect(demands).toContainText('Over the last 90 days: Only 2 rides with power in this period; at least 3 are needed to judge the shape.');
 await expect(table.getByRole('columnheader').last()).toHaveText('Your outdoor races');
 await expect(table.getByRole('row', {name: /^5 s/}).getByRole('cell').last()).toHaveText('No races of this kind.');
 await expect(five.getByRole('rowheader')).not.toContainText('Weakest');
 expect(requests).toEqual(['/api/performance/rider-profile/', '/api/performance/rider-profile/?ride_type=outdoor']);

 // Filtered by race type too: the series is named for it, and races with no type are counted.
 await demands.getByLabel('Race type').selectOption('criterium');
 await expect(table.getByRole('columnheader').last()).toHaveText('Your outdoor criteriums');
 await expect(table.getByRole('row', {name: /^5 s/}).getByRole('cell').last()).toHaveText('No races of this kind.');
 await expect(demands.locator('.rider-profile-untyped')).toHaveText(
  '2 of your outdoor races have no race type, so only All race types includes them. Set the type on the ride page.');
 expect(requests.at(-1)).toBe('/api/performance/rider-profile/?race_type=criterium&ride_type=outdoor');
 expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);

 const how = demands.locator('details.rule-note');
 await how.locator('summary').click();
 await expect(how).toContainText('Working estimate');
 await expect(how).toContainText('Races are rides marked as a race, on Strava or on the ride page, filtered by the race type set on each ride.');
 await expect(how).toContainText('Durability isn’t part of that rule.');
});

test('says the profile did not load and tries again', async ({page}) => {
 await install(page, 'athlete', {failFirst: true});
 await page.goto(baseURL + '/lab');
 const demands = card(page);
 await expect(demands.getByRole('status')).toHaveText('Couldn’t load the rider profile. The profile service is down.');
 await expect(demands.getByRole('heading')).toHaveText('Your rider profile against earlier periods and your races');
 await demands.getByRole('button', {name: 'Try again'}).click();
 await expect(demands.getByRole('heading')).toHaveText('5 s is your weakest axis');
});

test('a coach reads an athlete’s rider profile from the coach endpoint', async ({page}) => {
 await page.setViewportSize({width: 390, height: 800});
 const requests = await install(page, 'coach');
 await page.goto(baseURL + '/coaching/11');
 const panel = page.getByRole('region', {name: '5 s is their weakest axis'});
 await expect(panel).toContainText('Over the last 90 days their 5 s power (sprint) is 85 against their own average of 100, their lowest relative limiter.');
 await expect(panel.getByRole('link', {name: 'Town sign'})).toHaveAttribute('href', '/coaching/11/rides/41');
 await expect(panel.getByRole('columnheader').last()).toHaveText('Their races');
 expect(requests).toEqual(['/api/coach/athletes/11/rider-profile/']);
 expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
});

test('a refused reload drops the athlete’s earlier profile', async ({page}) => {
 await install(page, 'coach', {refuseOutdoor: true});
 await page.goto(baseURL + '/coaching/11');
 const panel = page.locator('#rider-profile');
 await expect(panel.getByRole('heading', {name: '5 s is their weakest axis'})).toBeVisible();
 await panel.getByLabel('Indoor or outdoor').selectOption('outdoor');
 await expect(panel.getByRole('status')).toHaveText('Couldn’t load the rider profile. This athlete hasn’t given training data consent, so their rider profile isn’t shared.');
 await expect(panel.getByRole('heading', {name: 'Their rider profile against earlier periods and their races'})).toBeVisible();
 await expect(panel.getByRole('table')).toHaveCount(0);
 await expect(panel.getByRole('link', {name: 'Town sign'})).toHaveCount(0);
});
