// @covers frontend/src/components/WeeklyIntensity.tsx
// @covers frontend/src/components/weeklyIntensity.css
// @covers frontend/src/api/trends.ts
// @covers frontend/src/pages/PerformanceTrends.tsx
// @covers frontend/src/pages/WeeklyPlan.tsx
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

const week = (start: string, ridden: [number, number, number, number], planned: [number, number, number] = [0, 0, 0]) => ({
 week_start: start,
 ridden: {easy: ridden[0], moderate: ridden[1], hard: ridden[2], unknown: ridden[3]},
 planned: {easy: planned[0], moderate: planned[1], hard: planned[2]},
});
const starts = Array.from({length: 12}, (_, i) => new Date(Date.UTC(2026, 8, 28 + i * 7)).toISOString().slice(0, 10));
// Weeks 1-7 at 5.5 h; weeks 8-11 (the last four complete) at 8 h with 1.5 h hard;
// this week 2 h ridden of 7 h planned.
const intensity = {
 today: '2026-12-16',
 weeks: starts.map((start, i) => i < 7 ? week(start, [4, 1, 0.5, 0], [4, 1, 0.5])
  : i < 11 ? week(start, [5, 1.5, 1.5, 0], [5, 1.5, 1.5])
   : week(start, [1, 0, 0.5, 0.5], [4, 1, 2])),
};

// The Trends page's own comparison, so the page renders around the chart.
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

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const trainingWeek = {
 week_start: '2026-12-14',
 week: {
  id: 1, week_start: '2026-12-14', week_end: '2026-12-20', objective: 'base', reviewed: false, generated_at: '2026-12-14T15:00:00Z',
  analysis: {objective_label: 'Aerobic base', objective_reason: '', ftp_status: 'current', target_mode: 'power', assessments: {},
   snapshot: {last_8_weeks: [], last_7_days: []}, observations: [], data_gaps: [], kept_scheduled: []},
  coach_notes: {objective: 'Aerobic base', hardest: [], recovery: '', watch: [], change_triggers: []},
  load_checks: [],
  totals: {ride_minutes: 420, ride_days: 4, hard_sessions: 1, long_ride: null, strength_sessions: 0, strength_minutes: 0, completed: 0},
  days: WEEKDAYS.map((weekday, index) => ({date: `2026-12-${14 + index}`, weekday, sessions: []})),
 },
 scheduled: [], suggestions: [], has_activities: true, preferences: {},
};

async function stub(page: Page, weekly: {status: number; body: unknown}, week: unknown = trainingWeek) {
 const calls = {intensity: 0};
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  if (url.includes('/performance/weekly-intensity/')) {
   calls.intensity += 1;
   await route.fulfill({status: weekly.status, contentType: 'application/json', body: JSON.stringify(weekly.body)});
   return;
  }
  if (url.includes('/performance/trends/extremes/')) {
   await route.fulfill({status: 400, contentType: 'application/json', body: JSON.stringify({detail: 'Not enough history.'})});
   return;
  }
  const body = url.includes('/auth/session/') ? {user: signedInUser, csrf_token: 'test'}
   : url.includes('/performance/trends/compare/') ? {first: comparison, second: comparison}
   : url.includes('/training-week/') ? week
   : url.includes('/activities/') ? []
   : url.includes('/dashboard/') ? dashboard
   : url.includes('/strava/status/') ? {connected: false}
   : {};
  await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
 });
 return calls;
}

test.beforeAll(async () => { await startVite(); });
test.afterAll(() => { devServer?.kill('SIGTERM'); });

