// @covers frontend/src/components/Recovery.tsx
// @covers frontend/src/components/recovery.css
// @covers frontend/src/utils/recovery.ts
// @covers frontend/src/components/DailyCheckIn.tsx
// @covers frontend/src/utils/weight.ts
// @covers frontend/src/api/performance.ts
// @covers frontend/src/api/checkIns.ts
// @covers frontend/src/pages/Lab.tsx
// @covers frontend/src/pages/CoachAthleteCalendar.tsx
// @covers backend/training/services/recovery.py
// @covers backend/training/views/recovery.py
// @covers backend/training/views/check_ins.py
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import {emptyPowerProfile} from './support/emptyPowerProfile';

const frontendDir = path.resolve(process.cwd(), 'frontend');
const athlete = {id: 7, name: 'Demo Athlete', ftp: 280, weight_kg: 72, weekly_hours: 10, primary_goal: 'Criterium', role: 'athlete'};
const ann = {id: 11, name: 'Ann', role: 'athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium'};

const today = new Date();
const daysAgo = (days: number) => new Date(today.getTime() - days * 86_400_000).toISOString().slice(0, 10);
const rules = {sustained: 3, recent_days: 5, baseline_days: [6, 35], baseline_min: 5, resting_hr_rise: 5, hrv_drop_pct: 15,
 short_sleep_hours: 6, high_soreness: 4, illness_days: 2};
const empty = {resting_hr: null, hrv_ms: null, sleep_hours: null, soreness: null};
const flag = {kind: 'resting_hr', message: 'Resting heart rate 55, 54, 54 bpm on the last 3 readings, against a usual 48 bpm.'};

// 12 weeks: a check-in every other day at the usual level, a hard week two weeks ago, then four high readings.
function recoveryDays() {
 return Array.from({length: 84}, (_, index) => {
  const ago = 83 - index;
  const high = ago <= 3;
  const checkedIn = high || ago % 2 === 0;
  return {
   date: daysAgo(ago), checked_in: checkedIn, status: checkedIn ? 'well' : null,
   resting_hr: checkedIn ? (high ? (ago === 0 ? 55 : 54) : 48) : null, hrv_ms: checkedIn ? 80 : null,
   sleep_hours: checkedIn ? 7.5 : null, soreness: checkedIn ? 2 : null,
   usual: index < 40 ? empty : {resting_hr: 48, hrv_ms: 80, sleep_hours: 7.5, soreness: 2},
   flag_line: index < 40 ? {...empty, sleep_hours: 6, soreness: 4} : {resting_hr: 53, hrv_ms: 68, sleep_hours: 6, soreness: 4},
   flags: ago === 1 ? [flag] : [],
   load: ago >= 4 && ago <= 10 ? 120 : ago % 3 === 0 ? 40 : 0, form: -10 + (ago % 5),
   weight_kg: ago % 14 === 0 ? 72 - ago / 70 : null, w_per_kg: ago % 14 === 0 ? 3.9 : null,
  };
 });
}

// 12 weeks of work: one before the first ride (unknown), one without rides, the latest with a ride that had no power meter.
const weeks = Array.from({length: 12}, (_, index) => ({date: daysAgo(83 - index * 7), end: daysAgo(77 - index * 7),
 work_kj: index === 0 ? null : index === 5 ? 0 : 2000 + index * 200, rides: index === 0 || index === 5 ? 0 : 4, without_power: index === 11 ? 1 : 0}));

const recovery = {today: daysAgo(0), days: recoveryDays(), weeks, weight_unit: 'kg', check_ins: 0, current_flags: [flag], rules};
recovery.check_ins = recovery.days.filter(day => day.checked_in).length;

const todayDashboard = {
  athlete, state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10}, upcoming: [], announcements: [],
  recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 };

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
  if (child.exitCode != null) throw new Error(`Vite exited early\n${log}`);
  try {
   if ((await fetch(url)).ok) { devServer = child; baseURL = url; return; }
  } catch { /* not accepting connections yet */ }
  await new Promise(resolve => setTimeout(resolve, 200));
 }
 child.kill('SIGTERM');
 throw new Error(`Vite did not start\n${log}`);
}

