// @covers frontend/src/components/GoalProgress.tsx
// @covers frontend/src/components/RuleNote.tsx
// @covers frontend/src/utils/goalProgress.ts
// @covers frontend/src/api/goals.ts
// @covers frontend/src/pages/TrainingAnalysis.tsx
// @covers frontend/src/pages/CoachAthleteCalendar.tsx
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const TIMEZONE = 'America/Los_Angeles';
test.use({locale: 'en-US', timezoneId: TIMEZONE});

const frontendDir = path.resolve(process.cwd(), 'frontend');
const signedInUser = {email: 'rider@example.com', username: 'rider', email_verified: true};
const today = '2026-06-15';

const analysis = {
 athlete_name: 'Rider Lee', today,
 power_model: {
  date: today, cp_watts: 255.4, w_prime_joules: 20000, status: 'estimated',
  efforts: [{seconds: 180, watts: 400.2, ride_id: 4}],
 },
 power_history: [],
 load: {
  race_date: null, projected_form: null, power_rides: 0, estimated_rides: 0,
  days: [{date: today, fitness: 40, fatigue: 32, form: 8, projected: false}],
 },
};

const onTrack = {
 goal: {metric: 'p300', target: 340, target_date: '2026-09-30', set_by: 'you', updated_at: '2026-06-01T12:00:00Z', revision: 'rev-p300'},
 today, status: 'on_track', reason: null,
 points: [{date: '2026-03-31', value: 300}, {date: today, value: 320}],
 current: 320,
 trend: {per_month: 4.2, projected: 350, since: '2026-03-31', points: 3},
 needed_per_month: 5.9,
};

const unconfirmed = {
 goal: {metric: 'w300', target: 5.5, target_date: '2026-09-30', set_by: 'you', updated_at: '2026-06-01T12:00:00Z', revision: 'rev-w300'},
 today, status: 'too_little_data', reason: 'unconfirmed', points: [], current: null, trend: null, needed_per_month: null,
};

const fewPoints = {
 goal: {metric: 'w60', target: 9.5, target_date: '2026-09-30', set_by: 'you', updated_at: '2026-06-01T12:00:00Z', revision: 'rev-w60'},
 today, status: 'too_little_data', reason: 'few_points', points: [], current: null, trend: null, needed_per_month: null,
};

const sprintSuggestion = {
 metric: 'p5', target: 927, target_date: '2026-09-07', limiter: 5, best: 900, gain_pct: 3, trend_per_month: null,
 basis: '5 s is the relative limiter. Best 5 s in the last 90 days: 900 W. The target adds 3%, a modest gain for 12 weeks.',
};

const suggestionGoal = {
 goal: {metric: 'p5', target: 927, target_date: '2026-09-07', set_by: 'you', updated_at: '2026-06-01T12:00:00Z', revision: 'rev-same'},
 today, status: 'on_track', reason: null,
 points: [{date: '2026-03-31', value: 800}, {date: today, value: 900}],
 current: 900,
 trend: {per_month: 10, projected: 940, since: '2026-03-31', points: 3},
 needed_per_month: 8,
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
  '--host', '127.0.0.1', '--port', String(port), '--strictPort',
 ], {cwd: frontendDir, stdio: ['ignore', 'pipe', 'pipe'], env: {...process.env, BROWSER: 'none'}});
 child.stdout?.on('data', chunk => { log += chunk; });
 child.stderr?.on('data', chunk => { log += chunk; });
 const deadline = Date.now() + 20_000;
 while (Date.now() < deadline) {
  if (child.exitCode != null) throw new Error(`Vite exited early\n${log}`);
  try {
   const response = await fetch(url);
   if (response.ok) { devServer = child; baseURL = url; return; }
  } catch { /* not accepting connections yet */ }
  await new Promise(resolve => setTimeout(resolve, 200));
 }
 child.kill('SIGTERM');
 throw new Error(`Vite did not start\n${log}`);
}

