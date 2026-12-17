// @covers frontend/src/pages/Learn.tsx
// @covers frontend/src/pages/LearnGuide.tsx
// @covers frontend/src/pages/learn/guideContent.ts
// @covers frontend/src/pages/learn.css
// @covers frontend/src/hooks/useGuideProgress.ts
// @covers frontend/src/components/layout/Sidebar.tsx
// @covers frontend/src/components/layout/AppShell.tsx
// @covers frontend/src/routes/AppRoutes.tsx
// @covers frontend/src/App.tsx
// @covers frontend/src/components/DeviceConnection.tsx
// @covers frontend/src/api/deviceExport.ts
// @covers frontend/src/api/guides.ts
// @covers frontend/src/utils/powerProfile.ts
// @covers frontend/src/components/NotificationsPanel.tsx
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

// Wednesday 9 Dec 2026 in Los Angeles.
const FIXED_NOW = '2026-12-09T20:00:00.000Z';
test.use({timezoneId: 'America/Los_Angeles', locale: 'en-US'});

const frontendDir = path.resolve(process.cwd(), 'frontend');
const signedInUser = {email: 'rider@example.com', username: 'rider', email_verified: true};

// Sent to Garmin before any disconnect: that history must not tick the device step.
const PLANNED = {id: 1, name: 'Sweet Spot', workout_type: 'Endurance', scheduled_date: '2026-12-10', duration_minutes: 60, target_intensity: 0.9, status: 'planned', notes: '', device_status: {garmin: 'sent'}};

type Rider = {
 guidesRead?: string[]; sent?: string[][];
 // The next saves fail, answer with something other than a list, leave the stored marks unchanged,
 // or answer with this list even when it contains values that are not guide names.
 readFails?: number; malformedReplies?: number; ignoreNewMarks?: boolean; extraMarks?: string[]; replyMarks?: unknown[];
 raceDate?: string; ftp?: number; dashboardFails?: number; confirmed: boolean; strava: boolean; planned: boolean; garmin: boolean; form?: number;
 // Setup steps done on the account (all three unless set), why the power profile can't be judged, and
 // how many setup checks fail.
 setupDone?: string[]; profileGap?: Record<string, unknown> | null; setupFails?: number;
};

const ALL_SETUP = ['goal', 'notifications', 'power_profile'];

function dashboard(rider: Rider) {
 return {
  athlete: {id: 7, name: 'Demo Athlete', ftp: rider.ftp ?? 250, weight_kg: 70, weight_unit: 'kg', weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete', performance_data_confirmed: rider.confirmed, a_race_date: rider.raceDate ?? null,
   guides_read: rider.guidesRead ?? [], setup_done: rider.setupDone ?? ALL_SETUP},
  state: {readiness: 76, acute_load: 78, chronic_load: 68, form: rider.form ?? -10},
  recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
  upcoming: rider.planned ? [PLANNED] : [], announcements: [],
 };
}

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