async function install(page: Page, role: 'athlete' | 'coach', {failFirst = false, reply = recovery as unknown} = {}) {
 const requests: string[] = [];
 let failed = false;
 const user = role === 'coach'
  ? {email: 'coach@example.com', username: 'coach', email_verified: true}
  : {email: 'rider@example.com', username: 'rider', email_verified: true};
 await page.route('http://localhost:8000/**', async route => {
  const url = new URL(route.request().url());
  const json = (body: unknown, status = 200) => route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body)});
  if (url.pathname.endsWith('/auth/session/')) return json({user, csrf_token: 'test'});
  if (url.pathname.includes('/recovery/')) {
   requests.push(url.pathname);
   if (failFirst && !failed) { failed = true; return json({detail: 'The service is down.'}, 503); }
   return json(reply);
  }
  if (url.pathname.includes('/power-profile/')) return json(emptyPowerProfile);
  if (url.pathname.endsWith('/coach/athletes/11/workouts/')) {
   return json({athlete: ann, profile: {goals: '', limiters: '', injury_history: '', notes: '', updated_at: null}, workouts: [], events: []});
  }
  if (url.pathname.endsWith('/dashboard/')) {
   return json({athlete: role === 'coach' ? {...athlete, role: 'coach'} : athlete, state: {}, recommendation: null, upcoming: [], announcements: []});
  }
  if (url.pathname.includes('/strava/status/')) return json({connected: false});
  if (url.pathname.includes('/garmin/status/')) return json({configured: false, connected: false});
  if (url.pathname.endsWith('/performance/')) return json({detail: 'not needed'}, 503);
  return json([]);
 });
 return requests;
}

test.beforeAll(async () => { await startVite(); });
test.afterAll(() => { devServer?.kill('SIGTERM'); });

test('Lab charts 12 weeks of check-ins against the usual range beside load and form, on a 360 px phone @smoke', async ({page}) => {
 await page.setViewportSize({width: 360, height: 800});
 const requests = await install(page, 'athlete');
 await page.goto(baseURL + '/lab');
 const card = page.getByRole('article', {name: 'Recovery/readiness', exact: true});
 await expect(card.getByRole('heading', {level: 4})).toHaveText('Resting heart rate 6 bpm above usual on your last 4 readings after your hardest week');
 await expect(card.getByText('beside weight, training load, form and weekly work')).toBeVisible();
 await expect(card.getByRole('img', {name: /^Resting heart rate: 44 readings .*Usual now 48 bpm, flag line 53 bpm\. 4 of 44 past the flag line\.$/})).toBeVisible();
 // Weight is shown as logged: dots, with no usual level, flag line or target.
 const weightChart = card.locator('figure').filter({hasText: 'Weight (kg)'});
 await expect(weightChart.locator('.recovery-dot')).toHaveCount(6);
 await expect(weightChart.locator('.recovery-usual, .recovery-flag-line, .recovery-line, .recovery-key')).toHaveCount(0);
 await expect(card.getByRole('img', {name: /^HRV: 44 readings/})).toBeVisible();
 await expect(card.getByRole('img', {name: /^Sleep: /})).toBeVisible();
 await expect(card.getByRole('img', {name: /^Soreness/})).toBeVisible();
 await expect(card.getByRole('img', {name: /^Daily load: /})).toBeVisible();
 await expect(card.getByRole('img', {name: /^Form \(fitness minus fatigue\): latest -10/})).toBeVisible();
 // Readings past the flag line are a different shape, not only a different colour; flag days are listed as text.
 await expect(card.locator('.recovery-dot-past')).toHaveCount(4);
 await expect(card.getByText('Dashed upright lines mark the days a check-in flag was raised.')).toBeVisible();
 await expect(card.getByRole('region', {name: 'Flags raised'})).toContainText(flag.message);
 expect(requests).toEqual(['/api/performance/recovery/']);

 // Every day is in the table, newest first; a day without a check-in is a gap, not a zero.
 await card.getByText('View days (84)').click();
 const rows = card.getByRole('table', {name: /each day/}).getByRole('row');
 await expect(rows).toHaveCount(85);
 await expect(rows.nth(1)).toContainText('55 (48)');
 await expect(rows.nth(1).getByRole('cell').nth(4)).toHaveText('72 kg');
 await expect(rows.nth(1).getByRole('cell').nth(5)).toHaveText('3.90');
 await expect(rows.nth(2).getByRole('cell').nth(4)).toHaveText('–');
 await expect(rows.nth(2)).toContainText(flag.message);
 const gap = rows.nth(6);
 await expect(gap).toContainText('No check-in');
 await expect(gap.getByRole('cell').first()).toHaveText('–');

 const note = card.locator('details.rule-note');
 await note.locator('summary').click();
 await expect(note.locator('.rule-note-estimate')).toBeVisible();
 await expect(note).toContainText('the median of your check-ins from 6 to 35 days');
 await expect(note).toContainText('resting heart rate 5 bpm or more above usual');
 await expect(note).toContainText('W/kg here is the confirmed FTP in force on the day divided by the weight logged that day');
 await expect(note).toContainText('elsewhere the app uses the weight in your profile');
 await expect(note).toContainText('Work is average power times riding time, from rides with a power meter.');

 const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
 expect(overflow).toBeLessThanOrEqual(0);
 const box = await card.boundingBox();
 expect(box && box.x + box.width).toBeLessThanOrEqual(360);
});

