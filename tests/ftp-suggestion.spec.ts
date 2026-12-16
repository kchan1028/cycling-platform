// @covers frontend/src/components/week/FtpSuggestion.tsx
// @covers frontend/src/pages/WeeklyPlan.tsx
// @covers frontend/src/api/trainingWeek.ts
// @covers frontend/src/components/CoachRoster.tsx
// @covers frontend/src/types/types.ts
import {expect, test, type Page, type Route} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const frontendDir = path.resolve(process.cwd(), 'frontend');
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

type Effort = {seconds: number; watts: number; ride_id: number; ride: string; date: string; indoor: boolean | null};
type IntervalHold = {ride_id: number; ride: string; date: string; within_seconds: number; targeted_seconds: number};
type Suggestion = {watts: number; current_ftp: number | null; efforts: Effort[]; revision: string; interval_evidence?: IntervalHold[]};
type Proposal = {id: string; watts: number | null; source: string; sent_at: string; efforts?: Effort[]; current_ftp?: number | null; interval_evidence?: IntervalHold[]};
type WeekBody = {
 week_start: string;
 week: Record<string, unknown> | null;
 scheduled: never[];
 suggestions: never[];
 has_activities: boolean;
 preferences: Record<string, unknown>;
 race_date: null;
 ftp: number | null;
 profile_ftp: number | null;
 strava_ftp: number | null;
 has_coach?: boolean;
 ftp_suggestion?: Suggestion | null;
 ftp_proposal?: Proposal | null;
};

const efforts: Effort[] = [
 {seconds: 180, watts: 391, ride_id: 41, ride: 'Trainer VO2', date: '2026-12-04', indoor: true},
 {seconds: 300, watts: 347, ride_id: 41, ride: 'Trainer VO2', date: '2026-12-04', indoor: true},
 {seconds: 600, watts: 313, ride_id: 42, ride: 'Hill repeats', date: '2026-12-09', indoor: false},
 {seconds: 1200, watts: 297, ride_id: 42, ride: 'Hill repeats', date: '2026-12-09', indoor: false},
 {seconds: 90, watts: 450, ride_id: 43, ride: 'Sprint', date: '2026-12-01', indoor: null},
];

const higher: Suggestion = {watts: 280, current_ftp: 250, efforts, revision: 'rev-280'};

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

function plannedWeek(start: string): Record<string, unknown> {
 const day = Number(start.slice(-2));
 return {
  id: 1,
  week_start: start,
  week_end: start,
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
   date: `2026-12-${String(day + index).padStart(2, '0')}`,
   weekday,
   sessions: [],
  })),
 };
}

function weekBody(start: string, over: Partial<WeekBody> = {}): WeekBody {
 return {
  week_start: start,
  week: plannedWeek(start),
  scheduled: [],
  suggestions: [],
  has_activities: true,
  preferences: {},
  race_date: null,
  ftp: 250,
  profile_ftp: 250,
  strava_ftp: null,
  ftp_suggestion: null,
  ...over,
 };
}

function dashboard(role: 'athlete' | 'coach') {
 const athlete = role === 'coach'
  ? {id: 3, name: 'Coach Kim', ftp: 280, weekly_hours: 10, primary_goal: 'Coaching', role: 'coach'}
  : {id: 7, name: 'Demo Athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete'};
 return {
  athlete,
  state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
  recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
  upcoming: [],
  announcements: [],
 };
}

async function fulfill(route: Route, status: number, body: unknown) {
 await route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body)});
}

