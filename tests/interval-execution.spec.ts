// @covers frontend/src/components/IntervalExecution.tsx
// @covers frontend/src/components/SeasonChart.tsx
// @covers frontend/src/utils/intervalExecution.ts
// @covers frontend/src/api/performance.ts
// @covers frontend/src/pages/Lab.tsx
// @covers backend/training/services/interval_execution.py
// @covers backend/training/views/interval_execution.py
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import {emptyPowerProfile} from './support/emptyPowerProfile';

const frontendDir = path.resolve(process.cwd(), 'frontend');
const athlete = {id: 7, name: 'Demo Athlete', ftp: 280, weight_kg: 72, weekly_hours: 10, primary_goal: 'Criterium', role: 'athlete'};

const today = new Date();
const daysAgo = (days: number) => new Date(today.getTime() - days * 86_400_000).toISOString().slice(0, 10);

const season = {
 today: daysAgo(0),
 rides: [
  {id: 71, name: 'Spring threshold', workout: '3 x 10 min threshold', date: daysAgo(120), metric: 'power', within_pct: 55,
   targeted_seconds: 1800, below_seconds: 600, within_seconds: 990, above_seconds: 210, recent: false},
  {id: 72, name: 'VO2 repeats on the long climb with a name that has to wrap on a phone', workout: '5 x 4 min VO2',
   date: daysAgo(20), metric: 'heart_rate', within_pct: 70, targeted_seconds: 1200, below_seconds: 300, within_seconds: 840,
   above_seconds: 60, recent: true},
  {id: 73, name: 'Sweet spot', workout: '2 x 20 min sweet spot', date: daysAgo(5), metric: 'power', within_pct: 90,
   targeted_seconds: 2400, below_seconds: 120, within_seconds: 2160, above_seconds: 120, recent: true},
 ],
 recent: {rides: 2, within_pct: 83},
 earlier: {rides: 1, within_pct: 55},
 left_out: {waiting: 1, no_usable_time: 2},
 rules: {days: 365, recent_days: 42, coverage_pct: 75, own_hard_pct: 88, confirmed: false},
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

async function install(page: Page, {failFirst = false, reply = season as unknown} = {}) {
 const requests: string[] = [];
 let failed = false;
 await page.route('http://localhost:8000/**', async route => {
  const url = new URL(route.request().url());
  const json = (body: unknown, status = 200) => route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body)});
  if (url.pathname.endsWith('/auth/session/')) return json({user: {email: 'rider@example.com', username: 'rider', email_verified: true}, csrf_token: 'test'});
  if (url.pathname.endsWith('/performance/interval-execution/')) {
   requests.push(url.pathname);
   if (failFirst && !failed) { failed = true; return json({detail: 'The service is down.'}, 503); }
   return json(reply);
  }
  if (url.pathname.includes('/power-profile/')) return json(emptyPowerProfile);
  if (url.pathname.endsWith('/dashboard/')) return json({athlete, state: {}, recommendation: null, upcoming: [], announcements: []});
  if (url.pathname.includes('/strava/status/')) return json({connected: false});
  if (url.pathname.includes('/garmin/status/')) return json({configured: false, connected: false});
  if (url.pathname.includes('/performance/')) return json({detail: 'not needed'}, 503);
  return json([]);
 });
 return requests;
}

test.beforeAll(async () => { await startVite(); });
test.afterAll(() => { devServer?.kill('SIGTERM'); });

test('Lab charts time in target on key sessions over the season with a table linking each ride, on a 360 px phone @smoke', async ({page}) => {
 await page.setViewportSize({width: 360, height: 800});
 const requests = await install(page);
 await page.goto(baseURL + '/lab');
 const card = page.getByRole('article', {name: 'Interval execution', exact: true});
 await expect(card.getByRole('heading', {level: 4})).toHaveText('83% of interval time in target in the last 6 weeks, up from 55% earlier in the season');
 await expect(card.getByRole('img', {name: /^Interval time in target \(%\): 3 rides .* lowest 55%, highest 90%, latest 90% in power target\.$/})).toBeVisible();
 await expect(card.getByText('1 key session is waiting for analysis.')).toBeVisible();
 await expect(card.getByText('2 key sessions had too little power or heart-rate time against a target to count.')).toBeVisible();
 await expect(card).not.toContainText('open a ride');
 expect(requests).toEqual(['/api/performance/interval-execution/']);

 // Every value is in the table as text, newest first, with a link to each ride.
 await card.getByText('View key sessions (3)').click();
 const rows = card.getByRole('table').getByRole('row');
 await expect(rows).toHaveCount(4);
 await expect(rows.nth(1)).toContainText('Sweet spot');
 await expect(rows.nth(1)).toContainText('2 x 20 min sweet spot');
 await expect(rows.nth(1)).toContainText('90% of 40 min (power)');
 await expect(rows.nth(2)).toContainText('70% of 20 min (heart rate)');
 await expect(rows.nth(3)).toContainText('10 min');
 await expect(card.getByRole('link', {name: 'Sweet spot'})).toHaveAttribute('href', '/activities/73');

 // The working is behind a tap, and says the values are a working estimate.
 const note = card.locator('details.rule-note');
 await note.locator('summary').click();
 await expect(note.locator('.rule-note-estimate')).toBeVisible();
 await expect(note).toContainText('at least 75% of its planned work time');
 await expect(note).toContainText('planned at 88% of FTP or harder');

 const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
 expect(overflow).toBeLessThanOrEqual(0);
 const box = await card.boundingBox();
 expect(box && box.x + box.width).toBeLessThanOrEqual(360);
});

test('no key sessions yet says how they get checked', async ({page}) => {
 await install(page, {reply: {...season, rides: [], recent: null, earlier: null, left_out: {waiting: 0, no_usable_time: 0}}});
 await page.goto(baseURL + '/lab');
 const card = page.getByRole('article', {name: 'Interval execution', exact: true});
 await expect(card.getByRole('heading', {level: 4})).toHaveText('No key sessions with interval time in target yet');
 await expect(card).toContainText('Match a ride to a structured workout and its intervals are checked when the ride is analysed.');
 await expect(card.getByRole('img')).toHaveCount(0);
});

test('a failed load says so without breaking Lab, and tries again', async ({page}) => {
 await install(page, {failFirst: true});
 await page.goto(baseURL + '/lab');
 const card = page.getByRole('article', {name: 'Interval execution', exact: true});
 await expect(card.getByRole('status')).toContainText('Couldn’t load interval execution.');
 await expect(page.getByRole('article', {name: 'Durability', exact: true})).toBeVisible();
 await card.getByRole('button', {name: 'Try again'}).click();
 await expect(card.getByRole('heading', {level: 4})).toHaveText(/^83% of interval time in target/);
});
