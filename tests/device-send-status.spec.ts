// @covers frontend/src/sections/TrainingCalendar.tsx
// @covers frontend/src/components/providers.ts
// @covers frontend/src/components/BikeComputerPanel.tsx
// @covers frontend/src/pages/Calendar.tsx
// @covers frontend/src/styles.css
// @covers frontend/src/types/types.ts
// @covers frontend/src/api/deviceExport.ts
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

// Noon in Los Angeles on Wednesday 9 Dec 2026. The calendar reads "today" from
// the browser clock, so the seeded workouts stay on the week the tests open.
const FIXED_NOW = '2026-12-09T20:00:00.000Z';
const DAY = '2026-12-09';
test.use({timezoneId: 'America/Los_Angeles', locale: 'en-US'});

const frontendDir = path.resolve(process.cwd(), 'frontend');
const signedInUser = {email: 'rider@example.com', username: 'rider', email_verified: true};
const dashboard = {
 athlete: {id: 7, name: 'Demo Athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete'},
 state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [],
 announcements: [],
};

const WAHOO_CHANGED = 'This workout changed after it was sent to Wahoo. Send it again to update your ELEMNT.';
const GARMIN_STALE = 'Garmin Connect may not match this workout: the last update didn’t reach Garmin. Send it again.';
const SENT = 'rgb(156, 255, 120)';
const SEND_AGAIN = 'rgb(255, 184, 77)';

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

function calendarDay(iso: string) {
 return new Date(iso + 'T12:00:00').toLocaleDateString('en-US', {weekday: 'short', day: 'numeric', month: 'short'});
}

function workout(id: number, name: string, device_status?: Record<string, 'sent' | 'out_of_date' | null>) {
 return {
  id, name, workout_type: 'Endurance', scheduled_date: DAY, duration_minutes: 60,
  target_intensity: 0.7, status: 'planned', notes: '',
  ...(device_status === undefined ? {} : {device_status}),
 };
}

type SyncState = {connected: boolean; sent?: boolean; out_of_date?: boolean; scheduled_date?: string | null};

function syncPlatform(key: 'garmin' | 'wahoo', state: SyncState) {
 return {
  key,
  label: key === 'garmin' ? 'Send to Garmin Connect' : 'Send to Wahoo',
  kind: 'sync',
  help: key === 'garmin'
   ? 'Adds the workout to your Garmin Connect calendar on its date. Your watch or Edge gets it on its next sync.'
   : 'Adds the workout to your Wahoo account on its date. Your ELEMNT shows it from that day to six days ahead, once it syncs.',
  ready: true,
  issues: [],
  ...state,
 };
}

function deviceInfo(platforms: ReturnType<typeof syncPlatform>[]) {
 return {
  status: 'ready', source: 'structure', issues: [], workout: null,
  platforms, trainer_files: [], unavailable: [], ftp: 250,
 };
}

// Same states the calendar badges come from: a current copy, an edit Wahoo
// has not received, a Garmin copy whose last update failed, and never sent.
const DEVICE: Record<number, ReturnType<typeof deviceInfo>> = {
 1: deviceInfo([
  syncPlatform('garmin', {connected: true, sent: true, out_of_date: false, scheduled_date: DAY}),
  syncPlatform('wahoo', {connected: true, sent: true, out_of_date: false, scheduled_date: DAY}),
 ]),
 2: deviceInfo([
  syncPlatform('garmin', {connected: true, sent: true, out_of_date: false, scheduled_date: DAY}),
  syncPlatform('wahoo', {connected: true, sent: true, out_of_date: true, scheduled_date: '2026-12-08'}),
 ]),
 3: deviceInfo([
  syncPlatform('garmin', {connected: true, sent: true, out_of_date: true, scheduled_date: DAY}),
  syncPlatform('wahoo', {connected: false, sent: false, out_of_date: false, scheduled_date: null}),
 ]),
};

const workouts = [
 workout(1, 'Sweet Spot', {garmin: 'sent', wahoo: 'sent'}),
 workout(2, 'Tempo Edits', {garmin: 'sent', wahoo: 'out_of_date'}),
 workout(3, 'Hill Attempts', {garmin: 'out_of_date', wahoo: null}),
 workout(4, 'Open Endurance'),
];

function workoutButton(page: Page, name: string) {
 return page.locator('button.calendar-workout-open', {has: page.locator('strong', {hasText: name})});
}

async function stubApi(page: Page) {
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  const device = url.match(/\/workouts\/(\d+)\/device\/$/);
  if (device) {
   const info = DEVICE[Number(device[1])];
   await route.fulfill({
    status: info ? 200 : 404,
    contentType: 'application/json',
    body: JSON.stringify(info ?? {detail: 'Workout not found'}),
   });
   return;
  }
  const body = url.includes('/auth/session/') ? {user: signedInUser, csrf_token: 'test'}
   : url.includes('/workouts/') ? workouts
   : url.includes('/activities/') ? []
   : url.includes('/dashboard/') ? dashboard
   : url.includes('/strava/status/') ? {connected: false}
   : url.includes('/training-plans/') || url.includes('/workout-templates/') || url.includes('/events/') ? []
   : {};
  await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
 });
}

