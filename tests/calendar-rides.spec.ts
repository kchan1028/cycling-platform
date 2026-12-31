// @covers frontend/src/components/RecordedRideIntervals.tsx
// @covers frontend/src/components/RideTimelineCompare.tsx
// @covers frontend/src/components/workout/WorkoutLibraryPicker.tsx
// @covers frontend/src/pages/workoutLibrary.css
// @covers frontend/src/components/RideHighlights.tsx
// @covers frontend/src/components/RideTimeInZones.tsx
// @covers frontend/src/components/rideHighlights.css
// @covers frontend/src/hooks/useStrava.ts
// @covers frontend/src/api/strava.ts
// @covers frontend/src/api/index.ts
// @covers frontend/src/App.tsx
// @covers frontend/src/utils/weight.ts
// @covers frontend/src/components/EstimatedCategory.tsx
// @covers frontend/src/utils/distance.ts
// @covers frontend/src/pages/Profile.tsx
// @covers frontend/src/components/RideRouteMap.tsx
// @covers frontend/src/components/rideRouteMap.css
// @covers frontend/src/pages/RideAnalysis.tsx
// @covers frontend/src/pages/rideAnalysis.css
// @covers frontend/src/components/AnalysisLineChart.tsx
// @covers frontend/src/components/RideTimeline.tsx
// @covers frontend/src/components/WorkoutAlignment.tsx
// @covers frontend/src/utils/rideFormat.ts
// @covers frontend/src/pages/PerformanceTrends.tsx
// @covers frontend/src/pages/performanceTrends.css
// @covers frontend/src/utils/comparisonPeriods.ts
// @covers frontend/src/hooks/usePerformanceTrends.ts
// @covers frontend/src/api/trends.ts
// @covers frontend/src/components/ActivityDateField.tsx
// @covers frontend/src/pages/activities.css
// @covers frontend/src/components/DeviceConnection.tsx
// @covers frontend/src/components/providers.ts
// @covers frontend/src/api/deviceExport.ts
// @covers backend/training/services/wahoo.py
// @covers backend/training/services/strava.py
// @covers frontend/src/pages/Activities.tsx
// @covers frontend/src/pages/Today.tsx
// @covers frontend/src/components/WeeklyRideSummary.tsx
// @covers frontend/src/hooks/useDashboard.ts
// @covers frontend/src/hooks/useWorkouts.ts
// @covers frontend/src/components/rideDetails.css
// @covers frontend/src/components/RideDetailModal.tsx
// @covers frontend/src/components/RideIntervalAnalysis.tsx
// @covers frontend/src/api/rideAnalysis.ts
// @covers frontend/src/sections/TrainingCalendar.tsx
// @covers frontend/src/pages/Calendar.tsx
// @covers frontend/src/routes/AppRoutes.tsx
// @covers frontend/src/api/workouts.ts
// @covers frontend/src/styles.css
// @covers frontend/src/utils/calendarDates.ts
// @covers frontend/src/utils/distance.ts
// @covers frontend/src/types/types.ts
// @covers frontend/src/components/RideComparison.tsx
// @covers backend/training/services/ride_comparison.py
import {expect, test, type Locator, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

// One fixed moment and timezone for both the fixtures (built here in Node) and
// the browser clock, so a run across midnight or a week boundary can't move
// the seeded rides out of the cells the tests look in.
const TIMEZONE = 'America/Los_Angeles';
process.env.TZ = TIMEZONE;
const FIXED_NOW = new Date(2026, 11, 9, 12, 0, 0);   // Wednesday 9 Dec 2026, noon
test.use({timezoneId: TIMEZONE});

const frontendDir = path.resolve(process.cwd(), 'frontend');
const signedInUser = {email: 'rider@example.com', username: 'rider', email_verified: true};
const dashboard = {
 athlete: {id: 7, name: 'Demo Athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete'},
 state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [],
 announcements: [],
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

function dateKey(day: Date) {
 return [day.getFullYear(), String(day.getMonth() + 1).padStart(2, '0'), String(day.getDate()).padStart(2, '0')].join('-');
}

function addDays(day: Date, count: number) {
 return new Date(day.getFullYear(), day.getMonth(), day.getDate() + count);
}

function mondayOf(day: Date) {
 return addDays(day, -((day.getDay() + 6) % 7));
}

// Local wall time, so the ride lands on the same calendar day the browser shows.
function atLocal(day: Date, hours: number, minutes: number, seconds = 0) {
 return new Date(day.getFullYear(), day.getMonth(), day.getDate(), hours, minutes, seconds).toISOString();
}

function weekDates(today: Date) {
 const monday = mondayOf(today);
 const week = Array.from({length: 7}, (_, index) => addDays(monday, index));
 const other = week.find(day => dateKey(day) !== dateKey(today)) ?? addDays(today, 1);
 const empty = week.find(day => dateKey(day) !== dateKey(today) && dateKey(day) !== dateKey(other)) ?? addDays(today, 2);
 return {today, other, empty, outside: addDays(monday, -21)};
}

function workout(id: number, name: string, day: Date, status: string, type: string, minutes: number) {
 return {
  id, name, workout_type: type, scheduled_date: dateKey(day), duration_minutes: minutes,
  target_intensity: 0.7, status, notes: '',
 };
}

async function stubApi(page: Page, activities: unknown[], workouts: unknown[]) {
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  const body = url.includes('/auth/session/') ? {user: signedInUser, csrf_token: 'test'}
   : url.endsWith('/recorded-intervals/') ? []
   : url.includes('/activities/data-status/') ? {rides: {}, waiting_to_import: 0}
   : url.includes('/activities/') ? activities
   : url.includes('/workouts/') ? workouts
   : url.includes('/dashboard/') ? dashboard
   : url.includes('/bikes/service-reminders/') ? {reminders: []}
   : url.includes('/training-plans/') || url.includes('/workout-templates/') ? []
   : url.includes('/strava/status/') ? {connected: false}
   : url.includes('/account/timezones/') ? ['UTC', 'America/Los_Angeles']
   : {};
  await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
 });
}

async function openCalendar(page: Page) {
 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/calendar');
 await expect(page.getByRole('region', {name: 'Training calendar'})).toBeVisible();
}

function stat(dialog: Locator, label: string) {
 return dialog.locator('dt', {hasText: new RegExp('^' + label + '$')}).locator('xpath=..').locator('dd');
}

function activityStats(page: Page, name: string) {
 return page.locator('div', {has: page.getByRole('button', {name: 'View ride details: ' + name})}).last();
}

function metric(card: Locator, label: string) {
 return card.locator('small', {hasText: new RegExp('^' + label + '$')}).locator('xpath=..').locator('strong');
}

function sourcesValue(page: Page) {
 return page.locator('article.card', {has: page.locator('span', {hasText: /^Sources$/})}).locator('strong');
}

function summaryValue(page: Page, label: string) {
 return page.locator('article.card', {has: page.locator('span', {hasText: new RegExp('^' + label + '$')})}).locator('strong');
}

const WAHOO_DISCONNECT_CONFIRM = 'Disconnect Wahoo? Imported Wahoo rides will be removed from SurgeIQ Lab. Workouts already in your Wahoo account stay there.';
const WAHOO_DISCONNECT_FAILED = 'Couldn’t reach Wahoo to revoke our access, so Wahoo is still connected. Try again in a moment.';
const STRAVA_DISCONNECT_CONFIRM = 'Disconnecting revokes SurgeIQ Lab\u2019s access on Strava and deletes the activities imported from it. Continue?';

// confirm() blocks the click until the dialog is answered.
async function answerConfirm(page: Page, click: () => Promise<void>, accept: boolean) {
 const dialogPromise = page.waitForEvent('dialog');
 const clickPromise = click();
 const dialog = await dialogPromise;
 const message = dialog.message();
 await (accept ? dialog.accept() : dialog.dismiss());
 await clickPromise;
 return message;
}

test.beforeAll(async () => {
 await startVite();
});

test.afterAll(() => {
 devServer?.kill('SIGTERM');
});

test('imported rides open on their day, round duration, and list only the plan for that day @smoke', async ({page}) => {
 const today = FIXED_NOW;
 const days = weekDates(today);
 // 1:59:31 rounds to 2h 00m. Splitting the remainder first would show 1h 60m.
 const hillRepeats = {
  id: 11, name: 'Hill Repeats', source: 'strava', started_at: atLocal(days.today, 8, 15, 31),
  duration_seconds: 7171, distance_km: 42.2, avg_power: 211, normalized_power: 230,
  avg_hr: null, avg_cadence: 89, training_load: 95,
 };
 const unplanned = {
  id: 12, name: 'Unplanned Cruise', source: 'strava', started_at: atLocal(days.empty, 9, 0),
  duration_seconds: 3600, distance_km: null, avg_power: null, normalized_power: null,
  avg_hr: null, avg_cadence: null, training_load: null,
 };
 const workouts = [
  workout(1, 'Sweet Spot Intervals', days.today, 'completed', 'Threshold', 50),
  workout(2, 'Long Endurance', days.other, 'planned', 'Endurance', 180),
 ];
 await stubApi(page, [hillRepeats, unplanned], workouts);
 await openCalendar(page);

 const todayCell = page.locator('section.calendar-today');
 const hill = todayCell.getByRole('button', {name: 'Ride details: Hill Repeats'});
 await expect(hill.locator('small')).toHaveText('Strava ride');
 await expect(hill.locator('strong')).toHaveText('Hill Repeats');
 await expect(hill.locator('span')).toHaveText('2h 00m · 42.2 km · 211 W');
 await expect(hill).not.toContainText('1h 60m');
 await expect(todayCell).not.toContainText('Rest / Open day');
 await expect(page.getByRole('button', {name: 'Mark planned: Sweet Spot Intervals'})).toBeVisible();
 await expect(page.getByRole('button', {name: 'Mark completed: Long Endurance'})).toBeVisible();

 const cruise = page.getByRole('button', {name: 'Ride details: Unplanned Cruise'});
 await expect(cruise.locator('span')).toHaveText('1h 00m');
 await expect(cruise.locator('xpath=ancestor::section[1]')).not.toContainText('Rest / Open day');
 await expect(page.locator('p.calendar-empty')).toHaveCount(4);
 // 7171s + 3600s is 3h 0m. The summary does not pad the minutes the way a chip does.
 await expect(page.locator('.calendar-summary span', {hasText: 'Ridden:'}).locator('strong')).toHaveText('3h 0m');

 await hill.click();
 const dialog = page.getByRole('dialog');
 await expect(dialog).toBeVisible();
 await expect(dialog.locator('.kicker')).toHaveText('Strava ride');
 await expect(dialog.getByRole('heading', {name: 'Hill Repeats'})).toBeVisible();
 await expect(stat(dialog, 'Duration')).toHaveText('2h 00m');
 await expect(stat(dialog, 'Distance')).toHaveText('42.2 km');
 await expect(stat(dialog, 'Avg power')).toHaveText('211 W');
 await expect(stat(dialog, 'Normalized power')).toHaveText('230 W');
 await expect(stat(dialog, 'Avg cadence')).toHaveText('89 rpm');
 await expect(stat(dialog, 'Training load')).toHaveText('95 TSS');
 await expect(dialog.locator('dt', {hasText: 'Avg heart rate'})).toHaveCount(0);
 await expect(dialog.getByRole('region', {name: 'Planned vs. actual'})).toHaveCount(0);
 await expect(dialog.getByRole('listitem')).toHaveCount(1);
 await expect(dialog.getByRole('listitem')).toHaveText('Sweet Spot Intervals (Threshold, 50 min), marked completed');
 await expect(dialog.getByText('Long Endurance')).toHaveCount(0);
 await expect(dialog.getByText('Nothing was planned for this day.')).toHaveCount(0);
 await dialog.getByRole('button', {name: 'Close'}).click();
 await expect(page.getByRole('dialog')).toHaveCount(0);

 await cruise.click();
 const cruiseDialog = page.getByRole('dialog');
 await expect(cruiseDialog.getByRole('heading', {name: 'Unplanned Cruise'})).toBeVisible();
 await expect(stat(cruiseDialog, 'Duration')).toHaveText('1h 00m');
 await expect(cruiseDialog.locator('dt', {hasText: 'Distance'})).toHaveCount(0);
 await expect(cruiseDialog.locator('dt', {hasText: 'Avg power'})).toHaveCount(0);
 await expect(cruiseDialog.getByText('Nothing was planned for this day.')).toBeVisible();
 await expect(cruiseDialog.getByRole('listitem')).toHaveCount(0);
 await expect(cruiseDialog.getByText('Sweet Spot Intervals')).toHaveCount(0);
 await expect(cruiseDialog.getByText('Long Endurance')).toHaveCount(0);
 await expect(cruiseDialog.getByText('marked completed')).toHaveCount(0);
});

test('recorded zeros stay, missing metrics stay hidden, and other weeks stay off the calendar @smoke', async ({page}) => {
 const today = FIXED_NOW;
 const days = weekDates(today);
 const zeroSpin = {
  id: 21, name: 'Zero Spin', source: 'garmin', started_at: atLocal(days.today, 6, 0),
  duration_seconds: 0, distance_km: 0, avg_power: 0, normalized_power: null,
  avg_hr: 0, avg_cadence: 0, training_load: 0,
 };
 // 90s is 1.5 minutes and rounds to 2. Two of them sum to 3 minutes, not 4.
 const shortBlast = {
  id: 22, name: 'Short Blast', source: 'strava', started_at: atLocal(days.today, 8, 30),
  duration_seconds: 90, distance_km: null, avg_power: null, normalized_power: null,
  avg_hr: null, avg_cadence: null, training_load: null,
 };
 const secondLap = {
  id: 23, name: 'Second Lap', source: 'strava', started_at: atLocal(days.empty, 10, 0),
  duration_seconds: 90, distance_km: 12.5, avg_power: 150, normalized_power: null,
  avg_hr: null, avg_cadence: null, training_load: null,
 };
 const oldFondo = {
  id: 24, name: 'Old Fondo', source: 'strava', started_at: atLocal(days.outside, 7, 0),
  duration_seconds: 36000, distance_km: 160, avg_power: 180, normalized_power: 190,
  avg_hr: 140, avg_cadence: 80, training_load: 280,
 };
 await stubApi(page, [shortBlast, oldFondo, zeroSpin, secondLap], [
  workout(3, 'Long Endurance', days.other, 'planned', 'Endurance', 180),
 ]);
 await openCalendar(page);

 const todayCell = page.locator('section.calendar-today');
 const rideButtons = todayCell.getByRole('button', {name: /^Ride details:/});
 await expect(rideButtons).toHaveCount(2);
 await expect(rideButtons.nth(0)).toHaveAccessibleName('Ride details: Zero Spin');
 await expect(rideButtons.nth(1)).toHaveAccessibleName('Ride details: Short Blast');
 const zero = rideButtons.nth(0);
 await expect(zero.locator('small')).toHaveText('Ride');
 await expect(zero.locator('span')).toHaveText('0 min · 0.0 km · 0 W');
 await expect(rideButtons.nth(1).locator('span')).toHaveText('2 min');
 await expect(page.getByRole('button', {name: 'Ride details: Second Lap'}).locator('span')).toHaveText('2 min · 12.5 km · 150 W');
 await expect(page.getByRole('button', {name: 'Ride details: Old Fondo'})).toHaveCount(0);
 await expect(page.locator('.calendar-summary span', {hasText: 'Ridden:'}).locator('strong')).toHaveText('0h 3m');
 await expect(page.locator('.calendar-summary')).not.toContainText('0h 4m');
 await expect(page.locator('p.calendar-empty')).toHaveCount(4);

 await zero.click();
 const dialog = page.getByRole('dialog');
 await expect(dialog.locator('.kicker')).toHaveText('Ride');
 await expect(stat(dialog, 'Duration')).toHaveText('0 min');
 await expect(stat(dialog, 'Distance')).toHaveText('0.0 km');
 await expect(stat(dialog, 'Avg power')).toHaveText('0 W');
 await expect(stat(dialog, 'Avg heart rate')).toHaveText('0 bpm');
 await expect(stat(dialog, 'Avg cadence')).toHaveText('0 rpm');
 await expect(stat(dialog, 'Training load')).toHaveText('0 TSS');
 await expect(dialog.locator('dt', {hasText: 'Normalized power'})).toHaveCount(0);
 await expect(dialog.getByText('Nothing was planned for this day.')).toBeVisible();
 await expect(dialog.getByText('Long Endurance')).toHaveCount(0);

 await dialog.getByRole('button', {name: 'Close'}).click();
 await page.getByRole('button', {name: 'Ride details: Short Blast'}).click();
 const shortDialog = page.getByRole('dialog');
 await expect(stat(shortDialog, 'Duration')).toHaveText('2 min');
 await expect(shortDialog.locator('dt', {hasText: 'Distance'})).toHaveCount(0);
 await expect(shortDialog.locator('dt', {hasText: 'Avg power'})).toHaveCount(0);
 await expect(shortDialog.locator('dt', {hasText: 'Normalized power'})).toHaveCount(0);
 await expect(shortDialog.locator('dt', {hasText: 'Avg heart rate'})).toHaveCount(0);
 await expect(shortDialog.locator('dt', {hasText: 'Avg cadence'})).toHaveCount(0);
 await expect(shortDialog.locator('dt', {hasText: 'Training load'})).toHaveCount(0);
 await expect(shortDialog.getByText('Long Endurance')).toHaveCount(0);
});

test('a late local ride stays on its start day, rounds recorded stats, and leaves an unfinished workout unmarked @smoke', async ({page}) => {
 const today = FIXED_NOW;
 const days = weekDates(today);
 // 23:40 local is 07:40 the next day in UTC. The ride still belongs to Wednesday.
 const nightRide = {
  id: 31, name: 'Night Ride', source: 'strava', started_at: atLocal(days.today, 23, 40),
  duration_seconds: 3689, distance_km: 18.24, avg_power: 187.6, normalized_power: 230.4,
  avg_hr: 148.6, avg_cadence: 89.2, training_load: 94.6,
 };
 const fridaySpin = {
  id: 32, name: 'Friday Spin', source: 'strava', started_at: atLocal(addDays(days.today, 2), 12, 0),
  duration_seconds: 150, distance_km: null, avg_power: null, normalized_power: null,
  avg_hr: null, avg_cadence: null, training_load: null,
 };
 // 20:00 local on 30 Nov is 04:00 the next day in UTC, and that Monday sits in
 // December's month grid without belonging to December's ridden total.
 const lateFondo = {
  id: 33, name: 'Late Fondo', source: 'strava', started_at: atLocal(new Date(2026, 10, 30), 20, 0),
  duration_seconds: 3600, distance_km: 40, avg_power: 160, normalized_power: null,
  avg_hr: null, avg_cadence: null, training_load: null,
 };
 const workouts = [
  workout(4, 'Recovery Spin', days.today, 'planned', 'Endurance', 45),
  workout(5, 'Sweet Spot Intervals', days.today, 'completed', 'Threshold', 50),
  workout(6, 'Long Endurance', addDays(days.today, 1), 'planned', 'Endurance', 180),
 ];
 await stubApi(page, [fridaySpin, lateFondo, nightRide], workouts);
 await openCalendar(page);

 const wednesday = page.locator('section[aria-label="Wednesday, December 9, 2026"]');
 const thursday = page.locator('section[aria-label="Thursday, December 10, 2026"]');
 const night = wednesday.getByRole('button', {name: 'Ride details: Night Ride'});
 await expect(night.locator('span')).toHaveText('1h 01m · 18.2 km · 188 W');
 await expect(thursday.getByRole('button', {name: 'Ride details: Night Ride'})).toHaveCount(0);
 await expect(page.getByRole('button', {name: 'Ride details: Late Fondo'})).toHaveCount(0);
 await expect(page.getByRole('button', {name: 'Ride details: Friday Spin'}).locator('span')).toHaveText('3 min');
 // 3689s + 150s rounds to 64 minutes. The summary does not pad the way a chip does.
 await expect(page.locator('.calendar-summary span', {hasText: 'Ridden:'}).locator('strong')).toHaveText('1h 4m');

 await night.click();
 const dialog = page.getByRole('dialog');
 await expect(dialog.getByText(/Wednesday, December 9 at 11:40\sPM/)).toBeVisible();
 await expect(stat(dialog, 'Duration')).toHaveText('1h 01m');
 await expect(stat(dialog, 'Distance')).toHaveText('18.2 km');
 await expect(stat(dialog, 'Avg power')).toHaveText('188 W');
 await expect(stat(dialog, 'Normalized power')).toHaveText('230 W');
 await expect(stat(dialog, 'Avg heart rate')).toHaveText('149 bpm');
 await expect(stat(dialog, 'Avg cadence')).toHaveText('89 rpm');
 await expect(stat(dialog, 'Training load')).toHaveText('95 TSS');
 await expect(dialog.getByRole('listitem')).toHaveText([
  'Recovery Spin (Endurance, 45 min)',
  'Sweet Spot Intervals (Threshold, 50 min), marked completed',
 ]);
 await expect(dialog.getByText('Long Endurance')).toHaveCount(0);
 await dialog.getByRole('button', {name: 'Close'}).click();
 await expect(page.getByRole('dialog')).toHaveCount(0);

 await page.getByRole('button', {name: 'Month', exact: true}).click();
 const november30 = page.locator('section[aria-label="Monday, November 30, 2026"]');
 await expect(november30.getByRole('button', {name: 'Ride details: Late Fondo'})).toBeVisible();
 await expect(page.locator('section[aria-label="Tuesday, December 1, 2026"]').getByRole('button', {name: 'Ride details: Late Fondo'})).toHaveCount(0);
 await expect(page.locator('.calendar-summary span', {hasText: 'Ridden:'}).locator('strong')).toHaveText('1h 4m');

 await page.getByRole('button', {name: 'View Wednesday, December 9, 2026'}).click();
 await expect(page.getByRole('button', {name: 'Ride details: Night Ride'})).toBeVisible();
 await expect(page.getByRole('button', {name: 'Ride details: Friday Spin'})).toHaveCount(0);
 await expect(page.getByRole('button', {name: 'Ride details: Late Fondo'})).toHaveCount(0);
 await expect(page.locator('.calendar-summary span', {hasText: 'Ridden:'}).locator('strong')).toHaveText('1h 1m');
});

test('searches workout presets by name and type before loading one @smoke', async ({page}) => {
 await stubApi(page, [], []);
 await page.route('http://localhost:8000/api/workout-templates/', route => route.fulfill({json: [
  {id: 12, title: 'Long Endurance', workout_type: 'Endurance', duration_minutes: 90, target_intensity: 0.65, notes: ''},
  {id: 87, title: 'Hill Repeats', workout_type: 'VO2', duration_minutes: 45, target_intensity: 1.12, notes: 'Ride seated.'},
 ]}));
 await openCalendar(page);
 await page.getByRole('button', {name: 'Schedule Workout'}).click();
 const dialog = page.getByRole('dialog', {name: 'Schedule Structured Workout'});
 const search = dialog.getByRole('searchbox', {name: 'Search workout presets'});
 const presets = dialog.getByRole('combobox', {name: 'Workout preset', exact: true});

 await expect(presets.getByRole('option')).toHaveCount(3);
 await expect(dialog.getByRole('status')).toHaveText('');
 await expect(presets.getByRole('option', {name: 'Long Endurance (Endurance - 90m @ 65%)'})).toHaveCount(1);
 await expect(presets.getByRole('option', {name: 'Hill Repeats (VO2 - 45m @ 112%)'})).toHaveCount(1);

 await search.fill('  VO2 hill  ');
 await expect(dialog.getByRole('status')).toHaveText('1 matching preset');
 await expect(presets.getByRole('option')).toHaveCount(2);
 await expect(presets.getByRole('option', {name: 'Hill Repeats (VO2 - 45m @ 112%)'})).toHaveCount(1);
 await expect(presets.getByRole('option', {name: 'Long Endurance (Endurance - 90m @ 65%)'})).toHaveCount(0);
 await presets.selectOption('87');
 await expect(dialog.getByLabel('Workout Title')).toHaveValue('Hill Repeats');
 await expect(dialog.getByLabel('Coach notes (optional)')).toHaveValue('Ride seated.');
 await expect(dialog.getByLabel('Workout Category')).toHaveValue('VO2');

 // Each word has to match. A name from one preset and a type from the other matches nothing.
 await search.fill('endurance vo2');
 await expect(dialog.getByRole('status')).toHaveText('No matching presets');
 await expect(presets).toBeDisabled();
 await expect(presets.getByRole('option')).toHaveCount(1);

 await search.fill('nonexistent');
 await expect(dialog.getByRole('status')).toHaveText('No matching presets');
 await expect(presets).toBeDisabled();

 await dialog.getByRole('button', {name: 'Close'}).click();
 await page.getByRole('button', {name: 'Schedule Workout'}).click();
 await expect(search).toHaveValue('');
 await expect(dialog.getByRole('status')).toHaveText('');
 await expect(presets.getByRole('option')).toHaveCount(3);

 await search.fill('   ');
 await expect(dialog.getByRole('status')).toHaveText('');
 await expect(presets).toBeEnabled();
 await expect(presets.getByRole('option')).toHaveCount(3);

 await search.fill('e');
 await expect(dialog.getByRole('status')).toHaveText('2 matching presets');
 await expect(presets).toBeEnabled();
 await expect(presets.getByRole('option', {name: 'Long Endurance (Endurance - 90m @ 65%)'})).toHaveCount(1);
 await expect(presets.getByRole('option', {name: 'Hill Repeats (VO2 - 45m @ 112%)'})).toHaveCount(1);
});

test('saves and filters personal workouts and schedules an edited copy @smoke', async ({page}) => {
 const original = {...workout(31, 'Hill Repeats', FIXED_NOW, 'completed', 'VO2', 45), notes: 'Ride seated.'};
 const structure = {version: 1, steps: [
  {kind: 'work', label: 'Hill', duration: {type: 'time', seconds: 2700}, target: {type: 'none'}},
 ]};
 // Even if the library response carries extra calendar fields, load only the reusable fields.
 // from_plan stays with every copy, so withdrawing consent can clear the figures a plan wrote into it.
 const saved = {...original, id: 101, structure, from_plan: true, consent_stamp: '2026-01-05T08:00:00+00:00'};
 const library = [
  {...saved, id: 102, name: 'Long Hills', duration_minutes: 105},
  {...saved, id: 103, name: 'Recovery Hills', workout_type: 'Recovery'},
 ];
 const scheduled = [original];
 await stubApi(page, [], scheduled);
 await page.route('http://localhost:8000/api/workouts/31/device/', route => route.fulfill({
  json: {status: 'ready', workout: structure, ftp: 250, platforms: [], trainer_files: [], unavailable: [], issues: []},
 }));
 await page.route('http://localhost:8000/api/workouts/31/save-to-library/', async route => {
  expect(route.request().method()).toBe('POST');
  library.push(saved);
  await route.fulfill({status: 201, json: saved});
 });
 await page.route('http://localhost:8000/api/workout-library/', async route => {
  if (route.request().method() === 'POST') {
   const draft = route.request().postDataJSON();
   expect(draft).toMatchObject({name: 'Draft hills', notes: original.notes, structure, from_plan: true, consent_stamp: saved.consent_stamp});
   expect(draft).not.toHaveProperty('scheduled_date');
   const entry = {...draft, id: 104};
   library.push(entry);
   await route.fulfill({status: 201, json: entry});
   return;
  }
  await route.fulfill({json: library});
 });
 await page.route('http://localhost:8000/api/workouts/', async route => {
  if (route.request().method() === 'POST') {
   const draft = route.request().postDataJSON();
   expect(draft).toMatchObject({name: 'Hill Repeats copy', notes: 'Stand on the last rep.', structure, scheduled_date: dateKey(FIXED_NOW), from_plan: true, consent_stamp: saved.consent_stamp});
   expect(draft).not.toHaveProperty('status');
   const entry = {...draft, id: 32, status: 'planned'};
   scheduled.push(entry);
   await route.fulfill({status: 201, json: entry});
   return;
  }
  await route.fulfill({json: scheduled});
 });

 await openCalendar(page);
 await page.getByRole('button', {name: /VO2 Hill Repeats/}).click();
 const details = page.getByRole('dialog', {name: 'Hill Repeats'});
 await details.getByRole('button', {name: 'Save to library'}).click();
 await expect(details.getByText('Saved to your workout library.')).toBeVisible();
 await details.getByRole('button', {name: 'Close', exact: true}).first().click();

 await page.getByRole('button', {name: 'Workout library', exact: true}).click();
 const builder = page.getByRole('dialog', {name: 'Schedule Structured Workout'});
 const results = builder.getByRole('list', {name: 'Saved workouts'});
 await expect(results.getByRole('listitem')).toHaveCount(3);
 await builder.getByRole('searchbox', {name: 'Search by name'}).fill('hill');
 await builder.getByLabel('Workout type', {exact: true}).selectOption('VO2');
 await builder.getByLabel('Duration', {exact: true}).selectOption('Up to 45 min');
 await expect(results.getByRole('listitem')).toHaveCount(1);
 await results.getByRole('button', {name: /Hill Repeats/}).click();
 await expect(builder.getByLabel('Coach notes (optional)')).toHaveValue('Ride seated.');

 await builder.getByLabel('Workout Title').fill('Draft hills');
 await builder.getByRole('button', {name: 'Save to library'}).click();
 await expect(builder.getByText('Saved to your workout library.')).toBeVisible();
 expect(scheduled).toHaveLength(1);

 await builder.getByLabel('Workout Title').fill('Hill Repeats copy');
 await builder.getByLabel('Coach notes (optional)').fill('Stand on the last rep.');
 await builder.getByRole('button', {name: 'Save Structured Workout'}).click();
 await expect(builder).toBeHidden();
 await expect(page.getByRole('button', {name: 'Mark completed: Hill Repeats copy'})).toBeVisible();
 expect(library.find(workout => workout.id === saved.id)).toEqual(saved);
});

test('retries a library that failed to load, then explains an empty library and an unmatched filter', async ({page}) => {
 const library: unknown[] = [];
 let loads = 0;
 await stubApi(page, [], []);
 await page.route('http://localhost:8000/api/workout-library/', async route => {
  loads += 1;
  if (loads === 1) {
   await route.fulfill({status: 500, json: {detail: 'Server unavailable.'}});
   return;
  }
  await route.fulfill({json: library});
 });

 await openCalendar(page);
 await page.getByRole('button', {name: 'Workout library', exact: true}).click();
 const builder = page.getByRole('dialog', {name: 'Schedule Structured Workout'});
 await expect(builder.getByRole('alert')).toHaveText('Couldn’t load your workouts. Server unavailable.');
 await builder.getByRole('button', {name: 'Retry'}).click();
 await expect(builder.getByText('Save a workout from your calendar or the builder to find it here.')).toBeVisible();
 expect(loads).toBe(2);

 // Closing and reopening the picker reloads it, so a workout saved meanwhile shows up.
 library.push({id: 201, name: 'Tempo Blocks', workout_type: 'Tempo', duration_minutes: 60, target_intensity: 0.8, notes: '', structure: null});
 const toggle = builder.getByRole('button', {name: 'Load from my library'});
 await expect(toggle).toHaveAttribute('aria-expanded', 'true');
 await toggle.click();
 await expect(toggle).toHaveAttribute('aria-expanded', 'false');
 await toggle.click();
 const results = builder.getByRole('list', {name: 'Saved workouts'});
 await expect(results.getByRole('listitem')).toHaveCount(1);
 await expect(results.getByRole('button', {name: /Tempo Blocks/})).toContainText('Tempo · 60 min');

 await builder.getByRole('searchbox', {name: 'Search by name'}).fill('tempo sprint');
 await expect(results).toHaveCount(0);
 await expect(builder.getByText('No saved workouts match your filters.')).toBeVisible();
 await builder.getByRole('searchbox', {name: 'Search by name'}).fill('');
 await builder.getByLabel('Duration', {exact: true}).selectOption('Over 90 min');
 await expect(builder.getByText('No saved workouts match your filters.')).toBeVisible();
 await builder.getByLabel('Duration', {exact: true}).selectOption('46–90 min');
 await expect(results.getByRole('listitem')).toHaveCount(1);
});