function shell(role: 'athlete' | 'coach', name: string) {
 return {
  athlete: {
   id: role === 'coach' ? 3 : 7, name, ftp: 250, weekly_hours: 8, primary_goal: 'Criterium',
   role, timezone: TIMEZONE,
  },
  state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
  recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
  upcoming: [],
  announcements: [],
 };
}

async function install(
 page: Page, role: 'athlete' | 'coach', goalFor: () => unknown,
 suggestionFor: () => {status?: number; body: unknown} = () => ({body: {suggestion: null, reason: 'no_limiter'}}),
) {
 const saved: unknown[] = [];
 const suggestionPath = role === 'coach' ? '/api/coach/athletes/11/goal/suggestion/' : '/api/goal/suggestion/';
 await page.route('http://localhost:8000/**', async route => {
  const url = new URL(route.request().url());
  const {pathname} = url;
  const json = (body: unknown, status = 200) => route.fulfill({
   status, contentType: 'application/json', body: JSON.stringify(body),
  });
  if (pathname === '/api/auth/session/') return json({user: signedInUser, csrf_token: 'test'});
  if (pathname === '/api/dashboard/') return json(shell(role, role === 'coach' ? 'Coach Kim' : 'Rider Lee'));
  if (pathname === '/api/goal/suggestion/' || pathname === '/api/coach/athletes/11/goal/suggestion/') {
   if (pathname !== suggestionPath) return json({detail: 'Not found.'}, 404);
   if (route.request().method() !== 'GET') return json({detail: 'Method not allowed.'}, 405);
   const reply = suggestionFor();
   return json(reply.body, reply.status ?? 200);
  }
  if (pathname === '/api/goal/history/' || pathname === '/api/coach/athletes/11/goal/history/') return json({goals: [], reason: null});
  if (pathname === '/api/goal/' && route.request().method() === 'PUT') {
   saved.push(route.request().postDataJSON());
   return json(onTrack);
  }
  if (pathname === '/api/goal/' || pathname === '/api/coach/athletes/11/goal/') return json(goalFor());
  if (pathname === '/api/performance/analysis/') return json(analysis);
  if (pathname === '/api/coach/athletes/11/workouts/') return json({
   athlete: {id: 11, name: 'Ann Rider', primary_goal: 'Criterium', ftp: 250, weekly_hours: 8},
   workouts: [], events: [], suggestions: [],
  });
  if (pathname === '/api/coach/templates/') return json([]);
  if (pathname === '/api/coach/athletes/11/rides/') return json([]);
  if (pathname === '/api/activities/' || pathname === '/api/workouts/') return json([]);
  return json({});
 });
 return saved;
}

test.beforeAll(async () => {
 await startVite();
});

test.afterAll(() => {
 devServer?.kill('SIGTERM');
});