async function stubApi(page: Page, rider: Rider) {
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  if (url.includes('/dashboard/') && rider.dashboardFails) {
   rider.dashboardFails--;
   await route.fulfill({status: 500, contentType: 'application/json', body: '{}'});
   return;
  }
  if (url.includes('/guides/read/')) {
   const keys: string[] = route.request().postDataJSON().keys;
   (rider.sent ??= []).push(keys);
   if (rider.readFails) {
    rider.readFails--;
    await route.fulfill({status: 500, contentType: 'application/json', body: JSON.stringify({detail: 'unavailable'})});
    return;
   }
   if (rider.malformedReplies) {
    rider.malformedReplies--;
    await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({guides_read: 'read-today'})});
    return;
   }
   if (rider.replyMarks) {
    rider.guidesRead = [...new Set(rider.replyMarks.filter((key): key is string => typeof key === 'string'))];
    await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({guides_read: rider.replyMarks})});
    return;
   }
   if (!rider.ignoreNewMarks) {
    rider.guidesRead = [...new Set([...(rider.guidesRead ?? []), ...keys, ...(rider.extraMarks ?? [])])];
    rider.extraMarks = [];
   }
   await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({guides_read: rider.guidesRead ?? []})});
   return;
  }
  if (url.includes('/guides/setup/')) {
   if (rider.setupFails) {
    rider.setupFails--;
    await route.fulfill({status: 500, contentType: 'application/json', body: '{}'});
    return;
   }
   const done = rider.setupDone ?? ALL_SETUP;
   await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({done,
    power_profile: done.includes('power_profile') ? null : rider.profileGap ?? null})});
   return;
  }
  if (url.includes('/notifications/')) {
   const confirmed = (rider.setupDone ?? ALL_SETUP).includes('notifications') || route.request().method() === 'POST';
   if (confirmed && rider.setupDone && !rider.setupDone.includes('notifications')) rider.setupDone.push('notifications');
   await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({
    workout_morning: false, workout_evening: false, workout_email: true, workout_push: false, summary_today: false,
    summary_email: false, message_email: false, message_push: true, bike_email: false, bike_push: true, goal_email: false,
    goal_push: false, all_emails_off: false, email_verified: true, health_consent: true, push_public_key: '', confirmed})});
   return;
  }
  const body = url.includes('/auth/session/') ? {user: signedInUser, csrf_token: 'test'}
   : url.includes('/garmin/disconnect/') ? (rider.garmin = false, {})
   : url.includes('/garmin/status/') ? {configured: true, connected: rider.garmin}
   : url.includes('/wahoo/status/') ? {configured: true, connected: false}
   : url.includes('/workouts/') ? (rider.planned ? [PLANNED] : [])
   : url.includes('/activities/') ? []
   : url.includes('/dashboard/') ? dashboard(rider)
   // My profile, for the notification settings.
   : url.includes('/athletes/') ? [{...dashboard(rider).athlete, distance_unit: 'km', timezone: 'UTC', home_location: ''}]
   : url.includes('/my-coaches/') ? {invitations: [], coaches: []}
   : url.includes('/account/timezones/') ? ['UTC']
   : url.includes('/strava/status/') ? {connected: rider.strava}
   : url.includes('/training-plans/') || url.includes('/workout-templates/') || url.includes('/events/') ? []
   : {};
  await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
 });
}

async function openGuides(page: Page, rider: Rider) {
 await stubApi(page, rider);
 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/learn');
 await expect(page.getByRole('heading', {level: 1, name: 'Get more from every ride'})).toBeVisible();
}

test.beforeAll(async () => { await startVite(); });
test.afterAll(() => { devServer?.kill('SIGTERM'); });

test('a new rider sees nine setup steps, their own zones and picks for their situation @smoke', async ({page}) => {
 await openGuides(page, {confirmed: false, strava: false, planned: false, garmin: false, form: -22, setupDone: []});

 await expect(page.getByRole('heading', {name: '9 steps to a fully set-up app'})).toBeVisible();
 await expect(page.getByRole('navigation', {name: 'App'}).getByRole('link', {name: /Guides \(9 setup steps left\)/})).toBeVisible();
 const upNext = page.locator('.learn-upnext');
 await expect(upNext).toContainText('Bring in your rides');
 await upNext.getByRole('link', {name: 'Show me how'}).click();
 await expect(page).toHaveURL(/\/learn\/bring-in-rides$/);
 await expect(page.getByRole('link', {name: /Go to Activities/})).toHaveAttribute('href', '/activities');
 await page.getByRole('link', {name: 'All guides'}).click();

 await expect(page.getByRole('heading', {name: 'Your sweet spot is 220–235 W'})).toBeVisible();
 await expect(page.locator('.learn-numbers')).toContainText('3.6 W/kg');
 await expect(page.locator('.learn-zones li').filter({hasText: 'Threshold'})).toContainText('225–262 W');
 await expect(page.getByRole('link', {name: 'Confirm your FTP'})).toBeVisible();

 const picks = page.locator('.learn-pick');
 await expect(picks).toHaveCount(3);
 await expect(picks.nth(0)).toContainText('FTP isn’t confirmed');
 await expect(picks.nth(1)).toContainText('Your form is -22');
 await expect(picks.nth(2)).toContainText('Your goal is Criterium');
});

