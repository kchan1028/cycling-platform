// @covers frontend/src/components/FollowUpQueue.tsx
// @covers frontend/src/components/CoachRoster.tsx
// @covers frontend/src/pages/Coaching.tsx
// @covers frontend/src/api/coach.ts
import {expect, test, type Page, type Route} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const frontendDir = path.resolve(process.cwd(), 'frontend');
const signedInUser = {email: 'coach@example.com', username: 'coach', email_verified: true};
const dashboard = {
 athlete: {id: 3, name: 'Coach Kim', ftp: 280, weekly_hours: 10, primary_goal: 'Coaching', role: 'coach', timezone: 'America/Los_Angeles'},
 state: {readiness: 80, acute_load: 70, chronic_load: 65, form: 5},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [],
 announcements: [],
};
const people = [{id: 11, name: 'Ada'}, {id: 12, name: 'Bea'}];

type Item = {key: string; kind: string; date: string; text: string; ride_id: number | null; reviewed_at: string | null};
function queue(): {days: number; athletes: {athlete: {id: number; label: string}; items: Item[]}[]} {
 return {days: 14, athletes: [
  {athlete: {id: 11, label: 'Ada'}, items: [
   {key: 'check_in:sleep:2026-12-15', kind: 'check_in', date: '2026-12-15', text: "Under 6 hours' sleep on the last 3 readings.", ride_id: null, reviewed_at: null},
   {key: 'missed:41', kind: 'missed', date: '2026-12-14', text: 'Missed VO2 intervals (75 min).', ride_id: null, reviewed_at: null},
   {key: 'below_target:42', kind: 'below_target', date: '2026-12-12', text: 'Threshold: 80% of work time below the power target.', ride_id: 77, reviewed_at: '2026-12-16T18:00:00Z'},
  ]},
  {athlete: {id: 12, label: 'Bea'}, items: [
   {key: 'missed:51', kind: 'missed', date: '2026-12-13', text: 'Missed Endurance (90 min).', ride_id: null, reviewed_at: null},
  ]},
 ]};
}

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
  if (child.exitCode != null) break;
  try { if ((await fetch(url)).ok) { devServer = child; baseURL = url; return; } } catch { /* not up yet */ }
  await new Promise(resolve => setTimeout(resolve, 200));
 }
 child.kill('SIGTERM');
 throw new Error(`Vite did not start\n${log}`);
}

function json(route: Route, status: number, body: unknown) {
 return route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body)});
}

async function openCoaching(page: Page, followUp: (route: Route) => Promise<void>) {
 await page.route('http://localhost:8000/**', async route => {
  const {pathname} = new URL(route.request().url());
  if (pathname === '/api/auth/session/') return json(route, 200, {user: signedInUser, csrf_token: 'test'});
  if (pathname === '/api/coach/follow-up/') return followUp(route);
  if (pathname === '/api/coach/roster/') {
   return json(route, 200, {week_start: '2026-12-14', week_end: '2026-12-20', athletes: people.map(athlete => ({
    athlete, sessions: [], totals: {completed: 0, missed: 0, planned: 0, drafts: 0, changed: 0},
    check_in_flags: athlete.id === 11 ? [{kind: 'sleep', message: "Under 6 hours' sleep on the last 3 readings."}] : [],
   }))});
  }
  if (pathname === '/api/coach/team/') return json(route, 200, {weeks: 4, athletes: []});
  const body = pathname === '/api/coach/athletes/' ? people
   : pathname === '/api/dashboard/' ? dashboard
   : pathname === '/api/strava/status/' ? {connected: false}
   : [];
  return json(route, 200, body);
 });
 await page.goto(baseURL + '/coaching');
 await expect(page.getByRole('heading', {name: 'My Athletes'})).toBeVisible();
}

test.beforeAll(async () => { await startVite(); });
test.afterAll(() => { devServer?.kill('SIGTERM'); });
test.use({locale: 'en-US', timezoneId: 'America/Los_Angeles'});

test('a coach works through the follow-up queue by athlete @smoke', async ({page}) => {
 const data = queue();
 const posts: unknown[] = [];
 await openCoaching(page, async route => {
  if (route.request().method() === 'POST') {
   const body = route.request().postDataJSON();
   posts.push(body);
   const reviewed_at = body.reviewed ? '2026-12-17T17:00:00Z' : null;
   // Kept as the server keeps it, so the reload after each mark shows it.
   const item = data.athletes.find(group => group.athlete.id === body.athlete_id)?.items.find(i => i.key === body.key);
   if (item) item.reviewed_at = reviewed_at;
   return json(route, 200, {key: body.key, reviewed_at});
  }
  return json(route, 200, data);
 });

 const section = page.getByRole('region', {name: /Follow-up/});
 await expect(section.getByRole('heading', {name: 'Follow-up · 3 to review'})).toBeVisible();
 const ada = section.getByRole('article', {name: 'Ada'});
 const items = ada.getByRole('listitem');
 await expect(items).toHaveCount(3);
 await expect(items.nth(0)).toContainText("Dec 15 · Under 6 hours' sleep on the last 3 readings.");
 await expect(items.nth(2)).toContainText('Reviewed Dec 16');

 // Each item links to its source.
 await expect(items.nth(0).getByRole('link', {name: 'See check-ins'})).toHaveAttribute('href', '#roster-athlete-11');
 await expect(items.nth(1).getByRole('link', {name: 'Open calendar'})).toHaveAttribute('href', '/coaching/11');
 await expect(items.nth(2).getByRole('link', {name: 'Open ride'})).toHaveAttribute('href', '/coaching/11/rides/77');
 await expect(page.locator('#roster-athlete-11')).toBeAttached();

 await ada.getByRole('button', {name: /^Mark reviewed: Ada, Missed VO2/}).click();
 await expect(section.getByRole('heading', {name: 'Follow-up · 2 to review'})).toBeVisible();
 await expect(ada.getByRole('button', {name: /^Reopen: Ada, Missed VO2/})).toBeVisible();
 await ada.getByRole('button', {name: /^Reopen: Ada, Threshold/}).click();
 await expect(section.getByRole('heading', {name: 'Follow-up · 3 to review'})).toBeVisible();
 expect(posts).toEqual([
  {athlete_id: 11, key: 'missed:41', reviewed: true},
  {athlete_id: 11, key: 'below_target:42', reviewed: false},
 ]);
 await expect(section.getByRole('article', {name: 'Bea'}).getByRole('listitem')).toHaveCount(1);
});

test('a failed load is a status message with a retry, and an empty queue says so', async ({page}) => {
 let fail = true;
 await openCoaching(page, route => fail
  ? json(route, 500, {detail: 'Server error'})
  : json(route, 200, {days: 14, athletes: []}));
 const section = page.getByRole('region', {name: /Follow-up/});
 await expect(section.getByRole('status')).toContainText('Follow-up didn’t load');
 fail = false;
 await section.getByRole('button', {name: 'Try again'}).click();
 await expect(section.getByText('Nothing to follow up.')).toBeVisible();
});

test('a failed mark keeps the item open and says why', async ({page}) => {
 await openCoaching(page, route => route.request().method() === 'POST'
  ? json(route, 404, {detail: 'That item is no longer in the queue.'})
  : json(route, 200, queue()));
 const section = page.getByRole('region', {name: /Follow-up/});
 await section.getByRole('button', {name: /^Mark reviewed: Bea/}).click();
 await expect(section.getByRole('alert')).toHaveText('That item is no longer in the queue.');
 await expect(section.getByRole('heading', {name: 'Follow-up · 3 to review'})).toBeVisible();
});