test('a failed load says so without breaking Lab, and tries again', async ({page}) => {
 await install(page, 'athlete', {failFirst: true});
 await page.goto(baseURL + '/lab');
 const card = page.getByRole('article', {name: 'Recovery/readiness', exact: true});
 await expect(card.getByRole('status')).toContainText('Couldn’t load recovery. The service is down.');
 await expect(page.getByRole('article', {name: 'Durability', exact: true})).toBeVisible();
 await card.getByRole('button', {name: 'Try again'}).click();
 await expect(card.getByRole('heading', {level: 4})).toHaveText(/^Resting heart rate 6 bpm above usual/);
});

test('a rider without check-ins is sent to Today and still sees load and form', async ({page}) => {
 const days = recoveryDays().map(day => ({...day, ...empty, weight_kg: null, w_per_kg: null, checked_in: false, status: null, flags: [], usual: empty}));
 await install(page, 'athlete', {reply: {...recovery, days, check_ins: 0, current_flags: []}});
 await page.goto(baseURL + '/lab');
 const card = page.getByRole('article', {name: 'Recovery/readiness', exact: true});
 await expect(card.getByRole('heading', {level: 4})).toHaveText('No check-ins in the last 12 weeks');
 await expect(card.getByRole('link', {name: 'Log resting heart rate, HRV, sleep, soreness and weight on Today'})).toHaveAttribute('href', '/today');
 await expect(card.getByRole('img', {name: /^Daily load: /})).toBeVisible();
 await expect(card.getByRole('img', {name: /^Resting heart rate/})).toHaveCount(0);
});

test('a coach sees the athlete’s recovery on the athlete page @smoke', async ({page}) => {
 await page.setViewportSize({width: 390, height: 800});
 const requests = await install(page, 'coach');
 await page.goto(baseURL + '/coaching/11');
 const panel = page.locator('.recovery-panel');
 await expect(panel.getByRole('heading', {level: 2})).toHaveText('Resting heart rate 6 bpm above usual on their last 4 readings after their hardest week');
 await expect(panel.getByRole('img', {name: /^Weight: 6 readings, .*latest 72 kg/})).toBeVisible();
 await expect(panel.getByRole('img', {name: /^FTP for each kilogram: 6 readings, .*latest 3\.90 W\/kg/})).toBeVisible();
 await expect(panel.getByRole('img', {name: /^Work on the bike each week:/})).toBeVisible();
 await expect(panel.getByRole('link', {name: /on Today/})).toHaveCount(0);
 await panel.locator('details.rule-note summary').click();
 await expect(panel.locator('details.rule-note')).toContainText('the median of their check-ins');
 await expect(panel.locator('details.rule-note')).toContainText('the weight in their profile');
 expect(requests).toEqual(['/api/coach/athletes/11/recovery/']);
});

