// @covers frontend/src/components/NotificationsPanel.tsx
// @covers frontend/src/api/notifications.ts
// @covers frontend/src/hooks/useBrowserAlerts.ts
// @covers frontend/src/pages/Profile.tsx
// @covers frontend/src/pages/Messages.tsx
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
 summary_today: false, summary_email: true, message_email: false, message_push: true,
 bike_email: false, bike_push: true, goal_email: false, goal_push: false, all_emails_off: false,
 email_verified: true, health_consent: true, push_public_key: '', confirmed: false,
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

type Settings = typeof riderSettings & {coach_email?: boolean; athlete_goal_email?: boolean; athlete_goal_push?: boolean};

// The Profile page with its other panels quiet, and a notification settings endpoint that keeps what is sent.
async function install(page: Page, settings: Settings, {role = 'athlete', failSettings = false, settingsFailures = 0, failPatch = false, failPush = false, pushMine = false} = {}) {
 const patches: unknown[] = [];
 const attempted: unknown[] = [];
 const pushCalls: string[] = [];
 const pushBodies: unknown[] = [];
 let failedLoads = 0;
 await page.route('http://localhost:8000/**', async route => {
  const request = route.request();
  const url = request.url();
  const json = (body: unknown, status = 200) => route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body)});
  if (url.includes('/notifications/')) {
   if (failSettings || failedLoads < settingsFailures) {
    if (!failSettings) failedLoads += 1;
    return json({detail: 'down'}, 500);
   }
   if (request.method() === 'PATCH') {
    attempted.push(request.postDataJSON());
    if (failPatch) return json({detail: 'down'}, 500);
    const body = request.postDataJSON();
    patches.push(body);
    Object.assign(settings, body, {confirmed: true});
   }
   if (request.method() === 'POST') {
    patches.push('keep');
    settings.confirmed = true;
   }
   return json(settings);
  }
  if (url.includes('/messages/push/status/')) {
   pushCalls.push('STATUS');
   return json({mine: pushMine});
  }
  if (url.includes('/messages/push/')) {
   pushCalls.push(request.method());
   pushBodies.push(request.postDataJSON());
   if (failPush) return json({detail: 'could not save this browser'}, 500);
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
 return {patches, attempted, pushCalls, pushBodies};
}

test.beforeAll(async () => { await startVite(); });
test.afterAll(() => { devServer?.kill('SIGTERM'); });

