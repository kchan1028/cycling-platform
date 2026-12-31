// @covers frontend/src/components/PowerProfile.tsx
// @covers frontend/src/components/powerProfile.css
// @covers frontend/src/components/RuleNote.tsx
// @covers frontend/src/styles.css
// @covers frontend/src/utils/powerProfile.ts
// @covers frontend/src/api/performance.ts
// @covers frontend/src/pages/Performance.tsx
// @covers frontend/src/pages/CoachAthleteCalendar.tsx
// @covers frontend/src/components/AthleteProfilePanel.tsx
import {expect, test, type Locator, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const TIMEZONE = 'America/Los_Angeles';
test.use({locale: 'en-US', timezoneId: TIMEZONE});

const frontendDir = path.resolve(process.cwd(), 'frontend');
const durations = [
 {seconds: 5, duration: '5 s', tests: 'sprint'},
 {seconds: 60, duration: '1 min', tests: 'anaerobic capacity'},
 {seconds: 300, duration: '5 min', tests: 'VO2max'},
 {seconds: 1200, duration: '20 min', tests: 'threshold'},
];
const evenShape = [
 {seconds: 5, ratio: 3.9}, {seconds: 60, ratio: 1.95}, {seconds: 300, ratio: 1.12}, {seconds: 1200, ratio: 1},
];
const shell = {
 margin_pct: 10, min_rides: 3, min_durations: 3, window_days: 90, rule_confirmed: false,
 durations, even_shape: evenShape,
};
const ESTIMATE = 'Working estimate: the app’s own values, not a published standard.';
const limiterRule = {
 sessions: [
  {seconds: 5, duration: '5 s', session: 'Sprints'},
  {seconds: 60, duration: '1 min', session: 'Anaerobic'},
  {seconds: 300, duration: '5 min', session: 'VO2max'},
  {seconds: 1200, duration: '20 min', session: 'Threshold'},
 ],
 weeks: ['Threshold development', 'VO2 development', 'Maintain fitness', 'Progressive overload'],
 confirmed: false,
};
const limiterRuleSentence = 'Each limiter has its own session: 5 s, Sprints; 1 min, Anaerobic; 5 min, VO2max; 20 min, Threshold. Only Threshold development, VO2 development, Maintain fitness and Progressive overload weeks lean toward it.';
const sprintLine = 'Your 5 s best, 1400 W, is 4.67× your 20 min best of 300 W; the reference is 3.9×, so 5 s power sits at 120, 20% above your own average: a relative strength.';
const twentyLine = 'Your 20 min best, 300 W, is what the others are divided by; against your average it sits at 85, 15% below your own average: a relative limiter.';

const sprinterFinding = 'Sprinter shape: 5 s is your relative strength; 20 min is your relative limiter';
const timeTrialFinding = 'Time trial or climbing shape: 5 min and 20 min are your relative strengths; 5 s is your relative limiter';
const notJudgedFinding = 'Not enough measured efforts to judge your power profile yet';
const limiterNote = 'Power profile, 90 days to Dec 16, 2026: 20 min (threshold) relatively weak against their other durations.';
const changeSentence = 'Since the 90 days to Jun 19, 2026: All-rounder to sprinter, 5 s went from near your average to relative strength and 20 min went from near your average to relative limiter.';

const sprinterProfile = {
 ...shell,
 train_limiter: true,
 limiter_rule: limiterRule,
 periods: [
  {
   start: '2026-09-18', end: '2026-12-16', rides: 6, rides_with_power: 5, judged: true,
   relative: {'5': 120, '300': 98, '1200': 85}, strengths: [5], limiters: [1200],
   type: 'sprinter', type_label: 'Sprinter',
   efforts: [
    {seconds: 5, duration: '5 s', tests: 'sprint', watts: 1400, w_kg: 20, weight_kg: 70, ride_id: 44, ride: 'Town sign', date: '2026-12-13'},
    {seconds: 1200, duration: '20 min', tests: 'threshold', watts: 300, w_kg: 4.3, weight_kg: 70, ride_id: 45, ride: 'Climb', date: '2026-12-10'},
   ],
  },
  {
   start: '2026-06-20', end: '2026-09-17', rides: 2, rides_with_power: 1, efforts: [],
   judged: false, reason: 'few_rides',
  },
  {
   start: '2026-03-22', end: '2026-06-19', rides: 8, rides_with_power: 6, efforts: [],
   judged: true, relative: {'5': 100, '60': 100, '300': 100, '1200': 100},
   strengths: [], limiters: [], type: 'all_rounder', type_label: 'All-rounder',
  },
  {
   start: '2025-12-22', end: '2026-03-21', rides: 4, rides_with_power: 4, efforts: [],
   judged: false, reason: 'no_20_min',
  },
 ],
};

const timeTrialProfile = {
 ...shell,
 periods: [{
  start: '2026-09-18', end: '2026-12-16', rides: 5, rides_with_power: 5, efforts: [],
  judged: true, relative: {'5': 85, '60': 91, '300': 112, '1200': 111},
  strengths: [300, 1200], limiters: [5], type: 'time_trial', type_label: 'Time trial or climbing',
 }],
};

const unmetProfile = {
 ...shell,
 periods: [{
  start: '2026-09-18', end: '2026-12-16', rides: 2, rides_with_power: 1, judged: false, reason: 'few_rides',
  efforts: [
   {seconds: 5, duration: '5 s', tests: 'sprint', watts: 900, w_kg: null, weight_kg: null, ride_id: 8, ride: 'Spin', date: '2026-12-01'},
  ],
 }],
};

const rider = {
 id: 7, name: 'Demo Athlete', ftp: 250, weight_kg: 70, weekly_hours: 8,
 primary_goal: 'Criterium', role: 'athlete', timezone: TIMEZONE, performance_data_confirmed: true,
};
const metrics = {
 athlete: rider, w_kg: 3.6, power_curve_window_days: 90,
 power_curve_rides: {in_window: 4, with_power: 4}, power_curve: [], power_zones: [], peak_performances: [],
 training_load: {ctl: 40, atl: 35, tsb: 5},
 hr_vs_power: {efficiency_factor: null, avg_hr: null, avg_np: null, rides: 0},
 cadence: {avg_rpm: null, rides: 0}, durability: {rides_analysed: 0, levels: []},
};
const dashboardFor = (role: 'athlete' | 'coach') => ({
 athlete: role === 'coach'
  ? {id: 3, name: 'Coach Kim', ftp: 280, weekly_hours: 10, primary_goal: 'Coaching', role: 'coach', timezone: TIMEZONE}
  : rider,
 state: {readiness: 76, acute_load: 55, chronic_load: 42, form: 4},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [], announcements: [],
});
const emptyAthleteProfile = {goals: '', limiters: '', injury_history: '', notes: '', updated_at: null as string | null};
const ann = {id: 11, name: 'Ann', role: 'athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium'};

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
  '--host', '127.0.0.1', '--port', String(port), '--strictPort',
 ], {cwd: frontendDir, stdio: ['ignore', 'pipe', 'pipe'], env: {...process.env, BROWSER: 'none'}});
 child.stdout?.on('data', chunk => { log += chunk; });
 child.stderr?.on('data', chunk => { log += chunk; });
 try {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
   if (child.exitCode != null) throw new Error(`Vite exited early\n${log}`);
   try {
    const response = await fetch(url);
    if (response.ok) { devServer = child; baseURL = url; return; }
   } catch { /* not accepting connections yet */ }
   await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error(`Vite did not start\n${log}`);
 } catch (error) {
  child.kill('SIGTERM');
  throw error;
 }
}