test('a rider sets a best 5 min power goal and sees whether it is on track @smoke', async ({page}) => {
 const saved = await install(page, 'athlete', () => ({goal: null, today}));
 await page.goto(baseURL + '/performance/analysis');
 const section = page.locator('.goal-progress');
 await expect(section.getByRole('heading', {name: 'No goal set yet'})).toBeVisible();
 await expect(section).toContainText('best 5 s to 20 min power');
 await expect(section).toContainText('you’re on track');
 await expect(section).toContainText('Only you and your coach see this goal.');

 await section.getByRole('button', {name: 'Set a goal'}).click();
 const measure = section.getByLabel('Measure');
 await expect(measure.locator('optgroup[label="Power profile"] option')).toHaveText([
  'Best 5 s power', 'Best 1 min power', 'Best 5 min power', 'Best 20 min power',
  'Best 5 s W/kg', 'Best 1 min W/kg', 'Best 5 min W/kg', 'Best 20 min W/kg',
 ]);

 await measure.selectOption({label: 'Best 5 s power'});
 const watts = section.getByLabel('Target (W)');
 await expect(watts).toHaveAttribute('min', '100');
 await expect(watts).toHaveAttribute('max', '2500');
 await expect(watts).toHaveAttribute('step', '1');
 await watts.fill('99');
 await section.getByRole('button', {name: 'Save goal'}).click();
 expect(await watts.evaluate((el: HTMLInputElement) => el.validity.rangeUnderflow)).toBe(true);
 expect(saved).toEqual([]);

 await measure.selectOption({label: 'Best 1 min W/kg'});
 const perKg = section.getByLabel('Target (W/kg)');
 await expect(perKg).toHaveAttribute('min', '0.5');
 await expect(perKg).toHaveAttribute('max', '20');
 await expect(perKg).toHaveAttribute('step', '0.01');
 await perKg.fill('0.4');
 await section.getByRole('button', {name: 'Save goal'}).click();
 expect(await perKg.evaluate((el: HTMLInputElement) => el.validity.rangeUnderflow)).toBe(true);
 expect(saved).toEqual([]);

 await measure.selectOption({label: 'Best 1 min power'});
 const oneMinute = section.getByLabel('Target (W)');
 await expect(oneMinute).toHaveAttribute('min', '50');
 await expect(oneMinute).toHaveAttribute('max', '1500');
 await expect(oneMinute).toHaveAttribute('step', '1');
 await measure.selectOption({label: 'Best 20 min power'});
 const twenty = section.getByLabel('Target (W)');
 await expect(twenty).toHaveAttribute('min', '50');
 await expect(twenty).toHaveAttribute('max', '800');
 await measure.selectOption({label: 'Best 5 s W/kg'});
 const sprintKg = section.getByLabel('Target (W/kg)');
 await expect(sprintKg).toHaveAttribute('min', '1');
 await expect(sprintKg).toHaveAttribute('max', '30');
 await expect(sprintKg).toHaveAttribute('step', '0.01');
 await measure.selectOption({label: 'Best 5 min W/kg'});
 await expect(section.getByLabel('Target (W/kg)')).toHaveAttribute('max', '10');
 await measure.selectOption({label: 'Best 20 min W/kg'});
 const twentyKg = section.getByLabel('Target (W/kg)');
 await expect(twentyKg).toHaveAttribute('min', '0.5');
 await expect(twentyKg).toHaveAttribute('max', '10');
 await expect(twentyKg).toHaveAttribute('step', '0.01');

 await measure.selectOption({label: 'Best 5 min power'});
 const target = section.getByLabel('Target (W)');
 await expect(target).toHaveAttribute('min', '50');
 await expect(target).toHaveAttribute('max', '800');
 await expect(target).toHaveValue('');
 await target.fill('340');
 await section.getByLabel('By').fill('2026-09-30');
 await section.getByRole('button', {name: 'Save goal'}).click();

 await expect.poll(() => saved).toEqual([{metric: 'p300', target: 340, target_date: '2026-09-30', revision: null}]);
 await expect(section.getByRole('heading', {name: 'On track: at the current rate best 5 min power reaches 350 W by Sep 30, 2026, past the 340 W target'})).toBeVisible();
 const stats = section.locator('.goal-progress-stats');
 await expect(stats.getByText('320 W', {exact: true})).toBeVisible();
 await expect(stats.getByText('340 W', {exact: true})).toBeVisible();
 await expect(stats.getByText('+4.2 W a month', {exact: true})).toBeVisible();
 await expect(section).toContainText('Each value is the best measured effort for this duration in the 90 days before.');
 await expect(section).not.toContainText('confirmed weight');
 await expect(section.getByRole('img', {name: /Best 5 min power by month/})).toContainText('Target 340 W');
 await section.getByText('Values by month').click();
 await expect(section.getByRole('columnheader', {name: 'Best 5 min power'})).toBeVisible();
 await expect(section.getByRole('cell', {name: '320 W'})).toBeVisible();
});

