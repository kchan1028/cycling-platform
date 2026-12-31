// The signed-in app built with Strava, Garmin and Wahoo turned off (VITE_STRAVA_ENABLED and so on), as accounts first launch.
// @covers frontend/src/components/DeviceConnection.tsx
// @covers frontend/src/features.ts
// @covers frontend/src/pages/Today.tsx
// @covers frontend/src/pages/Activities.tsx
// @covers frontend/src/components/FitArchiveImport.tsx
// @covers frontend/src/pages/Profile.tsx
// @covers frontend/src/pages/learn/guideContent.ts
// @covers frontend/src/auth/auth.tsx
// @covers frontend/src/components/BikesPanel.tsx
// @covers frontend/src/components/PrivacyPanel.tsx
// @covers frontend/src/pages/RideAnalysis.tsx
// @covers frontend/src/components/RideSensorCorrections.tsx
// @covers frontend/src/pages/WeeklyPlan.tsx
// @covers frontend/src/components/week/weekFormat.ts
// @covers frontend/src/components/WeeklyIntensity.tsx
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const frontendDir = path.resolve(process.cwd(), 'frontend');
const dashboard = {
 athlete: {id: 7, name: 'Demo Athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete'},
 state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [], announcements: [],
};
const ride = (id: number, source: string) => ({id, name: `${source} ride`, source, started_at: '2026-06-14T15:30:00Z',
 duration_seconds: 5400, distance_km: 42.2, avg_power: 198, normalized_power: 214, avg_hr: 142, avg_cadence: 88, training_load: 86,
 elevation_m: 210, bike: null, saved_recording: null, climbs_pending: false, is_race: false, highlights: []});
const roadBike = {
 id: 3, name: 'Road bike', strava_gear_id: '', is_default: true, retired: false,
 km: 100, hours: 4, rides: 2, parts: [], replaced: [],
};
const emptyWeek = {
 week_start: '2026-12-07', week: null, scheduled: [], suggestions: [], has_activities: false, preferences: {},
};
const plannedWeek = {
 week_start: '2026-12-07',
 week: {
  id: 1, week_start: '2026-12-07', week_end: '2026-12-13', objective: 'endurance', reviewed: false,
  generated_at: '2026-12-07T15:00:00Z',
  analysis: {
   objective_label: 'Aerobic endurance', objective_reason: 'Recent riding is steady.', assessments: {},
   snapshot: {last_8_weeks: [{label: 'Hours', value: 8, source: 'calculated'}], last_7_days: []},
   observations: [], data_gaps: [], kept_scheduled: [],
  },
  coach_notes: {objective: 'Keep it easy.', hardest: [], recovery: '', watch: [], change_triggers: []},
  load_checks: [],
  totals: {ride_minutes: 360, ride_days: 4, hard_sessions: 0, long_ride: null, strength_sessions: 0, strength_minutes: 0, completed: 0},
  days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((weekday, index) => ({
   date: `2026-12-${String(7 + index).padStart(2, '0')}`, weekday, sessions: [],
  })),
 },
 scheduled: [], suggestions: [], has_activities: true, preferences: {},
};
const quietIntensity = {
 today: '2026-12-10',
 weeks: [{week_start: '2026-12-07', ridden: {easy: 0, moderate: 0, hard: 0, unknown: 0}, planned: {easy: 0, moderate: 0, hard: 0}}],
};

let devServer: ChildProcess | undefined;
let baseURL = '';

function freePort(): Promise<number> {
 return new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
   const {port} = server.address() as net.AddressInfo;
   server.close(error => error ? reject(error) : resolve(port));
  });
 });
}

