// @covers frontend/src/components/week/TrainingBlockReview.tsx
// @covers frontend/src/components/week/trainingBlockReview.css
// @covers frontend/src/components/RideIntervalAnalysis.tsx
// @covers frontend/src/api/trainingWeek.ts
// @covers frontend/src/pages/WeeklyPlan.tsx
// @covers frontend/src/utils/calendarDates.ts
// @covers frontend/src/components/week/WeekSuggestions.tsx
// @covers frontend/src/components/week/SessionCard.tsx
// @covers frontend/src/components/workout/WorkoutStepChart.tsx
import {expect, test, type Locator, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const frontendDir = path.resolve(process.cwd(), 'frontend');
const signedInUser = {email: 'rider@example.com', username: 'rider', email_verified: true};
const dashboard = {
 athlete: {id: 7, name: 'Demo Athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete'},
 state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [],
 announcements: [],
};

type Season = {
 block: 'base' | 'build' | 'peak' | 'taper';
 label: string;
 weeks_to_race: number;
 purpose: string;
 applied: boolean;
} | null;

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

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function trainingWeek(season: Season, objectiveLabel: string) {
 return {
  week_start: '2026-12-07',
  week: {
   id: 1,
   week_start: '2026-12-07',
   week_end: '2026-12-13',
   objective: 'threshold_development',
   reviewed: false,
   generated_at: '2026-12-07T15:00:00Z',
   analysis: {
    objective_label: objectiveLabel,
    objective_reason: 'The week follows the season block unless a safety rule chose it.',
    ftp_status: 'current',
    target_mode: 'power',
    assessments: {},
    snapshot: {last_8_weeks: [], last_7_days: []},
    observations: [],
    data_gaps: [],
    kept_scheduled: [],
    season,
   },
   coach_notes: {objective: objectiveLabel, hardest: [], recovery: '', watch: [], change_triggers: []},
   load_checks: [],
   totals: {ride_minutes: 360, ride_days: 4, hard_sessions: 2, long_ride: null, strength_sessions: 0, strength_minutes: 0, completed: 0},
   days: WEEKDAYS.map((weekday, index) => ({
    date: `2026-12-${String(7 + index).padStart(2, '0')}`,
    weekday,
    sessions: [],
   })),
  },
  scheduled: [],
  suggestions: [],
  has_activities: true,
  preferences: {},
 };
}

async function openPlan(page: Page, season: Season, objectiveLabel: string, extraRoutes?: () => Promise<void>) {
 // Replace any stub from an earlier navigation, so each case gets only its own fixture.
 await page.unroute('http://localhost:8000/**');
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  const body = url.includes('/auth/session/') ? {user: signedInUser, csrf_token: 'test'}
   : url.includes('/training-week/') ? trainingWeek(season, objectiveLabel)
   : url.includes('/activities/') || url.includes('/training-plans/') || url.includes('/workout-templates/') ? []
   : url.includes('/dashboard/') ? dashboard
   : url.includes('/strava/status/') ? {connected: false}
   : {};
  await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
 });
 await extraRoutes?.();
 await page.goto(baseURL + '/plan');
 return page.getByRole('region', {name: 'This week at a glance'});
}

function seasonStat(glance: Locator) {
 return glance.locator('.wk-stat').filter({hasText: /^Season/});
}

test.beforeAll(async () => {
 await startVite();
});

test.afterAll(() => {
 devServer?.kill('SIGTERM');
});

test('an applied season block names the block, the weeks left, and what it is for @smoke', async ({page}) => {
 const glance = await openPlan(page, {
  block: 'build', label: 'Build', weeks_to_race: 7, purpose: 'raise threshold with structured hard sessions', applied: true,
 }, 'Threshold development');
 await expect(glance).toBeVisible();
 await expect(glance.locator('.wk-goal strong')).toHaveText('Threshold development');
 const season = seasonStat(glance);
 await expect(season.locator('strong')).toHaveText('Build block');
 await expect(season.locator('small')).toHaveText('7 wk to A race');
 await expect(glance.locator('.wk-summary-notes')).toBeVisible();
 await expect(glance.locator('.wk-summary-notes')).toContainText('This block aims to raise threshold with structured hard sessions.');
 await expect(season).not.toHaveAttribute('title');
 await expect(glance.getByText('Planned cycling')).toBeVisible();
 await expect(glance.getByText('6h')).toBeVisible();
});