test('a best W/kg goal names the duration and says when weight or rides are missing', async ({page}) => {
 let goal: unknown = unconfirmed;
 await install(page, 'athlete', () => goal);
 await page.goto(baseURL + '/performance/analysis');
 const section = page.locator('.goal-progress');
 await expect(section.getByRole('heading', {name: 'Best 5 min W/kg: too little data yet to say if it reaches 5.50 W/kg by Sep 30, 2026'})).toBeVisible();
 await expect(section).toContainText('Confirm your FTP and weight on Profile to chart them.');
 await expect(section).not.toContainText('hard effort of this length');

 goal = fewPoints;
 await page.reload();
 await expect(section.getByRole('heading', {name: 'Best 1 min W/kg: too little data yet to say if it reaches 9.50 W/kg by Sep 30, 2026'})).toBeVisible();
 await expect(section).toContainText('Rides with measured power and a hard effort of this length fill it in.');
 await expect(section).toContainText('each ride divided by the confirmed weight on its date');
 await expect(section.getByText('9.50 W/kg', {exact: true})).toBeVisible();

 goal = {
  goal: {metric: 'w5', target: 18, target_date: '2026-09-30', set_by: 'you', updated_at: '2026-06-01T12:00:00Z', revision: 'rev-w5'},
  today, status: 'behind', reason: null,
  points: [{date: '2026-03-31', value: 14.2}, {date: today, value: 15.1}],
  current: 15.1,
  trend: {per_month: 0.4, projected: 16.2, since: '2026-03-31', points: 3},
  needed_per_month: 0.86,
 };
 await page.reload();
 await expect(section.getByRole('heading', {name: 'Behind: at the current rate best 5 s W/kg reaches 16.20 W/kg by Sep 30, 2026, short of 18.00 W/kg'})).toBeVisible();
 await expect(section.getByText('+0.40 W/kg a month', {exact: true})).toBeVisible();
 await expect(section.getByRole('img', {name: /Best 5 s W\/kg by month/})).toContainText('18.25 W/kg');
 await expect(section).toContainText('each ride divided by the confirmed weight on its date');
});

test('a coach’s empty goal offers a best 5 s to 20 min power target', async ({page}) => {
 await install(page, 'coach', () => ({goal: null, today}));
 await page.goto(baseURL + '/coaching/11');
 const section = page.locator('.goal-progress');
 await expect(section.getByRole('heading', {name: 'No goal set yet'})).toBeVisible();
 await expect(section).toContainText('best 5 s to 20 min power');
 await expect(section).toContainText('they’re on track');
 await expect(section).toContainText('Only Ann Rider and their coaches see this goal.');
});

test('a coach sees a best power goal that is behind and when weight is unconfirmed', async ({page}) => {
 let goal: unknown = {
  goal: {metric: 'p1200', target: 400, target_date: '2026-09-30', set_by: 'athlete', updated_at: '2026-06-01T12:00:00Z', revision: 'rev-p1200'},
  today, status: 'behind', reason: null,
  points: [{date: '2026-01-31', value: 280}, {date: '2026-03-31', value: 290}, {date: today, value: 300}],
  current: 300,
  trend: {per_month: 4.2, projected: 320, since: '2026-01-31', points: 3},
  needed_per_month: 28.1,
 };
 await install(page, 'coach', () => goal);
 await page.goto(baseURL + '/coaching/11');
 const section = page.locator('.goal-progress');
 await expect(section.getByRole('heading', {name: 'Behind: at the current rate best 20 min power reaches 320 W by Sep 30, 2026, short of 400 W'})).toBeVisible();
 await expect(section).toContainText('Set by Ann Rider.');
 await expect(section).toContainText('Each value is the best measured effort for this duration in the 90 days before.');
 await expect(section).not.toContainText('confirmed weight');
 await expect(section.getByText('+4.2 W a month', {exact: true})).toBeVisible();

 goal = {
  goal: {metric: 'w5', target: 18, target_date: '2026-09-30', set_by: 'you', updated_at: '2026-06-01T12:00:00Z', revision: 'rev-w5'},
  today, status: 'too_little_data', reason: 'unconfirmed', points: [], current: null, trend: null, needed_per_month: null,
 };
 await page.reload();
 await expect(section.getByRole('heading', {name: 'Best 5 s W/kg: too little data yet to say if it reaches 18.00 W/kg by Sep 30, 2026'})).toBeVisible();
 await expect(section).toContainText('The athlete hasn’t confirmed their FTP and weight, so there’s nothing to chart yet.');
 await expect(section).not.toContainText('hard effort of this length');
});