function profileFor(rideType: string | null, current: unknown) {
 if (rideType === 'indoor') return timeTrialProfile;
 if (rideType === 'outdoor') return unmetProfile;
 return current;
}

async function install(page: Page, role: 'athlete' | 'coach', options: {failFirst?: boolean; emptyReply?: boolean; current?: unknown} = {}) {
 const searches: string[] = [];
 const saves: unknown[] = [];
 let failed = false;
 const user = role === 'coach'
  ? {email: 'coach@example.com', username: 'coach', email_verified: true}
  : {email: 'rider@example.com', username: 'rider', email_verified: true};
 await page.route('http://localhost:8000/**', async route => {
  const request = route.request();
  const url = new URL(request.url());
  const json = (body: unknown, status = 200) => route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body)});
  if (url.pathname.endsWith('/auth/session/')) return json({user, csrf_token: 'test'});
  if (url.pathname.includes('/power-profile/')) {
   searches.push(url.search);
   if (options.failFirst && !failed) { failed = true; return json({detail: 'The profile service is down.'}, 503); }
   if (options.emptyReply) return json({periods: []});
   return json(profileFor(url.searchParams.get('ride_type'), options.current ?? sprinterProfile));
  }
  if (url.pathname.includes('/performance/')) return json(metrics);
  if (url.pathname.endsWith('/coach/athletes/11/profile/') && request.method() === 'PUT') {
   const body = request.postDataJSON();
   saves.push(body);
   const {expected_updated_at: _, ...fields} = body;
   return json({...fields, updated_at: '2026-12-16T18:00:00Z'});
  }
  if (url.pathname.endsWith('/coach/athletes/11/workouts/')) return json({athlete: ann, profile: emptyAthleteProfile, workouts: [], events: []});
  if (url.pathname.endsWith('/dashboard/')) return json(dashboardFor(role));
  if (url.pathname.includes('/strava/status/')) return json({connected: false});
  if (url.pathname.includes('/garmin/status/')) return json({configured: false, connected: false});
  return json([]);
 });
 return {searches, saves};
}