test('Trends titles the chart with the finding and offers the numbers @smoke', async ({page}) => {
 await stub(page, {status: 200, body: intensity});
 await page.goto(baseURL + '/performance/trends');
 const region = page.getByRole('region', {name: '8 h a week over the last 4 weeks, 19% of it hard'});
 await expect(region).toBeVisible();
 await expect(region.getByText('Up 2.5 h a week from the 4 weeks before. This week: 2 h of 7 h planned.')).toBeVisible();
 await expect(region.getByRole('list', {name: 'Legend'}).getByRole('listitem')).toHaveText(['Easy', 'Moderate', 'Hard', 'Not rated', 'Planned (paler bar beside each week)']);
 const swatch = (label: string) => region.getByRole('list', {name: 'Legend'}).getByRole('listitem').filter({hasText: label}).locator('span');
 await expect(swatch('Easy')).toHaveCSS('background-image', 'none');
 await expect(swatch('Moderate')).toHaveCSS('background-image', /repeating-linear-gradient/);
 await expect(swatch('Hard')).toHaveCSS('background-image', /repeating-linear-gradient/);
 await expect(swatch('Not rated')).toHaveCSS('background-image', /radial-gradient/);
 const chart = region.getByRole('img', {name: /Hours ridden each week by intensity/});
 await expect(chart).toBeVisible();
 const fills = await chart.locator('rect').evaluateAll(nodes => nodes.map(node => node.getAttribute('fill')).filter((fill): fill is string => Boolean(fill)));
 expect(fills).toContain('#00a888');
 expect(fills.some(fill => fill.startsWith('url(#') && fill.includes('-moderate'))).toBe(true);
 expect(fills.some(fill => fill.startsWith('url(#') && fill.includes('-hard'))).toBe(true);
 expect(fills.some(fill => fill.startsWith('url(#') && fill.includes('-unknown'))).toBe(true);
 await expect(chart.locator('pattern line')).toHaveCount(3);
 await expect(chart.locator('pattern circle')).toHaveCount(1);
 await expect(region.getByLabel('This week: 2 h ridden, easy 1 h, hard 0.5 h, not rated 0.5 h; 7 h planned, easy 4 h, moderate 1 h, hard 2 h')).toHaveCount(1);
 await expect(region.getByText(/Not rated: rides without Strava relative effort/)).toBeVisible();

 await region.getByText('Show the numbers').click();
 const thisWeek = region.getByRole('row', {name: /This week/});
 await expect(thisWeek.getByRole('cell')).toHaveText(['1 h of 4 h', '0 h of 1 h', '0.5 h of 2 h', '0.5 h']);
 await expect(region.getByRole('row')).toHaveCount(13);
});

test('the chart fits a 360 px phone without sideways scrolling', async ({page}) => {
 await page.setViewportSize({width: 360, height: 780});
 await stub(page, {status: 200, body: intensity});
 await page.goto(baseURL + '/performance/trends');
 const chart = page.getByRole('img', {name: /Hours ridden each week by intensity/});
 await expect(chart).toBeVisible();
 const box = await chart.boundingBox();
 expect(box && box.x + box.width).toBeLessThanOrEqual(360);
 await page.getByText('Show the numbers').click();
 const table = await page.locator('.intensity-table table').boundingBox();
 expect(table && table.x + table.width).toBeLessThanOrEqual(360);
});

test('no rides says what would fill the chart', async ({page}) => {
 await stub(page, {status: 200, body: {today: '2026-12-16', weeks: starts.map(start => week(start, [0, 0, 0, 0]))}});
 await page.goto(baseURL + '/performance/trends');
 await expect(page.getByRole('heading', {name: 'No rides in the last 12 weeks'})).toBeVisible();
 await expect(page.getByText(/Import rides from Strava or upload FIT files/)).toBeVisible();
});

test('without consent the chart shows the reason and the rest of Trends still loads', async ({page}) => {
 await stub(page, {status: 403, body: {detail: 'Turn on training data consent in My profile to see riding by intensity.'}});
 await page.goto(baseURL + '/performance/trends');
 const region = page.getByRole('region', {name: 'Riding by intensity'});
 await expect(region.getByText('Turn on training data consent in My profile to see riding by intensity.')).toBeVisible();
 await expect(page.getByRole('heading', {name: 'Performance Trends'})).toBeVisible();
});

test('This Week shows the same weeks beside the plan', async ({page}) => {
 await stub(page, {status: 200, body: intensity});
 await page.goto(baseURL + '/plan');
 await expect(page.getByRole('region', {name: 'This week at a glance'})).toBeVisible();
 await expect(page.getByRole('heading', {name: '8 h a week over the last 4 weeks, 19% of it hard'})).toBeVisible();
});

