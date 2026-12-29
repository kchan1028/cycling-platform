// @covers frontend/src/components/week/PlanInputs.tsx
// @covers frontend/src/components/week/weekFormat.ts
// @covers frontend/src/pages/WeeklyPlan.tsx
// @covers frontend/src/api/trainingWeek.ts
// @covers frontend/src/components/week/FtpFromTest.tsx
// @covers frontend/src/types/types.ts
import {expect, test, type Page} from '@playwright/test';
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

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

type Suggestion = {key: string; workout_id: number; action: string; value: string; title: string; change: string; reason: string};

type WeekBody = {
 week_start: string;
 week: Record<string, unknown> | null;
 scheduled: never[];
 suggestions: Suggestion[];
 has_activities: boolean;
 preferences: Record<string, unknown>;
 race_date: null;
 ftp: number | null;
 profile_ftp: number | null;
 strava_ftp: number | null;
 ftp_in_use?: {watts: number; source: 'this_week' | 'profile' | 'strava'} | null;
 consent_stamp?: string | null;
 ftp_from_test?: {watts: number; twenty_minute: number; date: string; ride: string} | null;
};

// A suggested change the rider can apply while the rebuild form is open.
// Applying it is the refresh that can replace the week payload underneath the form.
const suggestion: Suggestion = {
 key: 'ease-monday', workout_id: 41, action: 'duration', value: '45',
 title: 'Monday endurance', change: 'Shorten it to 45 minutes', reason: 'The week got busier.',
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

function plannedWeek(): Record<string, unknown> {
 return {
  id: 1,
  week_start: '2026-12-07',
  week_end: '2026-12-13',
  objective: 'aerobic_base',
  reviewed: false,
  generated_at: '2026-12-07T15:00:00Z',
  analysis: {
   objective_label: 'Aerobic base',
   objective_reason: 'The week follows recent riding.',
   ftp_status: 'current',
   target_mode: 'power',
   assessments: {},
   snapshot: {last_8_weeks: [], last_7_days: []},
   observations: [],
   data_gaps: [],
   kept_scheduled: [],
   season: null,
  },
  coach_notes: {objective: 'Aerobic base', hardest: [], recovery: '', watch: [], change_triggers: []},
  load_checks: [],
  totals: {ride_minutes: 360, ride_days: 4, hard_sessions: 0, long_ride: null, strength_sessions: 0, strength_minutes: 0, completed: 0},
  days: WEEKDAYS.map((weekday, index) => ({
   date: `2026-12-${String(7 + index).padStart(2, '0')}`,
   weekday,
   sessions: [],
  })),
 };
}

function weekBody(over: Partial<WeekBody> = {}): WeekBody {
 return {
  week_start: '2026-12-07',
  week: plannedWeek(),
  scheduled: [],
  suggestions: [],
  has_activities: true,
  preferences: {},
  race_date: null,
  ftp: null,
  profile_ftp: null,
  strava_ftp: 250,
  ftp_in_use: {watts: 250, source: 'strava'},
  ...over,
 };
}

async function openPlan(page: Page, initial: WeekBody, refresh?: (current: WeekBody) => WeekBody) {
 const posted: unknown[] = [];
 let current = initial;
 await page.unroute('http://localhost:8000/**');
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  const request = route.request();
  if (request.method() === 'POST' && url.includes('/training-week/generate/')) {
   const body = request.postDataJSON();
   posted.push(body);
   const ftp = Object.hasOwn(body, 'ftp') ? body.ftp : current.ftp;
   current = {...current, ftp};
   await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(current)});
   return;
  }
  if (request.method() === 'POST' && url.includes('/training-week/suggestions/apply/')) {
   if (refresh) current = refresh(current);
   await route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({...current, applied: [suggestion.key], skipped: []}),
   });
   return;
  }
  const payload = url.includes('/auth/session/') ? {user: signedInUser, csrf_token: 'test'}
   : url.includes('/training-week/') ? current
   : url.includes('/activities/') ? []
   : url.includes('/dashboard/') ? dashboard
   : url.includes('/strava/status/') ? {connected: false}
   : {};
  await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(payload)});
 });
 await page.goto(baseURL + '/plan');
 return posted;
}

