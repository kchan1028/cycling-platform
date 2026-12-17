// @covers frontend/src/components/Repeatability.tsx
// @covers frontend/src/components/repeatability.css
// @covers frontend/src/components/SeasonChart.tsx
// @covers frontend/src/utils/repeatability.ts
// @covers frontend/src/api/performance.ts
// @covers frontend/src/pages/Lab.tsx
// @covers frontend/src/pages/CoachAthleteCalendar.tsx
// @covers backend/training/services/repeatability.py
// @covers backend/training/views/repeatability.py
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import {emptyPowerProfile} from './support/emptyPowerProfile';

const frontendDir = path.resolve(process.cwd(), 'frontend');
const athlete = {id: 7, name: 'Demo Athlete', ftp: 280, weight_kg: 72, weekly_hours: 10, primary_goal: 'Criterium', role: 'athlete'};
const ann = {id: 11, name: 'Ann', role: 'athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium'};

const today = new Date();
const daysAgo = (days: number) => new Date(today.getTime() - days * 86_400_000).toISOString().slice(0, 10);

const rules = {w_prime_drop_pct: 20, cp_share_pct: 150, min_seconds: 5, gap_seconds: 30, fade_effort: 5, tte_share_pct: 95,
 tte_dip_seconds: 10, tte_min_minutes: 5, days: 365, recent_days: 42, confirmed: false};

const repeatability = {
 today: daysAgo(0),
 rides: [
  {id: 41, name: 'Spring crit', date: daysAgo(200), hard_efforts: 4, effort_watts: [480, 470, 455, 440], fade_pct: null,
   cp_watts: 255, tte_seconds: 720, threshold_watts: 266, threshold_basis: 'ftp'},
  {id: 42, name: 'Hill repeats with a very long name that has to wrap on a phone', date: daysAgo(20), hard_efforts: 7,
   effort_watts: [500, 490, 480, 470, 460], fade_pct: 8, cp_watts: 262, tte_seconds: null, threshold_watts: 266, threshold_basis: 'ftp'},
  {id: 43, name: 'Threshold builder', date: daysAgo(6), hard_efforts: 1, effort_watts: [410], fade_pct: null, cp_watts: 262,
   tte_seconds: 1440, threshold_watts: 249, threshold_basis: 'cp'},
 ],
 left_out: {not_worked_out: 2, no_cp: 0, no_threshold: 0},
 rules,
};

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
 const child = spawn(process.execPath, [
  path.join(frontendDir, 'node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', String(port), '--strictPort',
 ], {cwd: frontendDir, stdio: ['ignore', 'pipe', 'pipe'], env: {...process.env, BROWSER: 'none'}});
 child.stdout?.on('data', chunk => { log += chunk; });
 child.stderr?.on('data', chunk => { log += chunk; });
 const deadline = Date.now() + 20_000;
 while (Date.now() < deadline) {
  if (child.exitCode != null) throw new Error(`Vite exited early\n${log}`);
  try {
   if ((await fetch(url)).ok) { devServer = child; baseURL = url; return; }
  } catch { /* not accepting connections yet */ }
  await new Promise(resolve => setTimeout(resolve, 200));
 }
 child.kill('SIGTERM');
 throw new Error(`Vite did not start\n${log}`);
}

async function install(page: Page, role: 'athlete' | 'coach', {failFirst = false, reply = repeatability as unknown} = {}) {
 const requests: string[] = [];
 let failed = false;
 const user = role === 'coach'
  ? {email: 'coach@example.com', username: 'coach', email_verified: true}
  : {email: 'rider@example.com', username: 'rider', email_verified: true};
 await page.route('http://localhost:8000/**', async route => {
  const url = new URL(route.request().url());
  const json = (body: unknown, status = 200) => route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body)});
  if (url.pathname.endsWith('/auth/session/')) return json({user, csrf_token: 'test'});
  if (url.pathname.includes('/repeatability/')) {
   requests.push(url.pathname);
   if (failFirst && !failed) { failed = true; return json({detail: 'The service is down.'}, 503); }
   return json(reply);
  }
  if (url.pathname.includes('/power-profile/')) return json(emptyPowerProfile);
  if (url.pathname.endsWith('/coach/athletes/11/workouts/')) {
   return json({athlete: ann, profile: {goals: '', limiters: '', injury_history: '', notes: '', updated_at: null}, workouts: [], events: []});
  }
  if (url.pathname.endsWith('/dashboard/')) {
   return json({athlete: role === 'coach' ? {...athlete, role: 'coach'} : athlete, state: {}, recommendation: null, upcoming: [], announcements: []});
  }
  if (url.pathname.includes('/strava/status/')) return json({connected: false});
  if (url.pathname.includes('/garmin/status/')) return json({configured: false, connected: false});
  if (url.pathname.endsWith('/performance/')) return json({detail: 'not needed'}, 503);
  return json([]);
 });
 return requests;
}

