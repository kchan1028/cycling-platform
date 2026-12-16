// @covers frontend/src/components/NotificationsPanel.tsx
// @covers frontend/src/api/notifications.ts
// @covers frontend/src/hooks/useBrowserAlerts.ts
// @covers frontend/src/pages/Profile.tsx
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const frontendDir = path.resolve(process.cwd(), 'frontend');
const PUSH_KEY = 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U';
const athlete = {
 id: 7, name: 'Demo Athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete',
 weight_kg: 70, weight_unit: 'kg', distance_unit: 'km', timezone: 'UTC', home_location: '',
};
const riderSettings = {
 workout_morning: true, workout_evening: false, workout_email: true, workout_push: false,
 summary_today: false, summary_email: true, message_email: false, message_push: true, all_emails_off: false,
 email_verified: true, health_consent: true, push_public_key: '',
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

type Settings = typeof riderSettings & {coach_email?: boolean};

// The Profile page with its other panels quiet, and a notification settings endpoint that keeps what is sent.
async function install(page: Page, settings: Settings, {role = 'athlete', failSettings = false} = {}) {
 const patches: unknown[] = [];
 const pushCalls: string[] = [];
 await page.route('http://localhost:8000/**', async route => {
  const request = route.request();
  const url = request.url();
  const json = (body: unknown, status = 200) => route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body)});
  if (url.includes('/notifications/')) {
   if (failSettings) return json({detail: 'down'}, 500);
   if (request.method() === 'PATCH') {
    const body = request.postDataJSON();
    patches.push(body);
    Object.assign(settings, body);
   }
   return json(settings);
  }
  if (url.includes('/messages/push/')) {
   pushCalls.push(request.method());
   return route.fulfill({status: 204});
  }
  if (url.includes('/messages/')) return json({threads: [], announcements_unread: 0, can_announce: false});
  if (url.includes('/auth/session/')) return json({user: {email: 'rider@example.com', username: 'rider', email_verified: true,
   health_consent: true, coach_route_sharing: false}, csrf_token: 'test'});
  if (url.includes('/strava/status/')) return json({connected: false});
  if (url.includes('/account/timezones/')) return json(['UTC']);
  if (url.includes('/athletes/')) return json([{...athlete, role}]);
  if (url.includes('/my-coaches/')) return json({invitations: [], coaches: []});
  if (url.includes('/dashboard/')) return json({athlete: {...athlete, role}, state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
   recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
   upcoming: [], announcements: []});
  return json(url.includes('/performance/') ? {} : []);
 });
 return {patches, pushCalls};
}

test.beforeAll(async () => { await startVite(); });
test.afterAll(() => { devServer?.kill('SIGTERM'); });

test('a rider sets every notification in one Profile section, and turning all emails off keeps each choice @smoke', async ({page}) => {
 await page.setViewportSize({width: 360, height: 800});
 const {patches} = await install(page, {...riderSettings});
 await page.goto(baseURL + '/profile');
 const section = page.getByRole('region', {name: 'Notifications'});
 for (const group of ['Workout reminders', 'Weekly summary', 'Coaching messages and announcements']) {
  await expect(section.getByRole('group', {name: group})).toBeVisible();
 }
 await expect(section.getByRole('group', {name: 'Your athletes'})).toHaveCount(0);
 await expect(page.getByRole('heading', {name: 'Workout reminders'})).toHaveCount(0);

 const summaryEmail = section.getByRole('group', {name: 'Weekly summary'}).getByRole('checkbox', {name: 'Email it to me'});
 const messageEmail = section.getByRole('checkbox', {name: 'Daily email when my coaches send updates'});
 const messagePush = section.getByRole('checkbox', {name: 'Browser notification when my coaches send updates'});
 await messageEmail.click();
 await expect(messageEmail).toBeChecked();
 await expect(section.getByRole('status')).toHaveText('Notification settings saved.');

 const allOff = section.getByRole('checkbox', {name: 'Turn off all emails'});
 await allOff.click();
 await expect(allOff).toBeChecked();
 await expect(section).toContainText('Your email choices below are kept');
 await expect(summaryEmail).toBeChecked();
 await expect(summaryEmail).toBeDisabled();
 await expect(messageEmail).toBeChecked();
 await expect(messageEmail).toBeDisabled();
 await expect(messagePush).toBeEnabled();

 await allOff.click();
 await expect(allOff).not.toBeChecked();
 await expect(summaryEmail).toBeEnabled();
 await expect(summaryEmail).toBeChecked();
 await expect(messageEmail).toBeChecked();
 expect(patches).toEqual([{message_email: true}, {all_emails_off: true}, {all_emails_off: false}]);
 expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test('a coach also gets the daily athlete email switch there, and the details form no longer has it', async ({page}) => {
 const {patches} = await install(page, {...riderSettings, coach_email: true}, {role: 'coach'});
 await page.goto(baseURL + '/profile');
 const coachEmail = page.getByRole('group', {name: 'Your athletes'})
  .getByRole('checkbox', {name: /Email me in the morning when an athlete needs attention/});
 await expect(coachEmail).toBeChecked();
 await expect(page.getByRole('checkbox', {name: /Email me in the morning/})).toHaveCount(1);
 await coachEmail.click();
 await expect(coachEmail).not.toBeChecked();
 expect(patches).toEqual([{coach_email: false}]);
});

test('the Messages page links to the Profile notifications section, which opens in view', async ({page}) => {
 await page.setViewportSize({width: 360, height: 800});
 await install(page, {...riderSettings});
 await page.goto(baseURL + '/messages');
 await expect(page.getByRole('button', {name: /browser notifications/})).toHaveCount(0);
 await page.getByRole('link', {name: 'Notification settings'}).click();
 await expect(page).toHaveURL(/\/profile#notifications$/);
 await expect(page.getByRole('region', {name: 'Notifications'}).getByRole('heading', {name: 'Notifications', exact: true})).toBeInViewport();
});

test('a section that fails to load says so as a status and tries again', async ({page}) => {
 await install(page, {...riderSettings}, {failSettings: true});
 await page.goto(baseURL + '/profile');
 const section = page.getByRole('region', {name: 'Notifications'});
 await expect(section.getByRole('status')).toContainText('Couldn’t load your notification settings');
 await expect(section.getByRole('alert')).toHaveCount(0);
 await expect(section.getByRole('button', {name: 'Try again'})).toBeVisible();
});

test('declining the browser notification prompt explains how to allow alerts and saves no push subscription', async ({page}) => {
 await page.addInitScript(() => {
  const state = window as unknown as {registered: string[]};
  state.registered = [];
  Object.defineProperty(Notification, 'requestPermission', {configurable: true, value: async () => 'denied'});
  navigator.serviceWorker.register = async (url: string | URL) => {
   state.registered.push(String(url));
   throw new Error('register should not run');
  };
 });
 const {pushCalls} = await install(page, {...riderSettings, push_public_key: PUSH_KEY});
 await page.goto(baseURL + '/profile');
 const section = page.getByRole('region', {name: 'Notifications'});
 const toggle = section.getByRole('button', {name: 'Turn on browser notifications here'});
 await toggle.click();
 await expect(section.getByRole('alert').filter({hasText: 'Allow notifications in your browser to turn on alerts.'})).toBeVisible();
 await expect(toggle).toBeEnabled();
 await expect(section.getByRole('status').filter({hasText: 'Browser notifications'})).toHaveCount(0);
 expect(await page.evaluate(() => (window as unknown as {registered: string[]}).registered)).toEqual([]);
 expect(pushCalls).toEqual([]);
});