test('without consent the coach is told why and the page carries on', async ({page}) => {
 await install(page, 'coach');
 // Registered after install, so it answers the recovery request first.
 await page.route('http://localhost:8000/**/recovery/', route => route.fulfill({status: 403, contentType: 'application/json',
  body: JSON.stringify({detail: 'This athlete hasn’t given training data consent, so their check-ins aren’t shared.'})}));
 await page.goto(baseURL + '/coaching/11');
 const panel = page.locator('.recovery-panel');
 await expect(panel.getByRole('status')).toContainText('their check-ins aren’t shared');
 await expect(panel.getByRole('heading', {level: 2})).toHaveText('Recovery');
});

test('form shows its sign, and a lone form value on the day of a first ride is still marked', async ({page}) => {
 const days = recoveryDays().map((day, index) => ({...day, load: index === 83 ? 60 : index >= 81 ? 0 : null,
  form: index === 81 ? 20 : index === 82 ? 0 : index === 83 ? -8 : null}));
 await install(page, 'athlete', {reply: {...recovery, days}});
 await page.goto(baseURL + '/lab');
 const card = page.getByRole('article', {name: 'Recovery/readiness', exact: true});
 await expect(card.getByRole('img', {name: /^Form \(fitness minus fatigue\): latest -8 on .*, lowest -8 on /})).toBeVisible();
 await card.getByText('View days (84)').click();
 const rows = card.getByRole('table', {name: /each day/}).getByRole('row');
 await expect(rows.nth(1).getByRole('cell').nth(8)).toHaveText('-8');
 await expect(rows.nth(2).getByRole('cell').nth(8)).toHaveText('0');
 await expect(rows.nth(3).getByRole('cell').nth(8)).toHaveText('+20');
 await expect(rows.nth(4).getByRole('cell').nth(8)).toHaveText('–');

 const lone = recoveryDays().map((day, index) => ({...day, load: index === 83 ? 60 : null, form: index === 83 ? 12 : null}));
 await install(page, 'athlete', {reply: {...recovery, days: lone}});
 await page.goto(baseURL + '/lab');
 await expect(card.getByRole('img', {name: /^Form \(fitness minus fatigue\): latest \+12 on /})).toBeVisible();
 await expect(card.locator('.recovery-dot-line')).toHaveCount(1);
});

test('a usual level first known today is still drawn', async ({page}) => {
 const days = recoveryDays().map((day, index) => index < 83
  ? {...day, usual: empty, flag_line: {...empty, sleep_hours: 6, soreness: 4}, flags: []}
  : {...day, flags: []});
 await install(page, 'athlete', {reply: {...recovery, days, current_flags: []}});
 await page.goto(baseURL + '/lab');
 const card = page.getByRole('article', {name: 'Recovery/readiness', exact: true});
 const chart = card.locator('figure').filter({hasText: 'Resting heart rate'});
 await expect(chart.getByRole('img', {name: /Usual now 48 bpm, flag line 53 bpm\./})).toBeVisible();
 const usual = chart.locator('polyline.recovery-usual');
 await expect(usual).toHaveCount(1);
 expect((await usual.getAttribute('points'))!.split(' ')).toHaveLength(2);
 await expect(chart.locator('polyline.recovery-flag-line')).toHaveCount(1);
});