test('steps tick off from account state, and opened guides count as read', async ({page}) => {
 await openGuides(page, {confirmed: true, strava: true, planned: true, garmin: true});

 await expect(page.getByRole('heading', {name: '2 steps to a fully set-up app'})).toBeVisible();
 await expect(page.locator('.learn-step.is-done')).toHaveCount(7);
 await expect(page.locator('.learn-upnext')).toContainText('Read Today in a minute');

 await page.locator('.learn-step', {hasText: 'Read Today in a minute'}).click();
 await expect(page.getByRole('heading', {level: 1, name: 'Read Today in a minute'})).toBeVisible();
 await page.getByRole('link', {name: /Next: Plan your week/}).click();
 await page.getByRole('link', {name: 'All guides'}).click();
 await expect(page.getByRole('heading', {name: '1 step to a fully set-up app'})).toBeVisible();
 await expect(page.getByRole('navigation', {name: 'App'}).getByRole('link', {name: /Guides \(1 setup step left\)/})).toBeVisible();

 await page.locator('.learn-step', {hasText: 'Get more from a ride'}).click();
 await page.getByRole('link', {name: 'All guides'}).click();
 await expect(page.getByRole('heading', {name: 'You’re fully set up'})).toBeVisible();
 await expect(page.locator('.learn-upnext')).toHaveCount(0);
 await expect(page.getByRole('navigation', {name: 'App'}).getByRole('link', {name: 'Guides', exact: true})).toBeVisible();

 // A library guide opened from the hub is marked read when the rider comes back.
 const track = page.locator('.learn-track', {hasText: 'Train smarter'});
 await expect(track).toContainText('0 of 8 read');
 await track.getByRole('link', {name: /FTP test/}).click();
 await expect(page).toHaveURL(/\/guides\/ftp-test\/$/);
 await page.goBack();
 await expect(page.locator('.learn-track', {hasText: 'Train smarter'})).toContainText('1 of 8 read');

 // Another tab marks a guide read; opening a different one here keeps both.
 await page.evaluate(() => {
  const key = 'surgeiq.guides.read.7';
  const marks = JSON.parse(localStorage.getItem(key) || '[]');
  localStorage.setItem(key, JSON.stringify([...marks, '/guides/sweet-spot-training/']));
 });
 await page.locator('.learn-track', {hasText: 'Train smarter'}).getByRole('link', {name: /Heart rate zones/}).click();
 await expect(page).toHaveURL(/\/guides\/heart-rate-zones\/$/);
 await page.goBack();
 await expect(page.locator('.learn-track', {hasText: 'Train smarter'})).toContainText('3 of 8 read');
});

test('disconnecting a bike computer puts its setup step back without a reload', async ({page}) => {
 await openGuides(page, {confirmed: true, strava: true, planned: true, garmin: true});
 await expect(page.locator('.learn-step', {hasText: 'Send workouts to your bike computer'})).toContainText('Bike computer connected');

 await page.getByRole('navigation', {name: 'App'}).getByRole('link', {name: 'Today'}).click();
 page.once('dialog', dialog => dialog.accept());
 await page.getByRole('button', {name: 'Disconnect Garmin'}).click();
 await expect(page.getByRole('button', {name: 'Connect Garmin', exact: true})).toBeVisible();

 await page.getByRole('navigation', {name: 'App'}).getByRole('link', {name: /Guides/}).click();
 await expect(page.locator('.learn-step', {hasText: 'Send workouts to your bike computer'})).toContainText('To do');
 await expect(page.getByRole('heading', {name: '3 steps to a fully set-up app'})).toBeVisible();
});

test('an unknown guide goes back to the hub, and the page fits a phone', async ({page}) => {
 await page.setViewportSize({width: 360, height: 800});
 await stubApi(page, {confirmed: false, strava: false, planned: false, garmin: false, setupDone: [],
  profileGap: {reason: 'few_rides', rides_with_power: 0, min_rides: 3, window_days: 90}});
 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/learn/not-a-guide');
 await expect(page).toHaveURL(/\/learn$/);
 await expect(page.getByRole('heading', {name: '9 steps to a fully set-up app'})).toBeVisible();
 await expect(page.locator('.learn-step', {hasText: 'See your power profile'})).toContainText('No rides with power in the last 90 days');
 const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
 expect(overflow).toBeLessThanOrEqual(0);
});

