// @covers frontend/src/components/BlockResponse.tsx
// @covers frontend/src/components/blockResponse.css
// @covers frontend/src/utils/blockResponse.ts
// @covers frontend/src/api/trends.ts
// @covers frontend/src/pages/TrainingAnalysis.tsx
import {expect, test, type Page, type Route} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import {emptyPowerProfile} from './support/emptyPowerProfile';

const TIMEZONE = 'America/Los_Angeles';
process.env.TZ = TIMEZONE;
test.use({locale: 'en-US', timezoneId: TIMEZONE});

const frontendDir = path.resolve(process.cwd(), 'frontend');
const signedInUser = {email: 'coach@example.com', username: 'coach', email_verified: true};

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

const shell = (role: 'coach' | 'athlete') => ({
 athlete: {id: role === 'coach' ? 3 : 7, name: role === 'coach' ? 'Coach Kim' : 'Rider Lee', ftp: 250, weekly_hours: 8,
  primary_goal: 'Criterium', role, timezone: TIMEZONE},
 state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [], announcements: [],
});
const analysis = {
 athlete_name: 'Ann Rider', today: '2026-12-16',
 power_model: {date: '2026-12-16', cp_watts: null, w_prime_joules: null, status: 'insufficient_efforts', efforts: []},
 power_history: [],
 load: {race_date: null, projected_form: null, power_rides: 0, estimated_rides: 0, days: []},
};

// 24 weeks from Monday 6 July 2026: a build block, a recovery week, then a peak where 5-minute power rises.
const starts = Array.from({length: 24}, (_, i) => new Date(Date.UTC(2026, 6, 6 + i * 7)).toISOString().slice(0, 10));
const build = {objective: 'threshold_development', label: 'Threshold development', block: 'Build', recovery: false};
const peak = {objective: 'vo2_development', label: 'VO2 development', block: 'Peak', recovery: false};
const recovery = {objective: 'recovery', label: 'Recovery', block: 'Peak', recovery: true};
const blockData = {
 today: '2026-12-16', ef_setting: 'outdoor', high_metric: 'power', rule_confirmed: false,
 rule: {power_days: 28, ef_days: 28, min_power_rides: 3, min_steady_rides: 2, high_zones: [5, 6]},
 weeks: starts.map((start, i) => ({
  start, rides: i === 0 ? 1 : 4, hours: i === 18 ? 3.5 : 7.25, load: i === 18 ? 180 : 420, high_pct: i === 0 ? null : 8 + (i % 5),
  // The first two weeks have too few rides with a 5-minute best: a gap in the line.
  best_power: {'300': i < 2 ? null : {watts: i === 20 ? 344 : 300 + i, ride_id: 900 + i, date: start}, '1200': i < 4 ? null : {watts: 260 + i, ride_id: 800 + i, date: start}},
  power_rides: {'300': i < 2 ? 2 : 5, '1200': i < 4 ? 1 : 4},
  ef: i < 3 ? null : 1.2 + i / 100, ef_rides: i < 3 ? 1 : 3,
  plan: i >= 10 && i < 18 ? build : i === 18 ? recovery : i > 18 ? peak : null,
 })),
};

async function install(page: Page, role: 'coach' | 'athlete', onBlock: (route: Route) => Promise<void>) {
 const blockPaths: string[] = [];
 await page.route('http://localhost:8000/**', async route => {
  const pathname = new URL(route.request().url()).pathname;
  const json = (body: unknown) => route.fulfill({contentType: 'application/json', body: JSON.stringify(body)});
  if (pathname.endsWith('/block-response/')) {
   blockPaths.push(pathname + new URL(route.request().url()).search);
   return onBlock(route);
  }
  if (pathname.endsWith('/analysis/')) return json(analysis);
  if (pathname === '/api/auth/session/') return json({user: signedInUser, csrf_token: 'test'});
  if (pathname === '/api/dashboard/') return json(shell(role));
  if (pathname.includes('/goal/')) return json({goal: null, today: '2026-12-16', suggestion: null, goals: []});
  if (pathname.includes('/power-profile/')) return json(emptyPowerProfile);
  if (pathname === '/api/activities/' || pathname === '/api/workouts/') return json([]);
  return json({});
 });
 return blockPaths;
}

test.beforeAll(async () => { await startVite(); });
test.afterAll(() => { devServer?.kill('SIGTERM'); });