test('weight, W/kg and weekly work sit beside the check-ins without judging them, on a 360 px phone @smoke', async ({page}) => {
 await page.setViewportSize({width: 360, height: 800});
 await install(page, 'athlete', {reply: {...recovery, weight_unit: 'lb'}});
 await page.goto(baseURL + '/lab');
 const card = page.getByRole('article', {name: 'Recovery/readiness', exact: true});
 await expect(card.getByRole('img', {name: /^Weight: 6 readings, lowest 156\.5 lb on .*, highest 158\.7 lb on .*, latest 158\.7 lb/})).toBeVisible();
 await expect(card.getByRole('img', {name: /^FTP for each kilogram: 6 readings, .*latest 3\.90 W\/kg/})).toBeVisible();
 await expect(card.getByRole('img', {name: /^Work on the bike each week: most 4,200 kJ in the 7 days to .*, latest 4,200 kJ\.$/})).toBeVisible();
 await expect(card.getByText('Energy spent on the bike only. It doesn’t show what was eaten, or whether it was enough. 1 ride without a power meter isn’t counted.')).toBeVisible();
 await expect(card).not.toContainText(/lose weight|under-?fuel|lighter/i);
 await card.getByText('View weeks (12)').click();
 const rows = card.getByRole('table', {name: /each 7 days/}).getByRole('row');
 await expect(rows).toHaveCount(13);
 await expect(rows.nth(1).getByRole('cell')).toHaveText(['4,200', '4', '1']);
 await expect(rows.nth(7).getByRole('cell').first()).toHaveText('0');
 await expect(rows.nth(12).getByRole('cell').first()).toHaveText('–');
 const dayRows = card.getByRole('table', {name: /each day/});
 await card.getByText('View days (84)').click();
 await expect(dayRows.getByRole('row').nth(1).getByRole('cell').nth(4)).toHaveText('158.7 lb');
 await expect(dayRows.getByRole('row').nth(1).getByRole('cell').nth(5)).toHaveText('3.90');
 expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test('without a logged weight, confirmed FTP or power meter each says what is missing', async ({page}) => {
 const days = recoveryDays().map(day => ({...day, w_per_kg: null}));
 await install(page, 'athlete', {reply: {...recovery, days, weeks: weeks.map(week => ({...week, work_kj: null}))}});
 await page.goto(baseURL + '/lab');
 const card = page.getByRole('article', {name: 'Recovery/readiness', exact: true});
 await expect(card.getByText('W/kg appears once you confirm your FTP in your profile.')).toBeVisible();
 await expect(card.getByText('No rides with a power meter in the last 12 weeks')).toBeVisible();
 await install(page, 'athlete', {reply: {...recovery, days: days.map(day => ({...day, weight_kg: null}))}});
 await page.reload();
 await expect(card.getByText('No weight logged in the last 12 weeks. It’s optional.')).toBeVisible();
});

test('the daily check-in takes an optional weight in the rider’s unit and shows it back unchanged', async ({page}) => {
 await install(page, 'athlete');
 const saves: Record<string, unknown>[] = [];
 await page.route('http://localhost:8000/**/dashboard/', route => route.fulfill({contentType: 'application/json', body: JSON.stringify(todayDashboard)}));
 await page.route('http://localhost:8000/**/check-ins/**', async route => {
  const json = (body: unknown) => route.fulfill({contentType: 'application/json', body: JSON.stringify(body)});
  if (route.request().method() !== 'PUT') return json({today: daysAgo(0), weight_unit: 'lb', check_ins: []});
  saves.push(route.request().postDataJSON());
  return json({...saves.at(-1), date: daysAgo(0), updated_at: 'now'});
 });
 await page.goto(baseURL + '/today');
 const form = page.getByRole('region', {name: 'Daily check-in'});
 await expect(form.getByLabel('Weight (lb)')).toHaveAccessibleDescription(/doesn’t change the weight in My profile/);
 await expect(form.getByRole('link', {name: 'Lab'})).toHaveAttribute('href', '/lab');
 await expect(form.getByRole('link', {name: 'My profile'})).toHaveAttribute('href', '/profile');
 await form.getByLabel('Weight (lb)').fill('150.3');
 await form.getByRole('button', {name: 'Save check-in'}).click();
 await expect(form.getByRole('row').nth(1)).toContainText('150.3');
 await form.getByLabel('Weight (lb)').fill('');
 await form.getByRole('button', {name: 'Save check-in'}).click();
 await expect.poll(() => saves.map(save => save.weight_kg)).toEqual([68.17, null]);
 await expect(form.getByRole('row').nth(1).getByRole('cell').nth(4)).toHaveText('—');
});

test('editing another field after a unit change keeps the saved weight, also at the limits', async ({page}) => {
 const saves: Record<string, unknown>[] = [];
 for (const [unit, kilograms, shown] of [['kg', 68.17, '68.2'], ['lb', 25, '55.1'], ['lb', 300, '661.4']] as const) {
  await install(page, 'athlete');
  await page.route('http://localhost:8000/**/dashboard/', route => route.fulfill({contentType: 'application/json', body: JSON.stringify(todayDashboard)}));
  await page.route('http://localhost:8000/**/check-ins/**', async route => {
   const json = (body: unknown) => route.fulfill({contentType: 'application/json', body: JSON.stringify(body)});
   const saved = {...empty, date: daysAgo(0), weight_kg: kilograms, status: 'well', note: '', updated_at: 'then'};
   if (route.request().method() !== 'PUT') return json({today: daysAgo(0), weight_unit: unit, check_ins: [saved]});
   saves.push(route.request().postDataJSON());
   return json({...saves.at(-1), date: daysAgo(0), updated_at: 'now'});
  });
  await page.goto(baseURL + '/today');
  const form = page.getByRole('region', {name: 'Daily check-in'});
  const limits = unit === 'kg' ? ['25', '300'] : ['55.1', '661.4'];
  await expect(form.getByLabel(`Weight (${unit})`)).toHaveAttribute('min', limits[0]);
  await expect(form.getByLabel(`Weight (${unit})`)).toHaveAttribute('max', limits[1]);
  await expect(form.getByLabel(`Weight (${unit})`)).toHaveAttribute('step', '0.1');
  await expect(form.getByLabel(`Weight (${unit})`)).toHaveValue(shown);
  await form.getByLabel('Sleep (hours)').fill('8');
  await form.getByRole('button', {name: 'Save check-in'}).click();
  await expect(form.getByText('Check-in saved.')).toBeVisible();
 }
 expect(saves.map(save => [save.sleep_hours, save.weight_kg])).toEqual([[8, 68.17], [8, 25], [8, 300]]);
});

test('a saved weight is not carried into the next day as an unsaved change', async ({page}) => {
 await install(page, 'athlete');
 await page.route('http://localhost:8000/**/dashboard/', route => route.fulfill({contentType: 'application/json', body: JSON.stringify(todayDashboard)}));
 let day = daysAgo(1);
 const saves: Record<string, unknown>[] = [];
 await page.route('http://localhost:8000/**/check-ins/**', async route => {
  const json = (body: unknown, status = 200) => route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body)});
  const nextDay = {...empty, date: daysAgo(0), weight_kg: 67, status: 'well', note: '', updated_at: 'phone'};
  if (route.request().method() !== 'PUT') return json({today: day, weight_unit: 'lb', check_ins: day === daysAgo(0) ? [nextDay] : []});
  if (!route.request().url().includes(day)) return json({detail: 'It is a new day.'}, 409);
  saves.push(route.request().postDataJSON());
  return json({...saves.at(-1), date: day, updated_at: 'now'});
 });
 await page.goto(baseURL + '/today');
 const form = page.getByRole('region', {name: 'Daily check-in'});
 await form.getByLabel('Weight (lb)').fill('150.0');
 await form.getByRole('button', {name: 'Save check-in'}).click();
 await expect(form.getByText('Check-in saved.')).toBeVisible();
 await expect(form.getByLabel('Weight (lb)')).toHaveValue('150');
 day = daysAgo(0);
 await form.getByLabel('Sleep (hours)').fill('8');
 await form.getByRole('button', {name: 'Save check-in'}).click();
 await expect(form.getByText(/The fields you changed are kept for today/)).toBeVisible();
 await expect(form.getByLabel('Weight (lb)')).toHaveValue('147.7');
 await form.getByRole('button', {name: 'Save check-in'}).click();
 await expect.poll(() => saves.map(save => [save.sleep_hours, save.weight_kg])).toEqual([[null, 68.04], [8, 67]]);
});