test('when the account fails to load, nothing personal is shown until a retry works', async ({page}) => {
 await stubApi(page, {dashboardFails: 2, confirmed: true, strava: true, planned: true, garmin: true});
 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/learn');
 await expect(page.getByText('We couldn’t load your account')).toBeVisible();
 await expect(page.getByRole('heading', {name: /Your sweet spot/})).toHaveCount(0);
 await expect(page.getByRole('heading', {name: 'Picked for you'})).toHaveCount(0);
 await expect(page.getByRole('navigation', {name: 'App'}).getByRole('link', {name: 'Guides', exact: true})).toBeVisible();
 await expect(page.getByRole('heading', {name: 'Library'})).toBeVisible();

 // With no account loaded there is nowhere to keep a read mark, and the page says so.
 await expect(page.getByText('guides you open now won’t be marked as read')).toBeVisible();
 await page.locator('.learn-track', {hasText: 'Train smarter'}).getByRole('link', {name: /FTP test/}).click();
 await expect(page).toHaveURL(/\/guides\/ftp-test\/$/);
 await page.goBack();
 await expect(page.getByText('We couldn’t load your account')).toBeVisible();
 await page.getByRole('button', {name: 'Try again'}).click();
 await expect(page.locator('.learn-track', {hasText: 'Train smarter'})).toContainText('0 of 8 read');
 await expect(page.getByRole('heading', {name: '2 steps to a fully set-up app'})).toBeVisible();
 await expect(page.getByRole('heading', {name: 'Your sweet spot is 220–235 W'})).toBeVisible();
});

test('zone edges start at the first whole watt inside each zone', async ({page}) => {
 await openGuides(page, {ftp: 249, confirmed: true, strava: true, planned: true, garmin: true});
 // 90% of 249 W is 224.1 W, so Threshold starts at 225 W and Tempo ends at 224 W.
 await expect(page.locator('.learn-zones li').filter({hasText: 'Tempo'})).toContainText('187–224 W');
 await expect(page.locator('.learn-zones li').filter({hasText: 'Threshold'})).toContainText('225–261 W');
 await expect(page.getByRole('heading', {name: 'Your sweet spot is 220–234 W'})).toBeVisible();
});

test('only a race still ahead earns the season-planning pick', async ({page}) => {
 await openGuides(page, {raceDate: '2026-12-01', confirmed: true, strava: true, planned: true, garmin: true});
 await expect(page.locator('.learn-pick')).toHaveCount(3);
 await expect(page.locator('.learn-picks')).not.toContainText('goal race on the calendar');

 await openGuides(page, {raceDate: '2027-04-18', confirmed: true, strava: true, planned: true, garmin: true});
 await expect(page.locator('.learn-picks')).toContainText('goal race on the calendar');
});

test('read marks follow the rider to a new browser, and new ones are saved to the account @smoke', async ({page}) => {
 const rider: Rider = {confirmed: true, strava: true, planned: true, garmin: true,
  guidesRead: ['read-today', '/guides/ftp-test/']};
 await openGuides(page, rider);

 // Read on another device: this browser has never opened them.
 await expect(page.locator('.learn-step.is-done')).toHaveCount(8);
 await expect(page.locator('.learn-upnext')).toContainText('Get more from a ride');
 expect(rider.sent ?? []).toEqual([]);

 await page.locator('.learn-step', {hasText: 'Get more from a ride'}).click();
 await expect(page.getByRole('heading', {level: 1, name: 'Get more from a ride'})).toBeVisible();
 await expect.poll(() => rider.sent).toEqual([['read-a-ride']]);
 await page.getByRole('link', {name: 'All guides'}).click();
 await expect(page.getByRole('heading', {name: 'You’re fully set up'})).toBeVisible();

 // Reopening a guide the account already holds sends nothing more.
 await page.goto(baseURL + '/learn/read-today');
 await expect(page.getByRole('heading', {level: 1, name: 'Read Today in a minute'})).toBeVisible();
 await page.waitForTimeout(300);
 expect(rider.sent).toEqual([['read-a-ride']]);
});

test('marks made in this browser before the account kept them are sent once it loads', async ({page}) => {
 const rider: Rider = {confirmed: true, strava: true, planned: true, garmin: true, guidesRead: ['read-today']};
 await page.addInitScript(() => window.localStorage.setItem('surgeiq.guides.read.7', JSON.stringify(['read-today', 'plan-week'])));
 await openGuides(page, rider);
 await expect.poll(() => rider.sent).toEqual([['plan-week']]);
 await expect(page.locator('.learn-step.is-done')).toHaveCount(8);
});