test('This Week shows the chart before a plan is generated, and reloads it when the week changes', async ({page}) => {
 const calls = await stub(page, {status: 200, body: intensity}, {...trainingWeek, week: null, has_activities: true});
 await page.goto(baseURL + '/plan');
 await expect(page.getByRole('heading', {name: '8 h a week over the last 4 weeks, 19% of it hard'})).toBeVisible();
 await expect.poll(() => calls.intensity).toBe(1);
 await page.getByRole('button', {name: 'Next week'}).click();
 await expect.poll(() => calls.intensity).toBe(2);
});

test('the title never claims a hard share it can’t measure', async ({page}) => {
 const unrated = {today: '2026-12-16', weeks: starts.map((start, i) => week(start, i < 7 ? [3, 0, 1, 0] : [0, 0, 0, 2]))};
 await stub(page, {status: 200, body: unrated});
 await page.goto(baseURL + '/performance/trends');
 await expect(page.getByRole('heading', {name: '2 h a week over the last 4 weeks, none of it rated by intensity'})).toBeVisible();

 await page.unrouteAll({behavior: 'ignoreErrors'});
 const idle = {today: '2026-12-16', weeks: starts.map((start, i) => week(start, i < 7 ? [3, 0, 1, 0] : [0, 0, 0, 0]))};
 await stub(page, {status: 200, body: idle});
 await page.goto(baseURL + '/performance/trends');
 await expect(page.getByRole('heading', {name: 'No rides in the last 4 complete weeks'})).toBeVisible();
});

test('a hard share beside unrated riding names its base', async ({page}) => {
 const mixed = {today: '2026-12-16', weeks: starts.map((start, i) => week(start, i < 7 ? [3, 0, 1, 0] : [0, 0, 1, 7]))};
 await stub(page, {status: 200, body: mixed});
 await page.goto(baseURL + '/performance/trends');
 await expect(page.getByRole('heading', {name: '8 h a week over the last 4 weeks, 100% of rated riding hard'})).toBeVisible();
});

test('This Week labels the week the plan shows, not the rider’s current week', async ({page}) => {
 const earlier = {...trainingWeek, week_start: '2026-12-07', week: {...trainingWeek.week, week_start: '2026-12-07', week_end: '2026-12-13'}};
 await stub(page, {status: 200, body: intensity}, earlier);
 await page.goto(baseURL + '/plan');
 await expect(page.getByText(/Week of Dec 7: 8 h of 8 h planned\./)).toBeVisible();
});

test('a plan week outside the chart highlights no other week', async ({page}) => {
 const next = {...trainingWeek, week_start: '2026-12-21', week: {...trainingWeek.week, week_start: '2026-12-21', week_end: '2026-12-27'}};
 await stub(page, {status: 200, body: intensity}, next);
 await page.goto(baseURL + '/plan');
 await expect(page.getByRole('heading', {name: '8 h a week over the last 4 weeks, 19% of it hard'})).toBeVisible();
 await expect(page.getByText(/planned\./)).toHaveCount(0);
 await expect(page.getByLabel(/^This week:/)).toHaveCount(0);
 await expect(page.locator('.intensity-current')).toHaveCount(0);
});

test('an earlier plan week is labelled under its own bar', async ({page}) => {
 const earlier = {...trainingWeek, week_start: '2026-12-07', week: {...trainingWeek.week, week_start: '2026-12-07', week_end: '2026-12-13'}};
 await stub(page, {status: 200, body: intensity}, earlier);
 await page.goto(baseURL + '/plan');
 const chart = page.locator('.wk-side');
 const label = chart.locator('.intensity-current');
 await expect(label).toHaveText('Dec 7');
 const box = await label.boundingBox(), slot = await chart.locator('.intensity-week').nth(10).locator('.intensity-hit').boundingBox();
 const middle = box!.x + box!.width / 2;
 expect(middle).toBeGreaterThan(slot!.x);
 expect(middle).toBeLessThan(slot!.x + slot!.width);
});

test('a focused week is outlined for keyboard users', async ({page}) => {
 await stub(page, {status: 200, body: intensity});
 await page.goto(baseURL + '/performance/trends');
 const week = page.locator('.intensity-week').first();
 await week.waitFor();
 // Hover only fills the bar. The stroke is there so keyboard focus is visible.
 await week.hover();
 await expect(week.locator('.intensity-hit')).toHaveCSS('stroke', 'none');
 await page.keyboard.press('Tab');
 await week.focus();
 const hit = week.locator('.intensity-hit');
 await expect(hit).toHaveCSS('stroke', 'rgb(142, 203, 255)');
 await expect(hit).toHaveCSS('stroke-width', '1.5px');
});

