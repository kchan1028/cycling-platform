// @covers frontend/src/components/CoachExplanationNote.tsx
// @covers frontend/src/components/coachExplanationNote.css
// @covers frontend/src/components/GoalProgress.tsx
// @covers frontend/src/components/PowerProfile.tsx
// @covers frontend/src/api/goals.ts
// @covers frontend/src/api/performance.ts
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const TIMEZONE = 'America/Los_Angeles';
test.use({locale: 'en-US', timezoneId: TIMEZONE});

const frontendDir = path.resolve(process.cwd(), 'frontend');
const today = '2026-06-15';
const signedInUser = {email: 'person@example.com', username: 'person', email_verified: true};

const goalState = (note: unknown) => ({
 goal: {metric: 'ftp', target: 280, target_date: '2026-09-30', set_by: 'coach', updated_at: '2026-06-01T12:00:00Z', revision: 'rev-1'},
 today, note, status: 'on_track', reason: null,
 points: [{date: '2026-03-31', value: 260}, {date: today, value: 270}],
 current: 270, trend: {per_month: 4, projected: 284, since: '2026-03-31', points: 3}, needed_per_month: 3,
});
const coraNote = {body: 'Chosen for the hill climb on 30 September.', by: 'Cora Coach', by_you: false, updated_at: '2026-06-10T09:00:00Z'};
const limiterNote = {body: 'The threshold sessions get you up the long climbs.', by: 'Cora Coach', by_you: false, updated_at: '2026-06-12T09:00:00Z'};
const profile = (note: unknown) => ({
 margin_pct: 10, min_rides: 3, min_durations: 3, window_days: 90, rule_confirmed: false,
 durations: [{seconds: 5, duration: '5 s', tests: 'sprint'}, {seconds: 1200, duration: '20 min', tests: 'threshold'}],
 even_shape: [{seconds: 5, ratio: 3.9}, {seconds: 1200, ratio: 1}],
 train_limiter: true, limiter_note: note,
 periods: [{start: '2026-03-18', end: '2026-06-15', rides: 2, rides_with_power: 1, judged: false, reason: 'few_rides', efforts: []}],
});
const rider = {id: 7, name: 'Ann Rider', ftp: 250, weight_kg: 70, weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete',
 timezone: TIMEZONE, performance_data_confirmed: true};

let devServer: ChildProcess | undefined;
let baseURL = '';

function freePort(): Promise<number> {
 return new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
   const address = server.address();
   if (!address || typeof address === 'string') { server.close(); reject(new Error('Could not reserve a port')); return; }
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
  try { if ((await fetch(url)).ok) { devServer = child; baseURL = url; return; } } catch { /* not up yet */ }
  await new Promise(resolve => setTimeout(resolve, 200));
 }
 child.kill('SIGTERM');
 throw new Error(`Vite did not start\n${log}`);
}

async function install(page: Page, role: 'athlete' | 'coach', state: {goal: unknown; limiter: unknown},
 onSave: (topic: string, body: {body: string; expected_updated_at: string | null}) => {status: number; body: unknown} = (_topic, body) =>
  ({status: 200, body: {note: body.body ? {body: body.body, by: 'Kim Coach', by_you: true, updated_at: '2026-06-15T18:00:00Z'} : null}})) {
 const saves: {topic: string; body: unknown}[] = [];
 await page.route('http://localhost:8000/**', async route => {
  const request = route.request();
  const {pathname} = new URL(request.url());
  const json = (body: unknown, status = 200) => route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body)});
  if (pathname === '/api/auth/session/') return json({user: signedInUser, csrf_token: 'test'});
  if (pathname === '/api/dashboard/') return json({
   athlete: role === 'coach' ? {id: 3, name: 'Kim Coach', ftp: 280, weekly_hours: 10, primary_goal: 'Coaching', role: 'coach', timezone: TIMEZONE} : rider,
   state: {readiness: 76, acute_load: 55, chronic_load: 42, form: 4},
   recommendation: {workout: {name: 'Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
   upcoming: [], announcements: [],
  });
  const noteSave = pathname.match(/^\/api\/coach\/athletes\/11\/notes\/(goal|limiter)\/$/);
  if (noteSave && request.method() === 'PUT') {
   const body = request.postDataJSON();
   saves.push({topic: noteSave[1], body});
   const reply = onSave(noteSave[1], body);
   return json(reply.body, reply.status);
  }
  if (pathname.endsWith('/goal/suggestion/')) return json({suggestion: null, reason: 'no_limiter'});
  if (pathname === '/api/goal/' || pathname === '/api/coach/athletes/11/goal/') return json(goalState(state.goal));
  if (pathname.endsWith('/power-profile/')) return json(profile(state.limiter));
  if (pathname === '/api/coach/athletes/11/workouts/') return json({
   athlete: {id: 11, name: 'Ann Rider', primary_goal: 'Criterium', ftp: 250, weekly_hours: 8}, workouts: [], events: [], suggestions: [],
  });
  if (pathname === '/api/coach/athletes/11/profile/') return json({goals: '', limiters: '', injury_history: '', notes: '', updated_at: null});
  if (pathname === '/api/performance/analysis/') return json({
   athlete_name: 'Ann Rider', today, power_history: [],
   power_model: {date: today, cp_watts: 255.4, w_prime_joules: 20000, status: 'estimated', efforts: [{seconds: 180, watts: 400.2, ride_id: 4}]},
   load: {race_date: null, projected_form: null, power_rides: 0, estimated_rides: 0, days: [{date: today, fitness: 40, fatigue: 32, form: 8, projected: false}]},
  });
  if (pathname === '/api/performance/') return json({
   athlete: rider, w_kg: 3.6, power_curve_window_days: 90, power_curve_rides: {in_window: 0, with_power: 0}, power_curve: [],
   power_zones: [], peak_performances: [], training_load: {ctl: 40, atl: 35, tsb: 5},
   hr_vs_power: {efficiency_factor: null, avg_hr: null, avg_np: null, rides: 0}, cadence: {avg_rpm: null, rides: 0},
   durability: {rides_analysed: 0, levels: []},
  });
  if (pathname.startsWith('/api/coach/') || pathname === '/api/activities/' || pathname === '/api/workouts/') return json([]);
  return json({});
 });
 return saves;
}