test('a rider uses the suggested limiter goal, changes it, and saves it @smoke', async ({page}) => {
 const saved = await install(page, 'athlete', () => ({goal: null, today}), () => ({body: {suggestion: sprintSuggestion, reason: null}}));
 await page.goto(baseURL + '/performance/analysis');
 const section = page.locator('.goal-progress');
 const suggestion = section.getByRole('group', {name: 'Suggested goal'});
 await expect(suggestion).toBeVisible();
 await expect(suggestion).toContainText('Best 5 s power of 927 W by Sep 7, 2026');
 await expect(suggestion).toContainText(sprintSuggestion.basis);
 await expect(suggestion).toContainText('A suggestion only: change it as you like before saving.');
 await expect(suggestion.locator('details.rule-note')).toHaveCount(0);

 await suggestion.getByRole('button', {name: 'Use this suggestion'}).click();
 await expect(suggestion).toBeHidden();
 await expect(section).toContainText('Filled in from the suggestion. Change the target or date as you like before saving.');
 await expect(section.getByLabel('Measure')).toHaveValue('p5');
 await expect(section.getByLabel('Target (W)')).toHaveValue('927');
 await expect(section.getByLabel('By')).toHaveValue('2026-09-07');
 expect(saved).toEqual([]);

 await section.getByRole('button', {name: 'Cancel'}).click();
 await expect(suggestion).toBeVisible();
 expect(saved).toEqual([]);

 await suggestion.getByRole('button', {name: 'Use this suggestion'}).click();
 await section.getByLabel('Target (W)').fill('950');
 await section.getByLabel('By').fill('2026-10-01');
 await section.getByRole('button', {name: 'Save goal'}).click();
 await expect.poll(() => saved).toEqual([{metric: 'p5', target: 950, target_date: '2026-10-01', revision: null}]);
 await expect(section.getByRole('button', {name: 'Use instead of the current goal'})).toBeVisible();
});

test('a suggested goal says how the target was worked out @smoke', async ({page}) => {
 const howText = 'The target is the best 5 s in the last 90 days, 900 W, plus 3% (27 W): there are too few values for a trend yet, which could raise it to at most 10% (90 W). The date is 12 weeks from today.';
 let suggestionBody: Record<string, unknown> = {...sprintSuggestion, how: howText, rule_confirmed: false};
 await install(page, 'athlete', () => ({goal: null, today}), () => ({body: {suggestion: suggestionBody, reason: null}}));
 await page.setViewportSize({width: 390, height: 800});
 await page.goto(baseURL + '/performance/analysis');
 const suggestion = page.locator('.goal-progress').getByRole('group', {name: 'Suggested goal'});
 const note = suggestion.locator('details.rule-note');
 await expect(note.locator('summary')).toHaveText('How this is worked out');
 await expect(note.getByText(howText)).toBeHidden();
 await note.locator('summary').click();
 await expect(note).toHaveJSProperty('open', true);
 await expect(note.getByText(howText)).toBeVisible();
 await expect(note.locator('.rule-note-estimate')).toHaveText('Working estimate: the app’s own values, not a published standard.');
 expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);

 suggestionBody = {...sprintSuggestion, how: howText, rule_confirmed: true};
 await page.reload();
 await note.locator('summary').click();
 await expect(note.getByText(howText)).toBeVisible();
 await expect(note.locator('.rule-note-estimate')).toHaveCount(0);
});