async function openPlan(page: Page, weeks: Record<string, WeekBody>, initial: string, onSuggestion?: (posted: {start: string; revision: string}) => Promise<{status: number; body: unknown}>) {
 const posts: {start: string; revision: string}[] = [];
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  const request = route.request();
  if (url.includes('/auth/session/')) {
   await fulfill(route, 200, {user: {email: 'rider@example.com', username: 'rider', email_verified: true}, csrf_token: 'test'});
   return;
  }
  if (request.method() === 'POST' && url.includes('/training-week/ftp/suggestion/')) {
   const posted = request.postDataJSON() as {start: string; revision: string};
   posts.push(posted);
   const result = onSuggestion ? await onSuggestion(posted) : {
    status: 200,
    body: {...weeks[posted.start], ftp: weeks[posted.start].ftp_suggestion?.watts ?? null, ftp_suggestion: null},
   };
   if (result.status === 200 && result.body && typeof result.body === 'object' && 'week_start' in result.body) {
    weeks[(result.body as WeekBody).week_start] = result.body as WeekBody;
   }
   await fulfill(route, result.status, result.body);
   return;
  }
  if (request.method() === 'GET' && url.includes('/training-week/')) {
   const start = new URL(url).searchParams.get('start') ?? initial;
   await fulfill(route, 200, weeks[start]);
   return;
  }
  const body = url.includes('/dashboard/') ? dashboard('athlete')
   : url.includes('/activities/') ? []
   : url.includes('/strava/status/') ? {connected: false}
   : url.includes('/performance/weekly-intensity/') ? {today: '2026-12-14', weeks: []}
   : {};
  await fulfill(route, 200, body);
 });
 await page.goto(baseURL + '/plan');
 return posts;
}

test.beforeAll(async () => {
 await startVite();
});

test.afterAll(() => {
 devServer?.kill('SIGTERM');
});

test('shows the FTP a rider\'s rides point to and saves it when they use it @smoke', async ({page}) => {
 let releaseSave: () => void = () => {};
 const gate = new Promise<void>(resolve => { releaseSave = resolve; });
 const weeks = { '2026-12-07': weekBody('2026-12-07', {ftp_suggestion: higher, ftp: 250}) };
 const posts = await openPlan(page, weeks, '2026-12-07', async posted => {
  await gate;
  const shown = weeks[posted.start].ftp_suggestion!;
  return {status: 200, body: {...weeks[posted.start], ftp: shown.watts, ftp_suggestion: null}};
 });
 const card = page.getByRole('region', {name: 'Your FTP looks higher'});
 await expect(card).toBeVisible();
 await expect(card).toContainText('Your best efforts in the last 90 days point to an FTP of about 280 W (your plan uses 250 W).');
 await expect(card).toContainText('It is the critical power fitted to these efforts:');
 await expect(card.getByRole('listitem').filter({hasText: '3 min'})).toHaveText('3 min at 391 W: Trainer VO2, Dec 4, indoors');
 await expect(card.getByRole('listitem').filter({hasText: '5 min'})).toHaveText('5 min at 347 W: Trainer VO2, Dec 4, indoors');
 await expect(card.getByRole('listitem').filter({hasText: '10 min'})).toHaveText('10 min at 313 W: Hill repeats, Dec 9, outdoors');
 await expect(card.getByRole('listitem').filter({hasText: '20 min'})).toHaveText('20 min at 297 W: Hill repeats, Dec 9, outdoors');
 await expect(card.getByRole('listitem').filter({hasText: '90 s'})).toHaveText('90 s at 450 W: Sprint, Dec 1');
 const indoor = card.getByRole('link', {name: 'Trainer VO2'});
 await expect(indoor).toHaveCount(2);
 await expect(indoor.nth(0)).toHaveAttribute('href', '/activities/41');
 await expect(indoor.nth(1)).toHaveAttribute('href', '/activities/41');
 await expect(card.getByRole('link', {name: 'Hill repeats'})).toHaveCount(2);
 await expect(card.getByRole('link', {name: 'Hill repeats'}).first()).toHaveAttribute('href', '/activities/42');
 await expect(card.getByRole('link', {name: 'Sprint'})).toHaveAttribute('href', '/activities/43');

 await page.getByRole('button', {name: 'Use 280 W as my FTP'}).click();
 await expect(page.getByRole('button', {name: 'Saving…'})).toBeDisabled();
 await expect(page.getByRole('button', {name: 'Keep my FTP'})).toBeDisabled();
 await expect(page.getByRole('button', {name: 'Rebuild', exact: true})).toBeDisabled();
 releaseSave();
 await expect(page.getByRole('status').filter({hasText: 'Saved 280 W as your FTP.'})).toHaveText('Saved 280 W as your FTP. Rebuild the week to update its targets.');
 await expect(page.getByRole('heading', {name: 'Your FTP looks higher'})).toHaveCount(0);
 expect(posts).toEqual([{start: '2026-12-07', revision: 'rev-280'}]);
 await expect(page.getByRole('button', {name: 'Rebuild', exact: true})).toBeEnabled();
});