test('race week says race week, and one week out still counts the week @smoke', async ({page}) => {
 const raceWeek = await openPlan(page, {
  block: 'taper', label: 'Taper', weeks_to_race: 0, purpose: 'cut volume so you arrive fresh', applied: true,
 }, 'Race preparation');
 await expect(raceWeek).toBeVisible();
 const taper = seasonStat(raceWeek);
 await expect(taper.locator('strong')).toHaveText('Taper block');
 await expect(taper.locator('small')).toHaveText('race week');
 await expect(taper).not.toContainText('0 wk');
 await expect(raceWeek.locator('.wk-summary-notes')).toBeVisible();
 await expect(raceWeek.locator('.wk-summary-notes')).toContainText('This block aims to cut volume so you arrive fresh.');

 const oneOut = await openPlan(page, {
  block: 'taper', label: 'Taper', weeks_to_race: 1, purpose: 'cut volume so you arrive fresh', applied: true,
 }, 'Race preparation');
 await expect(seasonStat(oneOut).locator('small')).toHaveText('1 wk to A race');
});

test('a week the block did not choose keeps the block and says which goal overrode it @smoke', async ({page}) => {
 const glance = await openPlan(page, {
  block: 'build', label: 'Build', weeks_to_race: 7, purpose: 'raise threshold with structured hard sessions', applied: false,
 }, 'Recovery');
 await expect(glance).toBeVisible();
 const generated = await page.evaluate(iso => new Date(iso).toLocaleDateString(undefined, {month: 'short', day: 'numeric', year: 'numeric'}), '2026-12-07T15:00:00Z');
 await expect(page.getByText(`generated ${generated}`)).toBeVisible();
 await expect(glance.locator('.wk-goal strong')).toHaveText('Recovery');
 const season = seasonStat(glance);
 await expect(season.locator('strong')).toHaveText('Build block');
 await expect(season.locator('small')).toHaveText('7 wk to A race');
 await expect(glance.locator('.wk-summary-notes')).toBeVisible();
 await expect(glance.locator('.wk-summary-notes')).toContainText(
  'This week\u2019s plan comes from your recent riding (recovery) rather than the build block.',
 );
});

test('no upcoming race leaves the season stat off the week', async ({page}) => {
 const glance = await openPlan(page, null, 'Aerobic base');
 await expect(glance).toBeVisible();
 await expect(glance.locator('.wk-goal strong')).toHaveText('Aerobic base');
 await expect(seasonStat(glance)).toHaveCount(0);
});

test('a camp-day ride is guided by feel and says why @smoke', async ({page}) => {
 const week = trainingWeek(null as unknown as Season, 'Aerobic base');
 week.week.days[2].sessions = [{
  id: 31, date: '2026-12-09', title: 'Endurance ride', workout_type: 'Endurance', session_type: 'endurance',
  duration_minutes: 60, hard: false, source: 'generated', purpose: 'Aerobic endurance',
  why: 'Aerobic only. Day 1 of your altitude camp: no hard sessions while you adjust.',
  guidance: {summary: 'RPE 3–4/10', primary: 'RPE (no device target)', rpe: '3–4/10',
   camp: 'Altitude camp: power and heart rate both read differently at altitude, so ride by feel (RPE) and expect less power for the same effort.'},
  params: {duration_min: 60}, edited: false, original: null, exportable: false, exercises: null, status: 'planned', completed: null,
  structure: {version: 1, steps: [{kind: 'work', label: 'Endurance', instruction: 'Steady.', duration: {type: 'time', seconds: 3600},
   target: {type: 'rpe', low: 3, high: 4}, cadence: null, ramp: false}]},
 }] as never;
 await page.unroute('http://localhost:8000/**');
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  const body = url.includes('/auth/session/') ? {user: signedInUser, csrf_token: 'test'}
   : url.includes('/training-week/') ? week
   : url.includes('/dashboard/') ? dashboard
   : url.includes('/activities/') || url.includes('/training-plans/') || url.includes('/workout-templates/') ? []
   : url.includes('/strava/status/') ? {connected: false}
   : {};
  await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
 });
 await page.goto(baseURL + '/plan');
 const card = page.locator('article, li, div').filter({has: page.getByRole('heading', {name: 'Endurance ride'})}).last();
 await card.getByRole('button', {name: 'View workout'}).click();
 await expect(card.getByText('Work · Endurance')).toBeVisible();
 await expect(card.getByText('Steady.')).toBeVisible();
 await expect(card.getByRole('img', {name: 'Workout structure chart'}).locator('[title]')).toHaveCount(0);
 await expect(card.getByText('RPE (no device target)')).toBeVisible();
 await expect(card.getByText(/^Altitude camp: power and heart rate both read differently/)).toBeVisible();
 await card.getByRole('button', {name: 'Why this workout?'}).click();
 await expect(card.getByText(/Day 1 of your altitude camp/)).toBeVisible();
});