async function openHow(profile: Locator) {
 const note = profile.locator('details.rule-note');
 await expect(note).toHaveCount(1);
 await expect(note.locator('.rule-note-estimate')).toBeHidden();
 await note.locator('summary').click();
 await expect(note).toHaveJSProperty('open', true);
 // Open means shown: the estimate line and the method paragraph are visible, not just in the DOM.
 await expect(note.locator('.rule-note-estimate')).toBeVisible();
 await expect(note.locator('p').nth(1)).toBeVisible();
 return note;
}

test.beforeAll(async () => { await startVite(); });
test.afterAll(() => { devServer?.kill('SIGTERM'); });

test('shows a sprinter profile from the rider’s own bests on a phone @smoke', async ({page}) => {
 await page.setViewportSize({width: 390, height: 800});
 const {searches} = await install(page, 'athlete');
 await page.goto(baseURL + '/performance');
 const profile = page.locator('.power-profile');
 await expect(profile.getByRole('heading', {name: sprinterFinding})).toBeVisible();
 await expect(profile.getByText('Power profile · last 90 days')).toBeVisible();
 const how = await openHow(profile);
 await expect(how.locator('.rule-note-estimate')).toHaveText(ESTIMATE);
 await expect(how.locator('.rule-note-estimate')).toHaveCSS('color', 'rgb(255, 184, 77)');
 await expect(how).toContainText('divided by your 20 min best');
 await expect(how).toContainText('5 s 3.9×, 1 min 1.95×, 5 min 1.12× of 20 min power');
 await expect(how).toContainText('compared with the average of the durations you have a best for, 100');
 await expect(how).toContainText('10% or more above is a relative strength, 10% or more below a relative limiter');
 await expect(how).toContainText('3 rides with power, a 20 min best and 3 durations with a best');
 await expect(how).toContainText('It describes you,');
 await expect(how).toContainText('not a ranking against other riders');
 await expect(how).toContainText('haven’t ridden all-out yet');
 await expect(how.getByRole('listitem')).toHaveText([sprintLine, twentyLine]);
 await expect(how.getByText(sprintLine)).toBeVisible();
 await expect(how.getByText('the durations you have a best for')).toBeVisible();
 await expect(how).not.toContainText('1 min best');
 await expect(how).not.toContainText('5 min best');
 await expect(profile.getByRole('checkbox', {name: 'Aim my weekly hard session at my limiter'})).toBeChecked();
 const planNote = profile.locator('.power-profile-note');
 await expect(planNote).toContainText('the weakest limiter over the last 90 days of all rides');
 await expect(planNote).toContainText(limiterRuleSentence);
 await expect(planNote).toContainText('Which session each limiter gets is a working estimate, not a published standard.');

 const bars = profile.getByRole('list', {name: 'Each duration against the rider’s own average'}).getByRole('listitem');
 await expect(bars).toHaveCount(4);
 await expect(bars.nth(0)).toHaveAttribute('data-kind', 'strength');
 await expect(bars.nth(0)).toContainText('120 · Relative strength');
 await expect(bars.nth(1)).toContainText('No best in this period');
 await expect(bars.nth(2)).toContainText('98 · Near your average');
 await expect(bars.nth(3)).toHaveAttribute('data-kind', 'limiter');
 await expect(bars.nth(3)).toContainText('85 · Relative limiter');

 const efforts = profile.locator('.power-profile-efforts');
 await expect(efforts.getByRole('link', {name: 'Town sign'})).toHaveAttribute('href', '/activities/44');
 await expect(efforts.getByRole('link', {name: 'Climb'})).toHaveAttribute('href', '/activities/45');
 await expect(efforts).toContainText('1400 W · 20 W/kg at 70 kg that day');
 await expect(profile.locator('.power-profile-change')).toHaveText(changeSentence);
 await expect(profile.locator('.power-profile-history')).toContainText('Only 1 ride with power in this period; at least 3 are needed to judge the shape.');
 await expect(profile.locator('.power-profile-history')).toContainText('No 20-minute power best in this period, and every duration is compared with it.');
 await expect(profile.locator('.power-profile-history')).toContainText('All-rounder: 5 s 100, 1 min 100, 5 min 100, 20 min 100');
 expect(searches[0]).toBe('');
 expect(page.url()).toContain('/performance');
 expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
});