test('one logged weight is a reading, and an unmeasured latest week is not called zero', async ({page}) => {
 const days = recoveryDays().map((day, index) => ({...day, weight_kg: index === 83 ? 70 : null, w_per_kg: null}));
 const quiet = weeks.map((week, index) => {
  if (index === 11) return {...week, work_kj: null, rides: 3, without_power: 3};
  if (index === 10) return {...week, work_kj: 4000, rides: 2, without_power: 0};
  return {...week, work_kj: index === 5 ? 0 : null, rides: 0, without_power: 0};
 });
 await install(page, 'athlete', {reply: {...recovery, days, weeks: quiet}});
 await page.goto(baseURL + '/lab');
 const card = page.getByRole('article', {name: 'Recovery/readiness', exact: true});
 await expect(card.getByRole('img', {name: /^Weight: 1 reading, lowest 70 kg on .*, highest 70 kg on .*, latest 70 kg/})).toBeVisible();
 await expect(card.getByText('W/kg appears once you confirm your FTP in your profile.')).toBeVisible();
 await expect(card.getByRole('img', {name: /^Work on the bike each week: most 4,000 kJ in the 7 days to .*, latest not measured\.$/})).toBeVisible();
 await expect(card.getByText('Energy spent on the bike only. It doesn’t show what was eaten, or whether it was enough. 3 rides without a power meter aren’t counted.')).toBeVisible();
 await card.getByText('View weeks (12)').click();
 const weekRows = card.getByRole('table', {name: /each 7 days/}).getByRole('row');
 await expect(weekRows.nth(1).getByRole('cell')).toHaveText(['–', '3', '3']);
 await expect(weekRows.nth(2).getByRole('cell').first()).toHaveText('4,000');
});