test.beforeAll(async () => { await startVite(); });
test.afterAll(() => { devServer?.kill('SIGTERM'); });

test('a coach adds a note on the goal and changes another coach’s limiter note @smoke', async ({page}) => {
 const saves = await install(page, 'coach', {goal: null, limiter: limiterNote});
 await page.goto(baseURL + '/coaching/11');

 const goal = page.locator('.goal-progress');
 const goalNote = goal.getByRole('group', {name: 'Coach’s note on this goal'});
 await goalNote.getByRole('button', {name: 'Add a note'}).click();
 const field = goalNote.getByLabel(/Note for your athlete/);
 await expect(field).toHaveAttribute('maxlength', '500');
 await expect(goalNote.getByRole('button', {name: 'Save note'})).toBeDisabled();
 await field.fill('Chosen for the hill climb.');
 await expect(goalNote).toContainText('474 characters left');
 await goalNote.getByRole('button', {name: 'Save note'}).click();
 await expect(goalNote.getByText('Chosen for the hill climb.')).toBeVisible();
 await expect(goalNote).toContainText('You, Jun 15, 2026');
 expect(saves[0]).toEqual({topic: 'goal', body: {body: 'Chosen for the hill climb.', expected_updated_at: null, goal_revision: 'rev-1'}});

 const limiter = page.locator('.power-profile').getByRole('group', {name: 'Coach’s note on the limiter'});
 await expect(limiter).toContainText(limiterNote.body);
 await expect(limiter).toContainText('Cora Coach, Jun 12, 2026');
 await limiter.getByRole('button', {name: 'Change note'}).click();
 await limiter.getByLabel(/Change the note/).fill('Threshold work for the long climbs.');
 await limiter.getByRole('button', {name: 'Save note'}).click();
 await expect(limiter).toContainText('Threshold work for the long climbs.');
 expect(saves[1]).toEqual({topic: 'limiter', body: {body: 'Threshold work for the long climbs.', expected_updated_at: limiterNote.updated_at, goal_revision: null}});
});

test('a save refused because another coach changed the note shows the latest note', async ({page}) => {
 await install(page, 'coach', {goal: coraNote, limiter: null},
  () => ({status: 409, body: {detail: 'This note was changed by another coach. It now shows the latest version; change it again if you still need to.', note: coraNote}}));
 await page.goto(baseURL + '/coaching/11');
 const goalNote = page.locator('.goal-progress').getByRole('group', {name: 'Coach’s note on this goal'});
 await goalNote.getByRole('button', {name: 'Change note'}).click();
 await goalNote.getByLabel(/Change the note/).fill('Mine');
 await goalNote.getByRole('button', {name: 'Save note'}).click();
 await expect(goalNote.getByRole('alert')).toContainText('changed by another coach');
 await expect(goalNote).toContainText(coraNote.body);
 await expect(goalNote.getByRole('textbox')).toHaveCount(0);
});

test('the rider reads the coach’s notes with who wrote them and when, on a phone', async ({page}) => {
 await page.setViewportSize({width: 360, height: 800});
 const saves = await install(page, 'athlete', {goal: coraNote, limiter: limiterNote});
 await page.goto(baseURL + '/performance/analysis');
 const goalNote = page.locator('.goal-progress').getByRole('group', {name: 'Coach’s note on this goal'});
 await expect(goalNote).toContainText(coraNote.body);
 await expect(goalNote).toContainText('Cora Coach, Jun 10, 2026');
 await expect(goalNote.getByRole('button')).toHaveCount(0);
 expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
 await page.locator('.goal-progress').getByRole('button', {name: 'Change goal'}).click();
 await expect(page.locator('.goal-progress')).toContainText('Changing the goal removes the coach’s note on it.');

 await page.goto(baseURL + '/performance');
 const limiter = page.locator('.power-profile').getByRole('group', {name: 'Coach’s note on the limiter'});
 await expect(limiter).toContainText(limiterNote.body);
 await expect(limiter).toContainText('Cora Coach, Jun 12, 2026');
 await expect(limiter.getByRole('button')).toHaveCount(0);
 expect(saves).toEqual([]);
});

test('without a note the rider sees nothing extra', async ({page}) => {
 await install(page, 'athlete', {goal: null, limiter: null});
 await page.goto(baseURL + '/performance/analysis');
 await expect(page.locator('.goal-progress .chart-finding')).toBeVisible();
 await expect(page.locator('.coach-explanation')).toHaveCount(0);
});
