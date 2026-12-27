// @covers frontend/src/App.tsx
// @covers frontend/src/pages/Performance.tsx
// @covers frontend/src/sections/TrainingProgress.tsx
// @covers frontend/src/hooks/usePerformance.ts
// @covers frontend/src/routes/AppRoutes.tsx
// @covers frontend/src/components/layout/Sidebar.tsx
// @covers frontend/src/styles.css
// @covers frontend/src/components/layout/AppShell.tsx
// @covers frontend/src/pages/Today.tsx
// @covers frontend/src/pages/Activities.tsx
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import {emptyPowerProfile} from './support/emptyPowerProfile';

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

async function stubSignedIn(page: Page) {
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  const body = url.includes('/power-profile/') ? emptyPowerProfile
   : url.includes('/auth/session/') ? {user: signedInUser, csrf_token: 'test'}
   : url.includes('/activities/') ? []
   : url.includes('/dashboard/') ? dashboard
   : url.includes('/strava/status/') ? {connected: false}
   : url.includes('/garmin/status/') ? {configured: false, connected: false}
   : url.includes('/workouts/') || url.includes('/workout-templates/') || url.includes('/training-plans/') || url.includes('/events/') ? []
   : {};
  await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
 });
}

// `main { margin: auto }` centers a short column in the shell. The bug only
// shows when the shell is taller than that column, so the viewport is grown
// past the content before the edges are compared.
async function expectMainFlushWithShellTop(page: Page, firstContent = 'h1') {
 const main = page.locator('.shell > main');
 await expect(main).toBeVisible();
 const width = page.viewportSize()?.width ?? 1280;
 const intrinsic = await main.evaluate(el => {
  const last = el.lastElementChild;
  if (!last) return el.getBoundingClientRect().height;
  const padBottom = parseFloat(getComputedStyle(el).paddingBottom);
  return Math.ceil(last.getBoundingClientRect().bottom - el.getBoundingClientRect().top + padBottom);
 });
 await page.setViewportSize({width, height: intrinsic + 640});
 await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(undefined))));
 const box = await main.evaluate((el, selector) => {
  const shell = el.parentElement!.getBoundingClientRect();
  const mainBox = el.getBoundingClientRect();
  const heading = el.querySelector(selector)!.getBoundingClientRect();
  const last = el.lastElementChild!.getBoundingClientRect();
  return {
   shellTop: shell.top,
   shellHeight: shell.height,
   mainTop: mainBox.top,
   headingTop: heading.top,
   contentBottom: last.bottom,
   viewportHeight: window.innerHeight,
  };
 }, firstContent);
 expect(box.shellHeight).toBeGreaterThanOrEqual(box.viewportHeight - 1);
 expect(box.shellHeight).toBeGreaterThan(box.contentBottom - box.shellTop + 200);
 expect(box.mainTop).toBeCloseTo(box.shellTop, 0);
 expect(box.headingTop - box.shellTop).toBeGreaterThan(20);
 expect(box.headingTop - box.shellTop).toBeLessThan(160);
}

// Grid items default to min-width: auto, so a wide child stretches
// `.shell > main` past the phone viewport. min-width: 0 keeps the column put.
async function expectWideContentDoesNotWidenMain(page: Page) {
 const main = page.locator('.shell > main');
 await main.evaluate(el => {
  const probe = document.createElement('div');
  probe.setAttribute('data-wide-probe', '');
  probe.style.width = 'max-content';
  probe.style.whiteSpace = 'nowrap';
  probe.textContent = 'Wide content '.repeat(80);
  el.appendChild(probe);
 });
 const box = await main.evaluate(el => {
  const view = document.documentElement.clientWidth;
  const probe = el.querySelector('[data-wide-probe]')!.getBoundingClientRect();
  return {
   minWidth: getComputedStyle(el).minWidth,
   mainWidth: el.getBoundingClientRect().width,
   shellWidth: el.parentElement!.getBoundingClientRect().width,
   probeWidth: probe.width,
   view,
  };
 });
 expect(box.probeWidth).toBeGreaterThan(box.view);
 expect(box.minWidth).toBe('0px');
 expect(box.shellWidth).toBeLessThanOrEqual(box.view + 1);
 expect(box.mainWidth).toBeLessThanOrEqual(box.view + 1);
 expect(box.mainWidth).toBeGreaterThan(box.view * 0.9);
}