test('a coached rider sends the suggested FTP to their coach @smoke', async ({page}) => {
 const sent = {id: 'prop-9', watts: 280, source: 'suggestion', sent_at: '2026-12-14T15:00:00Z', efforts};
 const weeks = {'2026-12-07': weekBody('2026-12-07', {has_coach: true, ftp_suggestion: higher})};
 const posts = await openPlan(page, weeks, '2026-12-07', async () => ({
  status: 200,
  body: {...weeks['2026-12-07'], ftp_suggestion: null, ftp_proposal: sent},
 }));
 await expect(page.getByRole('button', {name: 'Send 280 W to my coach'})).toBeVisible();
 await page.getByRole('button', {name: 'Send 280 W to my coach'}).click();
 await expect(page.getByText('You sent 280 W to your coach. It becomes your FTP once they approve it.', {exact: true})).toBeVisible();
 await expect(page.getByText('Sent 280 W to your coach. It becomes your FTP once they approve it.', {exact: true})).toHaveCount(0);
 await expect(page.getByRole('heading', {name: 'Your FTP looks higher'})).toHaveCount(0);
 expect(posts).toEqual([{start: '2026-12-07', revision: 'rev-280'}]);
});

test('a coached rider with no plan yet is told the suggestion was sent', async ({page}) => {
 const weeks = {'2026-12-07': weekBody('2026-12-07', {week: null, has_coach: true, ftp_suggestion: higher})};
 await openPlan(page, weeks, '2026-12-07', async () => ({
  status: 200,
  body: {
   ...weeks['2026-12-07'],
   week: null,
   ftp_suggestion: null,
   ftp_proposal: {id: 'prop-9', watts: 280, source: 'suggestion', sent_at: '2026-12-14T15:00:00Z', efforts},
  },
 }));
 await page.getByRole('button', {name: 'Send 280 W to my coach'}).click();
 await expect(page.getByText('Sent 280 W to your coach. It becomes your FTP once they approve it.', {exact: true})).toBeVisible();
});

test('keeping the current FTP hides it for this week only, and a lower or unset FTP is named', async ({page}) => {
 const lower: Suggestion = {...higher, watts: 240, current_ftp: 280, revision: 'rev-240'};
 const fresh: Suggestion = {...higher, watts: 280, current_ftp: null, revision: 'rev-fresh'};
 const weeks = {
  '2026-12-07': weekBody('2026-12-07', {ftp_suggestion: higher}),
  '2026-11-30': weekBody('2026-11-30', {ftp_suggestion: lower, ftp: 280}),
  '2026-12-14': weekBody('2026-12-14', {ftp_suggestion: fresh, ftp: null}),
 };
 await openPlan(page, weeks, '2026-12-07');
 await page.getByRole('button', {name: 'Keep my FTP'}).click();
 await expect(page.getByRole('heading', {name: 'Your FTP looks higher'})).toHaveCount(0);

 await page.getByRole('button', {name: 'Previous week'}).click();
 const lowerCard = page.getByRole('region', {name: 'Your FTP looks lower'});
 await expect(lowerCard).toBeVisible();
 await expect(lowerCard).toContainText('about 240 W (your plan uses 280 W)');
 await expect(lowerCard.getByRole('button', {name: 'Use 240 W as my FTP'})).toBeEnabled();

 await page.getByRole('button', {name: 'Next week'}).click();
 await expect(page.getByRole('heading', {name: 'Your FTP looks higher'})).toBeVisible();

 await page.getByRole('button', {name: 'Next week'}).click();
 const freshCard = page.getByRole('region', {name: 'An FTP from your rides'});
 await expect(freshCard).toBeVisible();
 await expect(freshCard).toContainText('about 280 W');
 await expect(freshCard).not.toContainText('your plan uses');
 await expect(freshCard.getByRole('button', {name: 'Use 280 W as my FTP'})).toBeVisible();
});