test('loads a saved workout with an unlisted type and no steps, and offers to add steps @smoke', async ({page}) => {
 await stubApi(page, [], []);
 await page.route('http://localhost:8000/api/workout-library/', route => route.fulfill({json: [
  {id: 301, name: 'Gravel Day', workout_type: 'Gravel', duration_minutes: 300, target_intensity: 0.6, notes: 'Bring two bottles.', structure: null},
 ]}));

 await openCalendar(page);
 await page.getByRole('button', {name: 'Workout library', exact: true}).click();
 const builder = page.getByRole('dialog', {name: 'Schedule Structured Workout'});
 await builder.getByRole('list', {name: 'Saved workouts'}).getByRole('button', {name: /Gravel Day/}).click();

 await expect(builder.getByRole('list', {name: 'Saved workouts'})).toBeHidden();
 await expect(builder.getByLabel('Workout Title')).toHaveValue('Gravel Day');
 await expect(builder.getByLabel('Workout Title')).toBeFocused();
 await expect(builder.getByLabel('Workout Category')).toHaveValue('Gravel');
 await expect(builder.getByLabel('Coach notes (optional)')).toHaveValue('Bring two bottles.');
 await expect(builder.getByRole('group', {name: 'Workout steps'})).toHaveCount(0);

 await builder.getByRole('button', {name: 'Add workout steps'}).click();
 await expect(builder.getByRole('group', {name: 'Workout steps'})).toBeVisible();
 await expect(builder.getByRole('button', {name: 'Add workout steps'})).toHaveCount(0);
});

test('asks for a title before saving a draft to the library and reports a failed save', async ({page}) => {
 const posts: unknown[] = [];
 await stubApi(page, [], []);
 await page.route('http://localhost:8000/api/workout-library/', async route => {
  if (route.request().method() === 'POST') {
   posts.push(route.request().postDataJSON());
   await route.fulfill({status: 400, json: {name: ['Ensure this field has no more than 160 characters.']}});
   return;
  }
  await route.fulfill({json: []});
 });

 await openCalendar(page);
 await page.getByRole('button', {name: 'Schedule Workout'}).click();
 const builder = page.getByRole('dialog', {name: 'Schedule Structured Workout'});
 await builder.getByLabel('Workout Title').fill('   ');
 await builder.getByRole('button', {name: 'Save to library'}).click();
 await expect(builder.getByRole('alert')).toHaveText('Enter a workout title.');
 expect(posts).toHaveLength(0);

 await builder.getByLabel('Workout Title').fill('  Over-unders  ');
 await builder.getByRole('button', {name: 'Save to library'}).click();
 await expect(builder.getByRole('alert')).toHaveText('Couldn’t save workout. name: Ensure this field has no more than 160 characters.');
 expect(posts).toHaveLength(1);
 expect(posts[0]).toMatchObject({name: 'Over-unders'});
 // A failed library save leaves the builder open with the draft intact.
 await expect(builder).toBeVisible();
 await expect(builder.getByLabel('Workout Title')).toHaveValue('  Over-unders  ');
 await expect(builder.getByRole('button', {name: 'Save to library'})).toBeEnabled();
});

test('reports a failed save to the library from a scheduled workout', async ({page}) => {
 await stubApi(page, [], [workout(41, 'Sweet Spot 2x20', FIXED_NOW, 'planned', 'Sweet Spot', 70)]);
 await page.route('http://localhost:8000/api/workouts/41/device/', route => route.fulfill({
  json: {status: 'ready', workout: {version: 1, steps: [
   {kind: 'work', label: 'Sweet spot', duration: {type: 'time', seconds: 4200}, target: {type: 'none'}},
  ]}, ftp: 250, platforms: [], trainer_files: [], unavailable: [], issues: []},
 }));
 await page.route('http://localhost:8000/api/workouts/41/save-to-library/', route => route.fulfill({status: 404, json: {detail: 'Not found.'}}));

 await openCalendar(page);
 await page.getByRole('button', {name: /Sweet Spot Sweet Spot 2x20/}).click();
 const details = page.getByRole('dialog', {name: 'Sweet Spot 2x20'});
 await details.getByRole('button', {name: 'Save to library'}).click();
 await expect(details.getByRole('alert').filter({hasText: 'library'})).toHaveText('Couldn’t save to your library. Not found.');
 await expect(details.getByRole('button', {name: 'Save to library'})).toBeEnabled();
});

test('compares ride duration with the linked workout @smoke', async ({page}) => {
 const {today} = weekDates(FIXED_NOW);
 const ride = {id: 41, name: 'Morning Ride', source: 'strava', started_at: atLocal(today, 8, 0), duration_seconds: 3300};
 const sameDay = {...workout(31, 'Sweet Spot', today, 'planned', 'Threshold', 50), completed_activity: null};
 const matched = {...workout(32, 'Endurance', today, 'completed', 'Endurance', 60), completed_activity: ride.id};

 await stubApi(page, [ride], [sameDay, matched]);
 await openCalendar(page);
 await page.getByRole('button', {name: 'Ride details: Morning Ride'}).click();
 const dialog = page.getByRole('dialog', {name: 'Morning Ride'});
 const comparison = dialog.getByRole('region', {name: 'Planned vs. actual'});
 await expect(comparison.getByText('Endurance', {exact: true})).toBeVisible();
 await expect(stat(comparison, 'Planned duration')).toHaveText('1h 00m');
 await expect(stat(comparison, 'Actual duration')).toHaveText('55 min');
 await expect(stat(comparison, 'Time difference')).toHaveText('5 min shorter');
 await expect(dialog.getByText('Also planned that day', {exact: true})).toBeVisible();
 await expect(dialog.getByText('Planned that day', {exact: true})).toHaveCount(0);
 await expect(dialog.getByRole('listitem')).toHaveText('Sweet Spot (Threshold, 50 min)');
});

test('calls a rounded duration on target and hides the day list when nothing else was planned @smoke', async ({page}) => {
 const {today, other} = weekDates(FIXED_NOW);
 // 29s past 50 minutes still rounds to 50, so the link is on target.
 const ride = {id: 51, name: 'Tempo Ride', source: 'strava', started_at: atLocal(today, 7, 30), duration_seconds: 50 * 60 + 29};
 const matched = {...workout(41, 'Tempo', today, 'completed', 'Tempo', 50), completed_activity: ride.id};
 const elsewhere = {...workout(42, 'Long Endurance', other, 'planned', 'Endurance', 180), completed_activity: null};

 await stubApi(page, [ride], [elsewhere, matched]);
 await openCalendar(page);
 await page.getByRole('button', {name: 'Ride details: Tempo Ride'}).click();
 const dialog = page.getByRole('dialog', {name: 'Tempo Ride'});
 const comparison = dialog.getByRole('region', {name: 'Planned vs. actual'});
 await expect(comparison.getByText('Tempo', {exact: true})).toBeVisible();
 await expect(stat(comparison, 'Planned duration')).toHaveText('50 min');
 await expect(stat(comparison, 'Actual duration')).toHaveText('50 min');
 await expect(stat(comparison, 'Time difference')).toHaveText('On target');
 await expect(dialog.getByRole('listitem')).toHaveCount(0);
 await expect(dialog.getByText('Nothing was planned for this day.')).toHaveCount(0);
 await expect(dialog.getByText('Also planned that day', {exact: true})).toHaveCount(0);
 await expect(dialog.getByText('Planned that day', {exact: true})).toHaveCount(0);
 await expect(dialog.getByText('Long Endurance')).toHaveCount(0);
});

test('counts a rounded-up ride as longer and compares a link from another day', async ({page}) => {
 const {today, other} = weekDates(FIXED_NOW);
 // 45:30 rounds to 46 minutes, one minute over the linked plan.
 const ride = {id: 61, name: 'Overtime Ride', source: 'garmin', started_at: atLocal(today, 18, 0), duration_seconds: 45 * 60 + 30};
 const sameDay = {...workout(51, 'Sweet Spot', today, 'completed', 'Threshold', 40), completed_activity: 999};
 const matched = {...workout(52, 'Vo2 Repeats', other, 'completed', 'VO2', 45), completed_activity: ride.id};

 await stubApi(page, [ride], [sameDay, matched]);
 await openCalendar(page);
 await page.getByRole('button', {name: 'Ride details: Overtime Ride'}).click();
 const dialog = page.getByRole('dialog', {name: 'Overtime Ride'});
 const comparison = dialog.getByRole('region', {name: 'Planned vs. actual'});
 await expect(comparison.getByText('Vo2 Repeats', {exact: true})).toBeVisible();
 await expect(comparison.getByText('Sweet Spot')).toHaveCount(0);
 await expect(stat(comparison, 'Planned duration')).toHaveText('45 min');
 await expect(stat(comparison, 'Actual duration')).toHaveText('46 min');
 await expect(stat(comparison, 'Time difference')).toHaveText('1 min longer');
 await expect(dialog.getByText('Also planned that day', {exact: true})).toBeVisible();
 await expect(dialog.getByRole('listitem')).toHaveText('Sweet Spot (Threshold, 40 min), marked completed');
 await expect(dialog.getByRole('listitem').filter({hasText: 'Vo2 Repeats'})).toHaveCount(0);
});

test('links a ride, corrects the match, and removes it @smoke', async ({page}) => {
 const {today, other} = weekDates(FIXED_NOW);
 const ride = {id: 71, name: 'Lunch Ride', source: 'strava', started_at: atLocal(today, 12, 0), duration_seconds: 3600};
 const scheduled = [
  {...workout(72, 'Interval session', today, 'planned', 'VO2', 45), completed_activity: null as number | null},
  {...workout(73, 'Endurance session', other, 'planned', 'Endurance', 60), completed_activity: null as number | null},
 ];
 await stubApi(page, [ride], scheduled);
 const requests: (number | null)[] = [];
 await page.route('http://localhost:8000/api/activities/71/workout-match/', async route => {
  expect(route.request().method()).toBe('PUT');
  const {workout_id} = route.request().postDataJSON();
  requests.push(workout_id);
  const changed = scheduled.filter(item => item.id === workout_id || item.completed_activity === ride.id);
  for (const item of changed) {
   item.completed_activity = item.id === workout_id ? ride.id : null;
   item.status = item.completed_activity ? 'completed' : 'planned';
  }
  await route.fulfill({json: changed});
 });

 await openCalendar(page);
 await page.getByRole('button', {name: 'Ride details: Lunch Ride'}).click();
 const dialog = page.getByRole('dialog', {name: 'Lunch Ride'});
 const comparison = dialog.getByRole('region', {name: 'Planned vs. actual'});
 const select = dialog.getByLabel('Cycling workout');
 await select.selectOption('72');
 await dialog.getByRole('button', {name: 'Link workout'}).click();
 await expect(comparison.getByText('Interval session', {exact: true})).toBeVisible();
 await dialog.getByText('Edit workout match', {exact: true}).click();

 await dialog.getByLabel('Workout date').fill(dateKey(other));
 await select.selectOption('73');
 await dialog.getByRole('button', {name: 'Update match'}).click();
 await expect(comparison.getByText('Endurance session', {exact: true})).toBeVisible();
 await expect(dialog.getByRole('listitem')).toHaveText('Interval session (VO2, 45 min)');

 await dialog.getByRole('button', {name: 'Remove match'}).click();
 await expect(comparison).toHaveCount(0);
 expect(requests).toEqual([72, 73, null]);
});

test('offers only free cycling workouts and keeps the current match when saving fails @smoke', async ({page}) => {
 const {today, other, empty} = weekDates(FIXED_NOW);
 const ride = {id: 81, name: 'Evening Ride', source: 'strava', started_at: atLocal(today, 18, 30), duration_seconds: 3600};
 const scheduled = [
  {...workout(82, 'Tempo', other, 'completed', 'Tempo', 55), completed_activity: ride.id as number | null},
  {...workout(83, 'Sweet Spot', today, 'planned', 'Threshold', 40), completed_activity: null},
  {...workout(84, 'Gym', today, 'planned', 'Strength', 30), completed_activity: null},
  {...workout(85, 'Rest day', today, 'planned', 'Rest', 0), completed_activity: null},
  {...workout(86, 'Taken Intervals', today, 'completed', 'VO2', 45), completed_activity: 999},
 ];
 await stubApi(page, [ride], scheduled);
 const refreshes = {dashboard: 0, activities: 0, performance: 0};
 page.on('request', request => {
  if (request.method() !== 'GET') return;
  const url = request.url();
  if (url.includes('/api/dashboard/')) refreshes.dashboard += 1;
  else if (url.endsWith('/api/activities/')) refreshes.activities += 1;
  else if (url.includes('/api/performance/')) refreshes.performance += 1;
 });
 const attempts: number[] = [];
 let releaseFailure = () => {};
 const failureGate = new Promise<void>(resolve => { releaseFailure = resolve; });
 await page.route('http://localhost:8000/api/activities/81/workout-match/', async route => {
  expect(route.request().method()).toBe('PUT');
  expect(route.request().headers()['x-csrftoken']).toBe('test');
  const {workout_id} = route.request().postDataJSON();
  expect(workout_id).toBe(83);
  attempts.push(workout_id);
  if (attempts.length === 1) {
   await failureGate;
   await route.fulfill({status: 400, json: {detail: 'This workout is already linked to another ride.'}});
   return;
  }
  const tempo = scheduled[0];
  const sweet = scheduled[1];
  tempo.completed_activity = null;
  tempo.status = 'planned';
  sweet.completed_activity = ride.id;
  sweet.status = 'completed';
  await route.fulfill({json: [tempo, sweet]});
 });

 await openCalendar(page);
 await expect.poll(() => refreshes.dashboard).toBe(1);
 await expect.poll(() => refreshes.activities).toBe(1);
 expect(refreshes.performance).toBe(0);
 await page.getByRole('button', {name: 'Ride details: Evening Ride'}).click();
 const dialog = page.getByRole('dialog', {name: 'Evening Ride'});
 await dialog.getByText('Edit workout match', {exact: true}).click();
 const comparison = dialog.getByRole('region', {name: 'Planned vs. actual'});
 const select = dialog.getByLabel('Cycling workout');
 const update = dialog.getByRole('button', {name: 'Update match'});
 await expect(dialog.getByLabel('Workout date')).toHaveValue(dateKey(other));
 await expect(select).toHaveValue('82');
 await expect(select.locator('option')).toHaveText(['Choose a workout', 'Tempo (55 min)']);
 await expect(update).toBeDisabled();
 await expect(dialog.getByRole('button', {name: 'Link workout'})).toHaveCount(0);
 await expect(stat(comparison, 'Planned duration')).toHaveText('55 min');
 await expect(dialog.getByRole('listitem')).toHaveText([
  'Sweet Spot (Threshold, 40 min)',
  'Gym (Strength, 30 min)',
  'Rest day (Rest, 0 min)',
  'Taken Intervals (VO2, 45 min), marked completed',
 ]);

 await dialog.getByLabel('Workout date').fill(dateKey(today));
 await expect(select).toHaveValue('');
 await expect(select.locator('option')).toHaveText(['Choose a workout', 'Sweet Spot (40 min)']);
 await expect(update).toBeDisabled();

 await dialog.getByLabel('Workout date').fill(dateKey(empty));
 await expect(select).toBeDisabled();
 await expect(select.locator('option')).toHaveText('No available workouts on this date');
 await expect(update).toBeDisabled();

 await dialog.getByLabel('Workout date').fill(dateKey(other));
 await expect(select).toHaveValue('');
 await select.selectOption('82');
 await expect(update).toBeDisabled();

 await dialog.getByLabel('Workout date').fill(dateKey(today));
 await select.selectOption('83');
 await expect(update).toBeEnabled();
 const baseline = {...refreshes};
 try {
  await update.click();
  await expect(update).toBeDisabled();
  await expect(dialog.getByLabel('Workout date')).toBeDisabled();
  await expect(select).toBeDisabled();
  await expect(dialog.getByRole('button', {name: 'Remove match'})).toBeDisabled();
 } finally {
  releaseFailure();
 }
 await expect(dialog.getByRole('alert')).toHaveText('This workout is already linked to another ride.');
 await expect(comparison.getByText('Tempo', {exact: true})).toBeVisible();
 await expect(stat(comparison, 'Planned duration')).toHaveText('55 min');
 expect(refreshes).toEqual(baseline);
 await expect(update).toBeEnabled();

 await update.click();
 await expect(comparison.getByText('Sweet Spot', {exact: true})).toBeVisible();
 await expect(stat(comparison, 'Planned duration')).toHaveText('40 min');
 await expect(dialog.getByRole('alert')).toHaveCount(0);
 await expect(dialog.getByRole('listitem').filter({hasText: 'Sweet Spot'})).toHaveCount(0);
 await expect(dialog.getByRole('listitem').filter({hasText: 'Gym'})).toHaveCount(1);
 await expect.poll(() => refreshes.dashboard).toBe(baseline.dashboard + 1);
 await expect.poll(() => refreshes.activities).toBe(baseline.activities + 1);
 await expect.poll(() => refreshes.performance).toBe(baseline.performance + 1);
 expect(attempts).toEqual([83, 83]);
});

test('analyzes samples in planned intervals from a linked ride FIT file @smoke', async ({page}) => {
 const today = weekDates(FIXED_NOW).today;
 const ride = {id: 101, name: 'Trainer Ride', source: 'fit', started_at: atLocal(today, 8, 0), duration_seconds: 3600};
 const matched = {...workout(102, 'Threshold', today, 'completed', 'Threshold', 60), completed_activity: ride.id};
 await stubApi(page, [ride], [matched]);
 await page.route('http://localhost:8000/api/activities/101/interval-analysis/', route => {
  expect(route.request().method()).toBe('POST');
  expect(route.request().headers()['content-type']).toContain('multipart/form-data');
  return route.fulfill({json: {workout_id: matched.id, intervals: [{
   start_seconds: 0,
   step: {kind: 'work', label: 'First effort', duration: {type: 'time', seconds: 300},
          target: {type: 'power_watts', low: 200, high: 220}},
   actual: {power: {average: 210, samples: 75}, heart_rate: null, cadence: {average: 0, samples: 12}},
  }] }});
 });
 await openCalendar(page);
 await page.getByRole('button', {name: 'Ride details: Trainer Ride'}).click();
 const analyze = page.getByRole('button', {name: 'Analyze FIT file'});
 await expect(page.getByRole('button', {name: 'Analyze from Strava'})).toHaveCount(0);
 await expect(analyze).toBeDisabled();
 await page.getByLabel('Ride FIT file').setInputFiles({name:'ride.fit', mimeType:'application/octet-stream', buffer:Buffer.from('fit')});
 await analyze.click();
 const dialog = page.getByRole('dialog', {name: 'Trainer Ride'});
 await expect(dialog.getByRole('status')).toHaveText('1 intervals analyzed');
 const table = dialog.getByRole('region', {name: 'Interval comparison'}).getByRole('table');
 await expect(table.getByRole('rowheader', {name: /First effort.*5 min/})).toBeVisible();
 await expect(table.getByText('200–220 W', {exact: true})).toBeVisible();
 await expect(table.getByText('210 W', {exact: true})).toBeVisible();
 await expect(table.getByText('75 samples', {exact: true})).toBeVisible();
 await expect(table.getByText('0 rpm', {exact: true})).toBeVisible();
 await expect(table.getByText('—', {exact: true})).toBeVisible();
 await expect(table.getByRole('caption')).toHaveText(/FIT sample averages/);
});

test('hides interval analysis until a workout is linked to the ride @smoke', async ({page}) => {
 const today = weekDates(FIXED_NOW).today;
 const ride = {id: 111, name: 'Loose Ride', source: 'strava', started_at: atLocal(today, 9, 0), duration_seconds: 1800};
 await stubApi(page, [ride], [workout(112, 'Endurance', today, 'planned', 'Endurance', 60)]);
 await openCalendar(page);
 await page.getByRole('button', {name: 'Ride details: Loose Ride'}).click();
 const dialog = page.getByRole('dialog', {name: 'Loose Ride'});
 await expect(dialog.getByRole('heading', {name: 'Planned vs. actual'})).toHaveCount(0);
 await expect(dialog.getByRole('heading', {name: 'Interval analysis'})).toHaveCount(0);
 await expect(dialog.getByLabel('Ride FIT file')).toHaveCount(0);
 await expect(dialog.getByRole('button', {name: 'Analyze FIT file'})).toHaveCount(0);
 await expect(dialog.getByRole('button', {name: 'Analyze from Strava'})).toHaveCount(0);
});

test('shows a failed FIT comparison and clears it when the file changes @smoke', async ({page}) => {
 const today = weekDates(FIXED_NOW).today;
 const ride = {id: 121, name: 'Repeat Ride', source: 'fit', started_at: atLocal(today, 7, 30), duration_seconds: 3600};
 const matched = {...workout(122, 'Sweet Spot', today, 'completed', 'Threshold', 60), completed_activity: ride.id};
 await stubApi(page, [ride], [matched]);
 let mismatch = false;
 await page.route('http://localhost:8000/api/activities/121/interval-analysis/', route => {
  expect(route.request().method()).toBe('POST');
  expect(route.request().headers()['content-type']).toContain('multipart/form-data');
  expect(route.request().headers()['x-csrftoken']).toBe('test');
  expect(route.request().postData() ?? '').toContain('filename="ride.fit"');
  if (!mismatch) {
   return route.fulfill({status: 422, json: {detail: 'Choose the original FIT file for this ride.'}});
  }
  return route.fulfill({json: {workout_id: matched.id + 1, intervals: []}});
 });
 await openCalendar(page);
 await page.getByRole('button', {name: 'Ride details: Repeat Ride'}).click();
 const dialog = page.getByRole('dialog', {name: 'Repeat Ride'});
 const file = dialog.getByLabel('Ride FIT file');
 const analyze = dialog.getByRole('button', {name: 'Analyze FIT file'});
 await expect(file).toHaveAttribute('accept', '.fit');
 await expect(dialog.getByText('Use the original ride FIT file.')).toBeVisible();
 await file.setInputFiles({name: 'ride.fit', mimeType: 'application/octet-stream', buffer: Buffer.from('fit')});
 await analyze.click();
 await expect(dialog.getByRole('alert')).toHaveText('Choose the original FIT file for this ride.');
 await expect(dialog.getByRole('region', {name: 'Interval comparison'})).toHaveCount(0);
 await expect(dialog.getByRole('status')).toHaveText('');
 await expect(analyze).toBeEnabled();

 mismatch = true;
 await analyze.click();
 await expect(dialog.getByRole('alert')).toHaveText('The workout match changed. Reopen the ride and try again.');
 await expect(dialog.getByRole('region', {name: 'Interval comparison'})).toHaveCount(0);

 await file.setInputFiles({name: 'other.fit', mimeType: 'application/octet-stream', buffer: Buffer.from('fit')});
 await expect(dialog.getByRole('alert')).toHaveCount(0);
 await expect(dialog.getByRole('status')).toHaveText('');
 await expect(analyze).toBeEnabled();
});

test('disables interval analysis while the comparison runs, then lists each window', async ({page}) => {
 const today = weekDates(FIXED_NOW).today;
 const ride = {id: 131, name: 'Window Ride', source: 'fit', started_at: atLocal(today, 6, 15), duration_seconds: 2400};
 const matched = {...workout(132, 'VO2', today, 'completed', 'VO2', 40), completed_activity: ride.id};
 await stubApi(page, [ride], [matched]);
 let release = () => {};
 const gate = new Promise<void>(resolve => { release = resolve; });
 await page.route('http://localhost:8000/api/activities/131/interval-analysis/', async route => {
  await gate;
  await route.fulfill({json: {workout_id: matched.id, intervals: [
   {
    start_seconds: 0,
    step: {kind: 'recovery', duration: {type: 'time', seconds: 90},
           target: {type: 'power_watts', low: 120, high: 120}, cadence: {low: 85, high: 95}},
    actual: {power: {average: 118, samples: 1}, heart_rate: {average: 140, samples: 1}, cadence: null},
   },
   {
    start_seconds: 90,
    step: {kind: 'work', label: 'Second effort', duration: {type: 'time', seconds: 300},
           target: {type: 'power_watts', low: 200, high: 260}, ramp: true},
    actual: {power: null, heart_rate: null, cadence: {average: 90, samples: 2}},
   },
  ]}});
 });
 await openCalendar(page);
 await page.getByRole('button', {name: 'Ride details: Window Ride'}).click();
 const dialog = page.getByRole('dialog', {name: 'Window Ride'});
 await dialog.getByLabel('Ride FIT file').setInputFiles({
  name: 'windows.fit', mimeType: 'application/octet-stream', buffer: Buffer.from('fit'),
 });
 const analyze = dialog.getByRole('button', {name: 'Analyze FIT file'});
 const pending = analyze.click();
 try {
  await expect(dialog.getByRole('button', {name: 'Analyze FIT file'})).toBeDisabled();
  await expect(dialog.getByLabel('Ride FIT file')).toBeDisabled();
 } finally {
  release();
 }
 await pending;
 await expect(dialog.getByRole('status')).toHaveText('2 intervals analyzed');
 const table = dialog.getByRole('region', {name: 'Interval comparison'}).getByRole('table');
 const recovery = table.getByRole('row').nth(1);
 await expect(recovery.getByRole('rowheader', {name: /Recovery.*1 min 30 s/})).toBeVisible();
 await expect(recovery.getByRole('cell', {name: '120 W 85–95 rpm', exact: true})).toBeVisible();
 await expect(recovery.getByText('118 W', {exact: true})).toBeVisible();
 await expect(recovery.getByText('140 bpm', {exact: true})).toBeVisible();
 await expect(recovery.getByText('1 sample', {exact: true})).toHaveCount(2);
 await expect(recovery.getByText('—', {exact: true})).toHaveCount(1);
 const effort = table.getByRole('row').nth(2);
 await expect(effort.getByRole('rowheader', {name: /Second effort.*5 min/})).toBeVisible();
 await expect(effort.getByText('Ramp 200→260 W', {exact: true})).toBeVisible();
 await expect(effort.getByText('90 rpm', {exact: true})).toBeVisible();
 await expect(effort.getByText('2 samples', {exact: true})).toBeVisible();
 await expect(effort.getByText('—', {exact: true})).toHaveCount(2);
 await expect(table.getByRole('caption')).toHaveText(/A dash means there were no samples/);
});

test('shows readable Strava interval results on a narrow phone @smoke', async ({page}) => {
 await page.setViewportSize({width: 320, height: 700});
 const today = weekDates(FIXED_NOW).today;
 const ride = {id: 151, name: 'Strava Intervals', source: 'strava', started_at: atLocal(today, 8, 0), duration_seconds: 3600};
 const matched = {...workout(152, 'Threshold', today, 'completed', 'Threshold', 60), completed_activity: ride.id};
 await stubApi(page, [ride], [matched]);
 await page.route('http://localhost:8000/api/activities/151/interval-analysis/', route => {
  const body = route.request().postData() ?? '';
  expect(route.request().method()).toBe('POST');
  expect(body).toContain('name="source"');
  expect(body).toContain('strava');
  expect(body).not.toContain('name="file"');
  return route.fulfill({json: {workout_id: matched.id, intervals: [{
   start_seconds: 0,
   step: {kind: 'work', label: 'First interval', duration: {type: 'time', seconds: 300}, target: {type: 'none'}},
   actual: {power: {average: 210, samples: 75}, heart_rate: null, cadence: null},
  }]}});
 });
 await openCalendar(page);
 await page.getByRole('button', {name: 'Ride details: Strava Intervals'}).click();
 const dialog = page.getByRole('dialog', {name: 'Strava Intervals'});
 await expect(dialog.getByLabel('Workout date')).toBeHidden();
 await expect(dialog.getByLabel('Ride FIT file')).toBeHidden();
 await dialog.getByRole('button', {name: 'Analyze from Strava'}).click();
 await expect(page.getByText('Strava sample averages', {exact: false})).toBeVisible();
 const comparison = dialog.getByRole('region', {name: 'Interval comparison'});
 await expect(comparison.getByText('210 W', {exact: true})).toBeVisible();
 await expect(comparison.getByText('Power', {exact: true})).toBeVisible();
 const widths = await dialog.evaluate(element => ({scroll: element.scrollWidth, client: element.clientWidth}));
 expect(widths.scroll).toBe(widths.client);
 await dialog.evaluate(element => { element.scrollTop = element.scrollHeight; });
 await expect(dialog.getByRole('button', {name: 'Close'})).toBeInViewport();
 await page.getByText('Analyze a FIT recording', {exact: true}).click();
 await expect(page.getByRole('button', {name: 'Analyze FIT file'})).toBeDisabled();
});

test('disables Strava and FIT analysis while Strava samples load', async ({page}) => {
 const today = weekDates(FIXED_NOW).today;
 const ride = {id: 161, name: 'Loading Intervals', source: 'strava', started_at: atLocal(today, 8, 15), duration_seconds: 3600};
 const matched = {...workout(162, 'Sweet Spot', today, 'completed', 'Threshold', 45), completed_activity: ride.id};
 await stubApi(page, [ride], [matched]);
 let release = () => {};
 const gate = new Promise<void>(resolve => { release = resolve; });
 await page.route('http://localhost:8000/api/activities/161/interval-analysis/', async route => {
  const body = route.request().postData() ?? '';
  expect(route.request().method()).toBe('POST');
  expect(body).toContain('name="source"');
  expect(body).toContain('strava');
  expect(body).not.toContain('name="file"');
  await gate;
  await route.fulfill({json: {workout_id: matched.id, intervals: [{
   start_seconds: 0,
   step: {kind: 'work', label: 'Held effort', duration: {type: 'time', seconds: 480}, target: {type: 'none'}},
   actual: {power: {average: 240, samples: 40}, heart_rate: null, cadence: null},
  }]}});
 });
 await openCalendar(page);
 await page.getByRole('button', {name: 'Ride details: Loading Intervals'}).click();
 const dialog = page.getByRole('dialog', {name: 'Loading Intervals'});
 await dialog.getByText('Analyze a FIT recording', {exact: true}).click();
 const pending = dialog.getByRole('button', {name: 'Analyze from Strava'}).click();
 try {
  await expect(dialog.getByRole('button', {name: 'Analyze from Strava'})).toBeDisabled();
  await expect(dialog.getByRole('button', {name: 'Analyze from Strava'})).toHaveAttribute('aria-busy', 'true');
  await expect(dialog.getByLabel('Ride FIT file')).toBeDisabled();
  await expect(dialog.getByRole('button', {name: 'Analyze FIT file'})).toBeDisabled();
  await expect(dialog.getByRole('button', {name: 'Analyzing…'})).toHaveCount(0);
  await expect(dialog.getByRole('status')).toHaveText('');
 } finally {
  release();
 }
 await pending;
 await expect(dialog.getByRole('status')).toHaveText('1 intervals analyzed');
 await expect(dialog.getByRole('region', {name: 'Interval comparison'}).getByRole('caption')).toHaveText(/Strava sample averages/);
 await expect(dialog.getByRole('button', {name: 'Analyze from Strava'})).toBeEnabled();
 await expect(dialog.getByLabel('Ride FIT file')).toBeEnabled();
});

test('shows a failed Strava comparison and leaves FIT analysis available @smoke', async ({page}) => {
 const today = weekDates(FIXED_NOW).today;
 const ride = {id: 171, name: 'Missing Streams', source: 'strava', started_at: atLocal(today, 7, 45), duration_seconds: 2400};
 const matched = {...workout(172, 'Tempo', today, 'completed', 'Tempo', 40), completed_activity: ride.id};
 await stubApi(page, [ride], [matched]);
 await page.route('http://localhost:8000/api/activities/171/interval-analysis/', route => {
  const body = route.request().postData() ?? '';
  expect(route.request().method()).toBe('POST');
  expect(route.request().headers()['content-type']).toContain('multipart/form-data');
  expect(route.request().headers()['x-csrftoken']).toBe('test');
  expect(body).toContain('name="source"');
  expect(body).toContain('strava');
  expect(body).not.toContain('name="file"');
  return route.fulfill({
   status: 422,
   json: {detail: 'Connect Strava with access to this ride, or analyze its FIT file.'},
  });
 });
 await openCalendar(page);
 await page.getByRole('button', {name: 'Ride details: Missing Streams'}).click();
 const dialog = page.getByRole('dialog', {name: 'Missing Streams'});
 await dialog.getByRole('button', {name: 'Analyze from Strava'}).click();
 await expect(dialog.getByRole('alert')).toHaveText('Connect Strava with access to this ride, or analyze its FIT file.');
 await expect(dialog.getByRole('region', {name: 'Interval comparison'})).toHaveCount(0);
 await expect(dialog.getByRole('status')).toHaveText('');
 await expect(dialog.getByRole('button', {name: 'Analyze from Strava'})).toBeEnabled();
 await dialog.getByText('Analyze a FIT recording', {exact: true}).click();
 await expect(dialog.getByLabel('Ride FIT file')).toBeEnabled();
 await expect(dialog.getByRole('button', {name: 'Analyze FIT file'})).toBeDisabled();
 await expect(dialog.getByText('Use the original ride FIT file.')).toBeVisible();
});