test.beforeAll(async () => {
 await startVite();
});

test.afterAll(() => {
 devServer?.kill('SIGTERM');
});

test('signed-in app pages pin the main column to the top of the shell @smoke', async ({page}) => {
 await stubSignedIn(page);
 await page.setViewportSize({width: 1280, height: 800});
 await page.goto(baseURL + '/today');
 await expect(page.getByRole('heading', {name: /^Good (morning|afternoon|evening), Demo\.$/})).toBeVisible();
 await expect(page.getByRole('button', {name: 'Connect Strava'})).toHaveCSS('background-color', 'rgb(204, 61, 0)');
 await expect(page.getByRole('button', {name: 'Connect Strava'})).toHaveCSS('color', 'rgb(255, 255, 255)');
 await expectMainFlushWithShellTop(page);

 await page.goto(baseURL + '/activities');
 await expect(page.getByRole('heading', {name: 'Activities (0)'})).toBeVisible();
 await expect(page.getByRole('button', {name: 'Connect Strava'})).toBeVisible();
 await expect(page.getByRole('button', {name: 'Connect Strava'})).toHaveCSS('background-color', 'rgb(204, 61, 0)');
 await expectMainFlushWithShellTop(page, '[aria-label="Activity summary"]');
});

test('a narrow signed-in page still starts at the top of the shell @smoke', async ({page}) => {
 await stubSignedIn(page);
 await page.setViewportSize({width: 390, height: 800});
 await page.goto(baseURL + '/today');
 await expect(page.getByRole('heading', {name: /^Good (morning|afternoon|evening), Demo\.$/})).toBeVisible();
 await expect(page.getByRole('button', {name: 'Menu'})).toBeVisible();
 await expectMainFlushWithShellTop(page);
});

test('wide page content does not widen the main column on a phone @smoke', async ({page}) => {
 await stubSignedIn(page);
 await page.setViewportSize({width: 390, height: 800});
 await page.goto(baseURL + '/today');
 await expect(page.getByRole('heading', {name: /^Good (morning|afternoon|evening), Demo\.$/})).toBeVisible();
 await expectWideContentDoesNotWidenMain(page);
});