test('the date beside a highlighted week is left off so the labels do not overlap @smoke', async ({page}) => {
 const earlier = {...trainingWeek, week_start: '2026-12-07', week: {...trainingWeek.week, week_start: '2026-12-07', week_end: '2026-12-13'}};
 await stub(page, {status: 200, body: intensity}, earlier);
 await page.goto(baseURL + '/plan');
 const chart = page.locator('.wk-side .intensity-chart');
 const dates = chart.locator('.intensity-axis');
 await expect(chart.locator('.intensity-current')).toHaveText('Dec 7');
 await expect(dates.filter({hasText: /^Nov 30$/})).toHaveCount(0);
 await expect(dates.filter({hasText: /^Nov 9$/})).toHaveCount(1);
 await expect(dates.filter({hasText: /^Sep 28$/})).toHaveCount(1);
 await expect(dates.filter({hasText: /^Oct 19$/})).toHaveCount(1);
 const label = await chart.locator('.intensity-current').boundingBox();
 const svg = await chart.boundingBox();
 expect(svg!.x + svg!.width - (label!.x + label!.width)).toBeGreaterThan(16);
});

test('this week keeps its short label, and the date two weeks back still shows @smoke', async ({page}) => {
 await stub(page, {status: 200, body: intensity});
 await page.goto(baseURL + '/performance/trends');
 const chart = page.locator('.intensity-chart');
 const dates = chart.locator('.intensity-axis');
 await expect(chart.locator('.intensity-current')).toHaveText('This wk');
 await expect(dates.filter({hasText: /^Nov 30$/})).toHaveCount(1);
 await expect(dates.filter({hasText: /^Dec 7$/})).toHaveCount(0);
 await expect(dates.filter({hasText: /^Dec 14$/})).toHaveCount(0);
 const older = await dates.filter({hasText: /^Nov 30$/}).boundingBox();
 const current = await chart.locator('.intensity-current').boundingBox();
 expect(older!.x + older!.width).toBeLessThanOrEqual(current!.x + 1);
 // The last bar's label is pulled to the chart edge. A centred label hangs past it.
 const svg = await chart.boundingBox();
 const rightGap = svg!.x + svg!.width - (current!.x + current!.width);
 expect(rightGap).toBeGreaterThanOrEqual(-2);
 expect(rightGap).toBeLessThanOrEqual(6);
});

test('the date after a highlighted week is left off, and the date two weeks before stays', async ({page}) => {
 const shown = {...trainingWeek, week_start: '2026-11-23', week: {...trainingWeek.week, week_start: '2026-11-23', week_end: '2026-11-29'}};
 await stub(page, {status: 200, body: intensity}, shown);
 await page.goto(baseURL + '/plan');
 const chart = page.locator('.wk-side .intensity-chart');
 const dates = chart.locator('.intensity-axis');
 await expect(chart.locator('.intensity-current')).toHaveText('Nov 23');
 await expect(dates.filter({hasText: /^Nov 30$/})).toHaveCount(0);
 await expect(dates.filter({hasText: /^Nov 9$/})).toHaveCount(1);
 await expect(dates.filter({hasText: /^Oct 19$/})).toHaveCount(1);
 await expect(dates.filter({hasText: /^Sep 28$/})).toHaveCount(1);
});

test('a plan week the chart does not include still dates every third week', async ({page}) => {
 const next = {...trainingWeek, week_start: '2026-12-21', week: {...trainingWeek.week, week_start: '2026-12-21', week_end: '2026-12-27'}};
 await stub(page, {status: 200, body: intensity}, next);
 await page.goto(baseURL + '/plan');
 const dates = page.locator('.wk-side .intensity-chart .intensity-axis');
 await expect(page.locator('.intensity-current')).toHaveCount(0);
 await expect(dates.filter({hasText: /^Sep 28$/})).toHaveCount(1);
 await expect(dates.filter({hasText: /^Oct 19$/})).toHaveCount(1);
 await expect(dates.filter({hasText: /^Nov 9$/})).toHaveCount(1);
 await expect(dates.filter({hasText: /^Nov 30$/})).toHaveCount(1);
});