test.beforeAll(async () => { await startVite(); });
test.afterAll(() => { devServer?.kill('SIGTERM'); });

test('Lab charts hard efforts, fade and time at threshold with a table, on a 360 px phone @smoke', async ({page}) => {
 await page.setViewportSize({width: 360, height: 800});
 const requests = await install(page, 'athlete');
 await page.goto(baseURL + '/lab');
 const card = page.getByRole('article', {name: 'Repeatability', exact: true});
 await expect(card.getByRole('heading', {level: 4})).toHaveText('Up to 7 hard efforts a ride in the last 6 weeks, against 4 earlier in the season');
 await expect(card.getByRole('heading', {name: 'The fifth hard effort averaged 8% below the first in the last 6 weeks (1 ride)'})).toBeVisible();
 await expect(card.getByRole('heading', {name: 'Threshold held for 24 min in the last 6 weeks, up from 12 min earlier in the season'})).toBeVisible();
 await expect(card.getByRole('img', {name: /^Hard efforts per ride: 3 rides/})).toBeVisible();
 await expect(card.getByRole('img', {name: /^Fade from first to fifth hard effort \(%\): 1 rides/})).toBeVisible();
 await expect(card.getByRole('img', {name: /latest 24 min at 249 W or more\.$/})).toBeVisible();
 await expect(card.getByText('2 rides with power haven’t been checked yet. Opening a ride checks it.')).toBeVisible();
 expect(requests).toEqual(['/api/performance/repeatability/']);

 // Every value is in the table, newest first, with links to the rides.
 await card.getByText('View rides (3)').click();
 const rows = card.getByRole('table').getByRole('row');
 await expect(rows).toHaveCount(4);
 await expect(rows.nth(1)).toContainText('Threshold builder');
 await expect(rows.nth(1)).toContainText('24 min at 249 W (critical power)');
 await expect(rows.nth(2)).toContainText('500 W, 460 W');
 await expect(rows.nth(2)).toContainText('8%');
 await expect(rows.nth(3)).toContainText('12 min at 266 W (FTP)');
 await expect(card.getByRole('link', {name: 'Threshold builder'})).toHaveAttribute('href', '/activities/43');

 // The working is behind a tap, and says the values are a working estimate.
 const note = card.locator('details.rule-note');
 await note.locator('summary').click();
 await expect(note.locator('.rule-note-estimate')).toBeVisible();
 await expect(note).toContainText('uses at least 20% of your W′');
 await expect(note).toContainText('Your critical power on the latest ride was 262 W.');

 const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
 expect(overflow).toBeLessThanOrEqual(0);
 const box = await card.boundingBox();
 expect(box && box.x + box.width).toBeLessThanOrEqual(360);
});

test('a failed load says so without breaking Lab, and tries again', async ({page}) => {
 await install(page, 'athlete', {failFirst: true});
 await page.goto(baseURL + '/lab');
 const card = page.getByRole('article', {name: 'Repeatability', exact: true});
 await expect(card.getByRole('status')).toContainText('Couldn’t load repeatability.');
 await expect(page.getByRole('article', {name: 'Durability', exact: true})).toBeVisible();
 await card.getByRole('button', {name: 'Try again'}).click();
 await expect(card.getByRole('heading', {level: 4})).toHaveText(/^Up to 7 hard efforts/);
});

test('a coach sees the athlete’s repeatability with links to the coach’s ride view @smoke', async ({page}) => {
 await page.setViewportSize({width: 390, height: 800});
 const requests = await install(page, 'coach');
 await page.goto(baseURL + '/coaching/11');
 const panel = page.locator('.repeatability-panel');
 await expect(panel.getByRole('heading', {level: 2})).toHaveText('Up to 7 hard efforts a ride in the last 6 weeks, against 4 earlier in the season');
 await panel.getByText('View rides (3)').click();
 await expect(panel.getByRole('link', {name: 'Threshold builder'})).toHaveAttribute('href', '/coaching/11/rides/43');
 await panel.locator('details.rule-note summary').click();
 await expect(panel.locator('details.rule-note')).toContainText('uses at least 20% of their W′');
 expect(requests).toEqual(['/api/coach/athletes/11/repeatability/']);
});