test('says why a block with too few rides cannot be judged', async ({page}) => {
 await install(page, 'athlete', {current: unmetProfile});
 await page.goto(baseURL + '/performance');
 const profile = page.locator('.power-profile');
 await expect(profile.getByRole('heading', {name: notJudgedFinding})).toBeVisible();
 await expect(profile.locator('.missing-data')).toHaveText('Only 1 ride with power in this period; at least 3 are needed to judge the shape.');
 await expect(profile.locator('.power-profile-bars')).toHaveCount(0);
 await expect(profile.getByText('Relative strength', {exact: true})).toHaveCount(0);
 await expect(profile.getByText('Relative limiter', {exact: true})).toHaveCount(0);
 await expect(profile.getByRole('link', {name: 'Spin'})).toHaveAttribute('href', '/activities/8');
 await expect(profile).toContainText('5 s: 900 W');
 const how = await openHow(profile);
 await expect(how).toContainText('3 rides with power, a 20 min best and 3 durations with a best');
 await expect(how.locator('.rule-note-estimate')).toHaveText(ESTIMATE);
 await expect(how.getByRole('listitem')).toHaveCount(0);
 await expect(profile.locator('.power-profile-note')).not.toContainText('Each limiter has its own session');
 await expect(profile.locator('.power-profile-note')).not.toContainText('working estimate');
});

test('refetches the profile when the ride type changes', async ({page}) => {
 const {searches} = await install(page, 'athlete');
 await page.goto(baseURL + '/performance');
 const profile = page.locator('.power-profile');
 await expect(profile.getByRole('heading', {name: sprinterFinding})).toBeVisible();
 const rideType = page.getByLabel('Ride type');
 await rideType.selectOption('indoor');
 await expect(profile.getByRole('heading', {name: timeTrialFinding})).toBeVisible();
 await expect(profile.getByText('85 · Relative limiter')).toBeVisible();
 await rideType.selectOption('outdoor');
 await expect(profile.getByRole('heading', {name: notJudgedFinding})).toBeVisible();
 await rideType.selectOption('all');
 await expect(profile.getByRole('heading', {name: sprinterFinding})).toBeVisible();
 expect(searches).toEqual(['', '?ride_type=indoor', '?ride_type=outdoor', '']);
});