test('a rider applies their own plan change and leaves a coach review untouched @smoke', async ({page}) => {
 const week = trainingWeek(null as unknown as Season, 'Aerobic base');
 week.suggestions = [
  {key: 'make-up', workout_id: 31, action: 'replace', value: 'endurance', title: 'Threshold', change: 'Replace with an endurance ride', reason: 'The key session was missed.', ride_id: 88, coach_review: false},
  {key: 'ease', workout_id: 32, action: 'ease', value: 'lower', title: 'Sweet spot', change: 'Ease the next one', reason: 'Most of the work time was below target.', ride_id: 89, coach_review: true},
  {key: 'move', workout_id: 33, action: 'move', value: '2026-12-11', title: 'VO2', change: 'Move to Friday', reason: 'It sits beside another hard day.', coach_review: false},
 ] as never;
 const posts: {start: string; keys: string[]}[] = [];
 await page.unroute('http://localhost:8000/**');
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  const request = route.request();
  if (request.method() === 'POST' && url.includes('/training-week/suggestions/apply/')) {
   const posted = request.postDataJSON() as {start: string; keys: string[]};
   posts.push(posted);
   await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({
    ...week, suggestions: [], applied: posted.keys, skipped: ['move'],
   })});
   return;
  }
  const body = url.includes('/auth/session/') ? {user: signedInUser, csrf_token: 'test'}
   : url.includes('/training-week/') ? week
   : url.includes('/dashboard/') ? dashboard
   : url.includes('/activities/') || url.includes('/training-plans/') || url.includes('/workout-templates/') ? []
   : url.includes('/strava/status/') ? {connected: false}
   : {};
  await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
 });
 await page.goto(baseURL + '/plan');
 const changes = page.getByRole('region', {name: 'Suggested changes'});
 await expect(changes.getByRole('heading', {name: 'Suggested changes'})).toBeVisible();
 const threshold = changes.getByRole('listitem').filter({hasText: 'Threshold'});
 await expect(threshold.getByRole('checkbox', {name: 'Select change for Threshold'})).toBeChecked();
 await expect(threshold.getByRole('link', {name: 'View ride'})).toHaveAttribute('href', '/activities/88');
 const sweet = changes.getByRole('listitem').filter({hasText: 'Sweet spot'});
 await expect(sweet.getByText('Your coach reviews this change.')).toBeVisible();
 await expect(sweet.getByRole('checkbox')).toHaveCount(0);
 await expect(sweet.getByRole('link', {name: 'View ride'})).toHaveAttribute('href', '/activities/89');
 await expect(changes.getByRole('button', {name: 'Apply all'})).toBeEnabled();
 await changes.getByRole('checkbox', {name: 'Select change for VO2'}).uncheck();
 await expect(changes.getByRole('button', {name: 'Apply selected'})).toBeEnabled();
 await changes.getByRole('button', {name: 'Apply selected'}).click();
 await expect(page.getByRole('status').filter({hasText: 'Applied 1.'})).toHaveText('Applied 1. 1 no longer fit the week and were skipped.');
 expect(posts).toEqual([{start: '2026-12-07', keys: ['make-up']}]);
});

