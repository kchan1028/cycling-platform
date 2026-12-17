// @covers frontend/src/components/WorkoutBlockDialog.tsx
// @covers frontend/src/api/workoutBlocks.ts
// @covers frontend/src/utils/workoutBlock.ts
// @covers frontend/src/pages/Calendar.tsx
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const TIMEZONE = 'America/Los_Angeles';
const FIXED_NOW = new Date(2026, 11, 9, 12, 0, 0);   // Wednesday 9 Dec 2026
test.use({timezoneId: TIMEZONE, locale: 'en-US'});

const frontendDir = path.resolve(process.cwd(), 'frontend');
const signedInUser = {email: 'rider@example.com', username: 'rider', email_verified: true};
const dashboard = {
 athlete: {id: 7, name: 'Demo Athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete', timezone: TIMEZONE},
 state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [],
 announcements: [],
};

const session = (id: number, date: string, name: string, minutes = 60) =>
 ({id, date, name, workout_type: 'Endurance', duration_minutes: minutes, is_draft: false});
const workout = (id: number, date: string, name: string) =>
 ({id, scheduled_date: date, name, workout_type: 'Endurance', duration_minutes: 60, target_intensity: 0.7, status: 'planned', notes: ''});

const PREVIEW = {
 mode: 'move', start: '2026-12-07', end: '2026-12-13', new_start: '2026-12-14', shift_days: 7, preview_token: 'tok-1',
 placements: [
  {...session(1, '2026-12-08', 'Tempo'), new_date: '2026-12-15', existing: [session(9, '2026-12-15', 'Club ride')], conflict: null},
  {...session(2, '2026-12-12', 'Long ride', 180), new_date: '2026-12-19', existing: [],
   conflict: {reason: 'too_long', limit_minutes: 120, day_minutes: 180}},
 ],
 skipped: [{...session(3, '2026-12-07', 'Recovery'), reason: 'ride_linked'}],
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

type Posted = {path: string; body: Record<string, unknown>};

async function stubCalendar(page: Page, applyStatus = 200) {
 const posts: Posted[] = [];
 let moved = false;
 await page.route('http://localhost:8000/**', async route => {
  const request = route.request();
  const url = new URL(request.url());
  const reply = (body: unknown, status = 200) =>
   route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body)});
  if (url.pathname.includes('/workout-blocks/')) {
   posts.push({path: url.pathname, body: request.postDataJSON()});
   if (url.pathname.endsWith('/preview/')) return reply(PREVIEW);
   if (applyStatus !== 200) return reply({detail: 'This calendar changed after the preview. Preview again.'}, applyStatus);
   moved = true;
   return reply({mode: 'move', workouts: [workout(1, '2026-12-15', 'Tempo'), workout(2, '2026-12-19', 'Long ride')],
    skipped: PREVIEW.skipped, garmin_sync: {1: 'updated'}, wahoo_resend: 1});
  }
  if (url.pathname.endsWith('/workouts/')) {
   return reply(moved ? [workout(1, '2026-12-15', 'Tempo'), workout(2, '2026-12-19', 'Long ride')]
    : [workout(1, '2026-12-08', 'Tempo'), workout(2, '2026-12-12', 'Long ride')]);
  }
  if (url.pathname.includes('/dashboard/')) return reply(dashboard);
  const body = url.pathname.includes('/auth/session/') ? {user: signedInUser, csrf_token: 'test'}
   : url.pathname.includes('/activities/') || url.pathname.includes('/training-plans/') || url.pathname.includes('/workout-templates/') ? []
   : url.pathname.includes('/strava/status/') ? {connected: false}
   : url.pathname.includes('/account/timezones/') ? ['UTC', TIMEZONE]
   : url.pathname.includes('/training-week/availability/') ? {exceptions: [], conflicts: []}
   : {};
  return reply(body);
 });
 return posts;
}

async function openDialog(page: Page) {
 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/calendar');
 await expect(page.getByRole('region', {name: 'Training calendar'})).toBeVisible();
 await page.getByRole('button', {name: 'Move or copy workouts'}).click();
 const dialog = page.getByRole('dialog', {name: 'Move or copy workouts'});
 await expect(dialog).toBeVisible();
 return dialog;
}

test.beforeAll(async () => {
 await startVite();
});

test.afterAll(() => {
 devServer?.kill('SIGTERM');
});

test('previews a block move with new dates, sessions already there, conflicts and skips, then applies it', async ({page}) => {
 const posts = await stubCalendar(page);
 const dialog = await openDialog(page);
 await expect(dialog.getByLabel('From')).toHaveValue('2026-12-07');
 await expect(dialog.getByLabel('To')).toHaveValue('2026-12-13');
 await expect(dialog.getByLabel('New start date')).toHaveValue('2026-12-14');
 await expect(dialog.getByRole('radio', {name: 'Move'})).toBeChecked();

 await dialog.getByRole('button', {name: 'Preview'}).click();
 const preview = dialog.getByRole('region', {name: 'Preview'});
 await expect(preview).toContainText('2 workouts move 7 days later.');
 await expect(preview).toContainText('Tue 8 Dec → Tue 15 Dec');
 await expect(preview).toContainText('Already that day: Club ride');
 await expect(preview).toContainText('Over the time available: 180 of 120 min.');
 await expect(preview).toContainText('Recovery, Mon 7 Dec (linked to a ride)');
 expect(posts[0]).toEqual({path: '/api/workout-blocks/preview/',
  body: {mode: 'move', start: '2026-12-07', end: '2026-12-13', new_start: '2026-12-14'}});

 await preview.getByRole('button', {name: 'Move 2 workouts'}).click();
 await expect(dialog).toHaveCount(0);
 expect(posts[1]).toEqual({path: '/api/workout-blocks/',
  body: {mode: 'move', start: '2026-12-07', end: '2026-12-13', new_start: '2026-12-14', preview_token: 'tok-1'}});
 await expect(page.getByText('Moved 2 workouts. Left 1 done or ride-linked workout in place. Updated 1 on Garmin Connect. '
  + '1 workout on Wahoo still has the old date. Send it again.')).toBeVisible();
});

test('a calendar changed since the preview is refused and asks for a new preview', async ({page}) => {
 await stubCalendar(page, 409);
 const dialog = await openDialog(page);
 await dialog.getByRole('button', {name: 'Preview'}).click();
 await dialog.getByRole('button', {name: 'Move 2 workouts'}).click();
 await expect(dialog.getByRole('alert')).toHaveText('This calendar changed after the preview. Preview again.');
 await expect(dialog.getByRole('region', {name: 'Preview'})).toHaveCount(0);
 await expect(dialog.getByRole('button', {name: 'Preview'})).toBeEnabled();
});
