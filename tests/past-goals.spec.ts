// @covers frontend/src/components/PastGoals.tsx
// @covers frontend/src/components/GoalProgress.tsx
// @covers frontend/src/utils/goalProgress.ts
// @covers frontend/src/api/goals.ts
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const TIMEZONE = 'America/Los_Angeles';
test.use({locale: 'en-US', timezoneId: TIMEZONE});

const frontendDir = path.resolve(process.cwd(), 'frontend');
const signedInUser = {email: 'rider@example.com', username: 'rider', email_verified: true};
const today = '2026-06-15';

const analysis = {
 athlete_name: 'Rider Lee', today,
 power_model: {
  date: today, cp_watts: 255.4, w_prime_joules: 20000, status: 'estimated',
  efforts: [{seconds: 180, watts: 400.2, ride_id: 4}],
 },
 power_history: [],
 load: {
  race_date: null, projected_form: null, power_rides: 0, estimated_rides: 0,
  days: [{date: today, fitness: 40, fatigue: 32, form: 8, projected: false}],
 },
};

const current = {
 goal: {metric: 'ftp', target: 290, target_date: '2026-10-31', set_by: 'you', updated_at: '2026-06-01T12:00:00Z', revision: 'rev-now'},
 today, status: 'on_track', reason: null,
 points: [{date: '2026-03-31', value: 260}, {date: today, value: 272}],
 current: 272, trend: {per_month: 5, projected: 295, since: '2026-03-31', points: 3}, needed_per_month: 4,
};

const pastGoals = [
 {id: 2, metric: 'ftp', target: 280, target_date: '2026-09-30', set_by: 'you', set_at: '2026-02-01T12:00:00Z', closed_by: 'coach',
  closed_at: '2026-06-01T12:00:00Z', closed_on: '2026-06-01', closing: 'replaced', outcome: 'behind', closed_early: true, last_value: 268},
 {id: 1, metric: 'w300', target: 5.5, target_date: '2026-05-31', set_by: 'you', set_at: '2026-01-01T12:00:00Z', closed_by: 'you',
  closed_at: '2026-02-01T12:00:00Z', closed_on: '2026-02-01', closing: 'removed', outcome: 'too_little_data', closed_early: true, last_value: null},
];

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
 const deadline = Date.now() + 20_000;
 while (Date.now() < deadline) {
  if (child.exitCode != null) throw new Error(`Vite exited early\n${log}`);
  try {
   const response = await fetch(url);
   if (response.ok) { devServer = child; baseURL = url; return; }
  } catch { /* not accepting connections yet */ }
  await new Promise(resolve => setTimeout(resolve, 200));
 }
 child.kill('SIGTERM');
 throw new Error(`Vite did not start\n${log}`);
}

function shell(role: 'athlete' | 'coach', name: string) {
 return {
  athlete: {
   id: role === 'coach' ? 3 : 7, name, ftp: 250, weekly_hours: 8, primary_goal: 'Criterium',
   role, timezone: TIMEZONE,
  },
  state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
  recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
  upcoming: [],
  announcements: [],
 };
}

async function install(page: Page, role: 'athlete' | 'coach', history: () => {status?: number; body: unknown}) {
 const deleted: string[] = [];
 await page.route('http://localhost:8000/**', async route => {
  const {pathname} = new URL(route.request().url());
  const method = route.request().method();
  const json = (body: unknown, status = 200) => route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body)});
  if (pathname === '/api/auth/session/') return json({user: signedInUser, csrf_token: 'test'});
  if (pathname === '/api/dashboard/') return json(shell(role, role === 'coach' ? 'Coach Kim' : 'Rider Lee'));
  if (pathname.endsWith('/goal/suggestion/')) return json({suggestion: null, reason: 'no_limiter'});
  if (pathname.startsWith('/api/goal/history/') && method === 'DELETE') {
   deleted.push(pathname);
   return route.fulfill({status: 204});
  }
  if (pathname === '/api/goal/history/' || pathname === '/api/coach/athletes/11/goal/history/') {
   const reply = history();
   return json(reply.body, reply.status ?? 200);
  }
  if (pathname === '/api/goal/' || pathname === '/api/coach/athletes/11/goal/') return json(current);
  if (pathname === '/api/performance/analysis/') return json(analysis);
  if (pathname === '/api/coach/athletes/11/workouts/') return json({
   athlete: {id: 11, name: 'Ann Rider', primary_goal: 'Criterium', ftp: 250, weekly_hours: 8},
   workouts: [], events: [], suggestions: [],
  });
  if (pathname === '/api/coach/templates/') return json([]);
  if (pathname === '/api/coach/athletes/11/rides/') return json([]);
  if (pathname === '/api/activities/' || pathname === '/api/workouts/') return json([]);
  return json({});
 });
 return deleted;
}

test.beforeAll(async () => {
 await startVite();
});

test.afterAll(() => {
 devServer?.kill('SIGTERM');
});

test('a rider reviews past goals as they stood when closed and deletes one @smoke', async ({page}) => {
 const deleted = await install(page, 'athlete', () => ({body: {goals: pastGoals, reason: null}}));
 await page.goto(baseURL + '/performance/analysis');
 const section = page.locator('.goal-progress');
 await expect(section.getByRole('heading', {name: /On track/})).toBeVisible();
 const past = section.locator('.past-goals');
 await past.getByText('Past goals (2)').click();
 const items = past.locator('li');
 await expect(items.nth(0)).toContainText('FTP of 280 W by Sep 30, 2026');
 await expect(items.nth(0)).toContainText('Closed early, behind');
 await expect(items.nth(0)).toContainText('268 W when it closed. Replaced by your coach on Jun 1, 2026.');
 await expect(items.nth(1)).toContainText('Too little data to judge');
 await expect(items.nth(1)).toContainText('No value recorded when it closed. Removed by you on Feb 1, 2026.');

 await items.nth(1).getByRole('button', {name: 'Delete'}).click();
 await items.nth(1).getByRole('button', {name: 'Keep it'}).click();
 expect(deleted).toEqual([]);
 await items.nth(1).getByRole('button', {name: 'Delete'}).click();
 await items.nth(1).getByRole('button', {name: 'Delete', exact: true}).last().click();
 await expect(past.getByText('Past goals (1)')).toBeVisible();
 expect(deleted).toEqual(['/api/goal/history/1/']);
});

test('a failed load of past goals is only noted', async ({page}) => {
 await install(page, 'athlete', () => ({status: 500, body: {detail: 'Server error.'}}));
 await page.goto(baseURL + '/performance/analysis');
 const section = page.locator('.goal-progress');
 await expect(section.getByRole('status')).toHaveText('Past goals couldn’t be loaded.');
 await expect(section.getByRole('button', {name: 'Change goal'})).toBeVisible();
});

test('a coach sees past goals without delete, and a note without consent', async ({page}) => {
 let consent = true;
 await install(page, 'coach', () => ({body: consent ? {goals: pastGoals, reason: null} : {goals: null, reason: 'no_consent'}}));
 await page.goto(baseURL + '/coaching/11');
 const section = page.locator('.goal-progress');
 const past = section.locator('.past-goals');
 await past.getByText('Past goals (2)').click();
 await expect(past.locator('li').nth(0)).toContainText('Replaced by another coach on Jun 1, 2026.');
 await expect(past.getByRole('button', {name: 'Delete'})).toHaveCount(0);

 consent = false;
 await page.reload();
 await expect(section).toContainText('Past goals show once Ann Rider gives training data consent.');
});