test('shows interval labels on a phone and column headers on a wide screen @smoke', async ({page}) => {
 // The card layout applies at 600px and below. 601px is the table again.
 const rideName = 'HillRepeatBlock'.repeat(6);
 const today = weekDates(FIXED_NOW).today;
 const ride = {
  id: 181, name: rideName, source: 'fit', started_at: atLocal(today, 8, 0), duration_seconds: 5400,
  distance_km: 48.6, avg_power: 214.2, normalized_power: 248.8, avg_hr: 156.4, avg_cadence: 91.6, training_load: 112.2,
 };
 const matched = {...workout(182, 'Over-unders', today, 'completed', 'Threshold', 90), completed_activity: ride.id};
 const intervals = [
  {
   start_seconds: 0,
   step: {kind: 'recovery', duration: {type: 'time', seconds: 90},
          target: {type: 'power_watts', low: 120, high: 120}, cadence: {low: 85, high: 95}},
   actual: {power: {average: 118, samples: 1}, heart_rate: {average: 140, samples: 1}, cadence: null},
   recorded_seconds: {power: 25, heart_rate: 20, cadence: 0},
   target_time: {
    power: {status: 'low_coverage', below_seconds: 10, within_seconds: 12, above_seconds: 3},
    cadence: {status: 'no_usable_time'},
   },
  },
  {
   start_seconds: 90,
   step: {kind: 'work', label: 'Second effort', duration: {type: 'time', seconds: 300},
          target: {type: 'power_watts', low: 200, high: 260}, ramp: true},
   actual: {power: null, heart_rate: null, cadence: {average: 90, samples: 2}},
   recording_end: 'during_step',
   recorded_seconds: {power: 0, heart_rate: 0, cadence: 2},
   target_time: {power: {status: 'no_usable_time'}},
  },
  {
   start_seconds: 390,
   step: {kind: 'warmup', label: 'LongUnbrokenWarmupLabelForANarrowPhone', duration: {type: 'distance', meters: 1200},
          target: {type: 'hr_zone', zone: 2}},
   actual: {power: {average: 150, samples: 20}, heart_rate: {average: 128, samples: 20}, cadence: {average: 85, samples: 20}},
  },
 ];
 await stubApi(page, [ride], [matched]);
 await page.route('http://localhost:8000/api/activities/181/interval-analysis/', route => {
  expect(route.request().method()).toBe('POST');
  return route.fulfill({json: {workout_id: matched.id, intervals}});
 });

 async function expectNoSideScroll(dialog: Locator) {
  const widths = await dialog.evaluate(element => ({scroll: element.scrollWidth, client: element.clientWidth}));
  expect(widths.scroll).toBe(widths.client);
 }

 async function statColumns(dialog: Locator) {
  return dialog.locator('.ride-detail-stats > div').evaluateAll(nodes => new Set(nodes.map(node => Math.round(node.getBoundingClientRect().x))).size);
 }

 await page.setViewportSize({width: 1280, height: 800});
 await openCalendar(page);
 await page.getByRole('button', {name: 'Ride details: ' + rideName, exact: true}).click();
 const dialog = page.getByRole('dialog', {name: rideName, exact: true});
 await dialog.getByLabel('Ride FIT file').setInputFiles({
  name: 'blocks.fit', mimeType: 'application/octet-stream', buffer: Buffer.from('fit'),
 });
 await dialog.getByRole('button', {name: 'Analyze FIT file'}).click();
 await expect(dialog.getByRole('status')).toHaveText('3 intervals analyzed');
 const table = dialog.getByRole('region', {name: 'Interval comparison'}).getByRole('table');
 const recovery = table.getByRole('row').nth(1);
 const effort = table.getByRole('row').nth(2);
 await expect(table.getByRole('columnheader', {name: 'Planned step'})).toBeVisible();
 await expect(table.getByRole('columnheader', {name: 'Planned target'})).toBeVisible();
 await expect(table.getByRole('columnheader', {name: 'Actual power'})).toBeVisible();
 await expect(table.getByRole('columnheader', {name: 'Actual HR'})).toBeVisible();
 await expect(table.getByRole('columnheader', {name: 'Actual cadence'})).toBeVisible();
 await expect(recovery.locator('.ride-interval-mobile-label')).toHaveText(['Planned target', 'Power', 'Heart rate', 'Cadence']);
 for (const label of await recovery.locator('.ride-interval-mobile-label').all()) await expect(label).toBeHidden();
 await expect(recovery).toHaveCSS('display', 'table-row');
 const wideHeader = await table.locator('thead').boundingBox();
 expect(wideHeader).not.toBeNull();
 expect(wideHeader!.width).toBeGreaterThan(200);
 expect(await statColumns(dialog)).toBeGreaterThan(2);
 await expectNoSideScroll(dialog);

 await page.setViewportSize({width: 320, height: 1200});
 await expect(dialog.getByRole('heading', {name: rideName, exact: true})).toBeVisible();
 for (const label of ['Duration', 'Distance', 'Avg power', 'Normalized power', 'Avg heart rate', 'Avg cadence', 'Training load']) {
  await expect(stat(dialog, label)).toBeVisible();
 }
 expect(await statColumns(dialog)).toBe(2);
 await expect(recovery.locator('.ride-interval-mobile-label')).toHaveText(['Planned target', 'Power', 'Heart rate', 'Cadence']);
 for (const label of await recovery.locator('.ride-interval-mobile-label').all()) await expect(label).toBeVisible();
 for (const label of await effort.locator('.ride-interval-mobile-label').all()) await expect(label).toBeVisible();
 await expect(recovery).toHaveCSS('display', 'grid');
 await expect(recovery.locator('td').nth(1).getByText('118 W', {exact: true})).toBeVisible();
 await expect(recovery.locator('td').nth(2).getByText('140 bpm', {exact: true})).toBeVisible();
 await expect(recovery.locator('td').nth(3).getByText('—', {exact: true})).toBeVisible();
 const powerCell = recovery.getByRole('cell').nth(1);
 await expect(powerCell.locator('dt')).toHaveText(['Below', 'In target', 'Above']);
 await expect(powerCell.locator('dd')).toHaveText(['10 s', '12 s', '3 s']);
 await expect(powerCell.getByText('25 s recorded')).toBeVisible();
 await expect(powerCell.getByText('Low coverage')).toBeVisible();
 await expect(recovery.getByRole('cell').nth(3).getByText('No usable sensor time')).toBeVisible();
 await expect(effort.getByText('Recording ended early')).toBeVisible();
 await expect(table.locator('caption')).toContainText('within 5%');
 await expect(table.locator('caption')).toContainText('Single-value targets allow 5% for power');
 await expect(effort.locator('td').nth(0).getByText('Ramp 200→260 W', {exact: true})).toBeVisible();
 await expect(effort.locator('td').nth(1).getByText('—', {exact: true})).toBeVisible();
 await expect(effort.locator('td').nth(3).getByText('90 rpm', {exact: true})).toBeVisible();
 await expect(table.getByRole('row').nth(3).getByRole('rowheader', {name: /LongUnbrokenWarmupLabelForANarrowPhone/})).toBeVisible();
 const step = await recovery.getByRole('rowheader').boundingBox();
 const target = await recovery.locator('td').nth(0).boundingBox();
 const power = await recovery.locator('td').nth(1).boundingBox();
 const heart = await recovery.locator('td').nth(2).boundingBox();
 const cadence = await recovery.locator('td').nth(3).boundingBox();
 expect(step && target && power && heart && cadence).toBeTruthy();
 expect(Math.round(step!.y)).toBeLessThan(Math.round(target!.y));
 expect(Math.round(target!.y)).toBeLessThan(Math.round(power!.y));
 expect(Math.round(power!.y)).toBe(Math.round(heart!.y));
 expect(Math.round(heart!.y)).toBe(Math.round(cadence!.y));
 expect(step!.width).toBeGreaterThan(power!.width * 2);
 expect(target!.width).toBeGreaterThan(power!.width * 2);
 const phoneHeader = await table.locator('thead').boundingBox();
 expect(phoneHeader).not.toBeNull();
 expect(phoneHeader!.width).toBeLessThanOrEqual(1);
 expect(phoneHeader!.height).toBeLessThanOrEqual(1);
 const close = dialog.getByRole('button', {name: 'Close'});
 const closeBox = await close.boundingBox();
 expect(closeBox).not.toBeNull();
 expect(closeBox!.width).toBeGreaterThanOrEqual(44);
 expect(closeBox!.height).toBeGreaterThanOrEqual(44);
 await expectNoSideScroll(dialog);

 await page.setViewportSize({width: 320, height: 700});
 await dialog.evaluate(element => { element.scrollTop = element.scrollHeight; });
 expect(await dialog.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
 await expect(close).toBeInViewport();
 await expect(recovery.getByText('118 W', {exact: true})).toBeVisible();
 await expectNoSideScroll(dialog);

 await page.setViewportSize({width: 601, height: 800});
 for (const label of await recovery.locator('.ride-interval-mobile-label').all()) await expect(label).toBeHidden();
 await expect(recovery).toHaveCSS('display', 'table-row');
 await expect(table.getByRole('columnheader', {name: 'Actual power'})).toBeVisible();
 const backToTable = await table.locator('thead').boundingBox();
 expect(backToTable).not.toBeNull();
 expect(backToTable!.width).toBeGreaterThan(200);
 await expectNoSideScroll(dialog);
});

test('explains missing target settings, steps after the recording and tiny target times', async ({page}) => {
 const today = weekDates(FIXED_NOW).today;
 const ride = {
  id: 185, name: 'Zone Check Ride', source: 'fit', started_at: atLocal(today, 9, 0), duration_seconds: 1800,
  distance_km: 20, avg_power: 180, avg_hr: 140, avg_cadence: 88, training_load: 40,
 };
 const matched = {...workout(186, 'Zone check', today, 'completed', 'Endurance', 30), completed_activity: ride.id};
 const intervals = [
  {
   start_seconds: 0,
   step: {kind: 'work', label: 'Zone 3 block', duration: {type: 'time', seconds: 600}, target: {type: 'power_zone', zone: 3}},
   actual: {power: {average: 210, samples: 600}, heart_rate: {average: 150, samples: 600}, cadence: null},
   recorded_seconds: {power: 600, heart_rate: 600, cadence: 0},
   target_time: {power: {status: 'missing_settings'}},
  },
  {
   start_seconds: 600,
   step: {kind: 'work', label: 'HR hold', duration: {type: 'time', seconds: 120}, target: {type: 'hr_bpm', low: 140, high: 150}},
   actual: {power: {average: 200, samples: 120}, heart_rate: {average: 145, samples: 120}, cadence: null},
   recorded_seconds: {power: 120, heart_rate: 120, cadence: 0},
   target_time: {heart_rate: {status: 'recorded', below_seconds: 0.05, within_seconds: 119.95, above_seconds: 0}},
  },
  {
   start_seconds: 1800,
   step: {kind: 'cooldown', label: 'Spin down', duration: {type: 'time', seconds: 300}, target: {type: 'power_watts', low: 100, high: 140}},
   actual: {power: null, heart_rate: null, cadence: null},
   recording_end: 'before_step',
   recorded_seconds: {power: 0, heart_rate: 0, cadence: 0},
   target_time: {power: {status: 'no_usable_time'}},
  },
 ];
 await stubApi(page, [ride], [matched]);
 await page.route('http://localhost:8000/api/activities/185/interval-analysis/', route =>
  route.fulfill({json: {workout_id: matched.id, intervals}}));

 await page.setViewportSize({width: 1280, height: 800});
 await openCalendar(page);
 await page.getByRole('button', {name: 'Ride details: ' + ride.name, exact: true}).click();
 const dialog = page.getByRole('dialog', {name: ride.name, exact: true});
 await dialog.getByLabel('Ride FIT file').setInputFiles({
  name: 'zones.fit', mimeType: 'application/octet-stream', buffer: Buffer.from('fit'),
 });
 await dialog.getByRole('button', {name: 'Analyze FIT file'}).click();
 await expect(dialog.getByRole('status')).toHaveText('3 intervals analyzed');
 const table = dialog.getByRole('region', {name: 'Interval comparison'}).getByRole('table');
 const zoneRow = table.getByRole('row').nth(1);
 const hrRow = table.getByRole('row').nth(2);
 const lateRow = table.getByRole('row').nth(3);

 // No FTP: the power cell says so instead of showing a breakdown.
 await expect(zoneRow.getByRole('cell').nth(1).getByText('Target settings unavailable')).toBeVisible();
 await expect(zoneRow.locator('dl')).toHaveCount(0);
 // Metrics without a target show no breakdown.
 await expect(zoneRow.getByRole('cell').nth(2).locator('.ride-target-time')).toHaveCount(0);

 const hrCell = hrRow.getByRole('cell').nth(2);
 await expect(hrCell.locator('dd')).toHaveText(['<0.1 s', '2:00', '0 s']);
 await expect(hrCell.getByText('2:00 recorded', {exact: true})).toBeVisible();
 await expect(hrCell.getByText('Low coverage')).toHaveCount(0);
 const bar = hrCell.locator('.ride-target-bar span');
 await expect(bar).toHaveCount(3);
 const within = await bar.nth(1).boundingBox();
 const below = await bar.nth(0).boundingBox();
 expect(within && below).toBeTruthy();
 expect(within!.width).toBeGreaterThan(below!.width);
 await expect(hrRow.getByRole('cell').nth(1).locator('.ride-target-time')).toHaveCount(0);

 await expect(lateRow.getByText('After recording', {exact: true})).toBeVisible();
 await expect(lateRow.getByText('Recording ended early')).toHaveCount(0);
 await expect(lateRow.getByRole('cell').nth(1).getByText('No usable sensor time')).toBeVisible();

 const caption = table.locator('caption');
 await expect(caption).toContainText('Pauses and gaps reduce sensor coverage.');
 await expect(caption).toContainText('Low coverage means less than half of the step had usable readings.');
 await expect(caption).not.toContainText('within 5%');
 // Every target here is a range or a zone, so no single-value allowance is explained.
 await expect(caption).not.toContainText('Single-value targets');
});

test('explains the single-value allowance for a cadence target but not for a single-value ramp', async ({page}) => {
 const today = weekDates(FIXED_NOW).today;
 const ride = {
  id: 187, name: 'Cadence Drill Ride', source: 'fit', started_at: atLocal(today, 9, 0), duration_seconds: 1200,
  distance_km: 10, avg_power: 180, avg_hr: 140, avg_cadence: 95, training_load: 20,
 };
 const matched = {...workout(188, 'Cadence drill', today, 'completed', 'Endurance', 20), completed_activity: ride.id};
 const cadenceStep = {
  start_seconds: 0,
  step: {kind: 'work', label: 'Spin-ups', duration: {type: 'time', seconds: 300},
         target: {type: 'power_watts', low: 150, high: 200}, cadence: {low: 100, high: 100}},
  actual: {power: {average: 180, samples: 300}, heart_rate: null, cadence: {average: 99, samples: 300}},
  recorded_seconds: {power: 300, heart_rate: 0, cadence: 300},
  target_time: {
   power: {status: 'recorded', below_seconds: 20, within_seconds: 260, above_seconds: 20},
   cadence: {status: 'recorded', below_seconds: 30, within_seconds: 250, above_seconds: 20},
  },
 };
 const rampStep = {
  start_seconds: 300,
  step: {kind: 'work', label: 'Flat ramp', duration: {type: 'time', seconds: 300},
         target: {type: 'power_watts', low: 220, high: 220}, ramp: true},
  actual: {power: {average: 221, samples: 300}, heart_rate: null, cadence: null},
  recorded_seconds: {power: 300, heart_rate: 0, cadence: 0},
  target_time: {power: {status: 'recorded', below_seconds: 0, within_seconds: 300, above_seconds: 0}},
 };
 let intervals: unknown[] = [cadenceStep, rampStep];
 await stubApi(page, [ride], [matched]);
 await page.route('http://localhost:8000/api/activities/187/interval-analysis/', route =>
  route.fulfill({json: {workout_id: matched.id, intervals}}));

 await page.setViewportSize({width: 1280, height: 800});
 await openCalendar(page);
 await page.getByRole('button', {name: 'Ride details: ' + ride.name, exact: true}).click();
 const dialog = page.getByRole('dialog', {name: ride.name, exact: true});
 const analyze = async (expected: string) => {
  await dialog.getByLabel('Ride FIT file').setInputFiles({
   name: 'drill.fit', mimeType: 'application/octet-stream', buffer: Buffer.from('fit'),
  });
  await dialog.getByRole('button', {name: 'Analyze FIT file'}).click();
  await expect(dialog.getByRole('status')).toHaveText(expected);
 };
 await analyze('2 intervals analyzed');
 const table = dialog.getByRole('region', {name: 'Interval comparison'}).getByRole('table');
 const caption = table.locator('caption');
 // A single-value cadence target counts toward the allowance even though power is a range.
 await expect(caption).toContainText('Single-value targets allow 5% for power, 3 bpm for heart rate, and 3 rpm for cadence.');
 await expect(caption).toContainText('A ramp counts power within 5% of its target at each point.');
 const cadenceCell = table.getByRole('row').nth(1).getByRole('cell').nth(3);
 await expect(cadenceCell.locator('dd')).toHaveText(['30 s', '4:10', '20 s']);

 // A single-value ramp alone is explained by the ramp sentence, not the single-value one.
 intervals = [rampStep];
 await analyze('1 intervals analyzed');
 await expect(caption).toContainText('A ramp counts power within 5% of its target at each point.');
 await expect(caption).not.toContainText('Single-value targets');
});

test('explains the single-value allowance for a fixed heart-rate target', async ({page}) => {
 const today = weekDates(FIXED_NOW).today;
 const ride = {
  id: 189, name: 'Steady HR Ride', source: 'fit', started_at: atLocal(today, 9, 0), duration_seconds: 1200,
  distance_km: 10, avg_power: 170, avg_hr: 141, avg_cadence: 90, training_load: 20,
 };
 const matched = {...workout(190, 'HR hold', today, 'completed', 'Endurance', 20), completed_activity: ride.id};
 const hrStep = (target_time: Record<string, unknown>) => ({
  start_seconds: 0,
  step: {kind: 'work', label: 'HR hold', duration: {type: 'time', seconds: 600},
         target: {type: 'hr_bpm', low: 140, high: 140}},
  actual: {power: {average: 170, samples: 600}, heart_rate: {average: 141, samples: 600}, cadence: null},
  recorded_seconds: {power: 600, heart_rate: 600, cadence: 0},
  target_time,
 });
 let intervals: unknown[] = [hrStep({heart_rate: {status: 'recorded', below_seconds: 40, within_seconds: 500, above_seconds: 60}})];
 await stubApi(page, [ride], [matched]);
 await page.route('http://localhost:8000/api/activities/189/interval-analysis/', route =>
  route.fulfill({json: {workout_id: matched.id, intervals}}));

 await page.setViewportSize({width: 1280, height: 800});
 await openCalendar(page);
 await page.getByRole('button', {name: 'Ride details: ' + ride.name, exact: true}).click();
 const dialog = page.getByRole('dialog', {name: ride.name, exact: true});
 const analyze = async () => {
  await dialog.getByLabel('Ride FIT file').setInputFiles({
   name: 'hr.fit', mimeType: 'application/octet-stream', buffer: Buffer.from('fit'),
  });
  await dialog.getByRole('button', {name: 'Analyze FIT file'}).click();
  await expect(dialog.getByRole('status')).toHaveText('1 intervals analyzed');
 };
 await analyze();
 const table = dialog.getByRole('region', {name: 'Interval comparison'}).getByRole('table');
 const caption = table.locator('caption');
 await expect(caption).toContainText('Single-value targets allow 5% for power, 3 bpm for heart rate, and 3 rpm for cadence.');
 await expect(caption).not.toContainText('A ramp counts power');
 const hrCell = table.getByRole('row').nth(1).getByRole('cell').nth(2);
 await expect(hrCell.locator('dd')).toHaveText(['40 s', '8:20', '1:00']);

 // A recording without usable HR has no allowance to explain.
 const withoutHR = hrStep({heart_rate: {status: 'no_usable_time'}});
 intervals = [{
  ...withoutHR,
  actual: {...withoutHR.actual, heart_rate: null},
  recorded_seconds: {...withoutHR.recorded_seconds, heart_rate: 0},
 }];
 await analyze();
 await expect(hrCell.getByText('No usable sensor time')).toBeVisible();
 await expect(caption).not.toContainText('Single-value targets');
});

test('skips the single-value allowance when the fixed-target metric has no graded readings', async ({page}) => {
 const today = weekDates(FIXED_NOW).today;
 const ride = {
  id: 193, name: 'Sensorless Drill Ride', source: 'fit', started_at: atLocal(today, 9, 0), duration_seconds: 1200,
  distance_km: 10, avg_power: 180, avg_hr: 140, avg_cadence: 0, training_load: 20,
 };
 const matched = {...workout(194, 'Sensorless drill', today, 'completed', 'Endurance', 20), completed_activity: ride.id};
 // Fixed cadence, but only the power range was graded: cadence had no usable readings.
 const cadenceStep = {
  start_seconds: 0,
  step: {kind: 'work', label: 'Spin-ups', duration: {type: 'time', seconds: 300},
         target: {type: 'power_watts', low: 150, high: 200}, cadence: {low: 100, high: 100}},
  actual: {power: {average: 180, samples: 300}, heart_rate: {average: 140, samples: 300}, cadence: null},
  recorded_seconds: {power: 300, heart_rate: 300, cadence: 0},
  target_time: {
   power: {status: 'recorded', below_seconds: 20, within_seconds: 260, above_seconds: 20},
   cadence: {status: 'no_usable_time'},
  },
 };
 // Fixed power with no usable power; heart rate was recorded but has no target to grade.
 const powerStep = {
  start_seconds: 300,
  step: {kind: 'work', label: 'Hold 220', duration: {type: 'time', seconds: 300},
         target: {type: 'power_watts', low: 220, high: 220}},
  actual: {power: null, heart_rate: {average: 150, samples: 300}, cadence: null},
  recorded_seconds: {power: 0, heart_rate: 300, cadence: 0},
  target_time: {power: {status: 'no_usable_time'}},
 };
 let intervals: unknown[] = [cadenceStep, powerStep];
 await stubApi(page, [ride], [matched]);
 await page.route('http://localhost:8000/api/activities/193/interval-analysis/', route =>
  route.fulfill({json: {workout_id: matched.id, intervals}}));

 await page.setViewportSize({width: 1280, height: 800});
 await openCalendar(page);
 await page.getByRole('button', {name: 'Ride details: ' + ride.name, exact: true}).click();
 const dialog = page.getByRole('dialog', {name: ride.name, exact: true});
 const analyze = async (expected: string) => {
  await dialog.getByLabel('Ride FIT file').setInputFiles({
   name: 'sensorless.fit', mimeType: 'application/octet-stream', buffer: Buffer.from('fit'),
  });
  await dialog.getByRole('button', {name: 'Analyze FIT file'}).click();
  await expect(dialog.getByRole('status')).toHaveText(expected);
 };
 await analyze('2 intervals analyzed');
 const table = dialog.getByRole('region', {name: 'Interval comparison'}).getByRole('table');
 const caption = table.locator('caption');
 await expect(table.getByRole('row').nth(1).getByRole('cell').nth(3).getByText('No usable sensor time')).toBeVisible();
 await expect(table.getByRole('row').nth(2).getByRole('cell').nth(1).getByText('No usable sensor time')).toBeVisible();
 await expect(caption).not.toContainText('Single-value targets');

 // Once the fixed power target has graded readings, the allowance is explained.
 intervals = [cadenceStep, {
  ...powerStep,
  actual: {...powerStep.actual, power: {average: 219, samples: 300}},
  recorded_seconds: {...powerStep.recorded_seconds, power: 300},
  target_time: {power: {status: 'recorded', below_seconds: 10, within_seconds: 280, above_seconds: 10}},
 }];
 await analyze('2 intervals analyzed');
 await expect(table.getByRole('row').nth(2).getByRole('cell').nth(1).locator('dd')).toHaveText(['10 s', '4:40', '10 s']);
 await expect(caption).toContainText('Single-value targets allow 5% for power, 3 bpm for heart rate, and 3 rpm for cadence.');
});

test('opens linked ride analysis directly from Activities @smoke', async ({page}) => {
 const {today, other} = weekDates(FIXED_NOW);
 const ride = {id: 191, name: 'Before Work Ride', source: 'strava', started_at: atLocal(today, 7, 0), duration_seconds: 3600};
 const matched = {...workout(192, 'Tempo session', other, 'completed', 'Tempo', 60), completed_activity: ride.id};
 await stubApi(page, [ride], [matched]);
 let releaseWorkouts = () => {};
 const workoutsReady = new Promise<void>(resolve => { releaseWorkouts = resolve; });
 await page.route('http://localhost:8000/api/workouts/', async route => {
  await workoutsReady;
  await route.fulfill({json: [matched]});
 });
 await page.route('http://localhost:8000/api/activities/191/interval-analysis/', route => {
  expect(route.request().method()).toBe('POST');
  return route.fulfill({json: {workout_id: matched.id, intervals: [{
   start_seconds: 0,
   step: {kind: 'work', label: 'Tempo effort', duration: {type: 'time', seconds: 240}, target: {type: 'none'}},
   actual: {power: {average: 188, samples: 240}, heart_rate: null, cadence: null},
  }]}});
 });

 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/activities');
 const trigger = page.getByRole('button', {name: 'View ride details: Before Work Ride'});
 try {
  await trigger.focus();
  await trigger.press('Enter');
  await expect(page.getByRole('dialog', {name: 'Before Work Ride'})).toBeVisible();
 } finally {
  releaseWorkouts();
 }
 const dialog = page.getByRole('dialog', {name: 'Before Work Ride'});
 await expect(dialog.getByRole('region', {name: 'Planned vs. actual'}).getByText('Tempo session')).toBeVisible();
 await dialog.getByText('Edit workout match', {exact: true}).click();
 await expect(dialog.getByLabel('Workout date')).toHaveValue(dateKey(other));
 await expect(dialog.getByLabel('Cycling workout')).toHaveValue('192');
 await dialog.getByRole('button', {name: 'Analyze from Strava'}).click();
 await expect(dialog.getByRole('region', {name: 'Interval comparison'}).getByText('188 W', {exact: true})).toBeVisible();

 await dialog.getByRole('button', {name: 'Close'}).click();
 await expect(dialog).toHaveCount(0);
 await expect(trigger).toBeFocused();
 await expect(page).toHaveURL(/\/activities$/);
});

test('shows an unnamed activity by its number, with recorded stats and blanks for missing ones @smoke', async ({page}) => {
 const today = weekDates(FIXED_NOW).today;
 const recorded = {
  id: 201, name: 'Saturday Hills', source: 'strava', started_at: atLocal(today, 9, 30),
  duration_seconds: 5400, distance_km: 40.2, avg_power: 210.4, normalized_power: 228.6,
  avg_hr: 151.2, avg_cadence: 88.6, training_load: 95,
 };
 const unnamed = {
  id: 204, name: '', source: 'fit', started_at: atLocal(today, 16, 0),
  duration_seconds: 1800, distance_km: 12, avg_power: null, normalized_power: null,
  avg_hr: null, avg_cadence: null, training_load: 20,
 };
 await stubApi(page, [recorded, unnamed], []);

 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/activities');
 await expect(page.getByRole('heading', {name: 'Activities (2)'})).toBeVisible();
 await expect(page.getByRole('dialog')).toHaveCount(0);
 await expect(page.getByText(/90 mins • 40\.2 km/)).toBeVisible();
 await expect(page.getByText(/30 mins • 12 km/)).toBeVisible();

 const hills = activityStats(page, 'Saturday Hills');
 await expect(metric(hills, 'Avg Power')).toHaveText('210 W');
 await expect(metric(hills, 'Norm Power')).toHaveText('229 W');
 await expect(metric(hills, 'Avg HR')).toHaveText('151');
 await expect(metric(hills, 'Avg Cadence')).toHaveText('89 rpm');
 await expect(metric(hills, 'Training Load')).toHaveText('95 TSS');

 const blank = activityStats(page, 'Activity #204');
 await expect(page.getByText('Activity #204', {exact: true})).toBeVisible();
 await expect(metric(blank, 'Avg Power')).toHaveText('—');
 await expect(metric(blank, 'Norm Power')).toHaveText('—');
 await expect(metric(blank, 'Avg HR')).toHaveText('—');
 await expect(metric(blank, 'Avg Cadence')).toHaveText('—');
 await expect(metric(blank, 'Training Load')).toHaveText('20 TSS');

 await page.getByRole('button', {name: 'View ride details: Activity #204'}).click();
 const unnamedDialog = page.getByRole('dialog', {name: 'Activity #204'});
 await expect(unnamedDialog.locator('.kicker')).toHaveText('Ride');
 await expect(stat(unnamedDialog, 'Distance')).toHaveText('12.0 km');
 await expect(stat(unnamedDialog, 'Avg power')).toHaveCount(0);
 await unnamedDialog.getByRole('button', {name: 'Close'}).click();
 await expect(unnamedDialog).toHaveCount(0);

 await page.getByRole('button', {name: 'View ride details: Saturday Hills'}).click();
 const hillsDialog = page.getByRole('dialog', {name: 'Saturday Hills'});
 await expect(hillsDialog.locator('.kicker')).toHaveText('Strava ride');
 await expect(stat(hillsDialog, 'Avg power')).toHaveText('210 W');
 await expect(stat(hillsDialog, 'Normalized power')).toHaveText('229 W');
 await expect(stat(hillsDialog, 'Avg heart rate')).toHaveText('151 bpm');
 await expect(stat(hillsDialog, 'Avg cadence')).toHaveText('89 rpm');
 await expect(stat(hillsDialog, 'Training load')).toHaveText('95 TSS');
});

test('links and removes a workout match from Activities @smoke', async ({page}) => {
 const today = weekDates(FIXED_NOW).today;
 const ride = {
  id: 211, name: 'Lunch Ride', source: 'strava', started_at: atLocal(today, 12, 0),
  duration_seconds: 3720, distance_km: 28, avg_power: 190, normalized_power: 200,
  avg_hr: 140, avg_cadence: 85, training_load: 60,
 };
 const scheduled = [
  {...workout(212, 'Sweet Spot', today, 'planned', 'Threshold', 50), completed_activity: null as number | null},
  {...workout(213, 'Gym', today, 'planned', 'Strength', 30), completed_activity: null as number | null},
 ];
 await stubApi(page, [ride], scheduled);
 const requests: (number | null)[] = [];
 const refreshes = {dashboard: 0, activities: 0, performance: 0};
 page.on('request', request => {
  if (request.method() !== 'GET') return;
  const url = request.url();
  if (url.includes('/api/dashboard/')) refreshes.dashboard += 1;
  else if (url.endsWith('/api/activities/')) refreshes.activities += 1;
  else if (url.includes('/api/performance/')) refreshes.performance += 1;
 });
 await page.route('http://localhost:8000/api/activities/211/workout-match/', async route => {
  expect(route.request().method()).toBe('PUT');
  const {workout_id} = route.request().postDataJSON();
  requests.push(workout_id);
  const changed = scheduled.filter(item => item.id === workout_id || item.completed_activity === ride.id);
  for (const item of changed) {
   item.completed_activity = item.id === workout_id ? ride.id : null;
   item.status = item.completed_activity ? 'completed' : 'planned';
  }
  await route.fulfill({json: changed});
 });

 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/activities');
 await expect(page.getByRole('heading', {name: 'Activities (1)'})).toBeVisible();
 const baseline = {...refreshes};
 await page.getByRole('button', {name: 'View ride details: Lunch Ride'}).click();
 const dialog = page.getByRole('dialog', {name: 'Lunch Ride'});
 const comparison = dialog.getByRole('region', {name: 'Planned vs. actual'});
 const select = dialog.getByLabel('Cycling workout');
 await expect(select.locator('option')).toHaveText(['Choose a workout', 'Sweet Spot (50 min)']);
 await expect(dialog.getByRole('listitem')).toHaveText([
  'Sweet Spot (Threshold, 50 min)',
  'Gym (Strength, 30 min)',
 ]);

 await select.selectOption('212');
 await dialog.getByRole('button', {name: 'Link workout'}).click();
 await expect(comparison.getByText('Sweet Spot', {exact: true})).toBeVisible();
 await expect(dialog).toBeVisible();
 await expect.poll(() => refreshes.dashboard).toBe(baseline.dashboard + 1);
 await expect.poll(() => refreshes.activities).toBe(baseline.activities + 1);
 await expect.poll(() => refreshes.performance).toBe(baseline.performance + 1);

 await dialog.getByText('Edit workout match', {exact: true}).click();
 await expect(select).toHaveValue('212');
 await expect(dialog.getByRole('button', {name: 'Update match'})).toBeDisabled();
 await dialog.getByRole('button', {name: 'Remove match'}).click();
 await expect(comparison).toHaveCount(0);
 await expect(select).toBeVisible();
 await expect(select).toHaveValue('');
 await expect(dialog.getByRole('button', {name: 'Link workout'})).toBeVisible();
 await expect(dialog.getByRole('button', {name: 'Remove match'})).toHaveCount(0);
 await expect(dialog.getByRole('listitem')).toHaveText([
  'Sweet Spot (Threshold, 50 min)',
  'Gym (Strength, 30 min)',
 ]);
 expect(requests).toEqual([212, null]);
 await expect.poll(() => refreshes.dashboard).toBe(baseline.dashboard + 2);
 await expect(page).toHaveURL(/\/activities$/);
});

test('imports recent Wahoo rides on Activities and shows them in Calendar @smoke', async ({page}) => {
 const today = weekDates(FIXED_NOW).today;
 const activities = [{id: 204, name: 'Strava Coffee Ride', source: 'strava', started_at: atLocal(today, 7, 0),
  duration_seconds: 1800, distance_km: 10, training_load: 10}];
 await stubApi(page, activities, []);
 await page.route('http://localhost:8000/api/wahoo/status/', route =>
  route.fulfill({json: {configured: true, connected: true}}));
 let imports = 0;
 await page.route('http://localhost:8000/api/wahoo/sync/', route => {
  expect(route.request().method()).toBe('POST');
  expect(route.request().headers()['x-csrftoken']).toBe('test');
  imports += 1;
  activities.push({id: 205, name: 'Wahoo Endurance Ride', source: 'wahoo', started_at: atLocal(today, 15, 0),
   duration_seconds: 3600, distance_km: 27, training_load: 45});
  return route.fulfill({json: {imported: 1, duplicates: 1}});
 });

 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/activities');
 const importButton = page.getByRole('button', {name: 'Import Wahoo rides'});
 await importButton.click();
 await expect(page.getByRole('status')).toHaveText('Imported 1 Wahoo ride. Skipped 1 already in your log.');
 await expect(sourcesValue(page)).toHaveText('Wahoo + FIT');
 const wahooFilter = page.getByRole('button', {name: 'Wahoo', exact: true});
 await expect(wahooFilter).toHaveAttribute('aria-pressed', 'false');
 await wahooFilter.click();
 await expect(wahooFilter).toHaveAttribute('aria-pressed', 'true');
 const ride = page.getByRole('button', {name: 'View ride details: Wahoo Endurance Ride'});
 await expect(ride).toBeVisible();
 await expect(page.getByRole('button', {name: 'View ride details: Strava Coffee Ride'})).toHaveCount(0);
 await ride.click();
 const dialog = page.getByRole('dialog', {name: 'Wahoo Endurance Ride'});
 await expect(dialog.getByText('Wahoo ride', {exact: true})).toBeVisible();
 await dialog.getByRole('button', {name: 'Close'}).click();

 await page.getByRole('link', {name: 'Calendar', exact: true}).click();
 const calendarRide = page.getByRole('button', {name: 'Ride details: Wahoo Endurance Ride'});
 await expect(calendarRide).toBeVisible();
 await expect(calendarRide.locator('small')).toHaveText('Wahoo ride');
 await expect(page.getByRole('button', {name: 'Ride details: Strava Coffee Ride'}).locator('small')).toHaveText('Strava ride');
 expect(imports).toBe(1);
});

test('reports an empty Wahoo import, then imports more than one ride', async ({page}) => {
 const today = weekDates(FIXED_NOW).today;
 const activities = [{id: 210, name: 'Strava Coffee Ride', source: 'strava', started_at: atLocal(today, 7, 0),
  duration_seconds: 1800, distance_km: 10, training_load: 10}];
 await stubApi(page, activities, []);
 await page.route('http://localhost:8000/api/strava/status/', route => route.fulfill({json: {connected: true}}));
 await page.route('http://localhost:8000/api/wahoo/status/', route =>
  route.fulfill({json: {configured: true, connected: true}}));
 let releaseHold = () => {};
 const hold = new Promise<void>(resolve => { releaseHold = resolve; });
 let step = 0;
 await page.route('http://localhost:8000/api/wahoo/sync/', async route => {
  expect(route.request().method()).toBe('POST');
  expect(route.request().headers()['x-csrftoken']).toBe('test');
  const current = step;
  step += 1;
  if (current === 0) await hold;
  if (current === 2) {
   activities.push(
    {id: 211, name: 'Wahoo Tempo', source: 'wahoo', started_at: atLocal(today, 12, 0),
     duration_seconds: 2400, distance_km: 20, training_load: 40},
    {id: 212, name: 'Wahoo Climb', source: 'wahoo', started_at: atLocal(today, 16, 0),
     duration_seconds: 3000, distance_km: 22, training_load: 55},
   );
  }
  const body = [
   {imported: 0, duplicates: 0},
   {imported: 0, duplicates: 2},
   {imported: 2, duplicates: 0},
  ][current];
  await route.fulfill({json: body});
 });

 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/activities');
 await expect(sourcesValue(page)).toHaveText('Strava + FIT');
 await expect(page.getByRole('button', {name: 'Wahoo', exact: true})).toHaveCount(0);
 try {
  await page.getByRole('button', {name: 'Import Wahoo rides'}).click();
  await expect(page.getByRole('button', {name: 'Import Wahoo rides'})).toBeDisabled();
  await expect(page.getByRole('button', {name: 'Disconnect Wahoo'})).toBeDisabled();
  await expect(page.getByRole('button', {name: 'Reconnect Wahoo'})).toBeDisabled();
 } finally {
  releaseHold();
 }
 await expect(page.getByRole('status')).toHaveText('No new Wahoo rides.');
 await expect(page.getByRole('button', {name: 'View ride details: Strava Coffee Ride'})).toBeVisible();

 await page.getByRole('button', {name: 'Import Wahoo rides'}).click();
 await expect(page.getByRole('status')).toHaveText('No new Wahoo rides. Skipped 2 already in your log.');
 await expect(page.getByRole('button', {name: 'Wahoo', exact: true})).toHaveCount(0);

 await page.getByRole('button', {name: 'Import Wahoo rides'}).click();
 await expect(page.getByRole('status')).toHaveText('Imported 2 Wahoo rides.');
 await expect(sourcesValue(page)).toHaveText('Strava + Wahoo + FIT');
 await expect(page.getByRole('heading', {name: 'Activities (3)'})).toBeVisible();
 await page.getByRole('button', {name: 'Wahoo', exact: true}).click();
 await expect(page.getByRole('button', {name: 'View ride details: Wahoo Tempo'})).toBeVisible();
 await expect(page.getByRole('button', {name: 'View ride details: Wahoo Climb'})).toBeVisible();
 await expect(page.getByRole('button', {name: 'View ride details: Strava Coffee Ride'})).toHaveCount(0);
 expect(step).toBe(3);
});

test('shows a Wahoo import error and hides import when the connection is gone', async ({page}) => {
 const today = weekDates(FIXED_NOW).today;
 const activities = [{id: 220, name: 'Strava Coffee Ride', source: 'strava', started_at: atLocal(today, 7, 0),
  duration_seconds: 1800, distance_km: 10, training_load: 10}];
 await stubApi(page, activities, []);
 let connected = true;
 let statusReads = 0;
 await page.route('http://localhost:8000/api/wahoo/status/', async route => {
  statusReads += 1;
  await route.fulfill({json: {configured: true, connected}});
 });
 let attempt = 0;
 await page.route('http://localhost:8000/api/wahoo/sync/', async route => {
  const detail = attempt === 0
   ? 'Turn on consent for training and heart-rate data in Profile before importing rides.'
   : 'Reconnect Wahoo and allow workout history, then try again.';
  if (attempt === 1) connected = false;
  attempt += 1;
  await route.fulfill({status: 403, contentType: 'application/json', body: JSON.stringify({detail})});
 });

 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/activities');
 await expect(page.getByRole('button', {name: 'Import Wahoo rides'})).toBeEnabled();
 await page.getByRole('button', {name: 'Import Wahoo rides'}).click();
 await expect(page.getByRole('status')).toHaveText('Turn on consent for training and heart-rate data in Profile before importing rides.');
 await expect(page.getByRole('button', {name: 'Import Wahoo rides'})).toBeEnabled();
 await expect(page.getByRole('heading', {name: 'Activities (1)'})).toBeVisible();
 // The Wahoo card and the sidebar's Guides progress each read the status once on load; the card reads it again after each failed import.
 await expect.poll(() => statusReads).toBe(3);

 await page.getByRole('button', {name: 'Import Wahoo rides'}).click();
 await expect(page.getByRole('status')).toHaveText('Reconnect Wahoo and allow workout history, then try again.');
 await expect(page.getByRole('button', {name: 'Import Wahoo rides'})).toHaveCount(0);
 await expect(page.getByRole('button', {name: 'Connect Wahoo'})).toBeVisible();
 await expect(page.getByRole('button', {name: 'View ride details: Strava Coffee Ride'})).toBeVisible();
 await expect.poll(() => statusReads).toBe(4);
 expect(attempt).toBe(2);
});

test('disconnecting Wahoo asks before deleting imported rides @smoke', async ({page}) => {
 const today = weekDates(FIXED_NOW).today;
 const activities = [
  {id: 230, name: 'Strava Coffee Ride', source: 'strava', started_at: atLocal(today, 7, 0),
   duration_seconds: 1800, distance_km: 10, training_load: 10},
  {id: 231, name: 'Wahoo Lunch Ride', source: 'wahoo', started_at: atLocal(today, 12, 0),
   duration_seconds: 3600, distance_km: 30, training_load: 50},
 ];
 await stubApi(page, activities, []);
 await page.route('http://localhost:8000/api/wahoo/status/', route =>
  route.fulfill({json: {configured: true, connected: true}}));
 let posts = 0;
 let fail = true;
 await page.route('http://localhost:8000/api/wahoo/disconnect/', async route => {
  expect(route.request().method()).toBe('POST');
  expect(route.request().headers()['x-csrftoken']).toBe('test');
  posts += 1;
  if (fail) {
   await route.fulfill({status: 502, contentType: 'application/json', body: JSON.stringify({detail: WAHOO_DISCONNECT_FAILED})});
   return;
  }
  const index = activities.findIndex(ride => ride.source === 'wahoo');
  activities.splice(index, 1);
  await route.fulfill({json: {status: 'disconnected'}});
 });

 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/activities');
 await page.getByRole('button', {name: 'Wahoo', exact: true}).click();
 await expect(page.getByRole('button', {name: 'View ride details: Strava Coffee Ride'})).toHaveCount(0);

 const disconnect = () => page.getByRole('button', {name: 'Disconnect Wahoo'}).click();
 expect(await answerConfirm(page, disconnect, false)).toBe(WAHOO_DISCONNECT_CONFIRM);
 expect(posts).toBe(0);
 await expect(page.getByRole('button', {name: 'View ride details: Wahoo Lunch Ride'})).toBeVisible();
 await expect(page.getByRole('button', {name: 'View ride details: Strava Coffee Ride'})).toHaveCount(0);

 expect(await answerConfirm(page, disconnect, true)).toBe(WAHOO_DISCONNECT_CONFIRM);
 await expect(page.getByRole('status')).toHaveText(WAHOO_DISCONNECT_FAILED);
 expect(posts).toBe(1);
 await expect(page.getByRole('button', {name: 'Import Wahoo rides'})).toBeEnabled();
 await expect(page.getByRole('button', {name: 'View ride details: Wahoo Lunch Ride'})).toBeVisible();

 fail = false;
 expect(await answerConfirm(page, disconnect, true)).toBe(WAHOO_DISCONNECT_CONFIRM);
 await expect(page.getByRole('status')).toHaveText('Wahoo disconnected.');
 await expect(page.getByRole('button', {name: 'Import Wahoo rides'})).toHaveCount(0);
 await expect(page.getByRole('button', {name: 'Wahoo', exact: true})).toHaveCount(0);
 await expect(page.getByRole('button', {name: 'Connect Wahoo'})).toBeVisible();
 await expect(page.getByRole('button', {name: 'View ride details: Wahoo Lunch Ride'})).toHaveCount(0);
 await expect(page.getByRole('button', {name: 'View ride details: Strava Coffee Ride'})).toBeVisible();
 await expect(page.getByRole('heading', {name: 'Activities (1)'})).toBeVisible();
 await expect(sourcesValue(page)).toHaveText('FIT only');
 expect(posts).toBe(2);
});

test('Activities shows Wahoo import only when Wahoo is configured and connected', async ({page}) => {
 await stubApi(page, [], []);
 const hidden = page.waitForResponse(response => response.url().includes('/api/wahoo/status/'));
 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/activities');
 await hidden;
 await expect(page.getByRole('heading', {name: 'Activities (0)'})).toBeVisible();
 await expect(page.getByRole('button', {name: 'Import Wahoo rides'})).toHaveCount(0);
 await expect(page.getByRole('button', {name: 'Connect Wahoo'})).toHaveCount(0);
 await expect(page.getByText('Import recent completed rides from Wahoo.')).toHaveCount(0);

 await page.route('http://localhost:8000/api/wahoo/status/', route =>
  route.fulfill({json: {configured: true, connected: false}}));
 await page.route('http://localhost:8000/api/wahoo/connect/**', async route => {
  expect(route.request().method()).toBe('GET');
  expect(new URL(route.request().url()).searchParams.get('return_to')).toBe('/activities');
  await route.fulfill({json: {auth_url: baseURL + '/activities?oauth=started'}});
 });
 await page.goto(baseURL + '/activities');
 await expect(page.getByText('Import recent completed rides from Wahoo.')).toBeVisible();
 await expect(page.getByRole('button', {name: 'Import Wahoo rides'})).toHaveCount(0);
 await expect(page.getByRole('button', {name: 'Wahoo', exact: true})).toHaveCount(0);
 await expect(sourcesValue(page)).toHaveText('None yet');
 await page.getByRole('button', {name: 'Connect Wahoo'}).click();
 await expect(page).toHaveURL(/\/activities\?oauth=started$/);
});

test('Today keeps Wahoo for sending workouts, and Activities offers ride import', async ({page}) => {
 const today = weekDates(FIXED_NOW).today;
 const activities = [{id: 240, name: 'Wahoo Lunch Ride', source: 'wahoo', started_at: atLocal(today, 12, 0),
  duration_seconds: 3600, distance_km: 30, training_load: 50}];
 await stubApi(page, activities, []);
 let connected = true;
 await page.route('http://localhost:8000/api/wahoo/status/', route =>
  route.fulfill({json: {configured: true, connected}}));
 await page.route('http://localhost:8000/api/wahoo/connect/**', async route => {
  expect(new URL(route.request().url()).searchParams.get('return_to')).toBe('/activities');
  await route.fulfill({json: {auth_url: baseURL + '/activities?oauth=started'}});
 });
 await page.route('http://localhost:8000/api/wahoo/disconnect/', async route => {
  expect(route.request().method()).toBe('POST');
  expect(route.request().headers()['x-csrftoken']).toBe('test');
  connected = false;
  activities.splice(0, activities.length);
  await route.fulfill({json: {status: 'disconnected'}});
 });

 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/today?wahoo=connected');
 await expect(page.getByRole('heading', {name: 'Connect your training data'})).toBeVisible();
 const connections = page.getByRole('article').filter({has: page.getByRole('heading', {name: 'Connect your training data'})});
 await expect(connections.getByRole('status')).toHaveText('Wahoo connected. Open a workout in your calendar to send it to Wahoo.');
 await expect(page.getByText('Wahoo is connected. Open a workout in your calendar and choose Send to Wahoo.')).toBeVisible();
 await expect(page.getByRole('button', {name: 'Import Wahoo rides'})).toHaveCount(0);
 await expect(page.getByRole('button', {name: 'Disconnect Wahoo'})).toBeEnabled();
 await expect(page.getByRole('link', {name: 'Wahoo Lunch Ride', exact: true})).toBeVisible();
 await expect(page).toHaveURL(/\/today$/);

 await page.goto(baseURL + '/activities?wahoo=connected');
 await expect(page.getByRole('status')).toHaveText('Wahoo connected. You can now import recent rides.');
 await expect(page.getByText('Import recent completed rides from Wahoo.')).toBeVisible();
 await expect(page.getByRole('button', {name: 'Import Wahoo rides'})).toBeEnabled();
 await expect(page.getByRole('button', {name: 'Reconnect Wahoo'})).toBeEnabled();
 await expect(sourcesValue(page)).toHaveText('Wahoo + FIT');
 await expect(page).toHaveURL(/\/activities$/);
 await page.getByRole('button', {name: 'Reconnect Wahoo'}).click();
 await expect(page).toHaveURL(/\/activities\?oauth=started$/);

 await page.goto(baseURL + '/activities?wahoo=error');
 await expect(page.getByRole('status')).toHaveText('Wahoo connection failed. Please try again.');
 await expect(page.getByRole('button', {name: 'Import Wahoo rides'})).toBeEnabled();
 await expect(page).toHaveURL(/\/activities$/);

 await page.goto(baseURL + '/today');
 expect(await answerConfirm(page, () => page.getByRole('button', {name: 'Disconnect Wahoo'}).click(), true)).toBe(WAHOO_DISCONNECT_CONFIRM);
 await expect(connections.getByRole('status')).toHaveText('Wahoo disconnected.');
 await expect(page.getByText('Wahoo Lunch Ride', {exact: true})).toHaveCount(0);
 await expect(page.getByRole('heading', {name: /Synced Activities/})).toHaveCount(0);
 await expect(page.getByRole('button', {name: 'Import Wahoo rides'})).toHaveCount(0);
 await expect(page.getByRole('button', {name: 'Connect Wahoo'})).toBeVisible();
});

test('Today keeps the Wahoo disconnect notice in Connections while this week’s rides refresh @smoke', async ({page}) => {
 const connections = page.getByRole('article').filter({has: page.getByRole('heading', {name: 'Connect your training data'})});
 const weekly = page.getByRole('region', {name: 'This week’s rides'});
 await stubApi(page, [], []);
 let connected = true;
 await page.route('http://localhost:8000/api/wahoo/status/', route =>
  route.fulfill({json: {configured: true, connected}}));
 await page.route('http://localhost:8000/api/wahoo/disconnect/', async route => {
  expect(route.request().method()).toBe('POST');
  expect(route.request().headers()['x-csrftoken']).toBe('test');
  connected = false;
  await route.fulfill({json: {status: 'disconnected'}});
 });
 // Disconnect reloads the week. Hold that reload so both status messages are on screen.
 let holdRefresh = false;
 let releaseRefresh = () => {};
 const refreshHeld = new Promise<void>(resolve => { releaseRefresh = resolve; });
 await page.route('http://localhost:8000/api/activities/', async route => {
  if (holdRefresh) await refreshHeld;
  await route.fulfill({json: []});
 });

 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/today');
 await expect(weekly.getByRole('status')).toHaveCount(0);
 await expect(page.getByRole('button', {name: 'Disconnect Wahoo'})).toBeEnabled();
 await expect(page.getByText('Wahoo is connected. Open a workout in your calendar and choose Send to Wahoo.')).toBeVisible();

 holdRefresh = true;
 try {
  expect(await answerConfirm(page, () => page.getByRole('button', {name: 'Disconnect Wahoo'}).click(), true)).toBe(WAHOO_DISCONNECT_CONFIRM);
  await expect(connections.getByRole('status')).toHaveText('Wahoo disconnected.');
  await expect(weekly.getByRole('status')).toHaveText('Loading rides…');
  await expect(page.getByRole('status')).toHaveCount(2);
  await expect(page.getByRole('button', {name: 'Connect Wahoo'})).toBeVisible();
  await expect(page.getByText('Wahoo is connected. Open a workout in your calendar and choose Send to Wahoo.')).toHaveCount(0);
 } finally {
  releaseRefresh();
 }
 await expect(weekly.getByRole('status')).toHaveCount(0);
 await expect(connections.getByRole('status')).toHaveText('Wahoo disconnected.');
 expect(connected).toBe(false);
});

test('a later Strava sync keeps the Wahoo ride and its workout link', async ({page}) => {
 const today = weekDates(FIXED_NOW).today;
 const ride = {id: 250, name: 'Wahoo Endurance', source: 'wahoo', started_at: atLocal(today, 9, 0),
  duration_seconds: 3600, distance_km: 28, training_load: 45};
 const activities = [ride];
 const plan = [{...workout(9, 'Endurance', today, 'completed', 'Endurance', 60), completed_activity: 250}];
 await stubApi(page, activities, plan);
 await page.route('http://localhost:8000/api/strava/status/', route => route.fulfill({json: {connected: true}}));
 await page.route('http://localhost:8000/api/wahoo/status/', route =>
  route.fulfill({json: {configured: true, connected: true}}));
 await page.route('http://localhost:8000/api/strava/sync/', async route => {
  expect(route.request().method()).toBe('POST');
  expect(route.request().headers()['x-csrftoken']).toBe('test');
  ride.source = 'strava';
  ride.name = 'Morning Loop';
  await route.fulfill({json: {synced: 1, new: 0, updated: 1}});
 });
 await page.route('http://localhost:8000/api/wahoo/disconnect/', async route => {
  expect(route.request().method()).toBe('POST');
  const removed = activities.filter(item => item.source === 'wahoo');
  for (const item of removed) activities.splice(activities.indexOf(item), 1);
  await route.fulfill({json: {status: 'disconnected'}});
 });

 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/activities');
 await expect(sourcesValue(page)).toHaveText('Strava + Wahoo + FIT');
 await page.getByRole('button', {name: 'View ride details: Wahoo Endurance'}).click();
 let dialog = page.getByRole('dialog', {name: 'Wahoo Endurance'});
 await expect(dialog.getByText('Wahoo ride', {exact: true})).toBeVisible();
 await expect(dialog.getByRole('region', {name: 'Planned vs. actual'}).getByText('Endurance', {exact: true})).toBeVisible();
 await dialog.getByRole('button', {name: 'Close'}).click();

 await page.getByRole('button', {name: 'Sync Strava'}).click();
 await expect(page.getByText('Synced 1 activities (0 new).')).toBeVisible();
 await expect(page.getByRole('button', {name: 'Wahoo', exact: true})).toHaveCount(0);
 await expect(sourcesValue(page)).toHaveText('Strava + FIT');
 await page.getByRole('button', {name: 'View ride details: Morning Loop'}).click();
 dialog = page.getByRole('dialog', {name: 'Morning Loop'});
 await expect(dialog.getByText('Strava ride', {exact: true})).toBeVisible();
 await expect(dialog.getByRole('region', {name: 'Planned vs. actual'}).getByText('Endurance', {exact: true})).toBeVisible();
 await dialog.getByRole('button', {name: 'Close'}).click();

 expect(await answerConfirm(page, () => page.getByRole('button', {name: 'Disconnect Wahoo'}).click(), true)).toBe(WAHOO_DISCONNECT_CONFIRM);
 await expect(page.getByRole('status').filter({hasText: /^Wahoo disconnected\.$/})).toBeVisible();
 await expect(page.getByRole('button', {name: 'View ride details: Morning Loop'})).toBeVisible();
 await expect(page.getByRole('heading', {name: 'Activities (1)'})).toBeVisible();
});

test('paginates Activities and combines name, source, and date filters @smoke', async ({page}) => {
 const today = weekDates(FIXED_NOW).today;
 const activities = Array.from({length: 42}, (_, index) => ({
  id: 401 + index,
  name: index % 2 === 0 ? `Tempo ${index + 1}` : `Recovery ${index + 1}`,
  source: index < 30 ? 'strava' : 'fit',
  started_at: atLocal(addDays(today, -index), 7, 0),
  duration_seconds: 3600,
  distance_km: 25,
  training_load: 40,
 }));
 await stubApi(page, activities, []);
 await page.setViewportSize({width: 390, height: 844});
 await page.goto(baseURL + '/activities');
 const log = page.getByRole('region', {name: /^Activities \(/});
 const pages = log.getByRole('navigation', {name: 'Activity pages'});
 const next = pages.getByRole('button', {name: 'Next'});
 const previous = pages.getByRole('button', {name: 'Previous'});
 await expect(page.getByRole('heading', {name: 'Activities Page', exact: true})).toHaveCount(0);
 await expect(log.getByText('Showing 1–20 of 42')).toBeVisible();
 await expect(log.getByRole('button', {name: /^View ride details:/})).toHaveCount(20);
 await expect(previous).toBeDisabled();
 await next.click();
 await expect(log.getByText('Showing 21–40 of 42')).toBeVisible();
 await next.click();
 await expect(log.getByText('Showing 41–42 of 42')).toBeVisible();
 await expect(log.getByText('Page 3 of 3')).toBeVisible();
 await expect(next).toBeDisabled();
 await previous.click();
 await expect(log.getByText('Showing 21–40 of 42')).toBeVisible();
 await expect(log.getByText('Page 2 of 3')).toBeVisible();

 const search = log.getByRole('searchbox', {name: 'Search activities'});
 await expect(search).toHaveCSS('font-size', '16px');
 expect(await log.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
 await search.fill(' tEmPo ');
 await expect(log.getByText('Showing 1–20 of 21')).toBeVisible();
 await expect(summaryValue(page, 'Total Rides')).toHaveText('21');
 await expect(summaryValue(page, 'Total Distance')).toHaveText('525 km');
 await expect(summaryValue(page, 'Total Load')).toHaveText('840 TSS');
 await expect(previous).toBeDisabled();
 await log.getByRole('button', {name: 'FIT File', exact: true}).click();
 await expect(log.getByRole('button', {name: 'FIT File', exact: true})).toHaveAttribute('aria-pressed', 'true');
 await expect(log.getByText('Showing 1–6 of 6')).toBeVisible();
 await expect(log.getByRole('navigation', {name: 'Activity pages'})).toHaveCount(0);
 await log.getByRole('textbox', {name: 'From date'}).fill(dateKey(addDays(today, -35)));
 await log.getByRole('textbox', {name: 'To date'}).fill(dateKey(addDays(today, -32)));
 await expect(log.getByText('Showing 1–2 of 2')).toBeVisible();
 await expect(log.getByRole('button', {name: 'View ride details: Tempo 33'})).toBeVisible();
 await expect(log.getByRole('button', {name: 'View ride details: Tempo 35'})).toBeVisible();
 await expect(summaryValue(page, 'Total Rides')).toHaveText('2');
 await expect(summaryValue(page, 'Total Distance')).toHaveText('50 km');
 await expect(summaryValue(page, 'Total Load')).toHaveText('80 TSS');

 await search.fill('mountain');
 await expect(log.getByText('No activities match these filters.')).toBeVisible();
 await expect(summaryValue(page, 'Total Rides')).toHaveText('0');
 await expect(summaryValue(page, 'Total Distance')).toHaveText('0 km');
 await expect(summaryValue(page, 'Total Load')).toHaveText('0 TSS');
 await log.getByRole('button', {name: 'Clear filters'}).click();
 await expect(log.getByText('Showing 1–20 of 42')).toBeVisible();
 await expect(summaryValue(page, 'Total Rides')).toHaveText('42');
 await expect(summaryValue(page, 'Total Distance')).toHaveText('1,050 km');
 await expect(summaryValue(page, 'Total Load')).toHaveText('1680 TSS');
 await expect(search).toHaveValue('');
 await expect(log.getByRole('textbox', {name: 'From date'})).toHaveValue('');
 await expect(log.getByRole('textbox', {name: 'To date'})).toHaveValue('');
 await expect(log.getByRole('button', {name: 'Clear filters'})).toHaveCount(0);
 await expect(log.getByRole('button', {name: 'All', exact: true})).toHaveAttribute('aria-pressed', 'true');
});

test('finds an unnamed activity by number and applies one date bound @smoke', async ({page}) => {
 const today = weekDates(FIXED_NOW).today;
 const activities = [
  {id: 501, name: 'River Loop', source: 'strava', started_at: atLocal(today, 8, 0),
   duration_seconds: 3600, distance_km: 30, training_load: 50},
  {id: 502, name: '', source: 'fit', started_at: atLocal(addDays(today, -3), 8, 0),
   duration_seconds: 1800, distance_km: 10, training_load: 15},
  {id: 503, name: 'Dawn Spin', source: 'strava', started_at: atLocal(addDays(today, -10), 8, 0),
   duration_seconds: 3600, distance_km: 40, training_load: 70},
 ];
 await stubApi(page, activities, []);
 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/activities');
 const log = page.getByRole('region', {name: /^Activities \(/});
 const search = log.getByRole('searchbox', {name: 'Search activities'});
 await expect(log.getByText('Showing 1–3 of 3')).toBeVisible();
 await expect(log.getByRole('navigation', {name: 'Activity pages'})).toHaveCount(0);

 await search.fill('activity #502');
 await expect(log.getByRole('heading', {name: 'Activities (1)'})).toBeVisible();
 await expect(log.getByText('Showing 1–1 of 1')).toBeVisible();
 await expect(log.getByRole('button', {name: 'View ride details: Activity #502'})).toBeVisible();
 await expect(log.getByRole('button', {name: 'View ride details: River Loop'})).toHaveCount(0);
 await expect(summaryValue(page, 'Total Rides')).toHaveText('1');
 await expect(summaryValue(page, 'Total Distance')).toHaveText('10 km');
 await expect(summaryValue(page, 'Total Load')).toHaveText('15 TSS');

 await search.fill('');
 await log.getByRole('button', {name: 'Strava', exact: true}).click();
 await expect(log.getByRole('button', {name: 'Strava', exact: true})).toHaveAttribute('aria-pressed', 'true');
 await expect(log.getByRole('button', {name: 'All', exact: true})).toHaveAttribute('aria-pressed', 'false');
 await expect(log.getByRole('button', {name: 'View ride details: Activity #502'})).toHaveCount(0);
 await expect(log.getByRole('heading', {name: 'Activities (2)'})).toBeVisible();

 await log.getByRole('textbox', {name: 'From date'}).fill(dateKey(addDays(today, -3)));
 await expect(log.getByRole('heading', {name: 'Activities (1)'})).toBeVisible();
 await expect(log.getByRole('button', {name: 'View ride details: River Loop'})).toBeVisible();
 await expect(log.getByRole('button', {name: 'View ride details: Dawn Spin'})).toHaveCount(0);

 await log.getByRole('textbox', {name: 'From date'}).fill('');
 await log.getByRole('textbox', {name: 'To date'}).fill(dateKey(addDays(today, -10)));
 await expect(log.getByRole('heading', {name: 'Activities (1)'})).toBeVisible();
 await expect(log.getByRole('button', {name: 'View ride details: Dawn Spin'})).toBeVisible();
 await expect(log.getByRole('button', {name: 'View ride details: River Loop'})).toHaveCount(0);

 await log.getByRole('button', {name: 'Clear filters'}).click();
 await search.fill('   ');
 await expect(log.getByRole('heading', {name: 'Activities (3)'})).toBeVisible();
 await expect(log.getByRole('button', {name: 'View ride details: Activity #502'})).toBeVisible();
 await expect(log.getByRole('button', {name: 'Clear filters'})).toHaveCount(0);
});

test('an empty activity log says nothing is synced yet', async ({page}) => {
 await stubApi(page, [], []);
 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/activities');
 const log = page.getByRole('region', {name: /^Activities \(/});
 await expect(log.getByRole('heading', {name: 'Activities (0)'})).toBeVisible();
 await expect(log.getByText('No activities synced yet.')).toBeVisible();
 await expect(log.getByText('No activities match these filters.')).toHaveCount(0);
 await expect(log.getByRole('navigation', {name: 'Activity pages'})).toHaveCount(0);
 await expect(log.getByRole('button', {name: 'Clear filters'})).toHaveCount(0);
 await expect(log.getByRole('button', {name: 'Wahoo', exact: true})).toHaveCount(0);
 await expect(summaryValue(page, 'Total Rides')).toHaveText('0');
 await expect(summaryValue(page, 'Total Distance')).toHaveText('0 km');
 await expect(summaryValue(page, 'Total Load')).toHaveText('0 TSS');
 await expect(summaryValue(page, 'Sources')).toHaveText('None yet');

 await log.getByRole('searchbox', {name: 'Search activities'}).fill('tempo');
 await expect(log.getByText('No activities synced yet.')).toBeVisible();
 await expect(log.getByText('No activities match these filters.')).toHaveCount(0);
 await expect(log.getByRole('button', {name: 'Clear filters'})).toBeVisible();
 await log.getByRole('button', {name: 'Clear filters'}).click();
 await expect(log.getByRole('button', {name: 'Clear filters'})).toHaveCount(0);
 await expect(log.getByText('No activities synced yet.')).toBeVisible();
});

test('filters by activity type and chooses a date from an earlier year @smoke', async ({page}) => {
 const today = weekDates(FIXED_NOW).today;
 const oldRun = new Date(2025, 6, 18, 12);
 const earlierRun = new Date(2025, 6, 10, 12);
 const activities = [
  {id: 601, name: 'Indoor Spins', source: 'strava', sport_type:'VirtualRide', started_at: atLocal(today, 7, 0)},
  {id: 602, name: 'Park Run', source: 'strava', sport_type:'Run', started_at: oldRun.toISOString()},
  {id: 603, name: 'Early Run', source: 'fit', sport_type:'Run', started_at: earlierRun.toISOString()},
 ].map(item => ({...item, duration_seconds: 1800, distance_km: 5, training_load: 10}));
 await stubApi(page, activities, []);
 await page.setViewportSize({width: 320, height: 720});
 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/activities');
 const section = page.getByRole('region', {name: /^Activities \(/});
 await expect(section.getByRole('heading', {name: 'Activities (3)'})).toBeVisible();
 await expect(page.getByRole('heading', {name: /Activity Log/})).toHaveCount(0);
 const type = section.getByRole('combobox', {name: 'Activity type'});
 await expect(type.locator('option')).toHaveText(['All types', 'Run', 'Virtual Ride']);
 await type.selectOption('Run');
 await expect(section.getByRole('button', {name: 'View ride details: Indoor Spins'})).toHaveCount(0);
 await expect(section.getByRole('heading', {name: 'Activities (2)'})).toBeVisible();

 const fromCalendar = section.getByRole('button', {name: 'Open from date calendar'});
 await fromCalendar.click();
 const calendar = page.getByRole('dialog', {name: 'Choose from date'});
 await calendar.getByRole('combobox', {name: 'Year'}).selectOption('2025');
 await calendar.getByRole('combobox', {name: 'Month'}).selectOption('6');
 await calendar.getByRole('button', {name: /July 18, 2025/}).click();
 await expect(calendar).toHaveCount(0);
 await expect(fromCalendar).toBeFocused();
 await expect(section.getByLabel('From date', {exact: true})).toHaveValue('2025-07-18');
 await expect(section.getByRole('heading', {name: 'Activities (1)'})).toBeVisible();
 await expect(section.getByRole('button', {name: 'View ride details: Park Run'})).toBeVisible();

 await section.getByRole('button', {name: 'Open to date calendar'}).click();
 const endCalendar = page.getByRole('dialog', {name: 'Choose to date'});
 await expect(endCalendar.getByRole('combobox', {name: 'Year'})).toHaveValue('2025');
 await endCalendar.getByRole('button', {name: 'Previous month'}).click();
 await expect(endCalendar.getByRole('combobox', {name: 'Month'})).toHaveValue('5');
 await page.keyboard.press('Escape');
 await expect(endCalendar).toHaveCount(0);
 await section.getByRole('button', {name: 'Clear filters'}).click();
 await expect(type).toHaveValue('');
 await expect(section.getByRole('heading', {name: 'Activities (3)'})).toBeVisible();
});

test('ignores an impossible typed date and filters on a real one @smoke', async ({page}) => {
 const today = weekDates(FIXED_NOW).today;
 const activities = [
  {id: 611, name: 'Day Before', source: 'fit', started_at: new Date(2024, 1, 28, 12).toISOString()},
  {id: 612, name: 'Leap Ride', source: 'strava', started_at: new Date(2024, 1, 29, 12).toISOString()},
  {id: 613, name: 'Today Ride', source: 'strava', started_at: atLocal(today, 7, 0)},
 ].map(item => ({...item, duration_seconds: 1800, distance_km: 5, training_load: 10}));
 await stubApi(page, activities, []);
 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/activities');
 const section = page.getByRole('region', {name: /^Activities \(/});
 const from = section.getByRole('textbox', {name: 'From date'});
 const to = section.getByRole('textbox', {name: 'To date'});
 await expect(from).toHaveAttribute('placeholder', 'YYYY-MM-DD');
 await expect(from).toHaveAttribute('maxlength', '10');
 await expect(section.getByRole('heading', {name: 'Activities (3)'})).toBeVisible();

 await from.fill('2024-02-30');
 await from.blur();
 await expect(from).toHaveAttribute('aria-invalid', 'true');
 await expect(section.getByText('Enter a date as YYYY-MM-DD.')).toBeVisible();
 await expect(section.getByRole('button', {name: 'View ride details: Day Before'})).toBeVisible();
 await expect(section.getByRole('button', {name: 'Clear filters'})).toBeVisible();

 await from.fill('2024-02-29');
 await from.blur();
 await expect(from).toHaveAttribute('aria-invalid', 'false');
 await expect(section.getByText('Enter a date as YYYY-MM-DD.')).toHaveCount(0);
 await expect(section.getByRole('heading', {name: 'Activities (2)'})).toBeVisible();
 await expect(section.getByRole('button', {name: 'View ride details: Day Before'})).toHaveCount(0);
 await expect(section.getByRole('button', {name: 'View ride details: Leap Ride'})).toBeVisible();
 await expect(section.getByRole('button', {name: 'View ride details: Today Ride'})).toBeVisible();

 await to.fill('2024-02-30');
 await to.blur();
 await expect(to).toHaveAttribute('aria-invalid', 'true');
 await expect(section.getByRole('heading', {name: 'Activities (2)'})).toBeVisible();
 await section.getByRole('button', {name: 'Open to date calendar'}).click();
 const endCalendar = page.getByRole('dialog', {name: 'Choose to date'});
 await expect(endCalendar.getByRole('combobox', {name: 'Year'})).toHaveValue('2024');
 await expect(endCalendar.getByRole('combobox', {name: 'Month'})).toHaveValue('1');
 await page.keyboard.press('Escape');
 await expect(endCalendar).toHaveCount(0);

 await to.fill('2024-02-29');
 await to.blur();
 await expect(section.getByText('Enter a date as YYYY-MM-DD.')).toHaveCount(0);
 await expect(section.getByRole('heading', {name: 'Activities (1)'})).toBeVisible();
 await expect(section.getByRole('button', {name: 'View ride details: Leap Ride'})).toBeVisible();
 await expect(section.getByRole('button', {name: 'View ride details: Today Ride'})).toHaveCount(0);

 await section.getByRole('button', {name: 'Clear filters'}).click();
 await expect(from).toHaveValue('');
 await expect(to).toHaveValue('');
 await expect(from).toHaveAttribute('aria-invalid', 'false');
 await expect(section.getByRole('button', {name: 'Clear filters'})).toHaveCount(0);
 await expect(section.getByRole('heading', {name: 'Activities (3)'})).toBeVisible();
});

test('names each sport once, stacks it with source, and keeps the calendar in range', async ({page}) => {
 const today = weekDates(FIXED_NOW).today;
 const activities = [
  {id: 701, name: 'Plain Ride', source: 'strava', started_at: atLocal(today, 8, 0)},
  {id: 702, name: 'Blank Type', source: 'fit', sport_type: '   ', started_at: atLocal(today, 9, 0)},
  {id: 703, name: 'Trimmed Run', source: 'strava', sport_type: ' Run ', started_at: atLocal(today, 10, 0)},
  {id: 704, name: 'Fire Road', source: 'fit', sport_type: 'MountainBikeRide', started_at: new Date(2024, 2, 4, 12).toISOString()},
  {id: 705, name: 'Gravel Loop', source: 'strava', sport_type: 'gravel_ride', started_at: new Date(2024, 0, 15, 12).toISOString()},
  {id: 706, name: 'E Bike Commute', source: 'wahoo', sport_type: 'EBikeRide', started_at: atLocal(today, 11, 0)},
 ].map(item => ({...item, duration_seconds: 1800, distance_km: 5, training_load: 10}));
 await stubApi(page, activities, []);
 await page.setViewportSize({width: 320, height: 720});
 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/activities');
 const section = page.getByRole('region', {name: /^Activities \(/});
 const type = section.getByRole('combobox', {name: 'Activity type'});
 await expect(type.locator('option')).toHaveText([
  'All types', 'E Bike Ride', 'gravel ride', 'Mountain Bike Ride', 'Ride', 'Run',
 ]);
 await type.selectOption('Ride');
 await expect(section.getByRole('heading', {name: 'Activities (2)'})).toBeVisible();
 await expect(section.getByRole('button', {name: 'View ride details: Plain Ride'})).toBeVisible();
 await expect(section.getByRole('button', {name: 'View ride details: Blank Type'})).toBeVisible();
 await expect(section.getByRole('button', {name: 'View ride details: Trimmed Run'})).toHaveCount(0);

 await type.selectOption('EBikeRide');
 await section.getByRole('button', {name: 'Wahoo', exact: true}).click();
 await expect(section.getByRole('heading', {name: 'Activities (1)'})).toBeVisible();
 await expect(section.getByRole('button', {name: 'View ride details: E Bike Commute'})).toBeVisible();
 await section.getByRole('button', {name: 'FIT File', exact: true}).click();
 await expect(section.getByRole('heading', {name: 'Activities (0)'})).toBeVisible();
 await expect(section.getByText('No activities match these filters.')).toBeVisible();
 await section.getByRole('button', {name: 'Clear filters'}).click();
 await expect(type).toHaveValue('');
 await expect(section.getByRole('button', {name: 'All', exact: true})).toHaveAttribute('aria-pressed', 'true');

 const fromCalendar = section.getByRole('button', {name: 'Open from date calendar'});
 await fromCalendar.click();
 const calendar = page.getByRole('dialog', {name: 'Choose from date'});
 await expect(calendar).toHaveAttribute('aria-modal', 'true');
 const box = await calendar.boundingBox();
 expect(box).toBeTruthy();
 expect(box!.x).toBeGreaterThanOrEqual(0);
 expect(box!.y).toBeGreaterThanOrEqual(0);
 expect(box!.x + box!.width).toBeLessThanOrEqual(320);
 expect(box!.y + box!.height).toBeLessThanOrEqual(720);
 await expect(calendar.getByRole('combobox', {name: 'Year'}).locator('option')).toHaveText(['2026', '2025', '2024']);
 await expect(calendar.getByRole('combobox', {name: 'Year'})).toHaveValue('2026');
 await expect(calendar.getByRole('combobox', {name: 'Month'})).toHaveValue('11');
 await expect(calendar.getByRole('group', {name: 'December 2026'})).toBeVisible();
 const weekdays = calendar.getByRole('group', {name: 'December 2026'}).locator('span');
 await expect(weekdays.nth(0)).toHaveText('Mon');
 await expect(weekdays.nth(6)).toHaveText('Sun');
 await expect(calendar.getByRole('button', {name: /December 1, 2026/})).toBeVisible();
 await expect(calendar.getByRole('button', {name: /November 30, 2026/})).toHaveCount(0);
 const todayButton = calendar.getByRole('button', {name: /December 9, 2026/});
 await expect(todayButton).toHaveAttribute('aria-current', 'date');
 await expect(todayButton).toHaveAttribute('aria-pressed', 'false');
 await expect(calendar.getByRole('button', {name: 'Next month'})).toBeDisabled();
 await expect(calendar.getByRole('button', {name: 'Previous month'})).toBeEnabled();
 await expect(calendar.getByRole('button', {name: 'Close calendar'})).toBeFocused();
 await page.keyboard.press('Shift+Tab');
 await expect(calendar.getByRole('button', {name: /December 31, 2026/})).toBeFocused();
 await page.keyboard.press('Tab');
 await expect(calendar.getByRole('button', {name: 'Close calendar'})).toBeFocused();
 await calendar.locator('xpath=..').click({position: {x: 2, y: 2}});
 await expect(calendar).toHaveCount(0);
 await expect(fromCalendar).toBeFocused();
 await expect(section.getByRole('textbox', {name: 'From date'})).toHaveValue('');

 await fromCalendar.click();
 await page.getByRole('dialog', {name: 'Choose from date'}).getByRole('button', {name: 'Close calendar'}).click();
 await expect(fromCalendar).toBeFocused();

 await fromCalendar.click();
 const picker = page.getByRole('dialog', {name: 'Choose from date'});
 await picker.getByRole('combobox', {name: 'Year'}).selectOption('2024');
 await picker.getByRole('combobox', {name: 'Month'}).selectOption('0');
 await expect(picker.getByRole('button', {name: 'Previous month'})).toBeDisabled();
 await expect(picker.getByRole('button', {name: 'Next month'})).toBeEnabled();
 await expect(picker.getByRole('button', {name: /December 31, 2023/})).toHaveCount(0);
 await picker.getByRole('button', {name: /January 15, 2024/}).click();
 await expect(picker).toHaveCount(0);
 await expect(section.getByRole('textbox', {name: 'From date'})).toHaveValue('2024-01-15');
 await fromCalendar.click();
 await expect(page.getByRole('dialog', {name: 'Choose from date'}).getByRole('button', {name: /January 15, 2024/})).toHaveAttribute('aria-pressed', 'true');
 await page.keyboard.press('Escape');

 await section.getByRole('button', {name: 'Open to date calendar'}).click();
 const endCalendar = page.getByRole('dialog', {name: 'Choose to date'});
 await expect(endCalendar.getByRole('combobox', {name: 'Year'})).toHaveValue('2024');
 await expect(endCalendar.getByRole('combobox', {name: 'Month'})).toHaveValue('0');
 await expect(endCalendar.getByRole('button', {name: 'Previous month'})).toBeDisabled();
 await endCalendar.getByRole('button', {name: /January 15, 2024/}).click();
 await expect(section.getByRole('heading', {name: 'Activities (1)'})).toBeVisible();
 await expect(section.getByRole('button', {name: 'View ride details: Gravel Loop'})).toBeVisible();
 await expect(section.getByRole('button', {name: 'View ride details: Fire Road'})).toHaveCount(0);
});

test('returns to the first page when the activity type changes', async ({page}) => {
 const today = weekDates(FIXED_NOW).today;
 const ride = (id: number, name: string, sport: string) => ({
  id, name, source: 'strava', sport_type: sport, started_at: atLocal(today, 8, 0),
  duration_seconds: 1800, distance_km: 5, training_load: 10,
 });
 const activities = [
  ...Array.from({length: 25}, (_, index) => ride(800 + index, `Run ${index + 1}`, 'Run')),
  ...Array.from({length: 25}, (_, index) => ride(900 + index, `Ride ${index + 1}`, 'Ride')),
 ];
 await stubApi(page, activities, []);
 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/activities');
 const section = page.getByRole('region', {name: /^Activities \(/});
 const pages = section.getByRole('navigation', {name: 'Activity pages'});
 await expect(section.getByText('Showing 1–20 of 50')).toBeVisible();
 await pages.getByRole('button', {name: 'Next'}).click();
 await expect(section.getByText('Showing 21–40 of 50')).toBeVisible();
 await section.getByRole('combobox', {name: 'Activity type'}).selectOption('Run');
 await expect(section.getByRole('heading', {name: 'Activities (25)'})).toBeVisible();
 await expect(section.getByText('Showing 1–20 of 25')).toBeVisible();
 await expect(section.getByText('Page 1 of 2')).toBeVisible();
 await expect(pages.getByRole('button', {name: 'Previous'})).toBeDisabled();
 await expect(section.getByRole('button', {name: 'View ride details: Run 1', exact: true})).toBeVisible();
 await expect(section.getByRole('button', {name: 'View ride details: Run 21', exact: true})).toHaveCount(0);
 await expect(section.getByRole('button', {name: 'View ride details: Ride 1', exact: true})).toHaveCount(0);
});

test('jumps to imported rides in a past year and browses by month on mobile @smoke', async ({page}) => {
 const makeRide = (id: number, name: string, day: Date) => ({
  id, name, started_at: atLocal(day, 11, 0), duration_seconds: 3600, distance_km: 30, source: 'strava',
 });
 await stubApi(page, [
  makeRide(301, 'July 2023 ride', new Date(2023, 6, 15)),
  makeRide(302, 'October 2023 ride', new Date(2023, 9, 15)),
  makeRide(303, 'Current ride', FIXED_NOW),
 ], []);
 await page.setViewportSize({width: 320, height: 800});
 await openCalendar(page);
 const calendar = page.getByRole('region', {name: 'Training calendar'});
 const jump = calendar.getByRole('group', {name: 'Jump to month and year'});
 const year = jump.getByRole('combobox', {name: 'Year'});
 const month = jump.getByRole('combobox', {name: 'Month'});
 await year.selectOption('2023');
 await expect(calendar.getByRole('heading', {name: 'October 2023'})).toBeVisible();
 await expect(calendar.getByRole('button', {name: 'Ride details: October 2023 ride'})).toBeVisible();
 await expect(calendar.getByRole('button', {name: 'Ride details: Current ride'})).toHaveCount(0);
 await month.selectOption('6');
 await expect(calendar.getByRole('heading', {name: 'July 2023'})).toBeVisible();
 await expect(calendar.getByRole('button', {name: 'Ride details: July 2023 ride'})).toBeVisible();
 await calendar.getByRole('button', {name: 'Next month'}).click();
 await expect(month).toHaveValue('7');
 await calendar.getByRole('button', {name: 'Today', exact: true}).click();
 await expect(year).toHaveValue('2026');
 await expect(month).toHaveValue('11');
});

test('keeps the open month when a year has no rides and jumps to the latest ride month @smoke', async ({page}) => {
 const makeRide = (id: number, name: string, day: Date) => ({
  id, name, started_at: atLocal(day, 11, 0), duration_seconds: 3600, distance_km: 30, source: 'strava',
 });
 await stubApi(page, [
  makeRide(401, 'October 2023 ride', new Date(2023, 9, 15)),
  makeRide(402, 'Current ride', FIXED_NOW),
  {id: 403, name: 'Undated ride', started_at: 'not-a-date', duration_seconds: 60, distance_km: 1, source: 'strava'},
 ], [
  // Jan 1 must stay in 2024. Parsing the date as UTC would show it on Dec 31, 2023.
  workout(411, 'New Year', new Date(2024, 0, 1), 'planned', 'Endurance', 60),
  workout(412, 'Spring Base', new Date(2028, 2, 15), 'planned', 'Endurance', 90),
 ]);
 await openCalendar(page);
 const calendar = page.getByRole('region', {name: 'Training calendar'});
 const views = calendar.getByRole('group', {name: 'Calendar view'});
 const jump = calendar.getByRole('group', {name: 'Jump to month and year'});
 const year = jump.getByRole('combobox', {name: 'Year'});
 const month = jump.getByRole('combobox', {name: 'Month'});
 const yearsThrough2023 = ['2028', '2027', '2026', '2025', '2024', '2023'];
 await expect(year.locator('option')).toHaveText(yearsThrough2023);
 await expect(month.locator('option')).toHaveText([
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
 ]);
 await expect(month.locator('option').first()).toHaveAttribute('value', '0');
 await expect(month.locator('option').last()).toHaveAttribute('value', '11');
 expect((await month.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(40);
 expect((await year.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(40);
 await expect(views.getByRole('button', {name: 'Week'})).toHaveAttribute('aria-pressed', 'true');
 await expect(calendar.getByRole('heading', {name: 'Dec 7, 2026 – Dec 13, 2026'})).toBeVisible();
 await expect(year).toHaveValue('2026');
 await expect(month).toHaveValue('11');

 for (let step = 0; step < 4; step += 1) await calendar.getByRole('button', {name: 'Next week'}).click();
 await expect(calendar.getByRole('heading', {name: 'Jan 4, 2027 – Jan 10, 2027'})).toBeVisible();
 await expect(views.getByRole('button', {name: 'Week'})).toHaveAttribute('aria-pressed', 'true');
 await expect(year).toHaveValue('2027');
 await expect(month).toHaveValue('0');

 await year.selectOption('2024');
 await expect(views.getByRole('button', {name: 'Month'})).toHaveAttribute('aria-pressed', 'true');
 await expect(views.getByRole('button', {name: 'Week'})).toHaveAttribute('aria-pressed', 'false');
 await expect(calendar.getByRole('heading', {name: 'January 2024'})).toBeVisible();
 await expect(month).toHaveValue('0');
 await expect(calendar.getByRole('button', {name: 'Mark completed: New Year'})).toBeVisible();
 await expect(calendar.getByRole('button', {name: 'Mark completed: Spring Base'})).toHaveCount(0);

 await year.selectOption('2028');
 await expect(calendar.getByRole('heading', {name: 'January 2028'})).toBeVisible();
 await expect(calendar.getByRole('button', {name: 'Mark completed: Spring Base'})).toHaveCount(0);
 await month.selectOption('2');
 await expect(calendar.getByRole('heading', {name: 'March 2028'})).toBeVisible();
 await expect(calendar.getByRole('button', {name: 'Mark completed: Spring Base'})).toBeVisible();
 await expect(calendar.getByRole('button', {name: 'Mark completed: New Year'})).toHaveCount(0);

 await year.selectOption('2023');
 await expect(calendar.getByRole('heading', {name: 'October 2023'})).toBeVisible();
 await expect(month).toHaveValue('9');
 await expect(calendar.getByRole('button', {name: 'Ride details: October 2023 ride'})).toBeVisible();
 await expect(calendar.getByRole('button', {name: 'Mark completed: Spring Base'})).toHaveCount(0);

 await month.selectOption('0');
 await expect(calendar.getByRole('heading', {name: 'January 2023'})).toBeVisible();
 await calendar.getByRole('button', {name: 'Previous month'}).click();
 await expect(calendar.getByRole('heading', {name: 'December 2022'})).toBeVisible();
 await expect(year).toHaveValue('2022');
 await expect(month).toHaveValue('11');
 await expect(year.locator('option')).toHaveText(['2028', '2027', '2026', '2025', '2024', '2023', '2022']);

 await calendar.getByRole('button', {name: 'Today', exact: true}).click();
 await expect(calendar.getByRole('heading', {name: 'December 2026'})).toBeVisible();
 await expect(views.getByRole('button', {name: 'Month'})).toHaveAttribute('aria-pressed', 'true');
 await expect(year).toHaveValue('2026');
 await expect(month).toHaveValue('11');
 await expect(year.locator('option')).toHaveText(yearsThrough2023);
});

test('compares cycling periods and finds the busiest and quietest months on mobile', async ({page}) => {
 await stubApi(page, [{id: 501, started_at: '2023-01-15T12:00:00Z'}], []);
 await page.route('http://localhost:8000/api/dashboard/', route => route.fulfill({
  json: {...dashboard, athlete: {...dashboard.athlete, distance_unit: 'mi'}},
 }));
 await page.route('http://localhost:8000/api/performance/trends/extremes/**', route => route.fulfill({
  json: {periods: {first: {year: 2023, month: 1}, second: {year: 2023, month: 2}}},
 }));
 const queries: URLSearchParams[] = [];
 await page.route('http://localhost:8000/api/performance/trends/compare/**', route => {
  const query = new URL(route.request().url()).searchParams;
  queries.push(query);
  const first = {days: 30, ride_count: 5, total_distance_km: 160.9344, total_duration_hours: 7,
   total_training_load: 250, elevation_m: 300, rides_with_power: 2, best_5_min_watts: 307, best_20_min_watts: null};
  return route.fulfill({json: {first, second: {...first, total_distance_km: 80.4672, ride_count: 3,
   total_training_load: 170, best_5_min_watts: 295}}});
 });

 await page.clock.setFixedTime(FIXED_NOW);
 await page.setViewportSize({width: 320, height: 800});
 await page.goto(baseURL + '/performance/trends');
 const distance = page.getByRole('row', {name: /^Distance/});
 await expect(distance.getByText('100 mi', {exact: true})).toBeVisible();
 await expect(distance.getByText('+50 mi', {exact: true})).toBeVisible();
 expect(queries.at(-1)?.get('first_start')).toBe('2026-11-10');
 expect(queries.at(-1)?.get('second_end')).toBe('2026-11-09');
 expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

 await page.getByRole('button', {name: 'This week vs. last'}).click();
 await expect.poll(() => queries.at(-1)?.get('second_end')).toBe('2026-12-02');
 await page.getByRole('button', {name: 'This month vs. last'}).click();
 await expect.poll(() => queries.at(-1)?.get('second_end')).toBe('2026-11-09');
 await page.getByLabel('Ride type').selectOption('indoor');
 await expect.poll(() => queries.at(-1)?.get('ride_type')).toBe('indoor');

 await page.getByRole('button', {name: 'Pick periods'}).click();
 await page.getByRole('button', {name: 'Busiest vs. quietest'}).click();
 await expect.poll(() => queries.at(-1)?.get('first_start')).toBe('2023-02-01');
 await expect.poll(() => queries.at(-1)?.get('second_end')).toBe('2023-03-31');

 await page.getByLabel('Period length').selectOption('year');
 const secondPeriod = page.getByRole('group', {name: 'Second period'});
 await secondPeriod.getByLabel('Year').selectOption('2025');
 await expect.poll(() => queries.at(-1)?.get('second_end')).toBe('2025-12-31');
});

test('imports Strava history and resumes after a rate limit and reload @smoke', async ({page}) => {
 const today = weekDates(FIXED_NOW).today;
 const old = {id: 302, name: 'Older Strava Ride', source: 'strava', started_at: atLocal(today, 9, 0),
  duration_seconds: 1800, distance_km: 12, training_load: 10};
 const activities: typeof old[] = [];
 await stubApi(page, activities, []);
 let attempts = 0;
 await page.route('http://localhost:8000/api/strava/status/', route =>
  route.fulfill({json: {connected: true, history_pending: attempts > 0 && attempts < 4}}));
 await page.route('http://localhost:8000/api/strava/history/', route => {
  expect(route.request().method()).toBe('POST');
  expect(route.request().headers()['x-csrftoken']).toBe('test');
  attempts += 1;
  if (attempts === 1) return route.fulfill({json: {done: false, scanned: 20, imported: 0}});
  if (attempts === 2) return route.fulfill({status: 429, json: {detail: 'Strava is rate-limiting requests. Wait before resuming your history import.'}});
  if (attempts === 3) {
   activities.push(old);
   return route.fulfill({json: {done: false, scanned: 21, imported: 1}});
  }
  return route.fulfill({json: {done: true, scanned: 21, imported: 1}});
 });

 await page.goto(baseURL + '/activities');
 await page.getByRole('button', {name: 'Import full Strava history'}).click();
 await expect(page.getByRole('status')).toHaveText(/Strava is rate-limiting requests/);
 expect(attempts).toBe(2);
 await expect(page.getByRole('button', {name: 'Reconnect Strava'})).toHaveCount(0);
 await expect(page.getByRole('button', {name: 'Resume Strava history import'})).toBeEnabled();
 await page.reload();
 await page.getByRole('button', {name: 'Resume Strava history import'}).click();
 await expect(page.getByRole('status')).toHaveText('Strava history import complete. 21 checked · 1 new.');
 await expect(page.getByRole('button', {name: 'View ride details: Older Strava Ride'})).toBeVisible();
 expect(attempts).toBe(4);
});

test('pauses Strava history after the page already in progress', async ({page}) => {
 await stubApi(page, [], []);
 await page.route('http://localhost:8000/api/strava/status/', route => route.fulfill({json: {connected: true}}));
 let requests = 0;
 let release = () => {};
 const gate = new Promise<void>(resolve => { release = resolve; });
 await page.route('http://localhost:8000/api/strava/history/', async route => {
  requests += 1;
  await gate;
  await route.fulfill({json: {done: false, scanned: 2, imported: 0}});
 });
 await page.goto(baseURL + '/activities');
 try {
  await page.getByRole('button', {name: 'Import full Strava history'}).click();
  await expect.poll(() => requests).toBe(1);
  await expect(page.getByRole('button', {name: 'Sync Strava', exact: true})).toBeDisabled();
  await expect(page.getByRole('button', {name: 'Disconnect', exact: true})).toBeDisabled();
  await expect(page.getByRole('status')).toHaveText('Importing Strava history…');
  await page.getByRole('button', {name: 'Pause history import'}).click();
  await expect(page.getByRole('status')).toHaveText('Pausing Strava history after this page…');
 } finally {
  release();
 }
 await expect(page.getByRole('status')).toHaveText('Strava history paused. Resume to continue where you left off.');
 await expect(page.getByRole('button', {name: 'Resume Strava history import'})).toBeEnabled();
 await expect(page.getByRole('button', {name: 'Disconnect', exact: true})).toBeEnabled();
 await expect(page.getByRole('button', {name: 'Sync Strava', exact: true})).toBeEnabled();
 expect(requests).toBe(1);
});

test('offers reconnect when Strava refuses a history page and keeps rides already imported @smoke', async ({page}) => {
 const today = weekDates(FIXED_NOW).today;
 const old = {id: 418, name: 'Archived Tempo', source: 'strava', started_at: atLocal(today, 7, 30),
  duration_seconds: 3000, distance_km: 25, training_load: 40};
 const activities: typeof old[] = [];
 await stubApi(page, activities, []);
 await page.route('http://localhost:8000/api/strava/status/', route => route.fulfill({json: {connected: true}}));
 let attempts = 0;
 await page.route('http://localhost:8000/api/strava/history/', route => {
  expect(route.request().method()).toBe('POST');
  expect(route.request().headers()['x-csrftoken']).toBe('test');
  attempts += 1;
  if (attempts === 1) {
   activities.push(old);
   return route.fulfill({json: {done: false, scanned: 200, imported: 1}});
  }
  return route.fulfill({status: 409, json: {detail: 'Strava refused access. Reconnect Strava before resuming.'}});
 });
 await page.route('http://localhost:8000/api/strava/connect/', route =>
  route.fulfill({json: {auth_url: baseURL + '/activities?oauth=started'}}));

 await page.goto(baseURL + '/activities');
 await page.getByRole('button', {name: 'Import full Strava history'}).click();
 await expect(page.getByRole('status')).toHaveText('Strava refused access. Reconnect Strava before resuming.');
 await expect(page.getByRole('button', {name: 'View ride details: Archived Tempo'})).toBeVisible();
 await expect(page.getByRole('button', {name: 'Resume Strava history import'})).toBeEnabled();
 await expect(page.getByRole('button', {name: 'Reconnect Strava'})).toBeEnabled();
 await expect(page.getByRole('button', {name: 'Sync Strava', exact: true})).toBeEnabled();
 await expect(page.getByRole('button', {name: 'Disconnect', exact: true})).toBeEnabled();
 expect(attempts).toBe(2);
 await page.getByRole('button', {name: 'Reconnect Strava'}).click();
 await expect(page).toHaveURL(/\/activities\?oauth=started$/);
});

test('asks to reconnect when the first history page is refused', async ({page}) => {
 await stubApi(page, [], []);
 await page.route('http://localhost:8000/api/strava/status/', route => route.fulfill({json: {connected: true}}));
 await page.route('http://localhost:8000/api/strava/history/', route =>
  route.fulfill({status: 409, json: {detail: 'Reconnect Strava before resuming your history import.'}}));

 await page.goto(baseURL + '/activities');
 await page.getByRole('button', {name: 'Import full Strava history'}).click();
 await expect(page.getByRole('status')).toHaveText('Reconnect Strava before resuming your history import.');
 await expect(page.getByRole('button', {name: 'Import full Strava history'})).toBeEnabled();
 await expect(page.getByRole('button', {name: 'Resume Strava history import'})).toHaveCount(0);
 await expect(page.getByRole('button', {name: 'Reconnect Strava'})).toBeEnabled();
 await expect(page.getByRole('button', {name: 'Pause history import'})).toHaveCount(0);
});

test('shows checked and new counts while the next history page is still running', async ({page}) => {
 await stubApi(page, [], []);
 await page.route('http://localhost:8000/api/strava/status/', route => route.fulfill({json: {connected: true}}));
 let requests = 0;
 let release = () => {};
 const gate = new Promise<void>(resolve => { release = resolve; });
 await page.route('http://localhost:8000/api/strava/history/', async route => {
  expect(route.request().method()).toBe('POST');
  requests += 1;
  if (requests === 1) {
   await route.fulfill({json: {done: false, scanned: 200, imported: 3}});
   return;
  }
  await gate;
  await route.fulfill({json: {done: false, scanned: 400, imported: 3}});
 });

 await page.goto(baseURL + '/activities');
 try {
  await page.getByRole('button', {name: 'Import full Strava history'}).click();
  await expect(page.getByRole('status')).toHaveText('Importing Strava history… 200 checked · 3 new.');
  await expect.poll(() => requests).toBe(2);
  await expect(page.getByRole('button', {name: 'Disconnect', exact: true})).toBeDisabled();
  await expect(page.getByRole('button', {name: 'Sync Strava', exact: true})).toBeDisabled();
  await page.getByRole('button', {name: 'Pause history import'}).click();
  await expect(page.getByRole('status')).toHaveText('Pausing Strava history after this page…');
 } finally {
  release();
 }
 await expect(page.getByRole('status')).toHaveText('Strava history paused. Resume to continue where you left off.');
 await expect(page.getByRole('button', {name: 'Resume Strava history import'})).toBeEnabled();
 expect(requests).toBe(2);
});

test('disconnect deletes imported Strava rides and clears a paused history import', async ({page}) => {
 const today = weekDates(FIXED_NOW).today;
 const ride = {id: 410, name: 'Archived Climb', source: 'strava', started_at: atLocal(today, 8, 0),
  duration_seconds: 2400, distance_km: 18, training_load: 30};
 const activities = [ride];
 await stubApi(page, activities, []);
 await page.route('http://localhost:8000/api/strava/status/', route =>
  route.fulfill({json: {connected: true, history_pending: true}}));
 let disconnects = 0;
 await page.route('http://localhost:8000/api/strava/disconnect/', async route => {
  expect(route.request().method()).toBe('POST');
  expect(route.request().headers()['x-csrftoken']).toBe('test');
  disconnects += 1;
  activities.splice(0, activities.length);
  await route.fulfill({json: {status: 'disconnected'}});
 });

 await page.goto(baseURL + '/activities');
 await expect(page.getByRole('button', {name: 'Resume Strava history import'})).toBeEnabled();
 expect(await answerConfirm(page, () => page.getByRole('button', {name: 'Disconnect', exact: true}).click(), false)).toBe(STRAVA_DISCONNECT_CONFIRM);
 expect(disconnects).toBe(0);
 await expect(page.getByRole('button', {name: 'View ride details: Archived Climb'})).toBeVisible();
 await expect(page.getByRole('button', {name: 'Resume Strava history import'})).toBeEnabled();

 expect(await answerConfirm(page, () => page.getByRole('button', {name: 'Disconnect', exact: true}).click(), true)).toBe(STRAVA_DISCONNECT_CONFIRM);
 await expect(page.getByRole('status')).toHaveText('Disconnected from Strava. Imported activities were deleted.');
 await expect(page.getByRole('button', {name: 'Connect Strava'})).toBeVisible();
 await expect(page.getByRole('button', {name: 'Resume Strava history import'})).toHaveCount(0);
 await expect(page.getByRole('button', {name: 'Import full Strava history'})).toHaveCount(0);
 await expect(page.getByRole('button', {name: 'View ride details: Archived Climb'})).toHaveCount(0);
 expect(disconnects).toBe(1);
});

test('keeps disconnect and history import unavailable while a Strava sync is running', async ({page}) => {
 await stubApi(page, [], []);
 await page.route('http://localhost:8000/api/strava/status/', route => route.fulfill({json: {connected: true}}));
 let release = () => {};
 let gate = new Promise<void>(resolve => { release = resolve; });
 await page.route('http://localhost:8000/api/strava/sync/', async route => {
  expect(route.request().method()).toBe('POST');
  expect(route.request().headers()['x-csrftoken']).toBe('test');
  await gate;
  await route.fulfill({json: {synced: 2, new: 1}});
 });

 await page.goto(baseURL + '/activities');
 await page.getByRole('button', {name: 'Sync Strava', exact: true}).click();
 await expect(page.getByRole('status')).toHaveText('Syncing activities from Strava…');
 await expect(page.getByRole('button', {name: 'Sync Strava', exact: true})).toBeDisabled();
 await expect(page.getByRole('button', {name: 'Import full Strava history'})).toBeDisabled();
 await expect(page.getByRole('button', {name: 'Disconnect', exact: true})).toBeDisabled();
 release();
 await expect(page.getByRole('status')).toHaveText('Synced 2 activities (1 new).');
 await expect(page.getByRole('button', {name: 'Disconnect', exact: true})).toBeEnabled();
 await expect(page.getByRole('button', {name: 'Import full Strava history'})).toBeEnabled();

 gate = new Promise<void>(resolve => { release = resolve; });
 await page.goto(baseURL + '/today');
 await page.getByRole('button', {name: 'Sync Strava Activities'}).click();
 await expect(page.getByText('Syncing activities from Strava…')).toBeVisible();
 await expect(page.getByRole('button', {name: 'Sync Strava Activities'})).toBeDisabled();
 await expect(page.getByRole('button', {name: 'Disconnect', exact: true})).toBeDisabled();
 release();
 await expect(page.getByText('Synced 2 activities (1 new).')).toBeVisible();
 await expect(page.getByRole('button', {name: 'Disconnect', exact: true})).toBeEnabled();
 await expect(page.getByRole('button', {name: 'Sync Strava Activities'})).toBeEnabled();
});

test('opens a full ride timeline and zooms to a matched interval on mobile @smoke', async ({page}) => {
 const ride = {
  id: 951, name: 'Coffee loop', source: 'strava', strava_id: 725, started_at: FIXED_NOW.toISOString(),
  duration_seconds: 1800, distance_km: 16, avg_power: 200, avg_hr: 144, avg_cadence: 91, training_load: 44,
 };
 await stubApi(page, [ride], []);
 await page.route('http://localhost:8000/api/activities/951/', route => route.fulfill({json: ride}));
 const point = (average: number) => ({average, low: average - 1, high: average + 1});
 await page.route('http://localhost:8000/api/activities/951/timeline/', route => {
  expect(route.request().method()).toBe('POST');
  return route.fulfill({json: {
   elapsed_seconds: 600, bucket_seconds: 150,
   series: {power: [point(180), point(240), null, point(150)], heart_rate: [point(144), point(156), null, point(132)]},
   intervals: [{step: {kind: 'work', label: 'Tempo', duration: {type: 'time', seconds: 150}, target: {type: 'none'}},
    start_seconds: 150, actual: {power: {average: 240, samples: 100}, heart_rate: null, cadence: null}}],
   workout_name: 'Tempo workout',
  }});
 });
 await page.setViewportSize({width: 320, height: 800});
 await page.goto(baseURL + '/activities');
 await page.getByRole('link', {name: 'Coffee loop'}).click();
 await expect(page).toHaveURL(/\/activities\/951$/);
 await expect(page.getByRole('heading', {name: 'Coffee loop'})).toBeVisible();
 const timeline = page.getByRole('region', {name: 'Ride timeline'});
 await expect(timeline.getByRole('button', {name: 'Power', exact: true})).toHaveAttribute('aria-pressed', 'true');
 const scrubber = timeline.getByRole('slider', {name: /^Elapsed time/});
 await scrubber.fill('150');
 await expect(scrubber).toHaveAttribute('aria-valuetext', '2:30');
 await expect(timeline.getByText('240 W', {exact: true})).toBeVisible();
 await timeline.getByRole('button', {name: 'Heart rate', exact: true}).click();
 await expect(timeline.getByText('156 bpm', {exact: true})).toHaveCount(0);

 const intervals = page.getByRole('region', {name: 'Planned vs. actual intervals'});
 await expect(intervals.getByText('Tempo workout')).toBeVisible();
 await expect(intervals.getByText('240 W', {exact: true})).toBeVisible();
 await expect(intervals.getByText('100 samples', {exact: true})).toBeVisible();
 await intervals.getByRole('button', {name: '1. Tempo'}).click();
 await expect(page.getByRole('heading', {name: 'Ride timeline'})).toBeFocused();
 await expect(scrubber).toHaveAttribute('min', '150');
 await expect(scrubber).toHaveAttribute('max', '300');
 await timeline.getByRole('button', {name: 'Full ride', exact: true}).click();
 await expect(scrubber).toHaveAttribute('min', '0');
 await expect(scrubber).toHaveAttribute('max', '600');
 expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

function recordedRide(id: number, name: string, extra: Record<string, unknown> = {}) {
 return {
  id, name, source: 'strava', started_at: FIXED_NOW.toISOString(), duration_seconds: 600, distance_km: 5,
  avg_power: 100, normalized_power: 110, avg_hr: 120, avg_cadence: 80, training_load: 20, ...extra,
 };
}

test('shows ride stats, the Strava link, and the way back to Activities @smoke', async ({page}) => {
 const ride = recordedRide(961, 'Dawn tempo', {
  strava_id: 8801, duration_seconds: 3661, distance_km: 40.2, avg_power: 210.4, normalized_power: 228.6,
  avg_hr: null, avg_cadence: 88.6, training_load: 95, elevation_m: 312.2,
  description: 'Windy out and back.\nKept the tempo honest.',
 });
 await stubApi(page, [ride], []);
 await page.route('http://localhost:8000/api/activities/961/', route => route.fulfill({json: ride}));
 await page.route('http://localhost:8000/api/activities/961/timeline/', route => route.fulfill({json: {
  elapsed_seconds: 60, bucket_seconds: 60, series: {power: [{average: 200, low: 190, high: 210}]},
  intervals: [], interval_note: null, workout_name: null,
 }}));
 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/activities');
 await page.getByRole('link', {name: 'Dawn tempo'}).click();
 await expect(page).toHaveURL(/\/activities\/961$/);
 await page.reload();
 await expect(page.getByRole('heading', {name: 'Dawn tempo'})).toBeVisible();

 const summary = page.getByRole('region', {name: 'Dawn tempo'});
 await expect(summary.getByText('Windy out and back.\nKept the tempo honest.')).toBeVisible();
 await expect(stat(summary, 'Distance')).toHaveText('40.2 km');
 await expect(stat(summary, 'Moving time')).toHaveText('1:01:01');
 await expect(stat(summary, 'Average speed')).toHaveText('39.5 km/h');
 await expect(stat(summary, 'Elevation gain')).toHaveText('312 m');
 await expect(stat(summary, 'Normalized power')).toHaveText('229 W');
 await expect(stat(summary, 'Average power')).toHaveText('210 W');
 await expect(stat(summary, 'Average heart rate')).toHaveText('—');
 await expect(stat(summary, 'Average cadence')).toHaveText('89 rpm');
 await expect(stat(summary, 'Training load')).toHaveText('95 TSS');
 const strava = page.getByRole('link', {name: 'View on Strava'});
 await expect(strava).toHaveAttribute('href', 'https://www.strava.com/activities/8801');
 await expect(strava).toHaveAttribute('target', '_blank');
 await expect(page.getByRole('region', {name: 'Planned vs. actual intervals'}).getByText(
  'Link a planned workout from the ride details to compare its intervals.',
 )).toBeVisible();
 await expect(page.getByRole('region', {name: 'Coach feedback'})).toHaveCount(0);

 const analysis = page.locator('.ride-analysis-page');
 await expect(analysis.getByRole('link', {name: 'Activities'})).toBeVisible();
 await analysis.getByRole('link', {name: 'Activities'}).click();
 await expect(page).toHaveURL(/\/activities$/);
 await expect(page.getByRole('link', {name: 'Dawn tempo'})).toBeVisible();
});

test('opens ride analysis from Activities or the calendar and skips other sports @smoke', async ({page}) => {
 const today = weekDates(FIXED_NOW).today;
 const atToday = {started_at: atLocal(today, 8, 0)};
 const run = recordedRide(981, 'Morning run', {sport_type: 'Run', ...atToday});
 const swim = recordedRide(982, 'Pool swim', {sport_type: 'Swim', ...atToday});
 const virtual = recordedRide(983, 'Virtual hills', {sport_type: 'VirtualRide', strava_id: 44, ...atToday});
 const untyped = recordedRide(984, 'No type listed', atToday);
 const ebike = recordedRide(985, '', {sport_type: 'EBikeRide', ...atToday});
 const gravel = recordedRide(986, 'Fire road', {sport_type: 'GravelRide', ...atToday});
 await stubApi(page, [run, swim, virtual, untyped, ebike, gravel], []);
 await page.route('http://localhost:8000/api/activities/983/', route => route.fulfill({json: virtual}));
 await page.route('http://localhost:8000/api/activities/983/timeline/', route => route.fulfill({json: {
  elapsed_seconds: 60, bucket_seconds: 60, series: {power: [{average: 180, low: 170, high: 190}]},
  intervals: [], interval_note: null, workout_name: null,
 }}));
 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/activities');
 await expect(page.getByRole('link', {name: 'Morning run'})).toHaveCount(0);
 await expect(page.getByRole('link', {name: 'Pool swim'})).toHaveCount(0);
 await expect(page.getByText('Morning run', {exact: true})).toBeVisible();
 await expect(page.getByRole('link', {name: 'Virtual hills'})).toHaveAttribute('href', '/activities/983');
 await expect(page.getByRole('link', {name: 'No type listed'})).toHaveAttribute('href', '/activities/984');
 await expect(page.getByRole('link', {name: 'Activity #985'})).toHaveAttribute('href', '/activities/985');
 await expect(page.getByRole('link', {name: 'Fire road'})).toHaveAttribute('href', '/activities/986');

 await page.getByRole('button', {name: 'View ride details: Morning run'}).click();
 const runDialog = page.getByRole('dialog', {name: 'Morning run'});
 await expect(runDialog.getByRole('link', {name: 'Open ride analysis'})).toHaveCount(0);
 await runDialog.getByRole('button', {name: 'Close'}).click();

 await page.getByRole('button', {name: 'View ride details: Virtual hills'}).click();
 await page.getByRole('dialog', {name: 'Virtual hills'}).getByRole('link', {name: 'Open ride analysis'}).click();
 await expect(page).toHaveURL(/\/activities\/983$/);
 const analysis = page.locator('.ride-analysis-page');
 await expect(analysis.getByRole('link', {name: 'Activities'})).toBeVisible();
 await expect(analysis.getByRole('link', {name: 'Calendar'})).toHaveCount(0);
 await analysis.getByRole('link', {name: 'Activities'}).click();
 await expect(page).toHaveURL(/\/activities$/);

 await openCalendar(page);
 await page.getByRole('button', {name: 'Ride details: Morning run'}).click();
 await expect(page.getByRole('dialog', {name: 'Morning run'}).getByRole('link', {name: 'Open ride analysis'})).toHaveCount(0);
 await page.getByRole('button', {name: 'Close'}).click();
 await page.getByRole('button', {name: 'Ride details: Virtual hills'}).click();
 await page.getByRole('dialog', {name: 'Virtual hills'}).getByRole('link', {name: 'Open ride analysis'}).click();
 await expect(page).toHaveURL(/\/activities\/983$/);
 await expect(page.getByRole('heading', {name: 'Virtual hills'})).toBeVisible();
 await expect(analysis.getByRole('link', {name: 'Calendar'})).toBeVisible();
 await analysis.getByRole('link', {name: 'Calendar'}).click();
 await expect(page).toHaveURL(/\/calendar$/);
 await expect(page.getByRole('region', {name: 'Training calendar'})).toBeVisible();
});

test('loads a FIT timeline, zooms to the shortest window, and hides every trace', async ({page}) => {
 const ride = recordedRide(980, 'Garage session', {source: 'fit', strava_id: null, duration_seconds: 80});
 await stubApi(page, [ride], []);
 await page.route('http://localhost:8000/api/activities/980/', route => route.fulfill({json: ride}));
 let posted = 0;
 await page.route('http://localhost:8000/api/activities/980/timeline/', route => {
  posted += 1;
  expect(route.request().method()).toBe('POST');
  const body = route.request().postData() ?? '';
  expect(body).toContain('name="file"');
  expect(body).toContain('filename="garage.fit"');
  expect(body).toContain('not-a-real-fit');
  expect(body).not.toContain('name="source"');
  return route.fulfill({json: {
   elapsed_seconds: 80, bucket_seconds: 10, series: {power: [{average: 200, low: 180, high: 220}]},
   intervals: [], interval_note: null, workout_name: null,
  }});
 });
 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/activities/980');
 const loadFit = page.getByRole('button', {name: 'Load FIT timeline'});
 await expect(loadFit).toBeDisabled();
 expect(posted).toBe(0);
 await page.getByLabel('Original FIT recording').setInputFiles({
  name: 'garage.fit', mimeType: 'application/octet-stream', buffer: Buffer.from('not-a-real-fit'),
 });
 await expect(loadFit).toBeEnabled();
 await loadFit.click();
 await expect.poll(() => posted).toBe(1);

 const timeline = page.getByRole('region', {name: 'Ride timeline'});
 const scrubber = timeline.getByRole('slider', {name: /^Elapsed time/});
 const zoom = timeline.getByRole('button', {name: 'Zoom in', exact: true});
 await expect(timeline.getByText('200 W', {exact: true})).toBeVisible();
 await expect(zoom).toBeEnabled();
 await zoom.click();
 await expect(scrubber).toHaveAttribute('min', '0');
 await expect(scrubber).toHaveAttribute('max', '40');
 await expect(scrubber).toHaveAttribute('aria-valuetext', '0:00');
 await expect(zoom).toBeDisabled();
 await timeline.getByRole('button', {name: 'Full ride', exact: true}).click();
 await expect(scrubber).toHaveAttribute('max', '80');
 await expect(zoom).toBeEnabled();
 await timeline.getByRole('button', {name: 'Power', exact: true}).click();
 await expect(timeline.getByRole('button', {name: 'Power', exact: true})).toHaveAttribute('aria-pressed', 'false');
 await expect(timeline.getByText('Select a metric to show its trace.')).toBeVisible();
 await expect(page.getByText('Link a planned workout from the ride details to compare its intervals.')).toBeVisible();
 await expect(page.getByRole('link', {name: 'View on Strava'})).toHaveCount(0);
});

test('saves a trace selection and a FIT lap, edits them, and removes a saved interval @smoke', async ({page}) => {
 const ride = recordedRide(1980, 'Intervals without a plan', {source: 'fit', strava_id: null, duration_seconds: 300});
 await stubApi(page, [ride], []);
 await page.route('http://localhost:8000/api/activities/1980/', route => route.fulfill({json: ride}));
 await page.route('http://localhost:8000/api/activities/1980/timeline/', route => route.fulfill({json: {
  elapsed_seconds: 300, bucket_seconds: 10,
  series: {power: Array.from({length: 30}, () => ({average: 200, low: 180, high: 220}))},
  intervals: [], workout_name: null, lap_ranges: [{start: 40, end: 90}],
 }}));
 const metrics = {
  power: {average: 200, recorded_seconds: 30},
  heart_rate: {average: 141, recorded_seconds: 25},
  cadence: {average: null, recorded_seconds: 0},
 };
 type Saved = {id: number; name: string; start_seconds: number; end_seconds: number; source: string; metrics: typeof metrics};
 let saved: Saved[] = [];
 const requests: Array<{method: string; name?: string; start?: string; end?: string; source?: string}> = [];
 await page.route(/\/api\/activities\/1980\/recorded-intervals\/(?:\d+\/)?$/, async route => {
  const request = route.request();
  const method = request.method();
  if (method === 'GET') return route.fulfill({json: saved});
  const id = Number(/recorded-intervals\/(\d+)\/$/.exec(request.url())?.[1]);
  if (method === 'DELETE') {
   saved = saved.filter(interval => interval.id !== id);
   return route.fulfill({status: 204});
  }
  const body = request.postData() ?? '';
  const part = (name: string) => new RegExp(`name="${name}"\r?\n\r?\n([^\r\n]*)`).exec(body)?.[1];
  const details = {method, name: part('name'), start: part('start_seconds'), end: part('end_seconds'), source: part('source')};
  requests.push(details);
  if (details.source) expect(body).toContain('filename="intervals.fit"');
  const existing = saved.find(interval => interval.id === id);
  const entry = {
   id: existing?.id ?? saved.length + 1, name: details.name!,
   start_seconds: details.start === undefined ? existing!.start_seconds : Number(details.start),
   end_seconds: details.end === undefined ? existing!.end_seconds : Number(details.end),
   source: details.source ?? existing!.source, metrics,
  };
  saved = [...saved.filter(interval => interval.id !== entry.id), entry];
  return route.fulfill({status: existing ? 200 : 201, json: entry});
 });

 await page.goto(baseURL + '/activities/1980');
 const panel = page.getByRole('region', {name: 'Recorded intervals', exact: true});
 await expect(panel.getByText('Load a ride timeline to add an interval.')).toBeVisible();
 await page.getByLabel('Original FIT recording').setInputFiles({
  name: 'intervals.fit', mimeType: 'application/octet-stream', buffer: Buffer.from('fit'),
 });
 await page.getByRole('button', {name: 'Load FIT timeline'}).click();
 await page.getByRole('button', {name: 'Select interval', exact: true}).click();
 const plot = page.locator('.ride-chart-plot').first();
 await plot.scrollIntoViewIfNeeded();
 const box = await plot.boundingBox();
 expect(box).not.toBeNull();
 const y = box!.y + box!.height / 2;
 // Drag backwards to confirm that the editor orders the boundaries.
 await page.mouse.move(box!.x + 0.4 * box!.width, y);
 await page.mouse.down();
 await page.mouse.move(box!.x + 0.2 * box!.width, y, {steps: 5});
 await page.mouse.up();

 const form = panel.getByRole('form', {name: 'Add recorded interval'});
 await expect(form.getByLabel('Interval start')).toHaveValue('1:00');
 await expect(form.getByLabel('Interval end')).toHaveValue('2:00');
 await form.getByLabel('Interval name').fill('Selected effort');
 await form.getByRole('button', {name: 'Save interval'}).click();
 await expect(panel.getByRole('heading', {name: 'Selected effort'})).toBeVisible();
 expect(requests[0]).toMatchObject({method: 'POST', start: '60', end: '120', source: 'fit'});
 const selection = panel.getByRole('listitem').filter({hasText: 'Selected effort'});
 await expect(selection.getByText('200 W', {exact: true})).toBeVisible();
 await expect(selection.getByText('0:25 recorded', {exact: true})).toBeVisible();

 await panel.getByRole('combobox', {name: 'Start from a recorded lap'}).selectOption('0');
 await expect(form.getByLabel('Interval name')).toHaveValue('Lap 1');
 await expect(form.getByLabel('Interval start')).toHaveValue('0:40');
 await expect(form.getByLabel('Interval end')).toHaveValue('1:30');
 await form.getByRole('button', {name: 'Save interval'}).click();
 await expect(panel.getByRole('heading', {name: 'Lap 1', exact: true})).toBeVisible();
 await panel.getByRole('button', {name: 'Edit Lap 1', exact: true}).click();
 await panel.getByLabel('Interval end').fill('0:30');
 await expect(panel.getByRole('button', {name: 'Save interval'})).toBeDisabled();
 await panel.getByLabel('Interval end').fill('1:20');
 await panel.getByRole('button', {name: 'Save interval'}).click();
 await expect(panel.getByRole('form', {name: 'Edit recorded interval'})).toHaveCount(0);
 expect(requests[2]).toMatchObject({method: 'PATCH', start: '40', end: '80', source: 'fit'});

 await page.reload();
 await expect(panel.getByRole('heading', {name: 'Lap 1', exact: true})).toBeVisible();
 await panel.getByRole('button', {name: 'Edit Lap 1'}).click();
 await expect(panel.getByLabel('Interval end')).toBeDisabled();
 await panel.getByLabel('Interval name').fill('First hill');
 await panel.getByRole('button', {name: 'Save interval'}).click();
 await expect(panel.getByRole('heading', {name: 'First hill'})).toBeVisible();
 expect(requests[3]).toEqual({method: 'PATCH', name: 'First hill', start: undefined, end: undefined, source: undefined});
 await panel.getByRole('button', {name: 'Remove First hill'}).click();
 await panel.getByRole('button', {name: 'Keep interval'}).click();
 await expect(panel.getByRole('heading', {name: 'First hill'})).toBeVisible();
 await panel.getByRole('button', {name: 'Remove First hill'}).click();
 await panel.getByRole('button', {name: 'Remove interval', exact: true}).click();
 await expect(panel.getByRole('heading', {name: 'First hill'})).toHaveCount(0);
 await page.setViewportSize({width: 320, height: 900});
 await expect(panel.getByRole('heading', {name: 'Selected effort'})).toBeVisible();
 expect(await panel.evaluate(element => element.scrollWidth - element.clientWidth)).toBe(0);
});

test('only shows and edits a saved interval on the recording it came from', async ({page}) => {
 const ride = recordedRide(1981, 'Mixed sources', {strava_id: 8810, duration_seconds: 600});
 await stubApi(page, [ride], []);
 await page.route('http://localhost:8000/api/activities/1981/', route => route.fulfill({json: ride}));
 await page.route('http://localhost:8000/api/activities/1981/timeline/', route => route.fulfill({json: {
  elapsed_seconds: 600, bucket_seconds: 10,
  series: {power: Array.from({length: 60}, () => ({average: 200, low: 180, high: 220}))},
  intervals: [], interval_note: null, workout_name: null,
 }}));
 const metrics = {
  power: {average: 200, recorded_seconds: 60},
  heart_rate: {average: null, recorded_seconds: 0},
  cadence: {average: null, recorded_seconds: 0},
 };
 await page.route('http://localhost:8000/api/activities/1981/recorded-intervals/', route => route.fulfill({json: [
  {id: 1, name: 'Strava surge', start_seconds: 120, end_seconds: 180, source: 'strava', metrics},
  {id: 2, name: 'FIT climb', start_seconds: 300, end_seconds: 360, source: 'fit', metrics},
 ]}));

 await page.goto(baseURL + '/activities/1981');
 const timeline = page.getByRole('region', {name: 'Ride timeline'});
 const scrubber = timeline.getByRole('slider', {name: /^Elapsed time/});
 await expect(scrubber).toHaveAttribute('max', '600');
 const panel = page.getByRole('region', {name: 'Recorded intervals', exact: true});
 const strava = panel.getByRole('listitem').filter({hasText: 'Strava surge'});
 const fit = panel.getByRole('listitem').filter({hasText: 'FIT climb'});
 await expect(fit).toBeVisible();
 // A FIT interval's times would point at the wrong samples on the Strava trace.
 await expect(fit.getByRole('button', {name: 'Show on timeline'})).toHaveCount(0);
 await strava.getByRole('button', {name: 'Show on timeline'}).click();
 await expect(page.getByRole('heading', {name: 'Ride timeline'})).toBeFocused();
 await expect(scrubber).toHaveAttribute('min', '120');
 await expect(scrubber).toHaveAttribute('max', '180');

 await panel.getByRole('button', {name: 'Edit FIT climb'}).click();
 const form = panel.getByRole('form', {name: 'Edit recorded interval'});
 await expect(form.getByLabel('Interval start')).toBeDisabled();
 await expect(form.getByLabel('Interval end')).toBeDisabled();
 await expect(form.getByText('Load the original FIT recording to change the start or end.')).toBeVisible();
 await form.getByRole('button', {name: 'Cancel'}).click();
 await panel.getByRole('button', {name: 'Edit Strava surge'}).click();
 await expect(form.getByLabel('Interval end')).toBeEnabled();
 await expect(form.getByText('Use mm:ss or h:mm:ss. The recording ends at 10:00.')).toBeVisible();
});

test('retries intervals that failed to load and keeps the editor open when the server rejects a Strava save', async ({page}) => {
 const ride = recordedRide(1982, 'Strava only', {strava_id: 8820, duration_seconds: 600});
 await stubApi(page, [ride], []);
 await page.route('http://localhost:8000/api/activities/1982/', route => route.fulfill({json: ride}));
 await page.route('http://localhost:8000/api/activities/1982/timeline/', route => route.fulfill({json: {
  elapsed_seconds: 600, bucket_seconds: 10,
  series: {power: Array.from({length: 60}, () => ({average: 200, low: 180, high: 220}))},
  intervals: [], interval_note: null, workout_name: null,
 }}));
 let gets = 0;
 const posts: string[] = [];
 await page.route('http://localhost:8000/api/activities/1982/recorded-intervals/', route => {
  if (route.request().method() === 'GET') {
   gets += 1;
   if (gets === 1) return route.fulfill({status: 500, json: {detail: 'Server unavailable.'}});
   if (gets === 2) return route.fulfill({json: [{id: 1982, name: 'Strava only'}]});
   return route.fulfill({json: []});
  }
  posts.push(route.request().postData() ?? '');
  if (posts.length === 1) {
   return route.fulfill({status: 422, json: {detail: 'Choose an interval that ends before or at the end of the recording.'}});
  }
  return route.fulfill({status: 201, json: {
   id: 7, name: 'Late surge', start_seconds: 60, end_seconds: 120, source: 'strava', metrics: {
    power: {average: 250, recorded_seconds: 60},
    heart_rate: {average: null, recorded_seconds: 0},
    cadence: {average: null, recorded_seconds: 0},
   },
  }});
 });

 await page.goto(baseURL + '/activities/1982');
 const panel = page.getByRole('region', {name: 'Recorded intervals', exact: true});
 await expect(panel.getByRole('alert')).toHaveText('Couldn’t load intervals. Server unavailable.');
 await expect(panel.getByRole('button', {name: 'Add interval'})).toHaveCount(0);
 await panel.getByRole('button', {name: 'Retry intervals'}).click();
 await expect(panel.getByRole('alert')).toHaveText('Couldn’t load intervals. The server returned an unreadable interval list.');
 await expect(page.getByRole('heading', {name: 'Strava only', exact: true})).toBeVisible();
 await panel.getByRole('button', {name: 'Retry intervals'}).click();
 await expect(panel.getByRole('alert')).toHaveCount(0);
 await expect(panel.getByText('Select a range on the trace or add an interval by time.')).toBeVisible();

 await panel.getByRole('button', {name: 'Add interval'}).click();
 const form = panel.getByRole('form', {name: 'Add recorded interval'});
 await form.getByLabel('Interval name').fill('Late surge');
 await form.getByLabel('Interval start').fill('1:00');
 await form.getByLabel('Interval end').fill('2:00');
 await form.getByRole('button', {name: 'Save interval'}).click();
 await expect(panel.getByRole('alert')).toHaveText('Choose an interval that ends before or at the end of the recording.');
 // A rejected save must not throw away what the rider typed.
 await expect(form.getByLabel('Interval name')).toHaveValue('Late surge');
 await expect(form.getByLabel('Interval end')).toHaveValue('2:00');
 await expect(form.getByRole('button', {name: 'Save interval'})).toBeEnabled();

 await form.getByRole('button', {name: 'Save interval'}).click();
 await expect(panel.getByRole('heading', {name: 'Late surge'})).toBeVisible();
 await expect(panel.getByRole('alert')).toHaveCount(0);
 await expect(panel.getByRole('status')).toHaveText('Interval saved.');
 await expect(panel.getByRole('listitem').getByText('250 W', {exact: true})).toBeVisible();
 expect(posts).toHaveLength(2);
 // A Strava interval is analysed from Strava's samples, so no file is uploaded.
 expect(posts[1]).toMatch(/name="source"\r?\n\r?\nstrava/);
 expect(posts[1]).toMatch(/name="start_seconds"\r?\n\r?\n60\r?\n/);
 expect(posts[1]).toMatch(/name="end_seconds"\r?\n\r?\n120\r?\n/);
 expect(posts[1]).not.toContain('filename=');
});

test('retries a ride and a Strava timeline that failed to load', async ({page}) => {
 const ride = recordedRide(970, 'Retry loop', {
  duration_seconds: 120, distance_km: 1, avg_power: null, normalized_power: null, avg_hr: null,
  avg_cadence: null, training_load: null, elevation_m: null,
 });
 await stubApi(page, [ride], []);
 let rideGets = 0;
 await page.route('http://localhost:8000/api/activities/970/', route => {
  rideGets += 1;
  if (rideGets === 1) return route.fulfill({status: 503, json: {detail: 'The server is busy.'}});
  return route.fulfill({json: ride});
 });
 let timelinePosts = 0;
 await page.route('http://localhost:8000/api/activities/970/timeline/', route => {
  expect(route.request().method()).toBe('POST');
  expect(route.request().postData() ?? '').toContain('name="source"');
  timelinePosts += 1;
  if (timelinePosts === 1) {
   return route.fulfill({status: 422, json: {detail: 'Strava did not provide elapsed time samples for this ride.'}});
  }
  return route.fulfill({json: {
   elapsed_seconds: 120, bucket_seconds: 120, series: {power: [{average: 150, low: 140, high: 160}]},
   intervals: [], interval_note: 'This workout has no timed steps.', workout_name: null,
  }});
 });
 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/activities/970');
 await expect(page.getByRole('alert')).toHaveText('The server is busy.');
 await expect(page.getByRole('heading', {name: 'Retry loop'})).toHaveCount(0);
 await page.getByRole('button', {name: 'Try again'}).click();
 await expect(page.getByRole('heading', {name: 'Retry loop'})).toBeVisible();
 const summary = page.getByRole('region', {name: 'Retry loop'});
 await expect(stat(summary, 'Moving time')).toHaveText('2:00');
 await expect(stat(summary, 'Average speed')).toHaveText('30.0 km/h');
 await expect(stat(summary, 'Elevation gain')).toHaveText('—');
 await expect(stat(summary, 'Average power')).toHaveText('—');
 await expect(page.getByRole('alert')).toHaveText('Strava did not provide elapsed time samples for this ride.');
 const reload = page.getByRole('button', {name: 'Load Strava timeline'});
 await reload.click();
 await expect(page.getByRole('alert')).toHaveCount(0);
 await expect(reload).toHaveCount(0);
 await expect(page.getByRole('region', {name: 'Ride timeline'}).getByText('150 W', {exact: true})).toBeVisible();
 await expect(page.getByText('This workout has no timed steps.')).toBeVisible();
 await expect(page.getByText('Link a planned workout from the ride details to compare its intervals.')).toHaveCount(0);
 expect(timelinePosts).toBe(2);
});

test('shows the ride in miles with coach notes and leaves a distance step unzoomed', async ({page}) => {
 const ride = recordedRide(990, 'Hill session', {
  strava_id: 990, duration_seconds: 1800, distance_km: 16, elevation_m: 100,
  coach_feedback: [{id: 3, body: 'Hold the corners.', coach_name: 'Ada'}],
 });
 await stubApi(page, [ride], []);
 await page.route('http://localhost:8000/api/dashboard/', route => route.fulfill({
  json: {...dashboard, athlete: {...dashboard.athlete, distance_unit: 'mi'}},
 }));
 await page.route('http://localhost:8000/api/activities/990/', route => route.fulfill({json: ride}));
 const point = (average: number) => ({average, low: average, high: average});
 await page.route('http://localhost:8000/api/activities/990/timeline/', route => route.fulfill({json: {
  elapsed_seconds: 1800, bucket_seconds: 1800,
  series: {speed: [{average: 10, low: 9, high: 11}], elevation: [point(100)]},
  intervals: [
   {step: {kind: 'work', label: 'Too late', duration: {type: 'time', seconds: 10}, target: {type: 'none'}},
    start_seconds: 1800, actual: {power: null, heart_rate: null, cadence: null}},
   {step: {kind: 'work', label: 'Tempo', duration: {type: 'time', seconds: 30}, target: {type: 'none'}},
    start_seconds: 10, actual: {power: {average: 240, samples: 20}, heart_rate: null, cadence: null}},
   {step: {kind: 'work', label: 'Climb', duration: {type: 'distance', meters: 500}, target: {type: 'none'}},
    start_seconds: 40, actual: {power: null, heart_rate: null, cadence: null}},
  ],
  interval_note: 'Ignored because intervals exist.', workout_name: 'Hill repeats',
 }}));
 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/activities/990');
 const summary = page.getByRole('region', {name: 'Hill session'});
 await expect(stat(summary, 'Distance')).toHaveText('9.9 mi');
 await expect(stat(summary, 'Moving time')).toHaveText('30:00');
 await expect(stat(summary, 'Average speed')).toHaveText('19.9 mph');
 await expect(stat(summary, 'Elevation gain')).toHaveText('328 ft');
 const notes = page.getByRole('region', {name: 'Coach feedback'});
 await expect(notes.getByText('Hold the corners.')).toBeVisible();
 await expect(notes.getByText('Ada', {exact: true})).toBeVisible();

 const timeline = page.getByRole('region', {name: 'Ride timeline'});
 await expect(timeline.getByText('22.4 mph', {exact: true})).toBeVisible();
 await expect(timeline.getByText('328 ft', {exact: true})).toBeVisible();
 const scrubber = timeline.getByRole('slider', {name: /^Elapsed time/});
 await expect(scrubber).toHaveAttribute('max', '1800');
 const intervals = page.getByRole('region', {name: 'Planned vs. actual intervals'});
 await expect(intervals.getByText('Hill repeats')).toBeVisible();
 await expect(intervals.getByText('Ignored because intervals exist.')).toHaveCount(0);
 await expect(intervals.getByRole('button', {name: '3. Climb'})).toHaveCount(0);
 await expect(intervals.getByText('3. Climb', {exact: true})).toBeVisible();
 await intervals.getByRole('button', {name: '1. Too late'}).click();
 await expect(scrubber).toHaveAttribute('min', '0');
 await expect(scrubber).toHaveAttribute('max', '1800');
 await intervals.getByRole('button', {name: '2. Tempo'}).click();
 await expect(page.getByRole('heading', {name: 'Ride timeline'})).toBeFocused();
 await expect(scrubber).toHaveAttribute('min', '10');
 await expect(scrubber).toHaveAttribute('max', '40');
 await expect(intervals.getByText('240 W', {exact: true})).toBeVisible();
});

test('shows a GPS-only route and loads street tiles on request on mobile @smoke', async ({page}) => {
 const ride = {id: 971, name: 'Redwood loop', source: 'strava', started_at: FIXED_NOW.toISOString(),
  duration_seconds: 3000, distance_km: 33, training_load: 60};
 await stubApi(page, [ride], []);
 await page.route('http://localhost:8000/api/activities/971/', route => route.fulfill({json: ride}));
 await page.route('http://localhost:8000/api/activities/971/timeline/', route => route.fulfill({json: {
  elapsed_seconds: 3200, bucket_seconds: 6, series: {}, intervals: [], interval_note: null, workout_name: null,
  route: [[[37.7285, -122.139], [37.7298, -122.144], [37.734, -122.146], [37.741, -122.155]]],
 }}));
 let tiles = 0;
 await page.route('https://tile.openstreetmap.org/**', route => {
  tiles += 1;
  return route.abort();
 });
 await page.setViewportSize({width: 320, height: 800});
 await page.goto(baseURL + '/activities/971');
 const routeMap = page.getByRole('region', {name: 'Route map', exact: true});
 await expect(routeMap.getByRole('region', {name: 'Interactive ride route'})).toBeVisible();
 await expect(routeMap.locator('canvas')).toBeVisible();
 await expect(routeMap.getByText('Start', {exact: true})).toBeVisible();
 await expect(routeMap.getByText('Finish', {exact: true})).toBeVisible();
 expect(tiles).toBe(0);
 await routeMap.getByRole('button', {name: 'Fit route'}).click();
 await routeMap.getByRole('button', {name: 'Street map'}).click();
 await expect.poll(() => tiles).toBeGreaterThan(0);
 await expect(routeMap.getByText('Some street tiles are unavailable.', {exact: false})).toBeVisible();
 await expect(routeMap.getByRole('link', {name: 'OpenStreetMap'})).toBeVisible();
 await expect(routeMap.getByRole('button', {name: 'Street map'})).toHaveAttribute('aria-pressed', 'true');
 await routeMap.getByRole('button', {name: 'Street map'}).click();
 await expect(routeMap.getByRole('button', {name: 'Street map'})).toHaveAttribute('aria-pressed', 'false');
 await expect(routeMap.getByRole('link', {name: 'OpenStreetMap'})).toHaveCount(0);
 await expect(routeMap.getByText('Some street tiles are unavailable.', {exact: false})).toHaveCount(0);
 await expect(routeMap.locator('canvas')).toBeVisible();
 await expect(page.getByText('No sensor samples were recorded for the timeline.')).toBeVisible();
 expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('shows the recorded route beside the ride timeline @smoke', async ({page}) => {
 const ride = recordedRide(973, 'Bay loop', {duration_seconds: 1800, distance_km: 28});
 await stubApi(page, [ride], []);
 await page.route('http://localhost:8000/api/activities/973/', route => route.fulfill({json: ride}));
 await page.route('http://localhost:8000/api/activities/973/timeline/', route => route.fulfill({json: {
  elapsed_seconds: 1800, bucket_seconds: 60,
  series: {power: [{average: 210, low: 180, high: 250}]},
  intervals: [], interval_note: null, workout_name: null,
  route: [
   [[37.8, -122.27], [37.81, -122.28]],
   [[37.84, -122.3], [37.85, -122.31]],
  ],
 }}));
 let tiles = 0;
 await page.route('https://tile.openstreetmap.org/**', route => {
  tiles += 1;
  return route.abort();
 });
 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/activities/973');
 const routeMap = page.getByRole('region', {name: 'Route map', exact: true});
 await expect(routeMap.getByRole('region', {name: 'Interactive ride route'})).toBeVisible();
 await expect(routeMap.locator('canvas')).toBeVisible();
 await expect(routeMap.getByText('Start', {exact: true})).toBeVisible();
 await expect(routeMap.getByText('Finish', {exact: true})).toBeVisible();
 await expect(routeMap.getByRole('button', {name: 'Street map'})).toHaveAttribute('aria-pressed', 'false');
 await expect(routeMap.getByRole('button', {name: 'Fit route'})).toBeVisible();
 expect(tiles).toBe(0);
 await expect(page.getByRole('region', {name: 'Ride timeline'}).getByText('210 W', {exact: true})).toBeVisible();
 await expect(page.getByText('No sensor samples were recorded for the timeline.')).toHaveCount(0);
 await expect(page.getByText('No GPS route is available for this recording.')).toHaveCount(0);
});

test('says when a recording has no drawable GPS route', async ({page}) => {
 const ride = recordedRide(974, 'Indoor spin');
 await stubApi(page, [ride], []);
 await page.route('http://localhost:8000/api/activities/974/', route => route.fulfill({json: ride}));
 await page.route('http://localhost:8000/api/activities/974/timeline/', route => route.fulfill({json: {
  elapsed_seconds: 600, bucket_seconds: 60,
  series: {power: [{average: 160, low: 140, high: 180}]},
  intervals: [], interval_note: null, workout_name: null,
  route: [[[37.7, -122.4]], []],
 }}));
 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/activities/974');
 const routeMap = page.getByRole('region', {name: 'Route map', exact: true});
 await expect(routeMap.getByText('No GPS route is available for this recording.')).toBeVisible();
 await expect(routeMap.getByRole('region', {name: 'Interactive ride route'})).toHaveCount(0);
 await expect(routeMap.getByRole('button', {name: 'Street map'})).toHaveCount(0);
 await expect(routeMap.getByRole('button', {name: 'Fit route'})).toHaveCount(0);
 await expect(page.getByRole('region', {name: 'Ride timeline'}).getByText('160 W', {exact: true})).toBeVisible();
});

test('shows the route after a FIT file loads', async ({page}) => {
 const ride = recordedRide(975, 'Head unit', {source: 'fit', strava_id: null, duration_seconds: 90});
 await stubApi(page, [ride], []);
 await page.route('http://localhost:8000/api/activities/975/', route => route.fulfill({json: ride}));
 let posted = 0;
 await page.route('http://localhost:8000/api/activities/975/timeline/', route => {
  posted += 1;
  expect(route.request().method()).toBe('POST');
  const body = route.request().postData() ?? '';
  expect(body).toContain('filename="head-unit.fit"');
  expect(body).not.toContain('name="source"');
  return route.fulfill({json: {
   elapsed_seconds: 90, bucket_seconds: 30,
   series: {power: [{average: 190, low: 170, high: 210}]},
   intervals: [], interval_note: null, workout_name: null,
   route: [[[37.86, -122.25], [37.87, -122.26], [37.88, -122.24]]],
  }});
 });
 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/activities/975');
 await expect(page.getByText('Load route and timeline from a FIT file')).toBeVisible();
 await expect(page.getByRole('region', {name: 'Route map', exact: true})).toHaveCount(0);
 expect(posted).toBe(0);
 await page.getByLabel('Original FIT recording').setInputFiles({
  name: 'head-unit.fit', mimeType: 'application/octet-stream', buffer: Buffer.from('fit-bytes'),
 });
 await page.getByRole('button', {name: 'Load FIT timeline'}).click();
 await expect(page.getByRole('button', {name: 'Keep this FIT file with the ride'})).toBeVisible();
 await expect(page.getByText('Its timeline then opens without uploading it again, for you and any coach you’ve accepted. Only you can download the file.')).toBeVisible();
 await expect.poll(() => posted).toBe(1);
 const routeMap = page.getByRole('region', {name: 'Route map', exact: true});
 await expect(routeMap.getByRole('region', {name: 'Interactive ride route'})).toBeVisible();
 await expect(routeMap.locator('canvas')).toBeVisible();
 await expect(routeMap.getByText('Start', {exact: true})).toBeVisible();
 await expect(routeMap.getByText('Finish', {exact: true})).toBeVisible();
 await expect(page.getByRole('region', {name: 'Ride timeline'}).getByText('190 W', {exact: true})).toBeVisible();
 await expect(page.getByText('No GPS route is available for this recording.')).toHaveCount(0);
});

test('refits the route canvas when the map grows', async ({page}) => {
 const ride = recordedRide(976, 'Bridge loop');
 await stubApi(page, [ride], []);
 await page.route('http://localhost:8000/api/activities/976/', route => route.fulfill({json: ride}));
 await page.route('http://localhost:8000/api/activities/976/timeline/', route => route.fulfill({json: {
  elapsed_seconds: 400, bucket_seconds: 40, series: {}, intervals: [], interval_note: null, workout_name: null,
  route: [[[37.79, -122.4], [37.8, -122.41], [37.82, -122.39]]],
 }}));
 await page.setViewportSize({width: 1000, height: 800});
 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/activities/976');
 const canvas = page.locator('.ride-map-canvas .leaflet-overlay-pane canvas');
 await expect(canvas).toBeVisible();
 await expect.poll(() => canvas.evaluate(node => Math.round(node.getBoundingClientRect().width))).toBeGreaterThan(400);
 const before = await canvas.evaluate(node => node.getBoundingClientRect().width);
 await page.setViewportSize({width: 1400, height: 900});
 await expect.poll(() => canvas.evaluate(node => node.getBoundingClientRect().width)).toBeGreaterThan(before + 150);
});

test('keeps a route that crosses the date line on one side of the map', async ({page}) => {
 const ride = recordedRide(977, 'Date line');
 await stubApi(page, [ride], []);
 await page.route('http://localhost:8000/api/activities/977/', route => route.fulfill({json: ride}));
 await page.route('http://localhost:8000/api/activities/977/timeline/', route => route.fulfill({json: {
  elapsed_seconds: 200, bucket_seconds: 20, series: {}, intervals: [], interval_note: null, workout_name: null,
  route: [[[0.2, 179.8], [0.3, -179.8]]],
 }}));
 const zooms: number[] = [];
 await page.route('https://tile.openstreetmap.org/**', route => {
  const match = route.request().url().match(/openstreetmap\.org\/(\d+)\//);
  if (match) zooms.push(Number(match[1]));
  return route.abort();
 });
 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/activities/977');
 const routeMap = page.getByRole('region', {name: 'Route map', exact: true});
 await expect(routeMap.locator('canvas')).toBeVisible();
 await routeMap.getByRole('button', {name: 'Street map'}).click();
 await expect.poll(() => zooms.length).toBeGreaterThan(0);
 expect(Math.max(...zooms)).toBeGreaterThanOrEqual(8);
 await expect(routeMap.getByText('Some street tiles are unavailable.', {exact: false})).toBeVisible();
});

test('shows an error when the route map cannot load', async ({page}) => {
 const ride = recordedRide(978, 'Lost map');
 await stubApi(page, [ride], []);
 await page.route('http://localhost:8000/api/activities/978/', route => route.fulfill({json: ride}));
 await page.route('http://localhost:8000/api/activities/978/timeline/', route => route.fulfill({json: {
  elapsed_seconds: 100, bucket_seconds: 10, series: {}, intervals: [], interval_note: null, workout_name: null,
  route: [[[37.7, -122.4], [37.71, -122.41]]],
 }}));
 await page.route(/leaflet\.js/, route => route.abort());
 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/activities/978');
 const routeMap = page.getByRole('region', {name: 'Route map', exact: true});
 await expect(routeMap.getByRole('alert')).toHaveText('The route map could not load.');
 await expect(routeMap.getByText('Loading route map…')).toHaveCount(0);
 await expect(routeMap.getByRole('button', {name: 'Street map'})).toHaveCount(0);
 await expect(routeMap.getByText('No GPS route is available for this recording.')).toHaveCount(0);
});

test('filters cycling distance, indoor and outdoor rides, and races together', async ({page}) => {
 const ride = {started_at: FIXED_NOW.toISOString(), duration_seconds: 3600, source: 'strava', training_load: 30};
 await stubApi(page, [
  {...ride, id: 91, name: 'Virtual race', sport_type: 'VirtualRide', distance_km: 16.09344, is_race: true},
  {...ride, id: 92, name: 'Outdoor race', sport_type: 'GravelRide', distance_km: 32.18688, is_race: true},
  {...ride, id: 93, name: 'Trainer ride', sport_type: 'Ride', distance_km: 16.09344, is_indoor: true},
  {...ride, id: 94, name: 'Morning run', sport_type: 'Run', distance_km: 16.09344, is_race: true},
  {...ride, id: 95, name: 'No distance', sport_type: 'Ride', distance_km: null},
 ], []);
 await page.route('http://localhost:8000/api/dashboard/', route => route.fulfill({
  json: {...dashboard, athlete: {...dashboard.athlete, distance_unit: 'mi'}},
 }));
 await page.setViewportSize({width: 320, height: 800});
 await page.goto(baseURL + '/activities');
 const setting = page.getByRole('combobox', {name: 'Ride setting'});
 const min = page.getByRole('spinbutton', {name: 'Minimum distance (mi)'});
 const max = page.getByRole('spinbutton', {name: 'Maximum distance (mi)'});
 const races = page.getByRole('checkbox', {name: 'Races only'});
 await setting.selectOption('indoor');
 await expect(page.getByRole('heading', {name: 'Activities (2)'})).toBeVisible();
 await races.check();
 await min.fill('10');
 await max.fill('10');
 await expect(page.getByRole('button', {name: 'View ride details: Virtual race'})).toBeVisible();
 await expect(summaryValue(page, 'Total Rides')).toHaveText('1');

 await setting.selectOption('outdoor');
 await expect(page.getByText('No activities match these filters.')).toBeVisible();
 await max.fill('20');
 await expect(page.getByRole('button', {name: 'View ride details: Outdoor race'})).toBeVisible();
 await expect(summaryValue(page, 'Total Load')).toHaveText('30 TSS');

 await max.fill('9');
 await expect(min).toHaveAttribute('aria-invalid', 'true');
 await expect(max).toHaveAttribute('aria-invalid', 'true');
 await expect(page.getByRole('heading', {name: 'Activities (0)'})).toBeVisible();
 await expect(page.getByText('No activities match these filters.')).toBeVisible();
 await expect(page.getByRole('button', {name: 'View ride details: Outdoor race'})).toHaveCount(0);
 await expect(summaryValue(page, 'Total Rides')).toHaveText('0');
 await expect(summaryValue(page, 'Total Load')).toHaveText('0 TSS');
 await page.getByRole('button', {name: 'Clear filters'}).click();
 await expect(page.getByRole('heading', {name: 'Activities (5)'})).toBeVisible();
 await expect(races).not.toBeChecked();
 await expect(min).toHaveValue('');
 const filters = page.getByRole('group', {name: 'Ride filters'});
 expect((await filters.boundingBox())!.width).toBeLessThanOrEqual(320);
});

test('treats a virtual ride as indoor, applies one distance bound, and rejects a negative distance @smoke', async ({page}) => {
 const ride = {started_at: FIXED_NOW.toISOString(), duration_seconds: 3600, source: 'strava', training_load: 10};
 await stubApi(page, [
  {...ride, id: 81, name: 'Virtual false', sport_type: 'VirtualRide', distance_km: 25, is_indoor: false, is_race: false},
  {...ride, id: 82, name: 'Road ride', sport_type: 'Ride', distance_km: 12, is_indoor: false},
  {...ride, id: 83, name: 'Open road', sport_type: 'Ride', distance_km: 30},
  {...ride, id: 84, name: 'Gym climb', sport_type: 'MountainBikeRide', distance_km: 40, is_indoor: true},
  {...ride, id: 85, name: 'Race run', sport_type: 'Run', distance_km: 10, is_race: true},
  {...ride, id: 86, name: 'No distance', sport_type: 'Ride', distance_km: null},
  {...ride, id: 87, name: 'Zero race', sport_type: 'Ride', distance_km: 0, is_race: true},
  {...ride, id: 88, name: 'Twenty', sport_type: 'Ride', distance_km: 20},
 ], []);
 await page.goto(baseURL + '/activities');
 const setting = page.getByRole('combobox', {name: 'Ride setting'});
 const min = page.getByRole('spinbutton', {name: 'Minimum distance (km)'});
 const max = page.getByRole('spinbutton', {name: 'Maximum distance (km)'});
 const races = page.getByRole('checkbox', {name: 'Races only'});
 const details = (name: string) => page.getByRole('button', {name: 'View ride details: ' + name});
 await expect(page.getByRole('heading', {name: 'Activities (8)'})).toBeVisible();

 await setting.selectOption('indoor');
 await expect(page.getByRole('heading', {name: 'Activities (2)'})).toBeVisible();
 await expect(details('Virtual false')).toBeVisible();
 await expect(details('Gym climb')).toBeVisible();
 await expect(details('Road ride')).toHaveCount(0);
 await expect(details('Open road')).toHaveCount(0);

 await setting.selectOption('outdoor');
 await expect(page.getByRole('heading', {name: 'Activities (5)'})).toBeVisible();
 await expect(details('Virtual false')).toHaveCount(0);
 await expect(details('Gym climb')).toHaveCount(0);
 await expect(details('Race run')).toHaveCount(0);
 await expect(details('No distance')).toBeVisible();
 await expect(details('Zero race')).toBeVisible();
 await expect(details('Road ride')).toBeVisible();

 await setting.selectOption('');
 await races.check();
 await expect(page.getByRole('heading', {name: 'Activities (1)'})).toBeVisible();
 await expect(details('Zero race')).toBeVisible();
 await expect(details('Race run')).toHaveCount(0);
 await expect(details('Road ride')).toHaveCount(0);

 await races.uncheck();
 await min.fill('20');
 await expect(page.getByRole('heading', {name: 'Activities (4)'})).toBeVisible();
 await expect(details('Twenty')).toBeVisible();
 await expect(details('Virtual false')).toBeVisible();
 await expect(details('Gym climb')).toBeVisible();
 await expect(details('Open road')).toBeVisible();
 await expect(details('Road ride')).toHaveCount(0);
 await expect(details('No distance')).toHaveCount(0);
 await expect(details('Race run')).toHaveCount(0);
 await expect(summaryValue(page, 'Total Distance')).toHaveText('115 km');

 await min.fill('');
 await max.fill('12');
 await expect(page.getByRole('heading', {name: 'Activities (2)'})).toBeVisible();
 await expect(details('Road ride')).toBeVisible();
 await expect(details('Zero race')).toBeVisible();
 await expect(details('Twenty')).toHaveCount(0);
 await expect(details('Race run')).toHaveCount(0);

 await min.fill('-1');
 const distanceError = page.getByRole('status');
 await expect(distanceError).toHaveText('Enter nonnegative distances with the minimum at or below the maximum.');
 await expect(min).toHaveAttribute('aria-invalid', 'true');
 await expect(max).toHaveAttribute('aria-invalid', 'true');
 await expect(min).toHaveAttribute('aria-describedby', 'ride-distance-error');
 await expect(max).toHaveAttribute('aria-describedby', 'ride-distance-error');
 await expect(details('Zero race')).toHaveCount(0);
 await expect(page.getByRole('heading', {name: 'Activities (0)'})).toBeVisible();
 await expect(summaryValue(page, 'Total Rides')).toHaveText('0');

 await min.fill('0');
 await max.fill('');
 await expect(distanceError).toHaveCount(0);
 await expect(min).toHaveAttribute('aria-invalid', 'false');
 await expect(page.getByRole('heading', {name: 'Activities (6)'})).toBeVisible();
 await expect(details('Zero race')).toBeVisible();
 await expect(details('No distance')).toHaveCount(0);
 await expect(details('Race run')).toHaveCount(0);

 await page.getByRole('button', {name: 'Clear filters'}).click();
 await expect(page.getByRole('heading', {name: 'Activities (8)'})).toBeVisible();
 await expect(setting).toHaveValue('');
 await expect(min).toHaveValue('');
 await expect(max).toHaveValue('');
 await expect(races).not.toBeChecked();
 await expect(page.getByRole('button', {name: 'Clear filters'})).toHaveCount(0);
});

test('returns to the first page when a ride distance filter changes', async ({page}) => {
 const ride = {
  started_at: FIXED_NOW.toISOString(), duration_seconds: 3600, source: 'strava', training_load: 10,
  sport_type: 'Ride', distance_km: 30,
 };
 await stubApi(page, Array.from({length: 21}, (_, index) => ({
  ...ride, id: 200 + index, name: `Loop ${index + 1}`,
 })), []);
 await page.goto(baseURL + '/activities');
 const log = page.getByRole('region', {name: /^Activities \(/});
 await log.getByRole('button', {name: 'Next'}).click();
 await expect(log.getByText('Showing 21–21 of 21')).toBeVisible();
 await page.getByRole('spinbutton', {name: 'Minimum distance (km)'}).fill('10');
 await expect(log.getByText('Showing 1–20 of 21')).toBeVisible();
 await expect(log.getByText('Page 1 of 2')).toBeVisible();
});

test('returns to the first page when ride setting, races, or maximum distance change', async ({page}) => {
 const ride = {
  started_at: FIXED_NOW.toISOString(), duration_seconds: 3600, source: 'strava', training_load: 10,
  sport_type: 'Ride', distance_km: 30, is_indoor: true, is_race: true,
 };
 await stubApi(page, Array.from({length: 25}, (_, index) => ({
  ...ride, id: 300 + index, name: `Loop ${index + 1}`,
 })), []);
 await page.goto(baseURL + '/activities');
 const log = page.getByRole('region', {name: /^Activities \(/});
 const firstPage = log.getByText('Showing 1–20 of 25');
 await log.getByRole('button', {name: 'Next'}).click();
 await expect(log.getByText('Showing 21–25 of 25')).toBeVisible();
 await expect(log.getByText('Page 2 of 2')).toBeVisible();

 await page.getByRole('combobox', {name: 'Ride setting'}).selectOption('indoor');
 await expect(firstPage).toBeVisible();
 await expect(log.getByText('Page 1 of 2')).toBeVisible();

 await log.getByRole('button', {name: 'Next'}).click();
 await expect(log.getByText('Page 2 of 2')).toBeVisible();
 await page.getByRole('combobox', {name: 'Ride setting'}).selectOption('');
 await expect(firstPage).toBeVisible();

 await log.getByRole('button', {name: 'Next'}).click();
 await expect(log.getByText('Page 2 of 2')).toBeVisible();
 await page.getByRole('checkbox', {name: 'Races only'}).check();
 await expect(firstPage).toBeVisible();

 await log.getByRole('button', {name: 'Next'}).click();
 await expect(log.getByText('Page 2 of 2')).toBeVisible();
 await page.getByRole('spinbutton', {name: 'Maximum distance (km)'}).fill('40');
 await expect(firstPage).toBeVisible();

 await log.getByRole('button', {name: 'Next'}).click();
 await expect(log.getByText('Page 2 of 2')).toBeVisible();
 await page.getByRole('button', {name: 'Clear filters'}).click();
 await expect(firstPage).toBeVisible();
 await expect(page.getByRole('combobox', {name: 'Ride setting'})).toHaveValue('');
 await expect(page.getByRole('checkbox', {name: 'Races only'})).not.toBeChecked();
 await expect(page.getByRole('spinbutton', {name: 'Maximum distance (km)'})).toHaveValue('');
});

test('saves miles and pounds in the profile and shows converted distances in Activities @smoke', async ({page}) => {
 await stubApi(page, [{
  id: 801, name: 'Ten Mile Ride', started_at: FIXED_NOW.toISOString(), duration_seconds: 3600,
  source: 'fit', distance_km: 16.09344, training_load: 40,
 }], []);
 await page.route('http://localhost:8000/api/my-coaches/', route => route.fulfill({json: {invitations: [], coaches: []}}));
 let profile = {...dashboard.athlete, weight_kg: 75, weight_unit: 'kg', distance_unit: 'km'};
 await page.route('http://localhost:8000/api/athletes/**', async route => {
  if (route.request().method() === 'PATCH') {
   const update = route.request().postDataJSON();
   expect(update.distance_unit).toBe('mi');
   expect(update.weight_unit).toBe('lb');
   expect(update.weight_kg).toBeCloseTo(81.6466266, 6);
   profile = {...profile, ...update};
  }
  await route.fulfill({json: route.request().url().endsWith('/athletes/') ? [profile] : profile});
 });
 await page.route('http://localhost:8000/api/dashboard/', route => route.fulfill({json: {...dashboard, athlete: profile}}));

 await page.goto(baseURL + '/profile');
 const units = page.getByLabel('Distance units');
 await expect(units).toHaveValue('km');
 await units.selectOption('mi');
 const weightUnits = page.getByLabel('Weight units');
 await expect(page.getByLabel('Weight (kg)')).toHaveValue('75');
 await weightUnits.selectOption('lb');
 await expect(page.getByLabel('Weight (lb)')).toHaveValue('165.35');
 await page.getByLabel('Weight (lb)').fill('180');
 await page.getByRole('button', {name: 'Save changes'}).click();
 await expect(page.getByText('Your profile has been saved.')).toBeVisible();
 await page.reload();
 await expect(units).toHaveValue('mi');
 await expect(weightUnits).toHaveValue('lb');
 await expect(page.getByLabel('Weight (lb)')).toHaveValue('180');
 await weightUnits.selectOption('kg');
 await expect(page.getByLabel('Weight (kg)')).toHaveValue('81.65');

 await page.goto(baseURL + '/activities');
 const summary = page.getByRole('region', {name: 'Activity summary'});
 const list = page.getByRole('region', {name: 'Activities (1)'});
 await expect(summary.getByText('10 mi', {exact: true})).toBeVisible();
 await expect(list.getByText(/• 10 mi$/)).toBeVisible();
 expect(await summary.evaluate(element => element.getBoundingClientRect().bottom))
  .toBeLessThan(await list.evaluate(element => element.getBoundingClientRect().top));
 await page.getByRole('button', {name: 'View ride details: Ten Mile Ride'}).click();
 await expect(stat(page.getByRole('dialog'), 'Distance')).toHaveText('10.0 mi');
});

test('rounds a stored kilogram in the profile and category @smoke', async ({page}) => {
 await stubApi(page, [], []);
 await page.route('http://localhost:8000/api/my-coaches/', route => route.fulfill({json: {invitations: [], coaches: []}}));
 const estimate = {category: '3', watts_per_kg: 3.3, reason: '', bands: []};
 let profile: {
  id?: number; name: string; ftp: number; weekly_hours: number; primary_goal: string; role?: string;
  weight_kg: number | null; weight_unit?: 'kg' | 'lb'; distance_unit: 'km';
  category_estimate: typeof estimate;
 } = {...dashboard.athlete, weight_kg: 81.6466266, weight_unit: 'kg', distance_unit: 'km', category_estimate: estimate};
 await page.route('http://localhost:8000/api/athletes/**', async route => {
  if (route.request().method() === 'PATCH') {
   const update = route.request().postDataJSON();
   expect(update.weight_unit).toBe('lb');
   expect(update.weight_kg).toBeCloseTo(81.6466266, 6);
   expect(update.distance_unit).toBe('km');
   profile = {...profile, ...update};
  }
  await route.fulfill({json: route.request().url().endsWith('/athletes/') ? [profile] : profile});
 });

 await page.goto(baseURL + '/profile');
 const category = page.locator('section.estimated-category p').first();
 await expect(page.getByLabel('Weight (kg)')).toHaveValue('81.65');
 await expect(category).toHaveText('3.3 W/kg · 250 W FTP / 81.65 kg');
 await expect(page.getByText('81.6466266')).toHaveCount(0);

 await page.getByLabel('Weight units').selectOption('lb');
 await expect(page.getByLabel('Weight (lb)')).toHaveValue('180');
 await expect(category).toHaveText('3.3 W/kg · 250 W FTP / 81.65 kg');
 await page.getByRole('button', {name: 'Save changes'}).click();
 await expect(page.getByText('Your profile has been saved.')).toBeVisible();
 await expect(category).toHaveText('3.3 W/kg · 250 W FTP / 180 lb');

 profile = {...profile, weight_kg: null, weight_unit: undefined};
 await page.reload();
 await expect(page.getByLabel('Weight units')).toHaveValue('kg');
 await expect(page.getByLabel('Weight (kg)')).toHaveValue('');
 await expect(category).toHaveText('3.3 W/kg · 250 W FTP / —');
});

test('shows W′ and aerobic drift on a ride and opens the measured steady stretch @smoke', async ({page}) => {
 const ride = {id: 992, source: 'strava', strava_id: 3, name: 'Steady gear race', is_race: true,
  started_at: FIXED_NOW.toISOString(), duration_seconds: 4800, distance_km: 40, training_load: 80};
 await stubApi(page, [ride], []);
 await page.route('http://localhost:8000/api/activities/992/', route => route.fulfill({json: ride}));
 await page.route('http://localhost:8000/api/activities/992/timeline/', route => route.fulfill({json: {
  elapsed_seconds: 4800, bucket_seconds: 1200,
  series: {power: Array.from({length: 4}, () => ({average: 190, low: 170, high: 220}))},
  intervals: [], best_efforts: {}, workout_name: null,
  aerobic_decoupling: {percent: 6.7, start_seconds: 600, duration_seconds: 3600, first_hr: 140, second_hr: 150},
  w_prime_balance: {capacity_kj: 18, cp_watts: 240, minimum_kj: 9, buckets: [17, 12, 9, null]},
 }}));
 await page.goto(baseURL + '/activities/992');
 const balance = page.getByRole('region', {name: 'Estimated W′ balance'});
 await expect(balance).toContainText('Lowest balance 9 kJ · Starting capacity 18 kJ');
 await expect(balance).toContainText('Gaps in the power recording leave gaps in the estimate.');
 await expect(balance.locator('canvas')).toHaveAttribute('aria-hidden', 'true');
 await expect(page.getByText(/W′ balance needs a critical power estimate/)).toHaveCount(0);
 await expect(page.getByText('No W′ balance for this ride: it needs power from a power meter or smart trainer.')).toHaveCount(0);
 await expect(page.getByText('Recorded power did not go above critical power, so no W′ was used.')).toHaveCount(0);
 const drift = page.getByRole('region', {name: 'Aerobic decoupling'});
 await expect(drift).toContainText('6.7%');
 await expect(drift).toContainText('Heart rate 140 → 150 bpm');
 await drift.getByRole('button', {name: 'Show steady stretch · 1:00:00'}).click();
 await expect(page.getByRole('heading', {name: 'Ride timeline'})).toBeFocused();
 const elapsed = page.getByRole('slider', {name: 'Elapsed time'});
 await expect(elapsed).toHaveAttribute('min', '600');
 await expect(elapsed).toHaveAttribute('max', '4200');
});

test('explains missing W′ balance and shows falling aerobic drift as a negative percent @smoke', async ({page}) => {
 const ride = (id: number, name: string) => ({
  id, source: 'strava', strava_id: id, name, is_race: false,
  started_at: FIXED_NOW.toISOString(), duration_seconds: 4800, distance_km: 40, training_load: 80,
 });
 const needsFit = /W′ balance needs a critical power estimate fitted from hard efforts/;
 const needsPower = 'No W′ balance for this ride: it needs power from a power meter or smart trainer.';
 const stayedBelowCp = 'Recorded power did not go above critical power, so no W′ was used.';
 const powerSeries = {power: Array.from({length: 4}, () => ({average: 190, low: 170, high: 220}))};
 let balanceReason: string | null = 'no_cp_fit';
 let sendReason = true;
 let sendPower = true;
 const timeline = {
  elapsed_seconds: 4800, bucket_seconds: 1200,
  series: powerSeries,
  intervals: [], best_efforts: {}, workout_name: null,
 };
 await stubApi(page, [ride(993, 'Easy spin'), ride(994, 'Fading spin')], []);
 await page.route('http://localhost:8000/api/activities/993/', route => route.fulfill({json: ride(993, 'Easy spin')}));
 await page.route('http://localhost:8000/api/activities/993/timeline/', route => route.fulfill({json: {
  ...timeline,
  series: sendPower ? powerSeries : {},
  aerobic_decoupling: null,
  w_prime_balance: null,
  ...(sendReason ? {w_prime_balance_reason: balanceReason} : {}),
 }}));
 await page.route('http://localhost:8000/api/activities/994/', route => route.fulfill({json: ride(994, 'Fading spin')}));
 await page.route('http://localhost:8000/api/activities/994/timeline/', route => route.fulfill({json: {
  ...timeline,
  aerobic_decoupling: {percent: -2.5, start_seconds: 600, duration_seconds: 3600, first_hr: 150, second_hr: 142},
 }}));

 await page.goto(baseURL + '/activities/993');
 await expect(page.getByRole('heading', {name: 'Best efforts'})).toBeVisible();
 await expect(page.getByRole('region', {name: 'Aerobic decoupling'})).toHaveCount(0);
 await expect(page.getByRole('region', {name: 'Estimated W′ balance'})).toHaveCount(0);

 await expect(page.getByText(needsFit)).toBeVisible();
 await expect(page.getByRole('link', {name: 'Training analysis'})).toHaveAttribute('href', '/performance/analysis');
 await expect(page.getByText(needsPower)).toHaveCount(0);
 await expect(page.getByText(stayedBelowCp)).toHaveCount(0);

 balanceReason = 'never_above_cp';
 await page.reload();
 await expect(page.getByText(stayedBelowCp)).toBeVisible();
 await expect(page.getByText(needsFit)).toHaveCount(0);
 await expect(page.getByText(needsPower)).toHaveCount(0);
 await expect(page.getByRole('link', {name: 'Training analysis'})).toHaveCount(0);

 balanceReason = 'no_power';
 await page.reload();
 await expect(page.getByText(needsPower)).toBeVisible();
 await expect(page.getByText(needsFit)).toHaveCount(0);
 await expect(page.getByText(stayedBelowCp)).toHaveCount(0);
 await expect(page.getByRole('link', {name: 'Training analysis'})).toHaveCount(0);

 // An older timeline omits the reason. No power samples still means a missing meter.
 sendReason = false;
 sendPower = false;
 await page.reload();
 await expect(page.getByText('No sensor samples were recorded for the timeline.')).toBeVisible();
 await expect(page.getByText(needsPower)).toBeVisible();
 await expect(page.getByText(needsFit)).toHaveCount(0);
 await expect(page.getByText(stayedBelowCp)).toHaveCount(0);
 await expect(page.getByRole('link', {name: 'Training analysis'})).toHaveCount(0);

 await page.goto(baseURL + '/activities/994');
 const drift = page.getByRole('region', {name: 'Aerobic decoupling'});
 await expect(drift).toContainText('-2.5%');
 await expect(drift).toContainText('Heart rate 150 → 142 bpm');
 await expect(page.getByRole('region', {name: 'Estimated W′ balance'})).toHaveCount(0);
 // Power was recorded and no reason was sent, so the page does not invent one.
 await expect(page.getByText(needsFit)).toHaveCount(0);
 await expect(page.getByText(needsPower)).toHaveCount(0);
 await expect(page.getByText(stayedBelowCp)).toHaveCount(0);
 await expect(page.getByRole('link', {name: 'Training analysis'})).toHaveCount(0);
});

test('shows ride highlights above the timeline and counts recorded zones on mobile @smoke', async ({page}) => {
 await page.setViewportSize({width: 360, height: 820});
 const highlight = {metric: 'power', seconds: 300, value: 330, previous_value: 312, kind: 'best',
  scope: 'all_time', start_seconds: null};
 const ride = {id: 994, source: 'strava', strava_id: 9, name: 'Ridge race', started_at: FIXED_NOW.toISOString(),
  duration_seconds: 1800, distance_km: 22, training_load: 70, highlights: [highlight]};
 await stubApi(page, [ride], []);
 await page.route('http://localhost:8000/api/activities/994/', route => route.fulfill({json: ride}));
 let release = () => {};
 const gate = new Promise<void>(resolve => { release = resolve; });
 await page.route('http://localhost:8000/api/activities/994/timeline/', async route => {
  await gate;
  await route.fulfill({json: {
   elapsed_seconds: 1800, bucket_seconds: 450, series: {power: [{average: 220, low: 140, high: 340}]},
   intervals: [], best_efforts: {}, workout_name: null, highlights: [{...highlight, start_seconds: 600}],
   time_in_zones: {
    power: {zones: [{zone: 'Z1 Recovery', min: 0, max: 137, seconds: 300},
     {zone: 'Z2 Endurance', min: 137, max: 187, seconds: 900}], recorded_seconds: 1200, outside_seconds: 0,
     basis: 'Confirmed FTP of 250 W'},
    heart_rate: {zones: [], recorded_seconds: 1200, outside_seconds: 1200, basis: null,
     bpm_seconds: {98: 100, 130: 200, 150: 250, 172: 650}},
   },
  }});
 });

 await page.goto(baseURL + '/activities/994');
 const highlights = page.getByRole('region', {name: 'Ride highlights'});
 await expect(highlights.getByText('New all-time best', {exact: true})).toBeVisible();
 await expect(highlights.getByText('+18 W vs. 312 W')).toBeVisible();
 await expect(highlights.getByRole('button', {name: /show.*effort on timeline/i})).toHaveCount(0);

 release();
 await highlights.getByRole('button', {name: /show.*effort on timeline/i}).click();
 await expect(page.getByRole('heading', {name: 'Ride timeline'})).toBeFocused();
 const power = page.getByRole('region', {name: 'Power zones'});
 await expect(power.getByText('75%', {exact: true})).toBeVisible();
 await expect(power.getByText('20:00 recorded', {exact: false})).toBeVisible();

 const hr = page.getByRole('region', {name: 'Heart-rate zones'});
 await hr.getByRole('spinbutton', {name: 'Maximum heart rate (bpm)'}).fill('180');
 await hr.getByRole('button', {name: 'Estimate zones'}).click();
 await expect(hr.getByText('Estimated from a maximum heart rate of 180 bpm', {exact: false})).toBeVisible();
 await expect(hr.getByRole('listitem').filter({hasText: 'Z5'})).toContainText('54.2%');
 expect(await page.getByRole('main').evaluate(element => element.scrollWidth - element.clientWidth)).toBe(0);
});

test('shows planned targets and coverage, then applies a 1:30 workout start @smoke', async ({page}) => {
 const ride = {id: 1051, source: 'strava', strava_id: 1051, name: 'Sweet spot', started_at: FIXED_NOW.toISOString(),
  duration_seconds: 1800, distance_km: 22, training_load: 70};
 const point = {average: 220, low: 180, high: 260};
 const interval = {
  step: {kind: 'work', label: 'Tempo', duration: {type: 'time', seconds: 200}, target: {type: 'none'}},
  start_seconds: 0,
  actual: {power: {average: 240, samples: 80}, heart_rate: null, cadence: null},
  recorded_seconds: {power: 100, heart_rate: 0, cadence: 0},
  target_bands: {power: {low: 200, high: 250}},
  target_time: {power: {status: 'recorded', below_seconds: 18, within_seconds: 60, above_seconds: 22}},
 };
 const timeline = (workoutStart: number) => ({
  elapsed_seconds: 600, bucket_seconds: 150, series: {power: [point]},
  intervals: [{...interval, start_seconds: workoutStart, target_time: workoutStart
   ? {power: {status: 'recorded', below_seconds: 14, within_seconds: 75, above_seconds: 11}}
   : interval.target_time}],
  best_efforts: {}, workout_name: 'Sweet spot repeats', workout_start_seconds: workoutStart, lap_starts: [90, 210],
 });
 await stubApi(page, [ride], []);
 await page.route('http://localhost:8000/api/activities/1051/', route => route.fulfill({json: ride}));
 let submitted: string | null = null;
 await page.route('http://localhost:8000/api/activities/1051/timeline/', route => {
  expect(route.request().method()).toBe('POST');
  const body = route.request().postData() ?? '';
  const start = /name="workout_start_seconds"\r?\n\r?\n(\d+)/.exec(body)?.[1] ?? null;
  if (start !== null) submitted = start;
  return route.fulfill({json: timeline(start === null ? 0 : Number(start))});
 });

 await page.goto(baseURL + '/activities/1051');
 await expect(page.getByRole('region', {name: 'Ride timeline'}).getByText('Planned targets', {exact: true})).toBeVisible();
 const intervals = page.getByRole('region', {name: 'Planned vs. actual intervals'});
 await expect(intervals.getByText('50% coverage', {exact: true})).toBeVisible();
 await expect(intervals.getByText('80 samples')).toHaveCount(0);
 await expect(intervals.getByText('1:40 recorded', {exact: true})).toBeVisible();
 await expect(intervals.locator('dd')).toHaveText(['18 s', '1:00', '22 s']);
 await expect(intervals.getByText('Workout starts at 0:00 in this recording.')).toBeVisible();
 const laps = intervals.getByRole('combobox', {name: 'Start from a recorded lap'});
 await expect(laps.locator('option')).toHaveText(['Choose a lap', 'Lap 1 · 1:30', 'Lap 2 · 3:30']);
 await laps.selectOption('90');
 await expect(intervals.getByRole('textbox', {name: 'Workout start time'})).toHaveValue('1:30');
 await intervals.getByRole('button', {name: 'Apply start'}).click();
 await expect.poll(() => submitted).toBe('90');
 await expect(intervals.getByText('Workout starts at 1:30 in this recording.')).toBeVisible();
 await expect(intervals.getByRole('textbox', {name: 'Workout start time'})).toHaveValue('1:30');
 await expect(intervals.locator('dd')).toHaveText(['14 s', '1:15', '11 s']);
});

test('calls a best "since" the first ride after unanalysed ones and explains it only when one is shown', async ({page}) => {
 const since = '2026-10-24';
 const best = {metric: 'power', seconds: 1, value: 782, previous_value: 338, kind: 'best', scope: 'all_time',
  start_seconds: null, partial: true, since, unanalysed_rides: 1447};
 const recent = {metric: 'cadence', seconds: 5, value: 109.6, previous_value: 112.8, kind: 'near', scope: 'recent',
  start_seconds: null, unanalysed_rides: 1447};
 const rides = [
  {id: 997, source: 'strava', strava_id: 12, name: 'Tempo', started_at: FIXED_NOW.toISOString(),
   duration_seconds: 3600, distance_km: 40, training_load: 90, highlights: [best, recent]},
  {id: 998, source: 'strava', strava_id: 13, name: 'Spin', started_at: FIXED_NOW.toISOString(),
   duration_seconds: 3600, distance_km: 30, training_load: 40, highlights: [recent]},
 ];
 await stubApi(page, rides, []);
 for (const ride of rides) {
  await page.route(`http://localhost:8000/api/activities/${ride.id}/`, route => route.fulfill({json: ride}));
  await page.route(`http://localhost:8000/api/activities/${ride.id}/timeline/`, route => route.fulfill({status: 404, json: {detail: 'No stream.'}}));
 }
 await page.goto(baseURL + '/activities/997');
 const region = page.getByRole('region', {name: 'Ride highlights'});
 // A calendar day, shown as that day in any time zone.
 const date = 'Oct 24, 2026';
 await expect(region.getByText(`New best since ${date}`, {exact: true})).toBeVisible();
 await expect(region.getByRole('heading', {name: `New best since ${date}: 1 s power, 782 W`})).toBeVisible();
 await expect(region.getByText('Near 90-day best', {exact: true})).toBeVisible();
 await expect(region.getByText('all-time', {exact: false})).toHaveCount(0);
 await expect(region.getByText("1,447 earlier rides haven't been analysed yet", {exact: false})).toBeVisible();

 // A whole 90-day best needs no caveat, even while older rides wait to be analysed.
 await page.goto(baseURL + '/activities/998');
 await expect(region.getByText('Near 90-day best', {exact: true})).toBeVisible();
 await expect(region.getByText('analysed', {exact: false})).toHaveCount(0);
});

test('shows near and matched efforts, including ones past the first three @smoke', async ({page}) => {
 const highlights = [
  {metric: 'power', seconds: 5, value: 900, previous_value: 850, kind: 'best', scope: 'all_time', start_seconds: 10},
  {metric: 'cadence', seconds: 60, value: 110, previous_value: 102, kind: 'best', scope: 'recent', start_seconds: 120},
  {metric: 'power', seconds: 300, value: 320, previous_value: 320, kind: 'tied', scope: 'all_time', start_seconds: null},
  {metric: 'cadence', seconds: 30, value: 97, previous_value: 100, kind: 'near', scope: 'recent', start_seconds: 400},
 ];
 const ride = {id: 995, source: 'strava', strava_id: 995, name: 'Chase group', started_at: FIXED_NOW.toISOString(),
  duration_seconds: 1800, distance_km: 30, training_load: 55, highlights};
 await stubApi(page, [ride], []);
 await page.route('http://localhost:8000/api/activities/995/', route => route.fulfill({json: ride}));
 await page.route('http://localhost:8000/api/activities/995/timeline/', route => route.fulfill({json: {
  elapsed_seconds: 1800, bucket_seconds: 30, series: {power: [{average: 200, low: 150, high: 900}]},
  intervals: [], best_efforts: {}, workout_name: null, highlights,
 }}));

 await page.goto(baseURL + '/activities/995');
 const section = page.getByRole('region', {name: 'Ride highlights'});
 await expect(section.getByText('New all-time best', {exact: true})).toBeVisible();
 await expect(section.getByText('5 s power', {exact: true})).toBeVisible();
 await expect(section.getByText('+50 W vs. 850 W')).toBeVisible();
 await expect(section.getByText('New 90-day best', {exact: true})).toBeVisible();
 await expect(section.getByText('1 min cadence', {exact: true})).toBeVisible();
 await expect(section.getByText('+8 rpm vs. 102 rpm')).toBeVisible();
 const matched = section.getByRole('listitem').filter({hasText: 'Matched all-time best'});
 await expect(matched).toBeVisible();
 await expect(matched).toContainText('0 W vs. 320 W');
 await expect(matched.getByRole('button')).toHaveCount(0);
 await expect(section.getByText('Near 90-day best', {exact: true})).toBeHidden();
 await expect(section.getByText('A near best is within 3% of the previous best.')).toBeVisible();
 const highlightsBox = await section.boundingBox();
 const timelineBox = await page.getByRole('heading', {name: 'Ride timeline'}).boundingBox();
 expect(highlightsBox && timelineBox && highlightsBox.y < timelineBox.y).toBe(true);

 await section.getByText('Show 1 more', {exact: true}).click();
 const near = section.getByRole('listitem').filter({hasText: 'Near 90-day best'});
 await expect(near).toBeVisible();
 await expect(near).toContainText('30 s cadence');
 await expect(near).toContainText('-3 rpm vs. 100 rpm');

 const elapsed = page.getByRole('slider', {name: 'Elapsed time'});
 await expect(elapsed).toHaveAttribute('min', '0');
 await expect(elapsed).toHaveAttribute('max', '1800');
 await section.getByRole('button', {name: 'Show 1 min cadence effort on timeline'}).click();
 await expect(page.getByRole('heading', {name: 'Ride timeline'})).toBeFocused();
 await expect(elapsed).toHaveAttribute('min', '120');
 await expect(elapsed).toHaveAttribute('max', '180');
});

test('keeps activity highlights when a timeline omits them and drops them when the timeline sends none', async ({page}) => {
 const highlight = {metric: 'power', seconds: 60, value: 400, previous_value: 380, kind: 'best',
  scope: 'all_time', start_seconds: null};
 const ride = (id: number) => ({
  id, source: 'strava', strava_id: id, name: `Spin ${id}`, started_at: FIXED_NOW.toISOString(),
  duration_seconds: 1200, distance_km: 18, training_load: 30, highlights: [highlight],
 });
 const timeline = {
  elapsed_seconds: 1200, bucket_seconds: 60, series: {power: [{average: 180, low: 100, high: 400}]},
  intervals: [], best_efforts: {}, workout_name: null,
 };
 await stubApi(page, [ride(996), ride(997)], []);
 await page.route('http://localhost:8000/api/activities/996/', route => route.fulfill({json: ride(996)}));
 await page.route('http://localhost:8000/api/activities/996/timeline/', route => route.fulfill({json: timeline}));
 await page.route('http://localhost:8000/api/activities/997/', route => route.fulfill({json: ride(997)}));
 await page.route('http://localhost:8000/api/activities/997/timeline/', route => route.fulfill({json: {
  ...timeline, highlights: [],
 }}));

 await page.goto(baseURL + '/activities/996');
 await expect(page.getByRole('heading', {name: 'Best efforts'})).toBeVisible();
 await expect(page.getByRole('region', {name: 'Ride highlights'}).getByText('New all-time best', {exact: true})).toBeVisible();
 await expect(page.getByRole('region', {name: 'Time in zones'})).toHaveCount(0);

 await page.goto(baseURL + '/activities/997');
 await expect(page.getByRole('heading', {name: 'Best efforts'})).toBeVisible();
 await expect(page.getByRole('region', {name: 'Ride highlights'})).toHaveCount(0);
});

test('explains missing zone data and counts time outside saved bands', async ({page}) => {
 const ride = (id: number, name: string) => ({
  id, source: 'strava', strava_id: id, name, started_at: FIXED_NOW.toISOString(),
  duration_seconds: 1800, distance_km: 25, training_load: 40,
 });
 const baseTimeline = {
  elapsed_seconds: 1800, bucket_seconds: 60, series: {power: [{average: 160, low: 80, high: 300}]},
  intervals: [], best_efforts: {}, workout_name: null, highlights: [],
 };
 await stubApi(page, [ride(998, 'No sensors'), ride(999, 'Unzoned'), ride(1000, 'Banded')], []);
 await page.route('http://localhost:8000/api/activities/998/', route => route.fulfill({json: ride(998, 'No sensors')}));
 await page.route('http://localhost:8000/api/activities/998/timeline/', route => route.fulfill({json: {
  ...baseTimeline,
  time_in_zones: {
   power: {zones: [], recorded_seconds: 0, outside_seconds: 0, basis: null},
   heart_rate: {zones: [], recorded_seconds: 0, outside_seconds: 0, basis: null, bpm_seconds: {}},
  },
 }}));
 await page.route('http://localhost:8000/api/activities/999/', route => route.fulfill({json: ride(999, 'Unzoned')}));
 await page.route('http://localhost:8000/api/activities/999/timeline/', route => route.fulfill({json: {
  ...baseTimeline,
  time_in_zones: {
   power: {zones: [], recorded_seconds: 800, outside_seconds: 0, basis: null},
   heart_rate: {zones: [], recorded_seconds: 400, outside_seconds: 400, basis: null,
    bpm_seconds: {90: 100, 150: 300}},
  },
 }}));
 await page.route('http://localhost:8000/api/activities/1000/', route => route.fulfill({json: ride(1000, 'Banded')}));
 await page.route('http://localhost:8000/api/activities/1000/timeline/', route => route.fulfill({json: {
  ...baseTimeline,
  time_in_zones: {
   power: {zones: [
    {zone: 'Z1 Recovery', min: 0, max: 137, seconds: 0.4, color: '#758092'},
    {zone: 'Z6 Anaerobic', min: 300, max: null, seconds: 59.6, color: '#d170ff'},
   ], recorded_seconds: 100, outside_seconds: 40, basis: 'Confirmed FTP of 250 W'},
   heart_rate: {zones: [
    {zone: 'Z1', min: 120, max: 151, seconds: 50},
    {zone: 'Z2', min: 151, max: null, seconds: 10},
   ], recorded_seconds: 80, outside_seconds: 20, basis: 'Saved heart-rate zones'},
  },
 }}));

 await page.goto(baseURL + '/activities/998');
 const zones = page.getByRole('region', {name: 'Time in zones'});
 await expect(zones).toContainText('Pauses and gaps are left out.');
 await expect(zones.getByRole('region', {name: 'Power zones'})).toContainText('No usable power samples.');
 await expect(zones.getByRole('region', {name: 'Heart-rate zones'})).toContainText('No usable heart-rate samples.');
 await expect(zones.getByRole('spinbutton')).toHaveCount(0);

 await page.goto(baseURL + '/activities/999');
 const unzoned = page.getByRole('region', {name: 'Time in zones'});
 await expect(unzoned.getByRole('link', {name: 'Confirm your FTP in My profile'})).toHaveAttribute('href', '/profile');
 const hr = unzoned.getByRole('region', {name: 'Heart-rate zones'});
 await expect(hr).toContainText('Saved heart-rate zones are unavailable for this rider.');
 await hr.getByRole('spinbutton', {name: 'Maximum heart rate (bpm)'}).fill('40');
 await hr.getByRole('button', {name: 'Estimate zones'}).click();
 await expect(hr).toContainText('Saved heart-rate zones are unavailable for this rider.');
 await expect(hr.getByText('Estimated from a maximum heart rate', {exact: false})).toHaveCount(0);

 await hr.getByRole('spinbutton', {name: 'Maximum heart rate (bpm)'}).fill('160');
 await hr.getByRole('button', {name: 'Estimate zones'}).click();
 await expect(hr).toContainText('Estimated from a maximum heart rate of 160 bpm');
 await expect(hr.getByRole('listitem').filter({hasText: 'Z1'})).toContainText('80–95 bpm');
 await expect(hr.getByRole('listitem').filter({hasText: 'Z1'})).toContainText('25%');
 await expect(hr.getByRole('listitem').filter({hasText: 'Z5'})).toContainText('144+ bpm');
 await expect(hr.getByRole('listitem').filter({hasText: 'Z5'})).toContainText('75%');

 await hr.getByRole('spinbutton', {name: 'Maximum heart rate (bpm)'}).fill('200');
 await hr.getByRole('button', {name: 'Update zones'}).click();
 await expect(hr).toContainText('Estimated from a maximum heart rate of 200 bpm');
 await expect(hr.getByRole('listitem').filter({hasText: 'Z3'})).toContainText('75%');
 await expect(hr.getByRole('listitem').filter({hasText: 'Outside zones'})).toContainText('25%');

 await page.goto(baseURL + '/activities/1000');
 const power = page.getByRole('region', {name: 'Power zones'});
 await expect(power).toContainText('Confirmed FTP of 250 W · 1:40 recorded');
 const recovery = power.getByRole('listitem').filter({hasText: 'Z1 Recovery'});
 await expect(recovery).toContainText('0–136 W');
 await expect(recovery).toContainText('<1 s');
 await expect(recovery).toContainText('0.4%');
 const anaerobic = power.getByRole('listitem').filter({hasText: 'Z6 Anaerobic'});
 await expect(anaerobic).toContainText('300+ W');
 await expect(anaerobic).toContainText('0:59');
 await expect(anaerobic).toContainText('59.6%');
 await expect(power.getByRole('listitem').filter({hasText: 'Outside zones'})).toContainText('40%');
 const saved = page.getByRole('region', {name: 'Heart-rate zones'});
 await expect(saved).toContainText('Saved heart-rate zones · 1:20 recorded');
 await expect(saved.getByRole('listitem').filter({hasText: 'Z1'})).toContainText('120–150 bpm');
 await expect(saved.getByRole('listitem').filter({hasText: 'Z1'})).toContainText('62.5%');
 await expect(saved.getByRole('listitem').filter({hasText: 'Z2'})).toContainText('151+ bpm');
 await expect(saved.getByRole('listitem').filter({hasText: 'Outside zones'})).toContainText('25%');
 await expect(saved.getByRole('spinbutton')).toHaveCount(0);
});

test('compares the ride with the rider’s usual rides on a phone @smoke', async ({page}) => {
 await page.setViewportSize({width: 360, height: 820});
 const ride = {id: 996, source: 'fit', name: 'Marin loop', started_at: FIXED_NOW.toISOString(),
  duration_seconds: 13906, distance_km: 105, training_load: 0, comparison: {kind: 'outdoor', window_days: 365, metrics: [
   {metric: 'effort', value: 270, usual: 158, rides: 18, rides_below: 16, rides_above: 1},
   {metric: 'duration', value: 13906, usual: 9600, rides: 250, rides_below: 0, rides_above: 1},
   {metric: 'climbing', value: 988, usual: 988, rides: 6, rides_below: 0, rides_above: 0},
  ]}};
 await stubApi(page, [ride], []);
 await page.route('http://localhost:8000/api/activities/996/', route => route.fulfill({json: ride}));

 await page.goto(baseURL + '/activities/996');
 const section = page.getByRole('region', {name: 'Harder than 89% of your outdoor rides in the 12 months before this one'});
 await expect(section).toBeVisible();
 const effort = section.getByRole('listitem').filter({hasText: 'Relative effort'});
 await expect(effort).toContainText('270');
 await expect(effort).toContainText('Usual: 158 · 18 rides');
 await expect(section.getByRole('listitem').filter({hasText: 'Moving time'}))
  .toContainText('Shorter than 1 of your 250 outdoor rides in the 12 months before this one');
 await expect(section.getByRole('listitem').filter({hasText: 'Climbing'}))
  .toContainText('About the same as all of your outdoor rides in the 12 months before this one');
 expect(await page.getByRole('main').evaluate(element => element.scrollWidth - element.clientWidth)).toBe(0);
});

test('leaves out the comparison when there are too few earlier rides', async ({page}) => {
 const ride = {id: 997, source: 'fit', name: 'First ride', started_at: FIXED_NOW.toISOString(),
  duration_seconds: 1800, distance_km: 12, training_load: 0, comparison: null};
 await stubApi(page, [ride], []);
 await page.route('http://localhost:8000/api/activities/997/', route => route.fulfill({json: ride}));
 await page.goto(baseURL + '/activities/997');
 await expect(page.getByRole('heading', {name: 'First ride'})).toBeVisible();
 await expect(page.getByText(/rides in the 12 months before/)).toHaveCount(0);
});

test('ranks an indoor ride in miles and keeps a near-unanimous share as a count', async ({page}) => {
 const ride = {id: 995, source: 'fit', name: 'Trainer hour', started_at: FIXED_NOW.toISOString(),
  duration_seconds: 5400, distance_km: 30, elevation_m: 100, training_load: 0,
  comparison: {kind: 'indoor', window_days: 365, metrics: [
   {metric: 'effort', value: 90, usual: 140, rides: 20, rides_below: 4, rides_above: 12},
   {metric: 'duration', value: 5400, usual: 3600, rides: 250, rides_below: 249, rides_above: 0},
   {metric: 'climbing', value: 100, usual: 50, rides: 8, rides_below: 8, rides_above: 0},
  ]}};
 await stubApi(page, [ride], []);
 await page.route('http://localhost:8000/api/dashboard/', route => route.fulfill({
  json: {...dashboard, athlete: {...dashboard.athlete, distance_unit: 'mi'}},
 }));
 await page.route('http://localhost:8000/api/activities/995/', route => route.fulfill({json: ride}));

 await page.goto(baseURL + '/activities/995');
 const section = page.getByRole('region', {name: 'Easier than 60% of your indoor rides in the 12 months before this one'});
 await expect(section).toBeVisible();
 const effort = section.getByRole('listitem').filter({hasText: 'Relative effort'});
 await expect(effort).toContainText('90');
 await expect(effort).toContainText('Easier than 60% of your indoor rides in the 12 months before this one');
 await expect(effort).toContainText('Usual: 140 · 20 rides');
 await expect(effort.locator('.ride-comparison-track div')).toHaveAttribute('style', /width:\s*20%/);
 const moving = section.getByRole('listitem').filter({hasText: 'Moving time'});
 await expect(moving).toContainText('1:30:00');
 await expect(moving).toContainText('Longer than 249 of your 250 indoor rides in the 12 months before this one');
 await expect(moving).toContainText('Usual: 1:00:00 · 250 rides');
 await expect(moving.locator('.ride-comparison-track div')).toHaveAttribute('style', /width:\s*99\.6%/);
 const climbing = section.getByRole('listitem').filter({hasText: 'Climbing'});
 await expect(climbing).toContainText('328 ft');
 await expect(climbing).toContainText('More climbing than 100% of your indoor rides in the 12 months before this one');
 await expect(climbing).toContainText('Usual: 164 ft · 8 rides');
 await expect(climbing.locator('.ride-comparison-track div')).toHaveAttribute('style', /width:\s*100%/);
 await expect(section).toContainText('Usual is the middle value of those rides.');
 await expect(section.getByText(/outdoor rides/)).toHaveCount(0);
});

test('shows only the metrics the comparison includes, and a tie is not the same', async ({page}) => {
 const ride = {id: 994, source: 'fit', name: 'Climb only', started_at: FIXED_NOW.toISOString(),
  duration_seconds: 3600, distance_km: 20, training_load: 0,
  comparison: {kind: 'outdoor', window_days: 365, metrics: [
   {metric: 'climbing', value: 400, usual: 410, rides: 6, rides_below: 3, rides_above: 3},
  ]}};
 await stubApi(page, [ride], []);
 await page.route('http://localhost:8000/api/activities/994/', route => route.fulfill({json: ride}));

 await page.goto(baseURL + '/activities/994');
 const section = page.getByRole('region', {name: 'More climbing than 50% of your outdoor rides in the 12 months before this one'});
 await expect(section.getByRole('listitem')).toHaveCount(1);
 await expect(section.getByRole('listitem')).toContainText('400 m');
 await expect(section.getByRole('listitem')).toContainText('Usual: 410 m · 6 rides');
 await expect(section.getByText('About the same')).toHaveCount(0);
 await expect(section.getByText('Relative effort')).toHaveCount(0);
 await expect(section.getByText('Moving time')).toHaveCount(0);
});