test('replacing a goal with the suggestion asks first and saves only from the form', async ({page}) => {
 const saved = await install(page, 'athlete', () => onTrack, () => ({body: {suggestion: sprintSuggestion, reason: null}}));
 await page.goto(baseURL + '/performance/analysis');
 const section = page.locator('.goal-progress');
 const suggestion = section.getByRole('group', {name: 'Suggested goal'});
 await expect(section.getByRole('heading', {name: /On track/})).toBeVisible();
 await suggestion.getByRole('button', {name: 'Use instead of the current goal'}).click();
 await expect(suggestion).toContainText('This replaces the current goal, Best 5 min power of 340 W by Sep 30, 2026. Replace it?');
 await suggestion.getByRole('button', {name: 'Keep the current goal'}).click();
 await expect(suggestion.getByRole('button', {name: 'Use instead of the current goal'})).toBeVisible();
 await expect(section.getByRole('button', {name: 'Save goal'})).toHaveCount(0);
 expect(saved).toEqual([]);

 await suggestion.getByRole('button', {name: 'Use instead of the current goal'}).click();
 await suggestion.getByRole('button', {name: 'Replace with the suggestion'}).click();
 await expect(section.getByLabel('Measure')).toHaveValue('p5');
 await expect(section.getByLabel('Target (W)')).toHaveValue('927');
 await expect(section.getByLabel('By')).toHaveValue('2026-09-07');
 await expect(section).toContainText('Filled in from the suggestion. Change the target or date as you like before saving.');
 await section.getByRole('button', {name: 'Save goal'}).click();
 await expect.poll(() => saved).toEqual([{metric: 'p5', target: 927, target_date: '2026-09-07', revision: 'rev-p300'}]);
});

test('a suggestion is offered over a goal for the same measure when the target or the date differs @smoke', async ({page}) => {
 let goal: unknown = {
  goal: {metric: 'p5', target: 1000, target_date: '2026-09-07', set_by: 'you', updated_at: '2026-06-01T12:00:00Z', revision: 'rev-higher'},
  today, status: 'behind', reason: null,
  points: [{date: '2026-03-31', value: 800}, {date: today, value: 900}],
  current: 900,
  trend: {per_month: 10, projected: 940, since: '2026-03-31', points: 3},
  needed_per_month: 29.7,
 };
 const saved = await install(page, 'athlete', () => goal, () => ({body: {suggestion: sprintSuggestion, reason: null}}));
 await page.goto(baseURL + '/performance/analysis');
 const section = page.locator('.goal-progress');
 const suggestion = section.getByRole('group', {name: 'Suggested goal'});
 await expect(section.getByRole('heading', {name: 'Behind: at the current rate best 5 s power reaches 940 W by Sep 7, 2026, short of 1000 W'})).toBeVisible();
 await expect(suggestion).toContainText('Best 5 s power of 927 W by Sep 7, 2026');
 await suggestion.getByRole('button', {name: 'Use instead of the current goal'}).click();
 await expect(suggestion).toContainText('This replaces the current goal, Best 5 s power of 1000 W by Sep 7, 2026. Replace it?');
 await suggestion.getByRole('button', {name: 'Keep the current goal'}).click();
 await expect(section.getByRole('button', {name: 'Save goal'})).toHaveCount(0);
 expect(saved).toEqual([]);

 goal = {
  goal: {metric: 'p5', target: 927, target_date: '2026-12-01', set_by: 'you', updated_at: '2026-06-01T12:00:00Z', revision: 'rev-later'},
  today, status: 'on_track', reason: null,
  points: [{date: '2026-03-31', value: 800}, {date: today, value: 900}],
  current: 900,
  trend: {per_month: 10, projected: 940, since: '2026-03-31', points: 3},
  needed_per_month: 4.8,
 };
 await page.reload();
 await expect(suggestion).toBeVisible();
 await suggestion.getByRole('button', {name: 'Use instead of the current goal'}).click();
 await expect(suggestion).toContainText('This replaces the current goal, Best 5 s power of 927 W by Dec 1, 2026. Replace it?');
 await suggestion.getByRole('button', {name: 'Replace with the suggestion'}).click();
 await expect(section.getByLabel('Measure')).toHaveValue('p5');
 await expect(section.getByLabel('Target (W)')).toHaveValue('927');
 await expect(section.getByLabel('By')).toHaveValue('2026-09-07');
 await section.getByRole('button', {name: 'Save goal'}).click();
 await expect.poll(() => saved).toEqual([{metric: 'p5', target: 927, target_date: '2026-09-07', revision: 'rev-later'}]);
});