test.beforeAll(async () => {
 await startVite();
});

test.afterAll(() => {
 devServer?.kill('SIGTERM');
});

test.beforeEach(async ({page}) => {
 await stubApi(page);
 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/calendar');
 await expect(page.getByRole('region', {name: 'Training calendar'})).toBeVisible();
 await expect(workoutButton(page, 'Sweet Spot')).toBeVisible();
});

test('shows where each workout was sent, and which copies need sending again @smoke', async ({page}) => {
 const current = workoutButton(page, 'Sweet Spot').locator('em.calendar-device');
 await expect(current).toHaveText(['On Garmin', 'On Wahoo']);
 await expect(current.nth(0)).toHaveClass('calendar-device');
 await expect(current.nth(1)).toHaveClass('calendar-device');
 await expect(current.nth(0)).toHaveCSS('color', SENT);
 await expect(workoutButton(page, 'Sweet Spot').locator('.calendar-device-warning')).toHaveCount(0);

 const edited = workoutButton(page, 'Tempo Edits').locator('em.calendar-device');
 await expect(edited).toHaveText(['On Garmin', 'Wahoo: send again']);
 await expect(edited.nth(0)).toHaveClass('calendar-device');
 await expect(edited.nth(1)).toHaveClass('calendar-device calendar-device-warning');
 await expect(edited.nth(0)).toHaveCSS('color', SENT);
 await expect(edited.nth(1)).toHaveCSS('color', SEND_AGAIN);
 await expect(edited.nth(1)).toHaveCSS('font-weight', '700');

 const garminOnly = workoutButton(page, 'Hill Attempts').locator('em.calendar-device');
 await expect(garminOnly).toHaveText(['Garmin: send again']);
 await expect(garminOnly).toHaveClass('calendar-device calendar-device-warning');
 await expect(garminOnly).toHaveCSS('color', SEND_AGAIN);
 await expect(workoutButton(page, 'Hill Attempts')).not.toContainText('On Wahoo');
 await expect(workoutButton(page, 'Hill Attempts')).not.toContainText('Wahoo: send again');

 const unsent = workoutButton(page, 'Open Endurance');
 await expect(unsent.locator('em.calendar-device')).toHaveCount(0);
 await expect(unsent).not.toContainText('On Garmin');
 await expect(unsent).not.toContainText('On Wahoo');
 await expect(unsent).not.toContainText('send again');
});

test('a changed Wahoo copy asks to send again, and a current copy shows its date @smoke', async ({page}) => {
 const sentOn = calendarDay(DAY);

 await workoutButton(page, 'Tempo Edits').locator('em', {hasText: 'Wahoo: send again'}).click();
 const edited = page.getByRole('dialog');
 await expect(edited.getByRole('heading', {name: 'Tempo Edits'})).toBeVisible();
 await expect(edited.getByRole('region', {name: 'Export to bike computer'})).toBeVisible();
 await expect(edited.getByText(WAHOO_CHANGED)).toBeVisible();
 await expect(edited.getByText('moved after it was sent')).toHaveCount(0);
 await expect(edited.getByText(/Scheduled in your Wahoo account for/)).toHaveCount(0);
 await expect(edited.getByRole('button', {name: 'Send to Wahoo again'})).toBeVisible();
 await expect(edited.getByText(`On your Garmin Connect calendar for ${sentOn}`)).toBeVisible();
 await expect(edited.getByText(GARMIN_STALE)).toHaveCount(0);
 await page.keyboard.press('Escape');
 await expect(page.getByRole('dialog')).toHaveCount(0);

 await workoutButton(page, 'Sweet Spot').click();
 const current = page.getByRole('dialog');
 await expect(current.getByText(`On your Garmin Connect calendar for ${sentOn}`)).toBeVisible();
 await expect(current.getByText(`Scheduled in your Wahoo account for ${sentOn}`)).toBeVisible();
 await expect(current.getByText(WAHOO_CHANGED)).toHaveCount(0);
 await expect(current.getByText(GARMIN_STALE)).toHaveCount(0);
 await expect(current.getByRole('button', {name: 'Send to Garmin again'})).toBeVisible();
 await expect(current.getByRole('button', {name: 'Send to Wahoo again'})).toBeVisible();
 await page.keyboard.press('Escape');

 await workoutButton(page, 'Hill Attempts').click();
 const staleGarmin = page.getByRole('dialog');
 await expect(staleGarmin.getByText(GARMIN_STALE)).toBeVisible();
 await expect(staleGarmin.getByText(/On your Garmin Connect calendar for/)).toHaveCount(0);
 await expect(staleGarmin.getByRole('button', {name: 'Send to Garmin again'})).toBeVisible();
 await expect(staleGarmin.getByRole('button', {name: 'Connect Wahoo'})).toBeVisible();
 await expect(staleGarmin.getByText(WAHOO_CHANGED)).toHaveCount(0);
 await expect(staleGarmin.getByRole('button', {name: 'Send to Wahoo again'})).toHaveCount(0);
});