test('opens Training progression on its own page and schedules a track workout @smoke', async ({page}) => {
 await stubSignedIn(page);
 const progression = {total_xp: 25, badges_earned: 1, rules: 'Train on distinct days.', tracks: [{
  id: 'sprint', name: 'Sprint', workout_type: 'Sprint', level: 1, days: 1, xp: 25,
  progress_percent: 33, next_goal: 3, badges: [{name: 'First Sprint', days: 1}],
  description: 'Sprint-focused workout',
 }], improvement: [{
  id: 'all_time_bests', name: 'All-time power bests', count: 2, unit: 'ride', next_goal: 3, progress_percent: 50,
  description: 'Rides that beat your best power ever.', badges: [{name: 'First best', goal: 1}],
 }, {
  id: 'peak_fitness', name: 'Peak fitness', count: 45, unit: 'fitness', next_goal: 60, progress_percent: 25,
  description: 'The highest fitness you have reached.', badges: [{name: 'Base', goal: 20}, {name: 'Fit', goal: 40}],
 }]};
 let attempts = 0;
 await page.route('http://localhost:8000/api/performance/', route => {
  attempts += 1;
  if (attempts === 1) return route.fulfill({status: 503, json: {detail: 'Try later'}});
  return route.fulfill({json: {
   athlete: dashboard.athlete, progression, power_curve: [], power_zones: [],
   w_kg: 3.3, training_load: {ctl: 68, atl: 78, tsb: -10}, peak_performances: [],
   power_curve_window_days: 90, power_curve_rides: {in_window: 0, with_power: 0}, durability: {rides_analysed: 0, levels: []},
   hr_vs_power: {efficiency_factor: null, avg_hr: null, avg_np: null, rides: 0}, cadence: {avg_rpm: null, rides: 0},
  }});
 });
 await page.setViewportSize({width: 320, height: 800});
 await page.goto(baseURL + '/progression');
 await expect(page.getByRole('heading', {level: 1, name: 'Training progression'})).toBeVisible();
 await expect(page.getByRole('alert')).toHaveText('Training progression could not be loaded.');
 await page.getByRole('button', {name: 'Try again'}).click();
 await expect(page.getByText('First Sprint', {exact: true})).toBeVisible();
 await expect(page.locator('.progress-badges').getByText('1 day', {exact: true})).toBeVisible();
 await expect(page.locator('.progress-badges [title]')).toHaveCount(0);
 await expect(page.getByText('Rides that beat your best power ever. Badges at 1, 3, 7, 15 and 30 rides.')).toBeVisible();
 await expect(page.getByText('The highest fitness you have reached. Badges at fitness 20, 40, 60, 80 and 100.')).toBeVisible();
 await expect(page.locator('.progress-badges small').filter({hasText: '1 ride'})).toBeVisible();
 await expect(page.locator('.progress-badges small').filter({hasText: 'fitness 20'})).toBeVisible();
 await expect(page.locator('.progress-badges small').filter({hasText: 'fitness 40'})).toBeVisible();
 await expect(page.getByRole('heading', {level: 2, name: 'Measured improvement'})).toBeVisible();
 await expect(page.getByRole('heading', {level: 3, name: 'All-time power bests'})).toBeVisible();
 await expect(page.getByText('1 more ride with a new best to your next badge')).toBeVisible();
 await expect(page.getByText('Next badge at fitness 60')).toBeVisible();
 await expect(page.getByText('First best', {exact: true})).toBeVisible();
 expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

 await page.setViewportSize({width: 1280, height: 800});
 const nav = page.getByRole('navigation', {name: 'App'});
 await expect(nav.getByRole('link', {name: 'Training Progression'})).toHaveAttribute('aria-current', 'page');
 await nav.getByRole('link', {name: 'Performance', exact: true}).click();
 await expect(page.getByRole('heading', {name: 'Performance Metrics'})).toBeVisible();
 await expect(page.getByRole('region', {name: 'Training progression'})).toHaveCount(0);

 await nav.getByRole('link', {name: 'Training Progression'}).click();
 await page.getByRole('button', {name: 'Schedule workout'}).click();
 await expect(page).toHaveURL(/\/calendar$/);
 const editor = page.getByRole('dialog', {name: 'Schedule Structured Workout'});
 await expect(editor.getByLabel('Workout Title')).toHaveValue('Sprint Session');
});

const loadedProgression = {
 total_xp: 70,
 badges_earned: 2,
 rules: 'Train on distinct days.',
 tracks: [
  {
   id: 'sprint', name: 'Sprint', workout_type: 'Sprint', level: 2, days: 3, xp: 45,
   progress_percent: 40, next_goal: 7, badges: [{name: 'First Sprint', days: 1}],
   description: 'Sprint-focused workout',
  },
  {
   id: 'endurance', name: 'Endurance', workout_type: 'Endurance', level: 1, days: 1, xp: 25,
   progress_percent: 33, next_goal: 3, badges: [],
   description: 'Steady aerobic work',
  },
  {
   id: 'durability', name: 'Durability', workout_type: 'Durability', level: 5, days: 30, xp: 0,
   progress_percent: 100, next_goal: null, badges: [{name: 'Durable', days: 30}],
   description: 'Long efforts',
  },
 ],
};

function performancePayload(progression?: typeof loadedProgression) {
 return {
  athlete: dashboard.athlete, progression, power_curve: [], power_zones: [],
  w_kg: 3.3, training_load: {ctl: 68, atl: 78, tsb: -10}, peak_performances: [],
   power_curve_window_days: 90, power_curve_rides: {in_window: 0, with_power: 0}, durability: {rides_analysed: 0, levels: []},
   hr_vs_power: {efficiency_factor: null, avg_hr: null, avg_np: null, rides: 0}, cadence: {avg_rpm: null, rides: 0},
 };
}