function ftpField(page: Page) {
 return page.getByRole('spinbutton', {name: /Your FTP in watts/});
}

function testField(page: Page) {
 return page.getByRole('spinbutton', {name: /20-minute test/});
}

async function applySuggestion(page: Page) {
 const applied = page.waitForResponse(response =>
  response.url().includes('/training-week/suggestions/apply/') && response.request().method() === 'POST');
 await page.getByRole('button', {name: 'Apply all'}).click();
 await applied;
 await expect(page.getByText('Applied 1 change.')).toBeVisible();
}

test.beforeAll(async () => {
 await startVite();
});

test.afterAll(() => {
 devServer?.kill('SIGTERM');
});

test('a 20-minute test fills FTP and the rebuild sends that number @smoke', async ({page}) => {
 const posted = await openPlan(page, weekBody());
 await page.getByRole('button', {name: 'Rebuild', exact: true}).click();
 const ftp = ftpField(page);
 await expect(ftp).toHaveValue('');
 await expect(ftp).toHaveAttribute('placeholder', 'Strava: 250 W');
 await expect(page.getByText('Your plan uses your Strava FTP: 250 W. Enter one here to plan with it instead; leave it empty to use your Strava FTP (250 W). Confirming an FTP in Profile later replaces this one.')).toBeVisible();
 await expect(page.getByText('Your FTP is about 95% of a 20-minute all-out average. Entering one fills in your FTP above.')).toBeVisible();

 await testField(page).fill('300');
 await expect(ftp).toHaveValue('285');
 await page.getByRole('button', {name: 'Rebuild week'}).click();
 await expect(page.getByRole('heading', {name: 'Rebuild this week'})).toBeHidden();
 expect(posted).toHaveLength(1);
 expect(posted[0]).toMatchObject({
  start: '2026-12-07',
  ftp: 285,
  preferences: {focus: 'auto', hours: null, rest_days: [], ride_days: [], long_day: null, strength_per_week: 0},
 });
 expect(posted[0]).not.toHaveProperty('race_date');

 await page.getByRole('button', {name: 'Rebuild', exact: true}).click();
 await expect(ftpField(page)).toHaveValue('285');
});

test('the saved week FTP is its own field: an edit is sent, a clear sends null @smoke', async ({page}) => {
 const posted = await openPlan(page, weekBody({ftp: 280, strava_ftp: 200, profile_ftp: 250, ftp_in_use: {watts: 280, source: 'this_week'}}));
 await page.getByRole('button', {name: 'Rebuild', exact: true}).click();
 const ftp = ftpField(page);
 await expect(ftp).toHaveValue('280');
 await expect(ftp).toHaveAttribute('placeholder', 'Profile: 250 W');
 await page.getByRole('button', {name: 'Rebuild week'}).click();
 await expect(page.getByRole('heading', {name: 'Rebuild this week'})).toBeHidden();
 expect(posted[0]).not.toHaveProperty('ftp');

 await page.getByRole('button', {name: 'Rebuild', exact: true}).click();
 await ftpField(page).fill('300');
 await page.getByRole('button', {name: 'Rebuild week'}).click();
 await expect(page.getByRole('heading', {name: 'Rebuild this week'})).toBeHidden();
 expect(posted[1]).toMatchObject({ftp: 300});

 await page.getByRole('button', {name: 'Rebuild', exact: true}).click();
 await ftpField(page).fill('');
 await expect(page.getByText('leave it empty to use your Profile FTP (250 W)', {exact: false})).toBeVisible();
 await page.getByRole('button', {name: 'Rebuild week'}).click();
 await expect(page.getByRole('heading', {name: 'Rebuild this week'})).toBeHidden();
 expect(posted[2]).toMatchObject({ftp: null});

 await page.getByRole('button', {name: 'Rebuild', exact: true}).click();
 await expect(ftpField(page)).toHaveValue('');
 await expect(ftpField(page)).toHaveAttribute('placeholder', 'Profile: 250 W');
});