test('a failed save still marks the guide read, and the next visit sends it again @smoke', async ({page}) => {
 const rider: Rider = {confirmed: true, strava: true, planned: true, garmin: true, guidesRead: ['read-today'], readFails: 1};
 await openGuides(page, rider);
 await page.locator('.learn-step', {hasText: 'Get more from a ride'}).click();
 await expect(page.getByRole('heading', {level: 1, name: 'Get more from a ride'})).toBeVisible();
 await expect.poll(() => rider.sent).toEqual([['read-a-ride']]);
 await page.getByRole('link', {name: 'All guides'}).click();
 await expect(page.getByRole('heading', {name: 'You’re fully set up'})).toBeVisible();

 await page.goto(baseURL + '/learn');
 await expect(page.getByRole('heading', {name: 'You’re fully set up'})).toBeVisible();
 await expect.poll(() => rider.sent).toEqual([['read-a-ride'], ['read-a-ride']]);
 expect(rider.guidesRead).toEqual(['read-today', 'read-a-ride']);
});

test('a save answer that is not a list of marks keeps the guide read here and sends it again', async ({page}) => {
 const rider: Rider = {confirmed: true, strava: true, planned: true, garmin: true, guidesRead: ['read-today'], malformedReplies: 1};
 await openGuides(page, rider);
 await page.locator('.learn-step', {hasText: 'Get more from a ride'}).click();
 await expect.poll(() => rider.sent).toEqual([['read-a-ride']]);
 await page.getByRole('link', {name: 'All guides'}).click();
 await expect(page.locator('.learn-step.is-done', {hasText: 'Get more from a ride'})).toBeVisible();
 await expect(page.locator('.learn-step.is-done', {hasText: 'Read Today in a minute'})).toBeVisible();

 await page.goto(baseURL + '/learn');
 await expect.poll(() => rider.sent).toEqual([['read-a-ride'], ['read-a-ride']]);
 await expect(page.locator('.learn-step.is-done', {hasText: 'Get more from a ride'})).toBeVisible();
 expect(rider.guidesRead).toEqual(['read-today', 'read-a-ride']);
});

test('read marks stay with the rider who made them', async ({page}) => {
 await page.addInitScript(() => {
  localStorage.setItem('surgeiq.guides.read.99', JSON.stringify(['read-a-ride', '/guides/ftp-test/']));
  localStorage.setItem('surgeiq.guides.read.me', JSON.stringify(['/guides/sweet-spot-training/']));
  localStorage.setItem('surgeiq.guides.read.7', JSON.stringify(['Not A Key', '/guides/heart-rate-zones/']));
 });
 const rider: Rider = {confirmed: true, strava: true, planned: true, garmin: true, guidesRead: ['read-today']};
 await openGuides(page, rider);

 await expect(page.locator('.learn-step.is-done', {hasText: 'Read Today in a minute'})).toBeVisible();
 await expect(page.locator('.learn-step', {hasText: 'Get more from a ride'})).not.toHaveClass(/is-done/);
 const train = page.locator('.learn-track', {hasText: 'Train smarter'});
 await expect(train).toContainText('1 of 8 read');
 await expect(train.getByRole('link', {name: /Heart rate zones \(read\)/})).toBeVisible();
 await expect(train.getByRole('link', {name: /FTP test \(read\)/})).toHaveCount(0);
 await expect(train.getByRole('link', {name: /Sweet spot training \(read\)/})).toHaveCount(0);
 await expect.poll(() => rider.sent).toEqual([['/guides/heart-rate-zones/']]);
});

test('only guides Learn knows are saved to the account', async ({page}) => {
 const stored = ['Bad Key', 'not-a-guide', '/guides/not-a-real-guide/', 'plan-week', '/guides/ftp-test/'];
 await page.addInitScript(marks => {
  localStorage.setItem('surgeiq.guides.read.7', JSON.stringify(marks));
 }, stored);
 const rider: Rider = {confirmed: true, strava: true, planned: true, garmin: true};
 await openGuides(page, rider);

 await expect.poll(() => rider.sent).toEqual([['plan-week', '/guides/ftp-test/']]);
});