test('shows each training track after the progression page loads @smoke', async ({page}) => {
 await stubSignedIn(page);
 let calls = 0;
 let releaseRequest = () => {};
 const gate = new Promise<void>(resolve => {
  releaseRequest = resolve;
 });
 await page.route('http://localhost:8000/api/performance/', async route => {
  calls += 1;
  await gate;
  await route.fulfill({json: performancePayload(loadedProgression)});
 });
 await page.setViewportSize({width: 1280, height: 800});
 await page.goto(baseURL + '/today');
 await expect(page.getByRole('heading', {name: /^Good (morning|afternoon|evening), Demo\.$/})).toBeVisible();
 expect(calls).toBe(0);

 await page.getByRole('navigation', {name: 'App'}).getByRole('link', {name: 'Training Progression'}).click();
 await expect(page).toHaveURL(/\/progression$/);
 const region = page.getByRole('region', {name: 'Training progression'});
 await expect(region.getByRole('status')).toHaveText('Loading training progression…');
 await expect(region.getByRole('alert')).toHaveCount(0);
 await expect.poll(() => calls).toBe(1);
 releaseRequest();

 await expect(region.getByText('70 XP')).toBeVisible();
 await expect(region.getByText('2 badges')).toBeVisible();
 await expect(region.getByText('Rewards track self-reported training participation, not measured physiological ability.')).toBeVisible();
 await expect(region.getByRole('heading', {level: 3, name: 'Sprint'})).toBeVisible();
 await expect(region.getByText('Level 2')).toBeVisible();
 await expect(region.getByText('3 completed training days')).toBeVisible();
 await expect(region.getByRole('progressbar', {name: 'Sprint progress to next badge'})).toHaveAttribute('value', '40');
 await expect(region.getByText('4 more training days to your next badge')).toBeVisible();
 await expect(region.getByText('First Sprint', {exact: true})).toBeVisible();
 await expect(region.getByText('1 completed training day')).toBeVisible();
 await expect(region.getByText('2 more training days to your next badge')).toBeVisible();
 await expect(region.getByText('First badge: complete one training day')).toBeVisible();
 await expect(region.getByRole('heading', {level: 3, name: 'Durability'})).toBeVisible();
 await expect(region.getByText('30 completed training days')).toBeVisible();
 await expect(region.getByText('All five milestones unlocked')).toBeVisible();
 await expect(region.getByRole('button', {name: 'Schedule workout'})).toHaveCount(3);
 await region.getByText('How XP and badges work').click();
 await expect(region.getByText('Train on distinct days.')).toBeVisible();
 await expect(region.getByText('Badges unlock at 1, 3, 7, 15, and 30 training days per track. Rest days do not reset your progress.')).toBeVisible();
});

test('a performance payload without progression asks the athlete to try again', async ({page}) => {
 await stubSignedIn(page);
 let attempts = 0;
 await page.route('http://localhost:8000/api/performance/', route => {
  attempts += 1;
  const progression = attempts === 1 ? undefined : loadedProgression;
  return route.fulfill({json: performancePayload(progression)});
 });
 await page.goto(baseURL + '/progression');
 const region = page.getByRole('region', {name: 'Training progression'});
 await expect(region.getByRole('heading', {level: 1, name: 'Training progression'})).toBeVisible();
 await expect(region.getByRole('alert')).toHaveText('Training progression could not be loaded.');
 await expect(region.getByRole('status')).toHaveCount(0);
 await expect(region.getByText('70 XP')).toHaveCount(0);
 await page.getByRole('button', {name: 'Try again'}).click();
 await expect(region.getByRole('heading', {level: 3, name: 'Sprint'})).toBeVisible();
 await expect(region.getByText('70 XP')).toBeVisible();
 await expect(region.getByRole('alert')).toHaveCount(0);
});