const partialAllRounder = {
 ...shell,
 periods: [
  {
   start: '2026-09-18', end: '2026-12-16', rides: 4, rides_with_power: 4, efforts: [],
   judged: true, relative: {'5': 100, '300': 100, '1200': 100},
   strengths: [], limiters: [], type: 'all_rounder', type_label: 'All-rounder',
  },
  {
   start: '2026-06-20', end: '2026-09-17', rides: 4, rides_with_power: 4, efforts: [],
   judged: true, relative: {'5': 100, '300': 100, '1200': 100},
   strengths: [], limiters: [], type: 'all_rounder', type_label: 'All-rounder',
  },
 ],
};

test('an even profile names only the durations that have a best', async ({page}) => {
 await install(page, 'athlete', {current: partialAllRounder});
 await page.goto(baseURL + '/performance');
 const profile = page.locator('.power-profile');
 await expect(profile.getByRole('heading', {name: 'Your 5 s, 5 min and 20 min power are evenly matched: an all-rounder shape'})).toBeVisible();
 const how = await openHow(profile);
 await expect(how.getByText('compared with the average of the durations you have a best for, 100')).toBeVisible();
 await expect(how.getByRole('listitem')).toHaveCount(0);
 const bars = profile.getByRole('list', {name: 'Each duration against the rider’s own average'}).getByRole('listitem');
 await expect(bars).toHaveCount(4);
 await expect(bars.nth(1)).toContainText('No best in this period');
 await expect(profile.locator('.power-profile-change')).toHaveText('Same shape as the 90 days to Sep 17, 2026 (all-rounder).');
 await expect(profile.locator('.power-profile-history')).toContainText('All-rounder: 5 s 100, 5 min 100, 20 min 100');
 await expect(profile.locator('.power-profile-history')).not.toContainText('1 min');
});

const thinProfile = {
 ...shell,
 periods: [
  {
   start: '2026-09-18', end: '2026-12-16', rides: 4, rides_with_power: 2, judged: false, reason: 'few_durations',
   efforts: [
    {seconds: 5, duration: '5 s', tests: 'sprint', watts: 1100, w_kg: null, weight_kg: null, ride_id: 3, ride: '', date: '2026-12-02'},
   ],
  },
  {
   start: '2026-06-20', end: '2026-09-17', rides: 3, rides_with_power: 0, efforts: [],
   judged: false, reason: 'few_rides',
  },
 ],
};

test('names a thin period and a period with no power rides', async ({page}) => {
 await install(page, 'athlete', {current: thinProfile});
 await page.goto(baseURL + '/performance');
 const profile = page.locator('.power-profile');
 await expect(profile.getByRole('heading', {name: notJudgedFinding})).toBeVisible();
 await expect(profile.locator('.missing-data')).toHaveText('Too few of the 5 s, 1, 5 and 20-minute durations have a best in this period.');
 await expect(profile.locator('.power-profile-bars')).toHaveCount(0);
 await expect(profile.locator('.power-profile-change')).toHaveCount(0);
 const efforts = profile.locator('.power-profile-efforts');
 await expect(efforts.getByRole('link', {name: 'Cycling ride'})).toHaveAttribute('href', '/activities/3');
 await expect(efforts).toContainText('5 s: 1100 W');
 await expect(efforts).not.toContainText('W/kg');
 await expect(profile.locator('.power-profile-history')).toContainText('No rides with power in this period. Ride with a power meter or smart trainer, then import from Strava or a FIT file.');
});