test('reviews saved and missing weekly baselines and opens the moved workout on its calendar date @smoke', async ({page}) => {
 const requests: string[] = [];
 const review = {
  start: '2026-10-26', end: '2026-11-02', latest_completed_date: '2026-12-06',
  blocks: [{label: 'Build', goal_date: '2026-12-13', start: '2026-10-26', end: '2026-11-02'}],
  weeks: [{
   start: '2026-10-26', end: '2026-11-01',
   planned: {seconds: 7200, load: 110, saved_at: '2026-10-26T10:00:00Z'},
   actual: {seconds: 5400, load: 75, rides: 2, rides_with_load: 1},
   sessions: [
    {id: 64, title: 'Threshold repeats', date: '2026-10-28', seconds: 3600, key: true, status: 'completed',
     moved: true, workout_id: 64, scheduled_date: '2026-11-03',
     ride: {id: 18, title: 'On the rollers', date: '2026-11-03', seconds: 3900},
     intervals: {status: 'recorded', metric: 'power', below_seconds: 300, within_seconds: 840, above_seconds: 60}},
    {id: 65, title: 'Missed tempo', date: '2026-10-31', seconds: 3600, key: true, status: 'missed',
     moved: false, workout_id: 65, scheduled_date: '2026-10-31', ride: null},
   ],
   extra_rides: [
    {status: 'unplanned', ride: {id: 19, title: 'Cafe spin', date: '2026-10-30', seconds: 1800}},
    {status: 'added', ride: {id: 20, title: 'Recovery spin', date: '2026-10-29', seconds: 2400},
     easy: {level: 'hard', reason: 'relative effort 95 per hour', harder: true}},
   ],
   execution: {key_rides: 1, key_rides_with_intervals: 1, key_rides_without_target_time: 0, below_seconds: 300, within_seconds: 840, above_seconds: 60,
    easy_rides: 1, easy_harder: 1, easy_unknown: 0, unlinked_rides: 1},
  }, {
   start: '2026-11-02', end: '2026-11-08', planned: null,
   actual: {seconds: 3900, load: 85, rides: 1, rides_with_load: 1}, sessions: [], extra_rides: [],
   execution: {key_rides: 0, key_rides_with_intervals: 0, key_rides_without_target_time: 0, below_seconds: 0, within_seconds: 0, above_seconds: 0,
    easy_rides: 0, easy_harder: 0, easy_unknown: 0, unlinked_rides: 1},
  }],
 };
 await openPlan(page, null, 'Maintain', async () => {
  await page.route(/\/api\/training-block-review\//, route => {
   const query = new URL(route.request().url()).search;
   requests.push(query);
   return route.fulfill({json: query ? {...review, start: '2026-11-02', weeks: [review.weeks[1]]} : review});
  });
  await page.route('http://localhost:8000/api/workouts/', route => route.fulfill({json: [{
   id: 64, name: 'Threshold repeats', workout_type: 'Threshold', scheduled_date: '2026-11-03',
   duration_minutes: 60, target_intensity: 0.9, status: 'completed', notes: '',
  }]}));
 });
 await page.getByText('Training block review', {exact: true}).click();
 const panel = page.locator('.training-block-review');
 await expect(panel.getByRole('heading', {name: /Build block/})).toBeVisible();
 await expect(panel.getByText('1h 30m', {exact: true})).toBeVisible();
 await expect(panel.getByText('Load available for 1 of 2 recorded rides.')).toBeVisible();
 await expect(panel.getByText('No saved baseline', {exact: true})).toBeVisible();
 const ridden = panel.getByRole('region', {name: 'How the week was ridden'}).first();
 await expect(ridden).toContainText('70% of interval time in target on key sessions');
 await expect(ridden.getByText('14:00', {exact: true})).toBeVisible();   // in target, as text beside the bar
 await expect(ridden).toContainText('1 of 1 easy ride ridden harder than planned');
 await expect(ridden).toContainText('1 ride not linked to a planned workout is left out.');
 await panel.getByText(/Sessions · 1 of 2 key rides recorded/).click();
 await expect(panel.getByText('Moved · Completed', {exact: true})).toBeVisible();
 await expect(panel.getByText('Missed', {exact: true})).toBeVisible();
 await expect(panel.getByText('Unplanned', {exact: true})).toBeVisible();
 await expect(panel.getByText('70% of interval time in power target', {exact: true})).toBeVisible();
 await expect(panel.getByText('Easy ride ridden harder than planned (relative effort 95 per hour)', {exact: true})).toBeVisible();
 const moved = panel.getByRole('listitem').filter({hasText: 'Threshold repeats'});
 await expect(moved.getByRole('link', {name: /Ride ·/})).toHaveAttribute('href', '/activities/18');
 await moved.getByRole('link', {name: 'Show Threshold repeats on calendar'}).click();
 await expect(page).toHaveURL(/\/calendar\?date=2026-11-03#calendar-workout-64$/);
 await expect(page.locator('#calendar-workout-64')).toBeFocused();
 await expect(page.locator('#calendar-workout-64')).toContainText('Threshold repeats');

 await page.goBack();
 await page.getByText('Training block review', {exact: true}).click();
 await panel.getByLabel('First week').fill('2026-11-02');
 await panel.getByRole('button', {name: 'Review weeks'}).click();
 await expect.poll(() => requests.at(-1)).toBe('?start=2026-11-02&end=2026-11-02');
 await expect(panel.getByRole('heading', {name: /Completed weeks/})).toBeVisible();
 await page.setViewportSize({width: 360, height: 850});
 expect(await panel.evaluate(node => node.scrollWidth - node.clientWidth)).toBe(0);
});