test('an FTP outside 1 to 2000 watts blocks the rebuild', async ({page}) => {
 await openPlan(page, weekBody({ftp: 250}));
 await page.getByRole('button', {name: 'Rebuild', exact: true}).click();
 const ftp = ftpField(page);
 const rebuild = page.getByRole('button', {name: 'Rebuild week'});
 const alert = page.getByRole('alert');

 await ftp.fill('0');
 await expect(ftp).toHaveAttribute('aria-invalid', 'true');
 await expect(alert).toHaveText('Enter whole watts from 1 to 2000, or leave it empty.');
 await expect(rebuild).toBeDisabled();

 await ftp.fill('2001');
 await expect(alert).toBeVisible();
 await expect(rebuild).toBeDisabled();

 await ftp.fill('250.5');
 await expect(alert).toBeVisible();
 await expect(rebuild).toBeDisabled();

 await ftp.fill('');
 await expect(ftp).toHaveAttribute('aria-invalid', 'false');
 await expect(alert).toHaveCount(0);
 await expect(rebuild).toBeEnabled();

 await ftp.fill('1');
 await expect(rebuild).toBeEnabled();
 await ftp.fill('2000');
 await expect(rebuild).toBeEnabled();
});

test('a confirmed profile FTP is only the placeholder until the rider enters one', async ({page}) => {
 await openPlan(page, weekBody({week: null, ftp: null, strava_ftp: null, profile_ftp: 250}));
 await expect(page.getByText('No plan for this week yet.')).toBeVisible();
 await page.getByRole('button', {name: 'Generate this week'}).click();
 await expect(page.getByRole('heading', {name: 'Plan this week'})).toBeVisible();
 const ftp = ftpField(page);
 await expect(ftp).toHaveValue('');
 await expect(ftp).toHaveAttribute('placeholder', 'Profile: 250 W');
 await expect(ftp).not.toHaveValue('250');

 await page.getByRole('button', {name: 'Cancel'}).click();
 await expect(page.getByRole('heading', {name: 'Plan this week'})).toBeHidden();

 await openPlan(page, weekBody({ftp: null, strava_ftp: null, profile_ftp: null}));
 await page.getByRole('button', {name: 'Rebuild', exact: true}).click();
 await expect(ftpField(page)).toHaveValue('');
 await expect(ftpField(page)).toHaveAttribute('placeholder', 'Not set');
});

test('a decimal 20-minute average rounds FTP, and clearing it puts the old number back @smoke', async ({page}) => {
 const posted = await openPlan(page, weekBody({ftp: 280, strava_ftp: 200}));
 await page.getByRole('button', {name: 'Rebuild', exact: true}).click();
 const ftp = ftpField(page);
 const average = testField(page);
 await expect(ftp).toHaveValue('280');

 await average.fill('300.4');
 await expect(average).toHaveValue('300.4');
 await expect(ftp).toHaveValue('285');
 await average.fill('300.6');
 await expect(ftp).toHaveValue('286');
 // A half-deleted average would leave a stray FTP; clearing the average undoes it.
 await average.fill('30');
 await expect(ftp).toHaveValue('29');
 await average.fill('');
 await expect(average).toHaveValue('');
 await expect(ftp).toHaveValue('280');

 await page.getByRole('button', {name: 'Rebuild week'}).click();
 await expect(page.getByRole('heading', {name: 'Rebuild this week'})).toBeHidden();
 expect(posted).toHaveLength(1);
 expect(posted[0]).not.toHaveProperty('ftp');
});