test.beforeAll(async () => {
 const port = await freePort();
 const url = `http://127.0.0.1:${port}`;
 let log = '';
 const child = spawn(process.execPath, [
  path.join(frontendDir, 'node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', String(port), '--strictPort',
 ], {cwd: frontendDir, stdio: ['ignore', 'pipe', 'pipe'],
  env: {...process.env, BROWSER: 'none', VITE_API_BASE_URL: 'http://localhost:8000/api', VITE_STRAVA_ENABLED: 'false',
   VITE_GARMIN_ENABLED: 'false', VITE_WAHOO_ENABLED: 'false'}});
 devServer = child;
 child.stdout?.on('data', chunk => { log += chunk; });
 child.stderr?.on('data', chunk => { log += chunk; });
 const deadline = Date.now() + 20_000;
 while (Date.now() < deadline) {
  if (child.exitCode != null) throw new Error(`Vite exited early\n${log}`);
  try {
   if ((await fetch(url)).ok) { baseURL = url; return; }
  } catch {
   // Not accepting connections yet.
  }
  await new Promise(resolve => setTimeout(resolve, 200));
 }
 throw new Error(`Vite did not start\n${log}`);
});
test.afterAll(() => { devServer?.kill('SIGTERM'); });

async function stubApp(page: Page, {
 connected = false, rides = [ride(41, 'fit')], signedIn = true, bikes = null as object[] | null,
 gear = null as {gear_id: string; rides: number; linked_bike: number | null}[] | null,
 rideDetail = null as Record<string, unknown> | null,
 trainingWeek = null as Record<string, unknown> | null,
 intensity = null as {today: string; weeks: object[]} | null,
} = {}) {
 await page.route('http://localhost:8000/**', route => {
  const {pathname} = new URL(route.request().url());
  const rideMatch = pathname.match(/\/activities\/(\d+)\/$/);
  const json = pathname.endsWith('/auth/session/')
   ? {authenticated: signedIn, csrf_token: 'token', user: signedIn ? {email: 'rider@example.com', username: 'rider', email_verified: true, health_consent: true} : null}
   : pathname.endsWith('/strava/status/') ? {connected, history_pending: false, strava_athlete_id: connected ? 99 : null}
   : pathname.endsWith('/dashboard/') ? dashboard
   : rideMatch ? (rideDetail && String(rideDetail.id) === rideMatch[1] ? rideDetail : null)
   : pathname.endsWith('/activities/') ? rides
   : pathname.endsWith('/athletes/') ? [{...dashboard.athlete, weight_kg: 70}]
   : pathname.endsWith('/workouts/') ? []
   : pathname.endsWith('/bikes/strava-gear/') ? (gear ? {gear} : null)
   : pathname.endsWith('/bikes/') ? (bikes ? {bikes} : null)
   : pathname.endsWith('/training-week/') ? trainingWeek
   : pathname.endsWith('/performance/weekly-intensity/') ? intensity
   : null;
  return json === null ? route.fulfill({status: 404, contentType: 'application/json', body: '{"detail":"Not stubbed"}'})
   : route.fulfill({contentType: 'application/json', body: JSON.stringify(json)});
 });
}

test('Today offers the FIT upload and no Strava connection @smoke', async ({page}) => {
 await stubApp(page);
 await page.goto(`${baseURL}/today`);
 await expect(page.getByRole('heading', {name: 'Add your training data'})).toBeVisible();
 await expect(page.getByRole('button', {name: 'Upload FIT file'})).toBeVisible();
 await expect(page.getByRole('main')).not.toContainText('Strava');
});

test('Activities shows FIT import, no Strava buttons and no Strava filter @smoke', async ({page}) => {
 await stubApp(page);
 await page.goto(`${baseURL}/activities`);
 await expect(page.getByRole('heading', {name: 'Import ride history from FIT files'})).toBeVisible();
 await expect(page.getByRole('checkbox', {name: /Keep the original files with their rides, so you and any coach you’ve accepted can open their timelines later/})).not.toBeChecked();
 await expect(page.getByText('fit ride')).toBeVisible();
 await expect(page.getByRole('main')).not.toContainText('Strava');
});

test('a rider who is already connected can disconnect but not sync', async ({page}) => {
 await stubApp(page, {connected: true, rides: [ride(41, 'strava')]});
 await page.goto(`${baseURL}/activities`);
 const connection = page.getByRole('group', {name: 'Strava connection'});
 await expect(connection.getByRole('button')).toHaveText(['Disconnect']);
 await expect(page.getByText('strava ride')).toBeVisible();   // rides already imported stay, and can be filtered
 await expect(page.getByRole('main')).toContainText('FIT File');
 await expect(page.getByText('Strava', {exact: true}).first()).toBeAttached();
 await page.goto(`${baseURL}/today`);
 await expect(page.getByRole('button', {name: 'Disconnect', exact: true})).toBeVisible();
 await expect(page.getByRole('button', {name: /Sync Strava/})).toHaveCount(0);
});

test('Profile shows the Strava connection only to a rider who has one', async ({page}) => {
 await stubApp(page);
 await page.goto(`${baseURL}/profile`);
 await expect(page.getByRole('heading', {name: 'Privacy & data'})).toBeVisible();
 await expect(page.getByRole('main')).not.toContainText('Strava');
 await expect(page.locator('#bikes')).toContainText('Rides count for the bike you choose on the ride, else your default bike.');
 await expect(page.getByText('It lets us import your rides and calculate load and readiness.')).toBeVisible();
 await expect(page.getByText('Delete your account, activities, plans and coach links permanently.')).toBeVisible();
 await page.unrouteAll();
 await stubApp(page, {connected: true});
 await page.reload();
 await expect(page.getByRole('heading', {name: 'Strava connection'})).toBeVisible();
 await expect(page.getByRole('button', {name: 'Manage connection'})).toBeVisible();
});

test('imported Strava gear still explains which bike a ride counts for', async ({page}) => {
 await stubApp(page, {bikes: [roadBike], gear: [{gear_id: 'b123', rides: 2, linked_bike: null}]});
 await page.goto(`${baseURL}/profile`);
 const bikes = page.locator('#bikes');
 await expect(bikes).toContainText('the bike linked to their Strava gear, else your default bike.');
 await expect(page.getByLabel('Strava gear')).toBeVisible();
 await expect(page.getByRole('heading', {name: 'Strava connection'})).toHaveCount(0);
});

test('a FIT ride uses the default bike and a Strava ride keeps the gear label', async ({page}) => {
 await stubApp(page, {bikes: [roadBike], rideDetail: ride(41, 'fit')});
 await page.goto(`${baseURL}/activities/41`);
 await expect(page.getByRole('heading', {name: 'fit ride'})).toBeVisible();
 await expect(page.getByLabel('Bike')).toContainText('Your default bike');
 await expect(page.getByLabel('Bike')).not.toContainText('Strava');
 await expect(page.getByText('Load a FIT timeline to add an exclusion.')).toBeAttached();
 await page.unrouteAll();
 await stubApp(page, {bikes: [roadBike], rideDetail: ride(42, 'strava')});
 await page.goto(`${baseURL}/activities/42`);
 await expect(page.getByRole('heading', {name: 'strava ride'})).toBeVisible();
 await expect(page.getByLabel('Bike')).toContainText('By Strava gear, else your default bike');
});

test('the week is planned from rides, and an empty account is sent to FIT files', async ({page}) => {
 await stubApp(page, {trainingWeek: emptyWeek});
 await page.goto(`${baseURL}/plan`);
 await expect(page.getByRole('heading', {name: 'No training data yet'})).toBeVisible();
 await expect(page.getByText('Upload FIT files in Activities, or choose Generate this week and tell us how you ride now.')).toBeVisible();
 await expect(page.getByRole('main')).not.toContainText('Strava');
 await page.unrouteAll();
 await stubApp(page, {trainingWeek: plannedWeek, intensity: quietIntensity});
 await page.goto(`${baseURL}/plan`);
 await expect(page.getByText(/Planned from your rides · generated/)).toBeVisible();
 await expect(page.getByText('Calculated: calculated by SurgeIQ Lab from your rides.')).toBeVisible();
 await expect(page.getByRole('heading', {name: 'No rides in the last 12 weeks'})).toBeVisible();
 await expect(page.getByText('Upload FIT files on Activities to see your riding by intensity.')).toBeVisible();
});

test('the first guide explains FIT files and the sign-in page does not mention Strava @smoke', async ({page}) => {
 await stubApp(page);
 await page.goto(`${baseURL}/learn/bring-in-rides`);
 await expect(page.getByText('On Today, choose Upload FIT file and pick that file.')).toBeVisible();
 await expect(page.getByRole('main')).not.toContainText('Strava');
 await page.unrouteAll();
 await stubApp(page, {signedIn: false});
 await page.goto(`${baseURL}/login`);
 await expect(page.getByRole('button', {name: 'Log in', exact: true})).toBeVisible();
 await expect(page.getByRole('main')).not.toContainText('Strava');
});

// This build offers neither; the backend may still have keys for them, or have had them removed.
async function stubDevices(page: Page, connected: boolean, configured = true) {
 const disconnected: string[] = [];
 await page.route(/localhost:8000\/api\/(garmin|wahoo)\/(status|disconnect)\//, route => {
  const [, provider, action] = new URL(route.request().url()).pathname.match(/(garmin|wahoo)\/(status|disconnect)/)!;
  if (action === 'disconnect') disconnected.push(provider);
  return route.fulfill({contentType: 'application/json', body: JSON.stringify(
   action === 'disconnect' ? {status: 'disconnected'} : {configured, connected: connected && !disconnected.includes(provider)})});
 });
 return disconnected;
}