test('a full account keeps its marks, and this browser sends the new one again', async ({page}) => {
 const rider: Rider = {confirmed: true, strava: true, planned: true, garmin: true,
  guidesRead: ['read-today', '/guides/ftp-test/'], ignoreNewMarks: true};
 await openGuides(page, rider);
 await expect(page.locator('.learn-step.is-done')).toHaveCount(8);
 await expect(page.locator('.learn-track', {hasText: 'Train smarter'})).toContainText('1 of 8 read');

 await page.locator('.learn-step', {hasText: 'Get more from a ride'}).click();
 await expect.poll(() => rider.sent).toEqual([['read-a-ride']]);
 expect(rider.guidesRead).toEqual(['read-today', '/guides/ftp-test/']);
 await page.getByRole('link', {name: 'All guides'}).click();
 await expect(page.getByRole('heading', {name: 'You’re fully set up'})).toBeVisible();
 await expect(page.locator('.learn-track', {hasText: 'Train smarter'})).toContainText('1 of 8 read');

 await page.goto(baseURL + '/learn');
 await expect(page.getByRole('heading', {name: 'You’re fully set up'})).toBeVisible();
 await expect.poll(() => rider.sent).toEqual([['read-a-ride'], ['read-a-ride']]);
 expect(rider.guidesRead).toEqual(['read-today', '/guides/ftp-test/']);
 await expect(page.locator('.learn-track', {hasText: 'Train smarter'})).toContainText('1 of 8 read');
});

test('a mark already on the account shows up in the save answer', async ({page}) => {
 const rider: Rider = {confirmed: true, strava: true, planned: true, garmin: true,
  guidesRead: ['read-today'], extraMarks: ['/guides/ftp-test/']};
 await openGuides(page, rider);
 await expect(page.locator('.learn-track', {hasText: 'Train smarter'})).toContainText('0 of 8 read');

 await page.locator('.learn-step', {hasText: 'Get more from a ride'}).click();
 await expect.poll(() => rider.sent).toEqual([['read-a-ride']]);
 await page.getByRole('link', {name: 'All guides'}).click();
 await expect(page.locator('.learn-track', {hasText: 'Train smarter'})).toContainText('1 of 8 read');
 await expect(page.locator('.learn-track', {hasText: 'Train smarter'}).getByRole('link', {name: /FTP test \(read\)/})).toBeVisible();
 await expect(page.getByRole('heading', {name: 'You’re fully set up'})).toBeVisible();
});

test('a mark this tab could not store survives another tab updating read marks', async ({page}) => {
 await page.addInitScript(() => {
  const original = Storage.prototype.setItem;
  Storage.prototype.setItem = function (key, value) {
   if (String(key).startsWith('surgeiq.guides.read.')) throw new Error('blocked');
   return original.call(this, key, value);
  };
  Object.defineProperty(window, '__writeGuides', {
   value: value => original.call(localStorage, 'surgeiq.guides.read.7', value),
  });
 });
 // The account refuses the save too, so only this tab's memory holds the mark.
 const rider: Rider = {confirmed: true, strava: true, planned: true, garmin: true, guidesRead: ['read-today'], readFails: 99};
 await openGuides(page, rider);
 await expect(page.locator('.learn-step.is-done')).toHaveCount(8);

 await page.locator('.learn-step', {hasText: 'Get more from a ride'}).click();
 await expect(page.getByRole('heading', {level: 1, name: 'Get more from a ride'})).toBeVisible();
 await expect.poll(() => rider.sent).toEqual([['read-a-ride']]);
 await page.getByRole('link', {name: 'All guides'}).click();
 await expect(page.locator('.learn-step.is-done', {hasText: 'Get more from a ride'})).toBeVisible();
 await expect(page.locator('.learn-track', {hasText: 'Train smarter'})).toContainText('0 of 8 read');

 await page.evaluate(() => {
  const write = (window as unknown as {__writeGuides: (value: string) => void}).__writeGuides;
  write(JSON.stringify(['/guides/ftp-test/']));
  window.dispatchEvent(new StorageEvent('storage', {key: 'surgeiq.guides.read.7', newValue: JSON.stringify(['/guides/ftp-test/'])}));
 });
 await expect(page.locator('.learn-track', {hasText: 'Train smarter'})).toContainText('1 of 8 read');
 await expect(page.locator('.learn-step.is-done', {hasText: 'Get more from a ride'})).toBeVisible();
 await expect(page.locator('.learn-step.is-done', {hasText: 'Read Today in a minute'})).toBeVisible();
});