test('a rider sees dose under fitness with blocks, gaps and a table, at phone width @smoke', async ({page}) => {
 await page.setViewportSize({width: 360, height: 800});
 const paths = await install(page, 'athlete', route => route.fulfill({json: blockData}));
 await page.goto(baseURL + '/performance/analysis');
 const panel = page.getByRole('region', {name: 'Your 28-day best 5-minute power reached 344 W, from a ride on Nov 23, 2 weeks after a recovery week'});
 await expect(panel).toBeVisible();
 await expect(panel.getByText('It shows timing, not proof that one block caused a change', {exact: false})).toBeVisible();
 await expect(panel.getByText('R: recovery week')).toBeVisible();
 // The latest week's values show without hover; focusing an earlier week shows that week's.
 const detail = panel.locator('.block-detail');
 await expect(detail).toContainText('This week, so far · Peak block · VO2 development');
 await panel.locator('.block-week').nth(0).focus();
 await expect(detail).toContainText('Gap: 2 rides with a 5-minute best (needs 3)');
 await expect(detail).toContainText('No zone time');
 await panel.locator('.block-week').nth(18).click();
 await expect(detail).toContainText('Week of Nov 9 · Peak block · Recovery');
 await expect(detail).toContainText('3.5 h · 4 rides');

 await panel.getByText('Show the numbers').click();
 const table = panel.getByRole('table', {name: 'Training and fitness by week, newest first'});
 await expect(table.getByRole('row')).toHaveCount(25);
 await expect(table.getByRole('link', {name: '344 W'})).toHaveAttribute('href', '/activities/920');
 await expect(table.getByRole('row', {name: /^Jul 6/})).toContainText('Gap: 1 steady ride (needs 2)');
 // Nothing on the page scrolls sideways at 360 px; the table scrolls inside its own box.
 expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
 expect(paths).toEqual(['/api/performance/block-response/']);

 await page.getByLabel('Ride type').selectOption('indoor');
 await expect.poll(() => paths).toContain('/api/performance/block-response/?ride_type=indoor');
});

test('week buttons answer Enter and Space without scrolling the page', async ({page}) => {
 await page.setViewportSize({width: 390, height: 700});
 await install(page, 'athlete', route => route.fulfill({contentType: 'application/json', body: JSON.stringify(blockData)}));
 await page.goto(`${baseURL}/performance/analysis`);
 const weeks = page.locator('.block-week');
 await weeks.nth(0).focus();
 await expect(weeks.nth(0)).toHaveAttribute('aria-pressed', 'true');
 await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
 const before = await page.evaluate(() => window.scrollY);
 await page.keyboard.press('Space');
 await page.waitForTimeout(400); // Long enough for a smooth page scroll to show.
 expect(await page.evaluate(() => window.scrollY)).toBe(before);
 // Focus already selects a week, so send the keys to weeks that are not focused to prove the keys select too.
 await weeks.nth(5).dispatchEvent('keydown', {key: 'Enter'});
 await expect(weeks.nth(5)).toHaveAttribute('aria-pressed', 'true');
 await weeks.nth(6).dispatchEvent('keydown', {key: ' '});
 await expect(weeks.nth(6)).toHaveAttribute('aria-pressed', 'true');
 await expect(weeks.nth(5)).toHaveAttribute('aria-pressed', 'false');
});

test('a coach sees the athlete’s timeline without ride links, and a failure can be retried', async ({page}) => {
 let fail = true;
 const paths = await install(page, 'coach', route => fail
  ? route.fulfill({status: 500, json: {detail: 'Server error'}})
  : route.fulfill({json: blockData}));
 await page.goto(baseURL + '/coaching/11/analysis');
 const status = page.getByRole('status').filter({hasText: 'Training and fitness by week isn’t available right now.'});
 await expect(status).toBeVisible();
 fail = false;
 await page.getByRole('button', {name: 'Try again'}).click();
 const panel = page.getByRole('region', {name: /Your 28-day best 5-minute power reached 344 W/});
 await panel.getByText('Show the numbers').click();
 await expect(panel.getByRole('cell', {name: '344 W'})).toBeVisible();
 await expect(panel.getByRole('link')).toHaveCount(0);
 expect(paths[0]).toBe('/api/coach/athletes/11/block-response/');
});