test('Garmin and Wahoo are not offered, even when the server has their keys', async ({page}) => {
 await stubApp(page);
 await stubDevices(page, false);
 const asked = Promise.all([page.waitForResponse(/garmin\/status/), page.waitForResponse(/wahoo\/status/)]);
 await page.goto(`${baseURL}/today`);
 await asked;
 await page.waitForLoadState('networkidle');
 await expect(page.getByRole('heading', {name: 'Demo Athlete'}).or(page.getByText('Aerobic Endurance')).first()).toBeVisible();
 await expect(page.getByRole('button', {name: /Connect (Garmin|Wahoo)/})).toHaveCount(0);
});

for (const configured of [true, false]) {
 test(`a rider still connected can disconnect and nothing else, server keys ${configured ? 'set' : 'removed'}`, async ({page}) => {
  await stubApp(page);
  const disconnected = await stubDevices(page, true, configured);
  page.on('dialog', dialog => dialog.accept());
  await page.goto(`${baseURL}/activities`);
  await expect(page.getByRole('button', {name: 'Disconnect Wahoo'})).toBeVisible();
  await expect(page.getByRole('button', {name: /Import Wahoo rides|Reconnect Wahoo/})).toHaveCount(0);
  await page.goto(`${baseURL}/today`);
  await expect(page.getByText('Garmin isn’t available at the moment. You can still disconnect your account.')).toBeVisible();
  await page.getByRole('button', {name: 'Disconnect Garmin'}).click();
  await expect(page.getByText('Garmin disconnected.')).toBeVisible();
  await expect(page.getByRole('button', {name: 'Disconnect Garmin'})).toHaveCount(0);
  await expect(page.getByRole('button', {name: 'Connect Garmin'})).toHaveCount(0);
  expect(disconnected).toEqual(['garmin']);
 });
}