test('the rebuild form holds the save, and a refused suggestion stays on the card', async ({page}) => {
 const weeks = {'2026-12-07': weekBody('2026-12-07', {ftp_suggestion: higher})};
 await openPlan(page, weeks, '2026-12-07', async () => ({
  status: 409,
  body: {detail: 'Your rides now point to a different FTP. Reload the page to see it.'},
 }));
 await page.getByRole('button', {name: 'Rebuild', exact: true}).click();
 await expect(page.getByRole('button', {name: 'Use 280 W as my FTP'})).toBeDisabled();
 await expect(page.getByRole('button', {name: 'Keep my FTP'})).toBeEnabled();
 await page.getByRole('button', {name: 'Cancel'}).click();
 await expect(page.getByRole('button', {name: 'Use 280 W as my FTP'})).toBeEnabled();

 await page.getByRole('button', {name: 'Use 280 W as my FTP'}).click();
 await expect(page.getByRole('alert')).toHaveText('Your rides now point to a different FTP. Reload the page to see it.');
 await expect(page.getByRole('heading', {name: 'Your FTP looks higher'})).toBeVisible();
 await expect(page.getByRole('button', {name: 'Use 280 W as my FTP'})).toBeEnabled();
});

test('a coach sees the rides behind a suggested FTP and can approve it @smoke', async ({page}) => {
 const proposal: Proposal = {
  id: 'prop-1', watts: 280, source: 'suggestion', current_ftp: 250, efforts, sent_at: '2026-12-14T15:00:00Z',
 };
 let reads = 0;
 const decisions: unknown[] = [];
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  const request = route.request();
  if (url.includes('/auth/session/')) {
   await fulfill(route, 200, {user: {email: 'coach@example.com', username: 'coach', email_verified: true}, csrf_token: 'test'});
   return;
  }
  if (url.includes('/coach/roster/')) {
   reads += 1;
   await fulfill(route, 200, {
    week_start: '2026-12-07', week_end: '2026-12-13',
    athletes: [{
     athlete: {id: 11, name: 'Ann'},
     sessions: [],
     totals: {completed: 0, missed: 0, planned: 0, drafts: 0, changed: 0},
     ftp_proposal: reads === 1 ? proposal : null,
    }],
   });
   return;
  }
  if (request.method() === 'POST' && url.includes('/coach/athletes/11/ftp-proposal/')) {
   decisions.push(request.postDataJSON());
   await fulfill(route, 200, {approved: true, ftp: 280});
   return;
  }
  const body = url.includes('/dashboard/') ? dashboard('coach')
   : url.includes('/coach/team/') ? {weeks: 4, athletes: []}
   : url.includes('/coach/athletes/') || url.includes('/coach/templates/') || url.includes('/coach/invitations/') || url.includes('/activities/') ? []
   : url.includes('/strava/status/') ? {connected: false}
   : {};
  await fulfill(route, 200, body);
 });
 await page.goto(baseURL + '/coaching');
 const ann = page.getByRole('article', {name: 'Ann'});
 await expect(ann).toContainText("The athlete's critical power from their last 90 days of best efforts puts FTP at about 280 W (now 250 W).");
 await expect(ann.getByRole('listitem').filter({hasText: '3 min'})).toHaveText('3 min at 391 W: Trainer VO2, Dec 4, indoors');
 await expect(ann.getByRole('listitem').filter({hasText: '10 min'})).toHaveText('10 min at 313 W: Hill repeats, Dec 9, outdoors');
 await expect(ann.getByRole('listitem').filter({hasText: '90 s'})).toHaveText('90 s at 450 W: Sprint, Dec 1');
 await expect(ann.getByRole('link', {name: 'Trainer VO2'}).first()).toHaveAttribute('href', '/coaching/11/rides/41');
 await expect(ann.getByRole('link', {name: 'Hill repeats'}).first()).toHaveAttribute('href', '/coaching/11/rides/42');
 await expect(ann.getByRole('link', {name: 'Sprint'})).toHaveAttribute('href', '/coaching/11/rides/43');
 await ann.getByRole('button', {name: 'Approve 280 W'}).click();
 await expect(ann.getByText('critical power')).toHaveCount(0);
 expect(decisions).toEqual([{approve: true, proposal_id: 'prop-1'}]);
});