test('a rider sets every notification in one Profile section, and turning all emails off keeps each choice @smoke', async ({page}) => {
 await page.setViewportSize({width: 360, height: 800});
 const {patches} = await install(page, {...riderSettings});
 await page.goto(baseURL + '/profile');
 const section = page.getByRole('region', {name: 'Notifications'});
 for (const group of ['Workout reminders', 'Weekly summary', 'Coaching messages and announcements', 'Bike service reminders']) {
  await expect(section.getByRole('group', {name: group})).toBeVisible();
 }
 const bike = section.getByRole('group', {name: 'Bike service reminders'});
 await expect(bike).toContainText('When a part on an active bike reaches or nears its service limit, once for each limit.');
 await expect(section.getByRole('group', {name: 'Your athletes'})).toHaveCount(0);
 await expect(page.getByRole('heading', {name: 'Workout reminders'})).toHaveCount(0);

 const summaryEmail = section.getByRole('group', {name: 'Weekly summary'}).getByRole('checkbox', {name: 'Email it to me'});
 const messageEmail = section.getByRole('checkbox', {name: 'Daily email when my coaches send updates'});
 const messagePush = section.getByRole('checkbox', {name: 'Browser notification when my coaches send updates'});
 const bikeEmail = bike.getByRole('checkbox', {name: 'Email me when a part is due for service'});
 const bikePush = bike.getByRole('checkbox', {name: 'Browser notification when a part is due for service'});
 await expect(bikeEmail).not.toBeChecked();
 await expect(bikePush).toBeChecked();
 await messageEmail.click();
 await expect(messageEmail).toBeChecked();
 await expect(section.getByRole('status')).toHaveText('Notification settings saved.');
 await bikeEmail.click();
 await expect(bikeEmail).toBeChecked();

 const allOff = section.getByRole('checkbox', {name: 'Turn off all emails'});
 await allOff.click();
 await expect(allOff).toBeChecked();
 await expect(section).toContainText('Your email choices below are kept');
 await expect(summaryEmail).toBeChecked();
 await expect(summaryEmail).toBeDisabled();
 await expect(messageEmail).toBeChecked();
 await expect(messageEmail).toBeDisabled();
 await expect(bikeEmail).toBeChecked();
 await expect(bikeEmail).toBeDisabled();
 await expect(messagePush).toBeEnabled();
 await expect(bikePush).toBeChecked();
 await expect(bikePush).toBeEnabled();

 await allOff.click();
 await expect(allOff).not.toBeChecked();
 await expect(summaryEmail).toBeEnabled();
 await expect(summaryEmail).toBeChecked();
 await expect(messageEmail).toBeChecked();
 await expect(bikeEmail).toBeEnabled();
 await expect(bikeEmail).toBeChecked();
 expect(patches).toEqual([{message_email: true}, {bike_email: true}, {all_emails_off: true}, {all_emails_off: false}]);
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

test('a coach turns on goal notices for their athletes, apart from their own goal', async ({page}) => {
 const {patches} = await install(page, {...riderSettings, coach_email: true, athlete_goal_email: false, athlete_goal_push: false},
  {role: 'coach'});
 await page.goto(baseURL + '/profile');
 const athletes = page.getByRole('group', {name: 'Your athletes'});
 await expect(athletes).toContainText('only while they share their training data with you');
 await athletes.getByRole('checkbox', {name: 'Email me about my athletes’ goal progress'}).click();
 await expect(athletes.getByRole('checkbox', {name: 'Email me about my athletes’ goal progress'})).toBeChecked();
 await athletes.getByRole('checkbox', {name: 'Browser notification about my athletes’ goal progress'}).click();
 await expect(athletes.getByRole('checkbox', {name: 'Browser notification about my athletes’ goal progress'})).toBeChecked();
 await expect(page.getByRole('group', {name: 'Goal progress'}).getByRole('checkbox', {name: 'Email me about my goal’s progress'}))
  .not.toBeChecked();
 expect(patches).toEqual([{athlete_goal_email: true}, {athlete_goal_push: true}]);
});

test('goal notices without training data consent say they need it', async ({page}) => {
 await install(page, {...riderSettings, health_consent: false, goal_push: true});
 await page.goto(baseURL + '/profile');
 await expect(page.getByRole('region', {name: 'Notifications'}))
  .toContainText('Turn on training data consent on this page to get goal progress notices.');
});

test('the Messages page links to the Profile notifications section, which opens in view @smoke', async ({page}) => {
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

test('each notification switch saves only its own field @smoke', async ({page}) => {
 const {patches} = await install(page, {...riderSettings});
 await page.goto(baseURL + '/profile');
 const section = page.getByRole('region', {name: 'Notifications'});
 const switches: [string, Record<string, boolean>][] = [
  ['Each morning, remind me of the day’s workout', {workout_morning: false}],
  ['The evening before a long or key session, remind me of it', {workout_evening: true}],
  ['By browser notification', {workout_push: true}],
  ['Show it on Today', {summary_today: true}],
  ['Email me when a part is due for service', {bike_email: true}],
  ['Browser notification when a part is due for service', {bike_push: false}],
  ['Email me about my goal’s progress', {goal_email: true}],
  ['Browser notification about my goal’s progress', {goal_push: true}],
 ];
 for (const [name, body] of switches) {
  await section.getByRole('checkbox', {name, exact: true}).click();
  await expect(section.getByRole('status')).toHaveText('Notification settings saved.');
  await expect(section.getByRole('checkbox', {name, exact: true})).toBeChecked({checked: Object.values(body)[0]});
 }
 expect(patches).toEqual(switches.map(([, body]) => body));
});

test('the section explains when an email or reminder will not be sent', async ({page}) => {
 const settings: Settings = {...riderSettings, email_verified: false, health_consent: false, summary_today: true,
  summary_email: false, message_email: false, message_push: false};
 const {patches} = await install(page, settings);
 await page.goto(baseURL + '/profile');
 const section = page.getByRole('region', {name: 'Notifications'});
 await expect(section).toContainText('Account emails, such as email confirmation and password reset links, always arrive.');
 await expect(section).toContainText('Confirm your login email to get notifications by email.');
 await expect(section).toContainText('Turn on training data consent on this page to get your weekly summary.');
 await expect(section).toContainText('Browser notifications are unavailable on this server.');
 await expect(section).not.toContainText('Choose email or browser notifications');

 const byEmail = section.getByRole('checkbox', {name: 'By email', exact: true});
 const morning = section.getByRole('checkbox', {name: 'Each morning, remind me of the day’s workout'});
 await byEmail.click();
 await expect(section).toContainText('Choose email or browser notifications for workout reminders, or none is sent.');
 await expect(section).not.toContainText('Confirm your login email');
 await byEmail.click();
 await expect(section).not.toContainText('Choose email or browser notifications');

 await section.getByRole('checkbox', {name: 'Turn off all emails'}).click();
 await expect(section).toContainText('All emails are off, so no workout reminder is sent.');
 await expect(section).not.toContainText('Confirm your login email');
 await expect(byEmail).toBeChecked();
 await expect(byEmail).toBeDisabled();
 await expect(morning).toBeEnabled();
 await expect(section.getByRole('checkbox', {name: 'Browser notification when my coaches send updates'})).toBeEnabled();
 expect(patches.map(body => Object.keys(body as object)[0])).toEqual(['workout_email', 'workout_email', 'all_emails_off']);
});

test('turning all emails off keeps the coach email checked and blocks changing it', async ({page}) => {
 await install(page, {...riderSettings, coach_email: true}, {role: 'coach'});
 await page.goto(baseURL + '/profile');
 const section = page.getByRole('region', {name: 'Notifications'});
 const coachEmail = section.getByRole('group', {name: 'Your athletes'})
  .getByRole('checkbox', {name: /Email me in the morning when an athlete needs attention/});
 await section.getByRole('checkbox', {name: 'Turn off all emails'}).click();
 await expect(coachEmail).toBeChecked();
 await expect(coachEmail).toBeDisabled();
 await expect(section.getByRole('checkbox', {name: 'By browser notification'})).toBeEnabled();
});

test('trying again after a failed load shows the notification switches', async ({page}) => {
 await install(page, {...riderSettings}, {settingsFailures: 1});
 await page.goto(baseURL + '/profile');
 const section = page.getByRole('region', {name: 'Notifications'});
 await expect(section.getByRole('status')).toContainText('Couldn’t load your notification settings: down');
 await section.getByRole('button', {name: 'Try again'}).click();
 await expect(section.getByRole('checkbox', {name: 'Turn off all emails'})).toBeEnabled();
 await expect(section.getByRole('status')).toHaveCount(0);
 await expect(section.getByRole('button', {name: 'Try again'})).toHaveCount(0);
});

test('a failed save says so and leaves the switch unchanged', async ({page}) => {
 const {patches, attempted} = await install(page, {...riderSettings}, {failPatch: true});
 await page.goto(baseURL + '/profile');
 const section = page.getByRole('region', {name: 'Notifications'});
 const messageEmail = section.getByRole('checkbox', {name: 'Daily email when my coaches send updates'});
 await expect(messageEmail).not.toBeChecked();
 await messageEmail.click();
 await expect(section.getByRole('alert')).toHaveText('down');
 await expect(messageEmail).not.toBeChecked();
 await expect(messageEmail).toBeEnabled();
 await expect(section.getByRole('status')).toHaveCount(0);
 expect(attempted).toEqual([{message_email: true}]);
 expect(patches).toEqual([]);
});

test('this browser can turn its alerts on and off without changing the notification choices', async ({page}) => {
 await page.addInitScript(() => {
  const state = window as unknown as {registered: string[]; unsubscribed: number};
  state.registered = [];
  state.unsubscribed = 0;
  const subscription = {
   endpoint: 'https://push.example/sub/1',
   toJSON() { return {endpoint: this.endpoint, keys: {p256dh: 'key', auth: 'auth'}}; },
   unsubscribe: async () => { state.unsubscribed += 1; return true; },
  };
  const registration = {
   pushManager: {
    getSubscription: async () => null,
    subscribe: async () => subscription,
   },
  };
  Object.defineProperty(navigator, 'serviceWorker', {configurable: true, value: {
   register: async (url: string | URL) => { state.registered.push(String(url)); return registration; },
   getRegistration: async () => undefined,
   ready: Promise.resolve(registration),
  }});
  Object.defineProperty(Notification, 'requestPermission', {configurable: true, value: async () => 'granted'});
 });
 const settings = {...riderSettings, push_public_key: PUSH_KEY, message_push: true, workout_push: false};
 const {patches, pushCalls, pushBodies} = await install(page, settings);
 await page.goto(baseURL + '/profile');
 const section = page.getByRole('region', {name: 'Notifications'});
 await expect(section).toContainText('Turn them on in each browser where you want them.');
 const turnOn = section.getByRole('button', {name: 'Turn on browser notifications here'});
 await turnOn.click();
 await expect(section.getByRole('status')).toHaveText('Browser notifications turned on here.');
 await expect(section).toContainText('This browser gets the browser notifications you chose above.');
 expect(pushCalls).toEqual(['POST']);
 expect(pushBodies).toEqual([{endpoint: 'https://push.example/sub/1', keys: {p256dh: 'key', auth: 'auth'}}]);
 expect(await page.evaluate(() => (window as unknown as {registered: string[]}).registered)).toEqual(['/message-notifications.js']);

 await section.getByRole('button', {name: 'Turn off browser notifications here'}).click();
 await expect(section.getByRole('status')).toHaveText('Browser notifications turned off here.');
 await expect(section.getByRole('button', {name: 'Turn on browser notifications here'})).toBeEnabled();
 expect(pushCalls).toEqual(['POST', 'DELETE']);
 expect(pushBodies[1]).toEqual({endpoint: 'https://push.example/sub/1'});
 expect(await page.evaluate(() => (window as unknown as {unsubscribed: number}).unsubscribed)).toBe(1);
 expect(patches).toEqual([]);
});

test('a browser without push support says alerts are unavailable there', async ({page}) => {
 await page.addInitScript(() => {
  // supported() is "'PushManager' in window", so the property has to be gone, not undefined.
  delete (window as unknown as {PushManager?: unknown}).PushManager;
  try { delete (Object.getPrototypeOf(window) as {PushManager?: unknown}).PushManager; } catch { /* non-configurable */ }
 });
 await install(page, {...riderSettings, push_public_key: PUSH_KEY, message_push: false, workout_push: false});
 await page.goto(baseURL + '/profile');
 const section = page.getByRole('region', {name: 'Notifications'});
 await expect(section).toContainText('Browser notifications are unavailable in this browser.');
 await expect(section.getByRole('button', {name: /browser notifications/})).toHaveCount(0);
 await expect(section).not.toContainText('Choose a browser notification above');
});

test('a browser that can notify still asks for a choice when no alert would be sent', async ({page}) => {
 await page.addInitScript(() => {
  Object.defineProperty(navigator, 'serviceWorker', {configurable: true, value: {
   getRegistration: async () => undefined,
   register: async () => { throw new Error('register should not run'); },
   ready: new Promise(() => {}),
  }});
 });
 await install(page, {...riderSettings, push_public_key: PUSH_KEY, message_push: false, workout_push: true,
  workout_morning: false, workout_evening: false, bike_push: false, bike_email: false});
 await page.goto(baseURL + '/profile');
 const section = page.getByRole('region', {name: 'Notifications'});
 await expect(section).toContainText('Choose a browser notification above, then turn them on here.');
 await expect(section.getByRole('button', {name: 'Turn on browser notifications here'})).toBeEnabled();
 await expect(section).not.toContainText('Turn them on in each browser');
 await expect(section).not.toContainText('unavailable');
});

test('a bike service browser alert is enough to offer turning alerts on in this browser @smoke', async ({page}) => {
 await page.addInitScript(() => {
  Object.defineProperty(navigator, 'serviceWorker', {configurable: true, value: {
   getRegistration: async () => undefined,
   register: async () => { throw new Error('register should not run'); },
   ready: new Promise(() => {}),
  }});
 });
 const {patches} = await install(page, {...riderSettings, push_public_key: PUSH_KEY, message_push: false, workout_push: false,
  workout_morning: false, workout_evening: false, bike_push: true, bike_email: false});
 await page.goto(baseURL + '/profile');
 const section = page.getByRole('region', {name: 'Notifications'});
 const bikePush = section.getByRole('checkbox', {name: 'Browser notification when a part is due for service'});
 await expect(bikePush).toBeChecked();
 await expect(section.getByRole('checkbox', {name: 'Email me when a part is due for service'})).not.toBeChecked();
 await expect(section).toContainText('Turn them on in each browser where you want them.');
 await expect(section.getByRole('button', {name: 'Turn on browser notifications here'})).toBeEnabled();
 await bikePush.click();
 await expect(bikePush).not.toBeChecked();
 await expect(section).toContainText('Choose a browser notification above, then turn them on here.');
 await expect(section).not.toContainText('Turn them on in each browser');
 expect(patches).toEqual([{bike_push: false}]);
});

test('this browser shows alerts as on only when the subscription belongs to this account @smoke', async ({page}) => {
 await page.addInitScript(() => {
  const subscription = {endpoint: 'https://push.example/sub/1'};
  const registration = {pushManager: {getSubscription: async () => subscription}};
  Object.defineProperty(navigator, 'serviceWorker', {configurable: true, value: {
   getRegistration: async () => registration,
   ready: Promise.resolve(registration),
  }});
 });
 const {pushCalls} = await install(page, {...riderSettings, push_public_key: PUSH_KEY}, {pushMine: true});
 await page.goto(baseURL + '/profile');
 const section = page.getByRole('region', {name: 'Notifications'});
 await expect(section.getByRole('button', {name: 'Turn off browser notifications here'})).toBeEnabled();
 await expect(section).toContainText('This browser gets the browser notifications you chose above.');
 expect(pushCalls).toEqual(['STATUS']);
});

test('another account’s subscription stays off and a rejected signup does not remove it', async ({page}) => {
 await page.addInitScript(() => {
  const state = window as unknown as {unsubscribed: number};
  state.unsubscribed = 0;
  const subscription = {
   endpoint: 'https://push.example/sub/1',
   toJSON() { return {endpoint: this.endpoint, keys: {p256dh: 'key', auth: 'auth'}}; },
   unsubscribe: async () => { state.unsubscribed += 1; return true; },
  };
  const registration = {pushManager: {getSubscription: async () => subscription, subscribe: async () => subscription}};
  Object.defineProperty(navigator, 'serviceWorker', {configurable: true, value: {
   register: async () => registration,
   getRegistration: async () => registration,
   ready: Promise.resolve(registration),
  }});
  Object.defineProperty(Notification, 'requestPermission', {configurable: true, value: async () => 'granted'});
 });
 const {pushCalls, patches} = await install(page, {...riderSettings, push_public_key: PUSH_KEY}, {failPush: true});
 await page.goto(baseURL + '/profile');
 const section = page.getByRole('region', {name: 'Notifications'});
 const turnOn = section.getByRole('button', {name: 'Turn on browser notifications here'});
 await expect.poll(() => pushCalls.slice()).toEqual(['STATUS']);
 await turnOn.click();
 await expect(section.getByRole('alert')).toHaveText('could not save this browser');
 await expect(turnOn).toBeEnabled();
 await expect(section.getByRole('status')).toHaveCount(0);
 expect(pushCalls).toEqual(['STATUS', 'POST']);
 expect(await page.evaluate(() => (window as unknown as {unsubscribed: number}).unsubscribed)).toBe(0);
 expect(patches).toEqual([]);
});

test('a rejected signup removes a subscription this browser just created', async ({page}) => {
 await page.addInitScript(() => {
  const state = window as unknown as {unsubscribed: number};
  state.unsubscribed = 0;
  const subscription = {
   endpoint: 'https://push.example/sub/new',
   toJSON() { return {endpoint: this.endpoint, keys: {p256dh: 'key', auth: 'auth'}}; },
   unsubscribe: async () => { state.unsubscribed += 1; return true; },
  };
  const registration = {pushManager: {getSubscription: async () => null, subscribe: async () => subscription}};
  Object.defineProperty(navigator, 'serviceWorker', {configurable: true, value: {
   register: async () => registration,
   getRegistration: async () => registration,
   ready: Promise.resolve(registration),
  }});
  Object.defineProperty(Notification, 'requestPermission', {configurable: true, value: async () => 'granted'});
 });
 const {pushCalls} = await install(page, {...riderSettings, push_public_key: PUSH_KEY}, {failPush: true});
 await page.goto(baseURL + '/profile');
 const section = page.getByRole('region', {name: 'Notifications'});
 await section.getByRole('button', {name: 'Turn on browser notifications here'}).click();
 await expect(section.getByRole('alert')).toHaveText('could not save this browser');
 await expect(section.getByRole('button', {name: 'Turn on browser notifications here'})).toBeEnabled();
 expect(pushCalls).toEqual(['POST']);
 expect(await page.evaluate(() => (window as unknown as {unsubscribed: number}).unsubscribed)).toBe(1);
});

test('keeping the settings as they are is saved once, and the button goes', async ({page}) => {
 const {patches} = await install(page, {...riderSettings});
 await page.goto(baseURL + '/profile');
 const section = page.getByRole('region', {name: 'Notifications'});
 await section.getByRole('button', {name: 'Keep these settings'}).click();
 await expect(section.getByRole('status')).toHaveText('Notification settings saved.');
 await expect(section.getByRole('button', {name: 'Keep these settings'})).toHaveCount(0);
 expect(patches).toEqual(['keep']);

 // Changing a setting counts as choosing them too.
 await page.goto(baseURL + '/profile');
 await expect(section.getByRole('checkbox', {name: 'Email it to me'})).toBeVisible();
 await expect(section.getByRole('button', {name: 'Keep these settings'})).toHaveCount(0);
});