const sameTypeShift = {
 ...shell,
 periods: [
  {
   start: '2026-09-18', end: '2026-12-16', rides: 4, rides_with_power: 4, efforts: [],
   judged: true, relative: {'5': 120, '60': 100, '300': 95, '1200': 100},
   strengths: [5], limiters: [], type: 'sprinter', type_label: 'Sprinter',
  },
  {
   start: '2026-06-20', end: '2026-09-17', rides: 4, rides_with_power: 4, efforts: [],
   judged: true, relative: {'5': 120, '60': 100, '300': 95, '1200': 80},
   strengths: [5], limiters: [1200], type: 'sprinter', type_label: 'Sprinter',
  },
 ],
};

test('names only the strength, and a duration that moved while the type stayed', async ({page}) => {
 await install(page, 'athlete', {current: sameTypeShift});
 await page.goto(baseURL + '/performance');
 const profile = page.locator('.power-profile');
 await expect(profile.getByRole('heading', {name: 'Sprinter shape: 5 s is your relative strength'})).toBeVisible();
 await expect(profile.getByRole('heading', {name: 'limiter'})).toHaveCount(0);
 const bars = profile.getByRole('list', {name: 'Each duration against the rider’s own average'}).getByRole('listitem');
 await expect(bars.nth(0)).toHaveAttribute('data-kind', 'strength');
 await expect(bars.nth(3)).toHaveAttribute('data-kind', 'even');
 await expect(profile.locator('.power-profile-change')).toHaveText('Since the 90 days to Sep 17, 2026: 20 min went from relative limiter to near your average.');
});

test('shows a status line when the profile reply has no periods', async ({page}) => {
 await install(page, 'athlete', {emptyReply: true});
 await page.goto(baseURL + '/performance');
 const profile = page.locator('.power-profile');
 await expect(profile.getByRole('status')).toHaveText('Couldn’t load the power profile. The reply had no profile.');
 await expect(profile.locator('.power-profile-bars')).toHaveCount(0);
 await expect(page.getByLabel('Ride type')).toBeVisible();
});

test('retries after the power profile fails to load', async ({page}) => {
 const {searches} = await install(page, 'athlete', {failFirst: true});
 await page.goto(baseURL + '/performance');
 const profile = page.locator('.power-profile');
 await expect(profile.getByRole('status')).toHaveText('Couldn’t load the power profile. The profile service is down.');
 await profile.getByRole('button', {name: 'Try again'}).click();
 await expect(profile.getByRole('heading', {name: sprinterFinding})).toBeVisible();
 expect(searches).toHaveLength(2);
});

test('a coach reads the profile and adds its limiter to the private profile @smoke', async ({page}) => {
 await page.setViewportSize({width: 390, height: 800});
 const {searches, saves} = await install(page, 'coach');
 await page.goto(baseURL + '/coaching/11');
 const profile = page.locator('.power-profile');
 await expect(page.getByRole('heading', {name: "Ann's Calendar"})).toBeVisible();
 await expect(profile.getByRole('heading', {name: sprinterFinding})).toBeVisible();
 const how = await openHow(profile);
 await expect(how.getByText('divided by their 20 min best')).toBeVisible();
 await expect(how).toContainText('the average of the durations they have a best for');
 await expect(how).toContainText('It describes this rider,');
 await expect(how).toContainText('they haven’t ridden all-out yet');
 await expect(how.getByRole('listitem').first()).toContainText('Their 5 s best, 1400 W, is 4.67× their 20 min best of 300 W');
 await expect(how.getByRole('listitem').last()).toContainText('against their average it sits at 85, 15% below their own average: a relative limiter');
 await expect(profile.getByRole('checkbox', {name: 'Aim their weekly hard session at their limiter'})).toBeChecked();
 await expect(profile.locator('.power-profile-note')).toContainText(limiterRuleSentence);
 await expect(profile.getByRole('link', {name: 'Town sign'})).toHaveAttribute('href', '/coaching/11/rides/44');
 await expect(profile.getByRole('textbox')).toHaveCount(0);
 expect(searches[0]).toBe('');

 const panel = page.getByRole('region', {name: 'Athlete profile'});
 await panel.getByRole('button', {name: 'Add profile'}).click();
 await panel.getByLabel('Limiters').fill('Sprint repeatability');
 await panel.getByRole('button', {name: 'Add from power profile'}).click();
 await expect(panel.getByLabel('Limiters')).toHaveValue(`Sprint repeatability\n${limiterNote}`);
 await expect(panel.getByRole('button', {name: 'Add from power profile'})).toHaveCount(0);
 await panel.getByRole('button', {name: 'Save profile'}).click();
 // The note is also in the form, so wait for the form to close: that happens once the save has gone through.
 await expect(panel.getByRole('button', {name: 'Edit profile'})).toBeVisible();
 await expect(panel.getByText(limiterNote)).toBeVisible();
 expect(saves).toEqual([{
  goals: '', limiters: `Sprint repeatability\n${limiterNote}`, injury_history: '', notes: '', expected_updated_at: null,
 }]);

 await panel.getByRole('button', {name: 'Edit profile'}).click();
 await expect(panel.getByRole('button', {name: 'Add from power profile'})).toHaveCount(0);
 expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
});