test('typing the FTP field keeps that number when the test average is cleared', async ({page}) => {
 const posted = await openPlan(page, weekBody({ftp: 280}));
 await page.getByRole('button', {name: 'Rebuild', exact: true}).click();
 const ftp = ftpField(page);
 const average = testField(page);

 await average.fill('300');
 await expect(ftp).toHaveValue('285');
 await ftp.fill('290');
 await average.fill('');
 await expect(ftp).toHaveValue('290');
 await page.getByRole('button', {name: 'Rebuild week'}).click();
 await expect(page.getByRole('heading', {name: 'Rebuild this week'})).toBeHidden();
 expect(posted[0]).toMatchObject({ftp: 290});

 // A number typed before the test is what clearing the average restores.
 await page.getByRole('button', {name: 'Rebuild', exact: true}).click();
 await ftpField(page).fill('270');
 await testField(page).fill('320');
 await expect(ftpField(page)).toHaveValue('304');
 await testField(page).fill('');
 await expect(ftpField(page)).toHaveValue('270');
 await page.getByRole('button', {name: 'Rebuild week'}).click();
 await expect(page.getByRole('heading', {name: 'Rebuild this week'})).toBeHidden();
 expect(posted[1]).toMatchObject({ftp: 270});
});

test('a refresh while the form is open leaves an untouched FTP unsent @smoke', async ({page}) => {
 const posted = await openPlan(
  page,
  weekBody({ftp: 280, suggestions: [suggestion]}),
  current => ({...current, ftp: 310}),
 );
 await page.getByRole('button', {name: 'Rebuild', exact: true}).click();
 const ftp = ftpField(page);
 await expect(ftp).toHaveValue('280');
 await applySuggestion(page);
 await expect(ftp).toHaveValue('280');
 await page.getByRole('button', {name: 'Rebuild week'}).click();
 await expect(page.getByRole('heading', {name: 'Rebuild this week'})).toBeHidden();
 expect(posted).toHaveLength(1);
 expect(posted[0]).not.toHaveProperty('ftp');
});

test('a typed FTP is still sent after a refresh that already shows that number', async ({page}) => {
 const posted = await openPlan(
  page,
  weekBody({ftp: 280, suggestions: [suggestion]}),
  current => ({...current, ftp: 300}),
 );
 await page.getByRole('button', {name: 'Rebuild', exact: true}).click();
 const ftp = ftpField(page);
 await ftp.fill('300');
 await applySuggestion(page);
 await expect(ftp).toHaveValue('300');
 await page.getByRole('button', {name: 'Rebuild week'}).click();
 await expect(page.getByRole('heading', {name: 'Rebuild this week'})).toBeHidden();
 expect(posted[0]).toMatchObject({ftp: 300});
});

test('the form names whose FTP the plan uses, and what an empty field falls back to @smoke', async ({page}) => {
 await openPlan(page, weekBody({
  ftp: null, strava_ftp: 200, profile_ftp: 250, ftp_in_use: {watts: 250, source: 'profile'},
 }));
 await page.getByRole('button', {name: 'Rebuild', exact: true}).click();
 await expect(ftpField(page)).toHaveValue('');
 await expect(ftpField(page)).toHaveAttribute('placeholder', 'Profile: 250 W');
 await expect(page.getByText('Your plan uses your Profile FTP: 250 W. Enter one here to plan with it instead; leave it empty to use your Profile FTP (250 W). Changing your Profile FTP later replaces this one.')).toBeVisible();

 await openPlan(page, weekBody({
  ftp: 280, strava_ftp: null, profile_ftp: null, ftp_in_use: {watts: 280, source: 'this_week'},
 }));
 await page.getByRole('button', {name: 'Rebuild', exact: true}).click();
 await expect(ftpField(page)).toHaveValue('280');
 await expect(ftpField(page)).toHaveAttribute('placeholder', 'Not set');
 await expect(page.getByText('Your plan uses the FTP entered here: 280 W. Enter one here to plan with it instead; leave it empty to plan without power targets, or set your FTP in Profile.')).toBeVisible();

 await openPlan(page, weekBody({
  week: null, ftp: null, strava_ftp: null, profile_ftp: null, ftp_in_use: null,
 }));
 await expect(page.getByText('No plan for this week yet.')).toBeVisible();
 await page.getByRole('button', {name: 'Generate this week'}).click();
 await expect(ftpField(page)).toHaveValue('');
 await expect(ftpField(page)).toHaveAttribute('placeholder', 'Not set');
 await expect(page.getByText('No FTP yet: add it in Profile. Enter one here to plan with it instead; leave it empty to plan without power targets, or set your FTP in Profile.')).toBeVisible();
});