for (const connected of [true, false]) {
 test(`coming back from Garmin or Wahoo sign-in gives no sending advice, rider ${connected ? 'connected' : 'not connected'}`, async ({page}) => {
  await stubApp(page);
  await stubDevices(page, connected);
  for (const outcome of ['connected', 'error']) {
   const asked = Promise.all([page.waitForResponse(/garmin\/status/), page.waitForResponse(/wahoo\/status/)]);
   await page.goto(`${baseURL}/today?garmin=${outcome}&wahoo=${outcome}`);
   await asked;
   await expect(page).toHaveURL(`${baseURL}/today`);
   await expect(page.getByRole('button', {name: 'Disconnect Garmin'})).toHaveCount(connected ? 1 : 0);
   await expect(page.getByText(/(Garmin|Wahoo) (connected\.|connection failed)/)).toHaveCount(0);
  }
 });
}

test('a copy that no longer matches is still flagged, without telling the rider to send it again', async ({page}) => {
 await stubApp(page);
 const now = new Date();
 const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
 await page.route(/localhost:8000\/api\/workouts\/(\?.*)?$/, route => route.fulfill({contentType: 'application/json', body: JSON.stringify([
  {id: 7, name: 'Tempo Edits', workout_type: 'Tempo', scheduled_date: today, duration_minutes: 60, target_intensity: 0.8, status: 'planned',
   notes: '', device_status: {garmin: 'sent', wahoo: 'out_of_date'}}])}));
 const sync = (key: string, label: string, out_of_date: boolean) => ({key, label, kind: 'sync', help: '', ready: true, issues: [],
  connected: true, sent: true, out_of_date, scheduled_date: today});
 await page.route(/localhost:8000\/api\/workouts\/7\/device\//, route => route.fulfill({contentType: 'application/json', body: JSON.stringify({
  status: 'ready', source: 'structure', issues: [], workout: null, trainer_files: [], unavailable: [], ftp: 250,
  platforms: [sync('garmin', 'Send to Garmin Connect', false), sync('wahoo', 'Send to Wahoo', true)]})}));
 await page.goto(`${baseURL}/calendar`);
 const card = page.locator('button.calendar-workout-open', {hasText: 'Tempo Edits'});
 await expect(card.locator('em.calendar-device')).toHaveText(['Wahoo: old copy']);
 await card.click();
 const panel = page.getByRole('region', {name: 'Export to bike computer'});
 await expect(panel.getByText('The copy in your Wahoo account may not match this workout. Sending to Wahoo isn’t available at the moment, so make the change in your Wahoo account.')).toBeVisible();
 await expect(panel.getByText(/The copy in your Garmin account/)).toHaveCount(0);
 await expect(panel.getByRole('button', {name: /Send to|Connect/})).toHaveCount(0);
});