test('a coach is told when the athlete’s FTP or check-ins are missing', async ({page}) => {
 const days = recoveryDays().map(day => ({...day, w_per_kg: null}));
 await install(page, 'coach', {reply: {...recovery, days}});
 await page.goto(baseURL + '/coaching/11');
 const panel = page.locator('.recovery-panel');
 await expect(panel.getByRole('img', {name: /^Weight: 6 readings/})).toBeVisible();
 await expect(panel.getByText('W/kg appears once they confirm their FTP in their profile.')).toBeVisible();
 const quiet = days.map(day => ({...day, ...empty, weight_kg: null, checked_in: false, status: null, flags: [], usual: empty}));
 await install(page, 'coach', {reply: {...recovery, days: quiet, check_ins: 0, current_flags: []}});
 await page.reload();
 await expect(panel.getByText('Resting heart rate, HRV, sleep, soreness and weight appear here once they log them on Today.')).toBeVisible();
 await expect(panel.getByRole('link', {name: /on Today/})).toHaveCount(0);
});

test('a check-in saved elsewhere names that weight, and saving again sends what was typed', async ({page}) => {
 await install(page, 'athlete');
 const saves: Record<string, unknown>[] = [];
 const profileWrites: string[] = [];
 let conflict = true;
 const elsewhere = {...empty, date: daysAgo(0), weight_kg: 68.17, status: 'well', note: '', updated_at: 'phone'};
 page.on('request', request => {
  if (request.method() !== 'GET' && new URL(request.url()).pathname.includes('/athletes/')) profileWrites.push(request.method());
 });
 await page.route('http://localhost:8000/**/dashboard/', route => route.fulfill({contentType: 'application/json', body: JSON.stringify(todayDashboard)}));
 await page.route('http://localhost:8000/**/check-ins/**', async route => {
  const json = (body: unknown, status = 200) => route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body)});
  if (route.request().method() !== 'PUT') return json({today: daysAgo(0), weight_unit: 'lb', check_ins: conflict ? [] : [elsewhere]});
  if (conflict) { conflict = false; return json({detail: 'This check-in was changed somewhere else.'}, 409); }
  saves.push(route.request().postDataJSON());
  return json({...saves.at(-1), date: daysAgo(0), updated_at: 'now'});
 });
 await page.goto(baseURL + '/today');
 const form = page.getByRole('region', {name: 'Daily check-in'});
 await form.getByLabel('Weight (lb)').fill('149');
 await form.getByRole('button', {name: 'Save check-in'}).click();
 await expect(form.getByText(/Saved: weight 150\.3 lb, well\./)).toBeVisible();
 await expect(form.getByLabel('Weight (lb)')).toHaveValue('149');
 await form.getByRole('button', {name: 'Save check-in'}).click();
 await expect(form.getByText('Check-in saved.')).toBeVisible();
 await expect.poll(() => saves.map(save => [save.weight_kg, save.expected_updated_at])).toEqual([[67.59, 'phone']]);
 expect(profileWrites).toEqual([]);
});