test('a guide opened by its link stays read with storage blocked and the save refused', async ({page}) => {
 await page.addInitScript(() => {
  const original = Storage.prototype.setItem;
  Storage.prototype.setItem = function (key, value) {
   if (String(key).startsWith('surgeiq.guides.read.')) throw new Error('blocked');
   return original.call(this, key, value);
  };
 });
 const rider: Rider = {confirmed: true, strava: true, planned: true, garmin: true, guidesRead: ['read-today'], readFails: 99};
 await stubApi(page, rider);
 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/learn/read-a-ride');
 await expect(page.getByRole('heading', {level: 1, name: 'Get more from a ride'})).toBeVisible();
 await expect.poll(() => rider.sent).toEqual([['read-a-ride']]);
 await page.getByRole('link', {name: 'All guides'}).click();
 await expect(page.locator('.learn-step.is-done', {hasText: 'Get more from a ride'})).toBeVisible();
});

test('a guide opened by its link is saved to the account once', async ({page}) => {
 const rider: Rider = {confirmed: true, strava: true, planned: true, garmin: true, guidesRead: ['read-today']};
 await stubApi(page, rider);
 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/learn/read-a-ride');
 await expect(page.getByRole('heading', {level: 1, name: 'Get more from a ride'})).toBeVisible();
 await expect.poll(() => rider.sent).toEqual([['read-a-ride']]);
 await page.waitForTimeout(300);
 expect(rider.sent).toEqual([['read-a-ride']]);
});

test('guides already read on the account are not offered again on a new browser @smoke', async ({page}) => {
 const rider: Rider = {confirmed: true, strava: true, planned: true, garmin: true, form: -22,
  guidesRead: ['read-today', '/guides/ftp-test/', '/guides/recovery-in-training-plans/']};
 await openGuides(page, rider);

 await expect(page.getByRole('heading', {name: '1 step to a fully set-up app'})).toBeVisible();
 await expect(page.getByRole('navigation', {name: 'App'}).getByRole('link', {name: /Guides \(1 setup step left\)/})).toBeVisible();
 await expect(page.locator('.learn-upnext')).toContainText('Get more from a ride');
 const picks = page.locator('.learn-pick');
 await expect(picks).toHaveCount(3);
 await expect(picks.nth(0)).toContainText('Your goal is Criterium');
 await expect(page.locator('.learn-picks')).not.toContainText('FTP isn’t confirmed');
 await expect(page.locator('.learn-picks')).not.toContainText('Your form is -22');
 await expect(page.locator('.learn-track', {hasText: 'Train smarter'})).toContainText('1 of 8 read');
 await expect(page.locator('.learn-track', {hasText: 'Train smarter'}).getByRole('link', {name: /FTP test \(read\)/})).toBeVisible();
 await expect(page.locator('.learn-track', {hasText: 'Race and plan a season'})).toContainText('1 of 6 read');
 await expect(page.locator('.learn-track', {hasText: 'Race and plan a season'}).getByRole('link', {name: /Recovery in training plans \(read\)/})).toBeVisible();
 expect(rider.sent ?? []).toEqual([]);
});

test('opening a suggested guide saves it, and it is not suggested again', async ({page}) => {
 const rider: Rider = {confirmed: false, strava: true, planned: true, garmin: true, form: -22};
 await openGuides(page, rider);
 await page.locator('.learn-pick', {hasText: 'FTP isn’t confirmed'}).click();
 await expect(page).toHaveURL(/\/guides\/ftp-test\/$/);
 // Saved by the click itself, before the rider comes back (no load-time retry needed).
 await expect.poll(() => rider.sent?.some(batch => batch.includes('/guides/ftp-test/'))).toBe(true);
 await page.goto(baseURL + '/learn');
 await expect(page.getByRole('heading', {level: 1, name: 'Get more from every ride'})).toBeVisible();
 await page.waitForTimeout(400);
 const posts = rider.sent?.length ?? 0;
 await expect(page.locator('.learn-picks')).not.toContainText('FTP isn’t confirmed');
 await expect(page.locator('.learn-pick').nth(0)).toContainText('Your form is -22');
 await expect(page.locator('.learn-track', {hasText: 'Train smarter'}).getByRole('link', {name: /FTP test \(read\)/})).toBeVisible();

 await page.goto(baseURL + '/learn');
 await expect(page.getByRole('heading', {level: 1, name: 'Get more from every ride'})).toBeVisible();
 await page.waitForTimeout(400);
 expect(rider.sent?.length).toBe(posts);
 expect(rider.guidesRead).toContain('/guides/ftp-test/');
});