test('a suggestion stays hidden when it is already the goal, and a failed load only notes it', async ({page}) => {
 let goal: unknown = suggestionGoal;
 let reply: {status?: number; body: unknown} = {body: {suggestion: sprintSuggestion, reason: null}};
 await install(page, 'athlete', () => goal, () => reply);
 const suggestionReady = () => page.waitForResponse(response => response.url().includes('/api/goal/suggestion/'));
 const section = page.locator('.goal-progress');

 let loaded = suggestionReady();
 await page.goto(baseURL + '/performance/analysis');
 await loaded;
 await expect(section.getByRole('heading', {name: 'On track: at the current rate best 5 s power reaches 940 W by Sep 7, 2026, past the 927 W target'})).toBeVisible();
 await expect(section.getByRole('group', {name: 'Suggested goal'})).toHaveCount(0);
 await expect(section).not.toContainText('The suggested goal couldn’t be loaded.');

 reply = {body: {suggestion: null, reason: 'no_consent'}};
 goal = {goal: null, today};
 loaded = suggestionReady();
 await page.reload();
 await loaded;
 await expect(section.getByRole('heading', {name: 'No goal set yet'})).toBeVisible();
 await expect(section.getByRole('group', {name: 'Suggested goal'})).toHaveCount(0);
 await expect(section).not.toContainText('The suggested goal couldn’t be loaded.');

 reply = {status: 500, body: {detail: 'unavailable'}};
 loaded = suggestionReady();
 await page.reload();
 await loaded;
 await expect(section.getByText('The suggested goal couldn’t be loaded.')).toBeVisible();
 await expect(section.getByRole('group', {name: 'Suggested goal'})).toHaveCount(0);
 await section.getByRole('button', {name: 'Set a goal'}).click();
 await expect(section.getByLabel('Measure')).toHaveValue('ftp');
 await expect(section.getByLabel('Target (W)')).toHaveValue('');
});

test('a coach opens the athlete’s suggested goal in the form', async ({page}) => {
 await install(page, 'coach', () => ({goal: null, today}), () => ({body: {suggestion: sprintSuggestion, reason: null}}));
 await page.goto(baseURL + '/coaching/11');
 const section = page.locator('.goal-progress');
 const suggestion = section.getByRole('group', {name: 'Suggested goal'});
 await expect(suggestion).toContainText('Best 5 s power of 927 W by Sep 7, 2026');
 await expect(suggestion).toContainText('A suggestion only: change it as you like before saving.');
 await expect(section).toContainText('Only Ann Rider and their coaches see this goal.');
 await suggestion.getByRole('button', {name: 'Use this suggestion'}).click();
 await expect(section.getByLabel('Measure')).toHaveValue('p5');
 await expect(section.getByLabel('Target (W)')).toHaveValue('927');
 await expect(section.getByLabel('By')).toHaveValue('2026-09-07');
 await expect(section).toContainText('Filled in from the suggestion. Change the target or date as you like before saving.');
});

test('a goal notice link opens the athlete’s goal in view', async ({page}) => {
 await page.setViewportSize({width: 360, height: 640});
 await install(page, 'coach', () => ({
  goal: {metric: 'ftp', target: 280, target_date: '2026-09-30', set_by: 'athlete', updated_at: '2026-06-01T12:00:00Z', revision: 'rev-ftp'},
  today, status: 'behind', reason: null,
  points: [{date: '2026-01-31', value: 250}, {date: '2026-03-31', value: 255}, {date: today, value: 260}],
  current: 260, trend: {per_month: 2, projected: 268, since: '2026-01-31', points: 3}, needed_per_month: 6.7,
 }));
 await page.goto(baseURL + '/coaching/11#goal');
 const section = page.locator('#goal');
 await expect(section.getByRole('heading', {name: /^Behind/})).toBeInViewport();
});