test('block review tells heart-rate time, unusable targets, and easy rides that stayed easy apart @smoke', async ({page}) => {
 const execution = (over: Record<string, number>) => ({
  key_rides: 0, key_rides_with_intervals: 0, key_rides_without_target_time: 0,
  below_seconds: 0, within_seconds: 0, above_seconds: 0,
  easy_rides: 0, easy_harder: 0, easy_unknown: 0, unlinked_rides: 0, ...over,
 });
 const review = {
  start: '2026-10-19', end: '2026-11-08', latest_completed_date: '2026-12-06', blocks: [],
  weeks: [{
   start: '2026-10-19', end: '2026-10-25',
   planned: {seconds: 10800, load: 140, saved_at: '2026-10-19T10:00:00Z'},
   actual: {seconds: 9000, load: 100, rides: 5, rides_with_load: 5},
   sessions: [
    {id: 81, title: 'VO2 repeats', date: '2026-10-20', seconds: 3600, key: true, status: 'completed',
     moved: false, workout_id: 81, scheduled_date: '2026-10-20',
     ride: {id: 31, title: 'VO2 on the turbo', date: '2026-10-20', seconds: 3600},
     intervals: {status: 'recorded', metric: 'heart_rate', below_seconds: 100, within_seconds: 300, above_seconds: 100}},
    {id: 82, title: 'Threshold', date: '2026-10-22', seconds: 3600, key: true, status: 'completed',
     moved: false, workout_id: 82, scheduled_date: '2026-10-22',
     ride: {id: 32, title: 'Threshold ride', date: '2026-10-22', seconds: 3500},
     intervals: null},
    {id: 83, title: 'Sweet spot', date: '2026-10-24', seconds: 3600, key: true, status: 'completed',
     moved: false, workout_id: 83, scheduled_date: '2026-10-24',
     ride: {id: 33, title: 'Sweet spot ride', date: '2026-10-24', seconds: 3400},
     intervals: {status: 'no_usable_time'}},
    {id: 84, title: 'Recovery', date: '2026-10-21', seconds: 2400, key: false, status: 'completed',
     moved: false, workout_id: 84, scheduled_date: '2026-10-21',
     ride: {id: 34, title: 'Recovery ride', date: '2026-10-21', seconds: 2400},
     easy: {level: 'easy', reason: 'heart rate in endurance', harder: false}},
    {id: 85, title: 'Endurance', date: '2026-10-23', seconds: 3000, key: false, status: 'completed',
     moved: false, workout_id: 85, scheduled_date: '2026-10-23',
     ride: {id: 35, title: 'Endurance ride', date: '2026-10-23', seconds: 3000},
     easy: {level: 'unknown', reason: 'no heart rate, power or effort', harder: false}},
   ],
   extra_rides: [
    {status: 'unplanned', ride: {id: 36, title: 'Cafe spin', date: '2026-10-25', seconds: 1800}},
    {status: 'unplanned', ride: {id: 37, title: 'Commute', date: '2026-10-19', seconds: 1200}},
   ],
   execution: execution({
    key_rides: 3, key_rides_with_intervals: 1, key_rides_without_target_time: 1,
    below_seconds: 100, within_seconds: 300, above_seconds: 100,
    easy_rides: 2, easy_unknown: 1, unlinked_rides: 2,
   }),
  }, {
   start: '2026-10-26', end: '2026-11-01',
   planned: {seconds: 3600, load: 50, saved_at: '2026-10-26T10:00:00Z'},
   actual: {seconds: 3600, load: 40, rides: 1, rides_with_load: 1},
   sessions: [{id: 86, title: 'Over-unders', date: '2026-10-28', seconds: 3600, key: true, status: 'completed',
    moved: false, workout_id: 86, scheduled_date: '2026-10-28',
    ride: {id: 38, title: 'Over-unders ride', date: '2026-10-28', seconds: 3600},
    intervals: {status: 'no_usable_time'}}],
   extra_rides: [],
   execution: execution({key_rides: 1, key_rides_without_target_time: 1}),
  }, {
   start: '2026-11-02', end: '2026-11-08',
   planned: {seconds: 0, load: 0, saved_at: '2026-11-02T10:00:00Z'},
   actual: {seconds: 0, load: null, rides: 0, rides_with_load: 0},
   sessions: [], extra_rides: [], execution: execution({}),
  }],
 };
 await openPlan(page, null, 'Maintain', async () => {
  await page.route(/\/api\/training-block-review\//, route => route.fulfill({json: review}));
 });
 await page.getByText('Training block review', {exact: true}).click();
 const panel = page.locator('.training-block-review');
 await expect(panel.getByText(/Interval time in target comes from each key ride's interval analysis/)).toBeVisible();
 await expect(panel.getByText(/Each ride counts in the week it was ridden/)).toBeVisible();

 const heartWeek = panel.locator('article.block-review-week').filter({has: page.getByRole('heading', {name: 'Oct 19–25'})});
 const ridden = heartWeek.getByRole('region', {name: 'How the week was ridden'});
 await expect(ridden).toContainText('60% of interval time in target on key sessions');
 await expect(ridden.getByText('Below', {exact: true})).toBeVisible();
 await expect(ridden.getByText('In target', {exact: true})).toBeVisible();
 await expect(ridden.getByText('Above', {exact: true})).toBeVisible();
 await expect(ridden.getByText('1:40', {exact: true})).toHaveCount(2);
 await expect(ridden.getByText('5:00', {exact: true})).toBeVisible();
 await expect(ridden).toContainText('Waiting for analysis: 1 of 3 key rides.');
 await expect(ridden).toContainText('1 of 3 key rides had no usable heart rate or power time against a target.');
 await expect(ridden).toContainText('No easy rides ridden harder than planned (2 easy rides)');
 await expect(ridden).toContainText('1 without heart rate, power or effort to judge');
 await expect(ridden).toContainText('2 rides not linked to a planned workout are left out.');
 await heartWeek.getByText(/Sessions · 3 of 3 key rides recorded/).click();
 await expect(heartWeek.getByRole('listitem').filter({hasText: 'VO2 repeats'}).getByText('60% of interval time in heart-rate target', {exact: true})).toBeVisible();
 await expect(heartWeek.getByRole('listitem').filter({hasText: 'Threshold'}).getByText('Interval time waiting for analysis', {exact: true})).toBeVisible();
 await expect(heartWeek.getByRole('listitem').filter({hasText: 'Sweet spot'}).getByText('Analysed, with no usable time against a target', {exact: true})).toBeVisible();
 await expect(heartWeek.getByRole('listitem').filter({hasText: 'Recovery'}).locator('.block-session-execution')).toHaveCount(0);
 await expect(heartWeek.getByRole('listitem').filter({hasText: 'Endurance'}).locator('.block-session-execution')).toHaveCount(0);

 const emptyTarget = panel.locator('article.block-review-week').filter({has: page.getByRole('heading', {name: 'Oct 26 – Nov 1'})});
 const emptyRidden = emptyTarget.getByRole('region', {name: 'How the week was ridden'});
 await expect(emptyRidden).toContainText('No interval time in target to show for key sessions.');
 await expect(emptyRidden).toContainText('1 of 1 key ride had no usable heart rate or power time against a target.');
 await expect(emptyRidden.locator('.ride-target-time')).toHaveCount(0);
 await expect(emptyRidden).not.toContainText('Not analysed yet');

 const quiet = panel.locator('article.block-review-week').filter({has: page.getByRole('heading', {name: 'Nov 2–8'})});
 await expect(quiet.getByRole('heading', {name: 'Cycling time'})).toBeVisible();
 await expect(quiet.getByRole('region', {name: 'How the week was ridden'})).toHaveCount(0);
});