test('a save answer keeps the guide names and drops anything else', async ({page}) => {
 const rider: Rider = {confirmed: true, strava: true, planned: true, garmin: true, guidesRead: ['read-today'],
  replyMarks: ['read-today', 'read-a-ride', 1, null, '/guides/ftp-test/']};
 await openGuides(page, rider);
 await expect(page.locator('.learn-track', {hasText: 'Train smarter'})).toContainText('0 of 8 read');

 await page.locator('.learn-step', {hasText: 'Get more from a ride'}).click();
 await expect.poll(() => rider.sent).toEqual([['read-a-ride']]);
 await page.getByRole('link', {name: 'All guides'}).click();
 await expect(page.getByRole('heading', {name: 'You’re fully set up'})).toBeVisible();
 await expect(page.locator('.learn-track', {hasText: 'Train smarter'})).toContainText('1 of 8 read');
 await expect(page.locator('.learn-track', {hasText: 'Train smarter'}).getByRole('link', {name: /FTP test \(read\)/})).toBeVisible();

 await page.goto(baseURL + '/learn/read-a-ride');
 await expect(page.getByRole('heading', {level: 1, name: 'Get more from a ride'})).toBeVisible();
 await page.waitForTimeout(300);
 expect(rider.sent).toEqual([['read-a-ride']]);
 // What this browser kept from the answer: guide names only, never 1 or null.
 const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('surgeiq.guides.read.7') || '[]'));
 expect(new Set(kept)).toEqual(new Set(['read-today', 'read-a-ride', '/guides/ftp-test/']));
});

test('the goal, notification and power profile steps tick off from the rider’s data and link to where each is done @smoke', async ({page}) => {
 const rider: Rider = {confirmed: true, strava: true, planned: true, garmin: true, guidesRead: ['read-today', 'read-a-ride'],
  setupDone: ['goal'], profileGap: {reason: 'few_rides', rides_with_power: 1, min_rides: 3, window_days: 90}};
 await openGuides(page, rider);

 // A goal set once stays ticked; the power profile says what rides would fill it in.
 await expect(page.getByRole('heading', {name: '2 steps to a fully set-up app'})).toBeVisible();
 await expect(page.locator('.learn-step', {hasText: 'Set a goal'})).toContainText('Goal set');
 const profile = page.locator('.learn-step', {hasText: 'See your power profile'});
 await expect(profile).toContainText('To do');
 await expect(profile).toContainText('Only 1 ride with power in the last 90 days. 2 more fill in your power profile.');
 await expect(page.locator('.learn-upnext')).toContainText('See your power profile');

 await profile.click();
 await expect(page.getByRole('heading', {level: 1, name: 'See your power profile'})).toBeVisible();
 await expect(page.locator('.learn-guide')).toContainText('2 more fill in your power profile');
 await expect(page.getByRole('link', {name: /Open Performance/})).toHaveAttribute('href', '/performance');
 await page.getByRole('link', {name: /Next: Set a goal/}).click();
 await expect(page.getByRole('link', {name: /Open Goal/})).toHaveAttribute('href', '/performance/analysis#goal');
 await page.getByRole('link', {name: /Next: Choose your notifications/}).click();
 await expect(page.getByRole('link', {name: /Open Notifications/})).toHaveAttribute('href', '/profile#notifications');

 // Keeping the settings as they are ticks the step off, without a reload.
 await page.getByRole('link', {name: /Open Notifications/}).click();
 await page.getByRole('button', {name: 'Keep these settings'}).click();
 await expect(page.getByRole('button', {name: 'Keep these settings'})).toHaveCount(0);
 await page.getByRole('navigation', {name: 'App'}).getByRole('link', {name: /Guides/}).click();
 await expect(page.locator('.learn-step', {hasText: 'Choose your notifications'})).toContainText('Notifications chosen');
 await expect(page.getByRole('heading', {name: '1 step to a fully set-up app'})).toBeVisible();
});

test('when the setup check fails, steps already done stay ticked and the page says so', async ({page}) => {
 await openGuides(page, {confirmed: true, strava: true, planned: true, garmin: true, setupDone: ['goal', 'notifications'], setupFails: 1});
 await expect(page.getByRole('status').filter({hasText: 'couldn’t check your goal, notifications and power profile'})).toBeVisible();
 await expect(page.locator('.learn-step', {hasText: 'Set a goal'})).toContainText('Goal set');
 await expect(page.locator('.learn-step', {hasText: 'Choose your notifications'})).toContainText('Notifications chosen');
 await expect(page.locator('.learn-step', {hasText: 'See your power profile'})).toContainText('To do');
});