test('an FTP the athlete typed still reads as typed, without the rides', async ({page}) => {
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  if (url.includes('/auth/session/')) {
   await fulfill(route, 200, {user: {email: 'coach@example.com', username: 'coach', email_verified: true}, csrf_token: 'test'});
   return;
  }
  if (url.includes('/coach/roster/')) {
   await fulfill(route, 200, {
    week_start: '2026-12-07', week_end: '2026-12-13',
    athletes: [{
     athlete: {id: 11, name: 'Ann'},
     sessions: [],
     totals: {completed: 0, missed: 0, planned: 0, drafts: 0, changed: 0},
     ftp_proposal: {id: 'prop-2', watts: 260, source: 'entered', current_ftp: 250, sent_at: '2026-12-14T15:00:00Z'},
    }],
   });
   return;
  }
  const body = url.includes('/dashboard/') ? dashboard('coach')
   : url.includes('/coach/team/') ? {weeks: 4, athletes: []}
   : url.includes('/coach/') || url.includes('/activities/') ? []
   : url.includes('/strava/status/') ? {connected: false}
   : {};
  await fulfill(route, 200, body);
 });
 await page.goto(baseURL + '/coaching');
 const ann = page.getByRole('article', {name: 'Ann'});
 await expect(ann).toContainText('The athlete entered a new FTP of 260 W (now 250 W).');
 await expect(ann.getByText('critical power')).toHaveCount(0);
 await expect(ann.getByRole('listitem')).toHaveCount(0);
 await expect(ann.getByRole('button', {name: 'Approve 260 W'})).toBeEnabled();
 await expect(ann.getByRole('button', {name: 'Decline'})).toBeEnabled();
});

const holds = [{ride_id: 55, ride: 'Sweet spot repeats', date: '2026-12-09', within_seconds: 480, targeted_seconds: 600}];

test('interval holds name the share of work time in target and link the ride @smoke', async ({page}) => {
 const weeks = {'2026-12-07': weekBody('2026-12-07', {ftp_suggestion: {...higher, interval_evidence: holds}})};
 await openPlan(page, weeks, '2026-12-07');
 const card = page.getByRole('region', {name: 'Your FTP looks higher'});
 await expect(card.getByText('Recent sweet spot and threshold intervals')).toBeVisible();
 const hold = card.getByRole('listitem').filter({hasText: 'Sweet spot repeats'});
 await expect(hold).toHaveText('Sweet spot repeats · Dec 9 · 80% of recorded work time in target');
 await expect(hold.getByRole('link', {name: 'Sweet spot repeats'})).toHaveAttribute('href', '/activities/55');
});

test('a coach sees the same interval holds on a suggested FTP', async ({page}) => {
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  if (url.includes('/auth/session/')) {
   await fulfill(route, 200, {user: {email: 'coach@example.com', username: 'coach', email_verified: true}, csrf_token: 'test'});
   return;
  }
  if (url.includes('/coach/roster/')) {
   await fulfill(route, 200, {
    week_start: '2026-12-07', week_end: '2026-12-13',
    athletes: [{
     athlete: {id: 11, name: 'Ann'},
     sessions: [],
     totals: {completed: 0, missed: 0, planned: 0, drafts: 0, changed: 0},
     ftp_proposal: {id: 'prop-3', watts: 280, source: 'suggestion', current_ftp: 250, efforts, interval_evidence: holds, sent_at: '2026-12-14T15:00:00Z'},
    }],
   });
   return;
  }
  const body = url.includes('/dashboard/') ? dashboard('coach')
   : url.includes('/coach/team/') ? {weeks: 4, athletes: []}
   : url.includes('/coach/') || url.includes('/activities/') ? []
   : url.includes('/strava/status/') ? {connected: false}
   : {};
  await fulfill(route, 200, body);
 });
 await page.goto(baseURL + '/coaching');
 const ann = page.getByRole('article', {name: 'Ann'});
 const hold = ann.getByRole('listitem').filter({hasText: 'Sweet spot repeats'});
 await expect(hold).toHaveText('Sweet spot repeats · Dec 9 · 80% of recorded work time in target');
 await expect(hold.getByRole('link', {name: 'Sweet spot repeats'})).toHaveAttribute('href', '/coaching/11/rides/55');
});