test('hides the limiter shortcut when the profile cannot be judged', async ({page}) => {
 await install(page, 'coach', {current: unmetProfile});
 await page.goto(baseURL + '/coaching/11');
 const panel = page.getByRole('region', {name: 'Athlete profile'});
 await expect(page.locator('.power-profile').locator('.missing-data')).toHaveText('Only 1 ride with power in this period; at least 3 are needed to judge the shape.');
 await panel.getByRole('button', {name: 'Add profile'}).click();
 await expect(panel.getByRole('button', {name: 'Add from power profile'})).toHaveCount(0);
});

test('a judged profile with no limiter does not offer one to add', async ({page}) => {
 await install(page, 'coach', {current: partialAllRounder});
 await page.goto(baseURL + '/coaching/11');
 await expect(page.locator('.power-profile').getByRole('heading', {name: 'Your 5 s, 5 min and 20 min power are evenly matched: an all-rounder shape'})).toBeVisible();
 await expect(page.getByRole('region', {name: 'Athlete profile'})).toHaveCount(1);
 const panel = page.getByRole('region', {name: 'Athlete profile'});
 await panel.getByRole('button', {name: 'Add profile'}).click();
 await expect(panel.getByRole('button', {name: 'Add from power profile'})).toHaveCount(0);
});

test('the limiter shortcut stays off when the note would not fit', async ({page}) => {
 await install(page, 'coach');
 await page.goto(baseURL + '/coaching/11');
 const panel = page.getByRole('region', {name: 'Athlete profile'});
 await expect(page.locator('.power-profile').getByRole('heading', {name: sprinterFinding})).toBeVisible();
 await panel.getByRole('button', {name: 'Add profile'}).click();
 await panel.getByLabel('Limiters').fill('x'.repeat(500 - limiterNote.length - 1));
 await expect(panel.getByRole('button', {name: 'Add from power profile'})).toBeEnabled();
 await panel.getByLabel('Limiters').fill('x'.repeat(500 - limiterNote.length));
 await expect(panel.getByRole('button', {name: 'Add from power profile'})).toBeDisabled();
});

test('a confirmed profile and limiter rule leave off the working estimate', async ({page}) => {
 await install(page, 'athlete', {current: {
  ...sprinterProfile, rule_confirmed: true, limiter_rule: {...limiterRule, confirmed: true},
 }});
 await page.goto(baseURL + '/performance');
 const profile = page.locator('.power-profile');
 const note = profile.locator('details.rule-note');
 await note.locator('summary').click();
 await expect(note).toHaveJSProperty('open', true);
 await expect(note.locator('.rule-note-estimate')).toHaveCount(0);
 await expect(note).toContainText(sprintLine);
 await expect(profile.locator('.power-profile-note')).toContainText(limiterRuleSentence);
 await expect(profile.locator('.power-profile-note')).not.toContainText('working estimate');
});