test('a changed week FTP is sent with the consent the week was opened under @smoke', async ({page}) => {
 const posted = await openPlan(page, weekBody({
  ftp: 280, consent_stamp: 'week-1', strava_ftp: 200, profile_ftp: 250, ftp_in_use: {watts: 280, source: 'this_week'},
 }));
 await page.getByRole('button', {name: 'Rebuild', exact: true}).click();
 await page.getByRole('button', {name: 'Rebuild week'}).click();
 await expect(page.getByRole('heading', {name: 'Rebuild this week'})).toBeHidden();
 expect(posted[0]).not.toHaveProperty('ftp');
 expect(posted[0]).not.toHaveProperty('consent_stamp');

 await page.getByRole('button', {name: 'Rebuild', exact: true}).click();
 await ftpField(page).fill('300');
 await page.getByRole('button', {name: 'Rebuild week'}).click();
 await expect(page.getByRole('heading', {name: 'Rebuild this week'})).toBeHidden();
 expect(posted[1]).toMatchObject({ftp: 300, consent_stamp: 'week-1'});

 await page.getByRole('button', {name: 'Rebuild', exact: true}).click();
 await ftpField(page).fill('');
 await page.getByRole('button', {name: 'Rebuild week'}).click();
 await expect(page.getByRole('heading', {name: 'Rebuild this week'})).toBeHidden();
 expect(posted[2]).toMatchObject({ftp: null, consent_stamp: 'week-1'});
});

test('saving the FTP a test points to names that same consent, and a withdrawn one is refused @smoke', async ({page}) => {
 const initial = weekBody({
  ftp: 250,
  consent_stamp: 'week-1',
  ftp_from_test: {watts: 285, twenty_minute: 300, date: '2026-12-08', ride: 'Tuesday test'},
 });
 await openPlan(page, initial);
 const ftpPosts: Record<string, unknown>[] = [];
 await page.route('http://localhost:8000/api/training-week/ftp/', async route => {
  const body = route.request().postDataJSON();
  ftpPosts.push(body);
  const refused = ftpPosts.length === 1;
  await route.fulfill({
   status: refused ? 409 : 200,
   contentType: 'application/json',
   body: JSON.stringify(refused
    ? {detail: 'Your consent for training data changed since you opened this page. Reload it and make your change again.'}
    : {...initial, ftp: 285, ftp_from_test: null}),
  });
 });
 const offer = page.getByRole('button', {name: 'Yes, use 285 W as my FTP'});
 await expect(page.getByRole('heading', {name: 'Your FTP test'})).toBeVisible();
 await offer.click();
 await expect(page.getByRole('region', {name: 'Your FTP test'}).getByRole('alert')).toHaveText('Your consent for training data changed since you opened this page. Reload it and make your change again.');
 expect(ftpPosts[0]).toEqual({start: '2026-12-07', ftp: 285, consent_stamp: 'week-1'});
 await expect(offer).toBeEnabled();

 await offer.click();
 await expect(page.getByText('Saved 285 W as your FTP. Rebuild the week to update its targets.')).toBeVisible();
 expect(ftpPosts[1]).toEqual({start: '2026-12-07', ftp: 285, consent_stamp: 'week-1'});
});