test('a rider with an FTP but no critical power keeps time at threshold and is told why hard efforts are missing', async ({page}) => {
 const noCp = {...repeatability, left_out: {not_worked_out: 0, no_recording: 1, no_cp: 1, no_threshold: 0}, rides: [
  {id: 51, name: 'Tempo hour', date: daysAgo(10), hard_efforts: null, effort_watts: [], fade_pct: null, cp_watts: null,
   tte_seconds: 1800, threshold_watts: 266, threshold_basis: 'ftp'},
 ]};
 await install(page, 'athlete', {reply: noCp});
 await page.goto(baseURL + '/lab');
 const card = page.getByRole('article', {name: 'Repeatability', exact: true});
 await expect(card.getByRole('heading', {level: 4})).toHaveText('Hard efforts need a critical power estimate');
 await expect(card).toContainText('had a critical power estimate for its date, so hard efforts weren’t counted');
 await expect(card.getByRole('heading', {name: 'Threshold held for 30 min in the last 6 weeks'})).toBeVisible();
 await expect(card.getByRole('img', {name: /^Longest stretch at threshold/})).toBeVisible();
 await expect(card.getByText('1 ride with power has no recording left to check, so it isn’t shown.')).toBeVisible();
 await card.getByText('View rides (1)').click();
 const row = card.getByRole('table').getByRole('row').nth(1);
 await expect(row).toContainText('Tempo hour');
 await expect(row).toContainText('No critical power');
 await expect(row).toContainText('30 min at 266 W (FTP)');
 await card.locator('details.rule-note summary').click();
 await expect(card.locator('details.rule-note')).not.toContainText('critical power on the latest ride');
});

test('a short stretch says threshold was never held, and the newest ride does not borrow an older critical power', async ({page}) => {
 const mixed = {...repeatability, left_out: {not_worked_out: 0, no_recording: 0, no_cp: 1, no_threshold: 0}, rides: [
  {id: 61, name: 'Old hills', date: daysAgo(30), hard_efforts: 3, effort_watts: [420, 410, 400], fade_pct: null,
   cp_watts: 255, tte_seconds: null, threshold_watts: 266, threshold_basis: 'ftp'},
  {id: 62, name: 'New tempo', date: daysAgo(4), hard_efforts: null, effort_watts: [], fade_pct: null, cp_watts: null,
   tte_seconds: null, threshold_watts: 250, threshold_basis: 'ftp'},
 ]};
 await install(page, 'athlete', {reply: mixed});
 await page.goto(baseURL + '/lab');
 const card = page.getByRole('article', {name: 'Repeatability', exact: true});
 await expect(card.getByRole('heading', {level: 4})).toHaveText('Up to 3 hard efforts a ride in the last 6 weeks');
 await expect(card.getByRole('img', {name: /^Hard efforts per ride/})).toBeVisible();
 await expect(card.getByRole('heading', {name: 'No stretch of 5 minutes or more at threshold yet'})).toBeVisible();
 await expect(card).toContainText('held 95% of its threshold (the FTP for that day, or critical power without one) for 5 minutes or more.');
 await expect(card.getByRole('img', {name: /^Longest stretch at threshold/})).toHaveCount(0);
 await card.getByText('View rides (1)').click();
 await expect(card.getByRole('link', {name: 'Old hills'})).toBeVisible();
 await expect(card.getByRole('link', {name: 'New tempo'})).toHaveCount(0);
 const note = card.locator('details.rule-note');
 await note.locator('summary').click();
 await expect(note).toContainText('uses at least 20% of your W′');
 await expect(note).not.toContainText('critical power on the latest ride');
 await expect(note).not.toContainText('255 W');
});

test('rides with power but no FTP or critical power say time at threshold was not measured', async ({page}) => {
 const none = {...repeatability, left_out: {not_worked_out: 0, no_recording: 2, no_cp: 1, no_threshold: 1}, rides: [
  {id: 71, name: 'Spin', date: daysAgo(8), hard_efforts: null, effort_watts: [], fade_pct: null, cp_watts: null,
   tte_seconds: null, threshold_watts: null, threshold_basis: null},
 ]};
 await install(page, 'athlete', {reply: none});
 await page.goto(baseURL + '/lab');
 const card = page.getByRole('article', {name: 'Repeatability', exact: true});
 await expect(card.getByRole('heading', {level: 4})).toHaveText('Hard efforts need a critical power estimate');
 await expect(card.getByRole('heading', {name: 'No ride had 5 hard efforts to compare yet'})).toBeVisible();
 await expect(card.getByRole('heading', {name: 'No stretch of 5 minutes or more at threshold yet'})).toBeVisible();
 await expect(card).toContainText('had an FTP or critical power for its date, so time at threshold wasn’t measured.');
 await expect(card.getByText('1 ride had no FTP or critical power for its date, so time at threshold wasn’t measured.')).toBeVisible();
 await expect(card.getByText('2 rides with power have no recording left to check, so they aren’t shown.')).toBeVisible();
 await expect(card.getByText(/View rides/)).toHaveCount(0);
});
