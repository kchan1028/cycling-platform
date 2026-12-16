// @covers frontend/src/components/TeamReport.tsx
// @covers frontend/src/pages/Coaching.tsx
// @covers frontend/src/routes/AppRoutes.tsx
// @covers frontend/src/api/coach.ts
import {expect, test, type Page, type Route} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const frontendDir = path.resolve(process.cwd(), 'frontend');
const signedInUser = {email: 'coach@example.com', username: 'coach', email_verified: true};
const dashboard = {
 athlete: {id: 3, name: 'Coach Kim', ftp: 280, weekly_hours: 10, primary_goal: 'Coaching', role: 'coach', timezone: 'America/Los_Angeles'},
 state: {readiness: 80, acute_load: 70, chronic_load: 65, form: 5},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [],
 announcements: [],
};

type Performance = {
 hours: number; fitness: number | null; fatigue: number | null; form: number | null;
 best_20min_watts: number | null; best_20min_wkg: number | null;
};
type WorkoutQuality = {
 counts: {on_plan: number; partly: number; off_plan: number};
 under_target: {workout_id: number; workout: string; date: string; ride_id: number; metric: 'power' | 'heart_rate'; below_percent: number}[];
};
type TeamRow = {
 athlete: {id: number; name: string; label: string};
 compliance: {completed: number; planned: number};
 workout_quality?: WorkoutQuality | null;
 next_a_race: {title: string; date: string} | null;
 consent: boolean;
 performance: Performance | null;
};
type Person = {id: number; name: string; label?: string};

const dash = '—';

function person(id: number, name: string, label?: string): Person {
 return {id, name, ...(label ? {label} : {})};
}

function row(id: number, label: string, fields: Partial<TeamRow> & Pick<TeamRow, 'compliance'>): TeamRow {
 return {
  athlete: {id, name: label, label},
  next_a_race: null,
  consent: fields.performance != null,
  ...fields,
 };
}

const ada = row(11, 'Ada (invited 5 Oct 2026)', {
 compliance: {completed: 2, planned: 3},
 next_a_race: {title: 'Nationals', date: '2026-12-21'},
 consent: true,
 performance: {hours: 1.5, fitness: 48, fatigue: 55, form: -7, best_20min_watts: 270, best_20min_wkg: 4.5},
});
const bea = row(12, 'Bea', {
 compliance: {completed: 0, planned: 0},
 next_a_race: {title: 'Club Crit', date: '2027-01-03'},
 consent: false,
 performance: null,
});
const bo = row(13, 'Bo', {
 compliance: {completed: 1, planned: 3},
 consent: true,
 performance: {hours: 0, fitness: null, fatigue: null, form: null, best_20min_watts: null, best_20min_wkg: null},
});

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
 ], {cwd: frontendDir, stdio: ['ignore', 'pipe', 'pipe'], env: {...process.env, BROWSER: 'none'}});
 child.stdout?.on('data', chunk => { log += chunk; });
 child.stderr?.on('data', chunk => { log += chunk; });
 try {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
   if (child.exitCode != null) throw new Error(`Vite exited early\n${log}`);
   try {
    if ((await fetch(url)).ok) { devServer = child; baseURL = url; return; }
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

function json(route: Route, status: number, body: unknown) {
 return route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body)});
}

async function openCoaching(page: Page, options: {
 people: Person[];
 team: (weeks: string) => {status: number; body: unknown} | Promise<{status: number; body: unknown}>;
 teamWeeks?: string[];
 removed?: number[];
}) {
 await page.route('http://localhost:8000/**', async route => {
  const url = new URL(route.request().url());
  const pathname = url.pathname;
  const method = route.request().method();
  if (pathname === '/api/auth/session/') return json(route, 200, {user: signedInUser, csrf_token: 'test'});
  if (pathname === '/api/coach/team/') {
   const weeks = url.searchParams.get('weeks') ?? '';
   options.teamWeeks?.push(weeks);
   const result = await options.team(weeks);
   return json(route, result.status, result.body);
  }
  if (pathname.startsWith('/api/coach/athletes/') && method === 'DELETE') {
   const id = Number(pathname.split('/').filter(Boolean).at(-1));
   options.removed?.push(id);
   options.people.splice(options.people.findIndex(athlete => athlete.id === id), 1);
   return json(route, 200, {});
  }
  if (pathname === '/api/coach/roster/') {
   return json(route, 200, {
    week_start: '2026-12-07', week_end: '2026-12-13',
    athletes: options.people.map(athlete => ({
     athlete: {id: athlete.id, name: athlete.name, ...(athlete.label ? {label: athlete.label} : {})},
     sessions: [], totals: {completed: 0, missed: 0, planned: 0, drafts: 0, changed: 0},
    })),
   });
  }
  const body = pathname === '/api/coach/athletes/' ? options.people
   : pathname === '/api/dashboard/' ? dashboard
   : pathname === '/api/strava/status/' ? {connected: false}
   : [];
  return json(route, 200, body);
 });
 await page.goto(baseURL + '/coaching');
 await expect(page.getByRole('heading', {name: 'My Athletes'})).toBeVisible();
}

test.beforeAll(async () => {
 await startVite();
});

test.afterAll(() => {
 devServer?.kill('SIGTERM');
});

test.use({locale: 'en-US', timezoneId: 'America/Los_Angeles'});

test('a rider opening a coaching link sees how to get back to their plan @smoke', async ({page}) => {
 const coachRequests: string[] = [];
 await page.route('http://localhost:8000/**', async route => {
  const {pathname} = new URL(route.request().url());
  if (pathname.startsWith('/api/coach/')) coachRequests.push(pathname);
  if (pathname === '/api/auth/session/') {
   return json(route, 200, {user: {username: 'rider', email: 'rider@example.com', email_verified: true}, csrf_token: 'test'});
  }
  if (pathname === '/api/dashboard/') {
   return json(route, 200, {...dashboard, athlete: {...dashboard.athlete, name: 'Rider', role: 'athlete'}});
  }
  if (pathname === '/api/training-week/') {
   return json(route, 200, {week: null, week_start: '2026-12-07', scheduled: [], suggestions: [], preferences: {}});
  }
  return json(route, 200, pathname === '/api/strava/status/' ? {connected: false} : []);
 });

 for (const path of ['/coaching', '/coaching/11/rides/44']) {
  await page.goto(baseURL + path);
  await expect(page.getByRole('heading', {name: 'Coach account required'})).toBeVisible();
 }
 await page.getByRole('link', {name: 'Back to This Week'}).click();
 await expect(page).toHaveURL(baseURL + '/plan');
 expect(coachRequests).toEqual([]);
});

test('shows plan completion, training numbers and the next A race, and withholds numbers without consent @smoke', async ({page}) => {
 const teamWeeks: string[] = [];
 await openCoaching(page, {
  people: [person(11, 'Ada', ada.athlete.label), person(12, 'Bea'), person(13, 'Bo')],
  teamWeeks,
  team: () => ({status: 200, body: {weeks: 4, athletes: [ada, bea, bo]}}),
 });

 const team = page.getByRole('region', {name: 'Team'});
 await expect(team.getByRole('combobox', {name: 'Last'})).toHaveValue('4');
 await expect(team.getByRole('combobox', {name: 'Last'}).locator('option')).toHaveText(['1 week', '4 weeks', '8 weeks', '12 weeks']);
 const table = team.getByRole('table', {name: 'Each athlete\'s plan completion, training and next A race over the last 4 weeks, with workout quality for the previous 7 days'});
 await expect(table.getByRole('columnheader')).toHaveText([
  'Athlete', 'Sessions done', 'Workout quality · 7 days', 'Hours', 'Fitness', 'Fatigue', 'Form', '20-min best', 'W/kg', 'Next A race',
 ]);

 const adaRow = table.getByRole('row').filter({has: page.getByRole('rowheader', {name: ada.athlete.label})});
 await expect(adaRow.getByRole('cell')).toHaveText(['2 of 3 (67%)', dash, '1.5 h', '48', '55', '-7', '270 W', '4.5', 'Nationals, Dec 21']);

 const beaRow = table.getByRole('row').filter({has: page.getByRole('rowheader', {name: 'Bea'})});
 await expect(beaRow.getByRole('cell')).toHaveText([
  'None planned', dash, 'Training data shared only with the athlete\'s consent', 'Club Crit, Jan 3',
 ]);
 await expect(beaRow).not.toContainText('W');

 const boRow = table.getByRole('row').filter({has: page.getByRole('rowheader', {name: 'Bo'})});
 await expect(boRow.getByRole('cell')).toHaveText(['1 of 3 (33%)', dash, '0 h', dash, dash, dash, dash, dash, dash]);
 expect(teamWeeks).toEqual(['4']);
});

test('shows seven-day workout grades, a link to the ride, and no quality without consent @smoke', async ({page}) => {
 const graded: WorkoutQuality = {
  counts: {on_plan: 2, partly: 1, off_plan: 0},
  under_target: [
   {workout_id: 9, workout: 'Threshold', date: '2026-12-14', ride_id: 44, metric: 'power', below_percent: 8},
   {workout_id: 10, workout: 'Tempo', date: '2026-12-12', ride_id: 45, metric: 'heart_rate', below_percent: 6},
  ],
 };
 const quiet = row(14, 'Cy', {
  compliance: {completed: 1, planned: 1},
  consent: true,
  workout_quality: {counts: {on_plan: 0, partly: 0, off_plan: 0}, under_target: []},
  performance: {hours: 1, fitness: 40, fatigue: 30, form: 10, best_20min_watts: 200, best_20min_wkg: 3},
 });
 const withGrades = {...ada, workout_quality: graded};
 const noConsent = {...bea, workout_quality: null};
 await openCoaching(page, {
  people: [person(11, 'Ada', ada.athlete.label), person(12, 'Bea'), person(14, 'Cy')],
  team: () => ({status: 200, body: {weeks: 4, athletes: [withGrades, noConsent, quiet]}}),
 });

 const table = page.getByRole('region', {name: 'Team'}).getByRole('table');
 const adaRow = table.getByRole('row').filter({has: page.getByRole('rowheader', {name: ada.athlete.label})});
 await expect(adaRow.getByRole('cell').nth(1)).toContainText('2 on plan · 1 partly · 0 off plan');
 await expect(adaRow.getByRole('link', {name: 'Threshold'})).toHaveAttribute('href', '/coaching/11/rides/44');
 await expect(adaRow.getByRole('listitem').nth(0)).toContainText('Dec 14 · 8% below power target');
 await expect(adaRow.getByRole('link', {name: 'Tempo'})).toHaveAttribute('href', '/coaching/11/rides/45');
 await expect(adaRow.getByRole('listitem').nth(1)).toContainText('Dec 12 · 6% below heart rate target');

 const beaRow = table.getByRole('row').filter({has: page.getByRole('rowheader', {name: 'Bea'})});
 await expect(beaRow.getByLabel('Workout quality unavailable')).toHaveText(dash);
 await expect(beaRow.getByRole('link')).toHaveCount(0);
 await expect(beaRow).toContainText('Training data shared only with the athlete\'s consent');

 const cyRow = table.getByRole('row').filter({has: page.getByRole('rowheader', {name: 'Cy'})});
 await expect(cyRow.getByText('No workouts graded')).toBeVisible();
});

test('changing the window drops the previous numbers and asks for that window @smoke', async ({page}) => {
 let release!: () => void;
 const gate = new Promise<void>(resolve => { release = () => resolve(); });

 let oneWeekStarted = false;
 const teamWeeks: string[] = [];
 await openCoaching(page, {
  people: [person(11, 'Ada')],
  teamWeeks,
  team: async weeks => {
   if (weeks === '1') {
    oneWeekStarted = true;
    await gate;
    return {status: 200, body: {weeks: 1, athletes: [{...ada, athlete: {id: 11, name: 'Nia', label: 'Nia'}, performance: {...ada.performance, hours: 9}}]}};
   }
   return {status: 200, body: {weeks: 4, athletes: [ada]}};
  },
 });
 const team = page.getByRole('region', {name: 'Team'});
 await expect(team.getByRole('rowheader', {name: ada.athlete.label})).toBeVisible();

 await team.getByRole('combobox', {name: 'Last'}).selectOption('1');
 await expect.poll(() => oneWeekStarted).toBe(true);
 await expect(team.getByText('Loading…')).toBeVisible();
 await expect(team.getByRole('table')).toHaveCount(0);
 await expect(team.getByRole('combobox', {name: 'Last'})).toHaveValue('1');

 release();
 const table = team.getByRole('table', {name: 'Each athlete\'s plan completion, training and next A race over the last 1 weeks, with workout quality for the previous 7 days'});
 await expect(table.getByRole('rowheader', {name: 'Nia'})).toBeVisible();
 await expect(table.getByRole('cell', {name: '9 h'})).toBeVisible();
 await expect(table.getByRole('rowheader', {name: ada.athlete.label})).toHaveCount(0);
 expect(teamWeeks).toEqual(['4', '1']);
});

test('a late answer for a window already left does not replace the current one', async ({page}) => {
 let release!: () => void;
 const gate = new Promise<void>(resolve => { release = () => resolve(); });

 await openCoaching(page, {
  people: [person(11, 'Ada')],
  team: async weeks => {
   if (weeks === '1') {
    await gate;
    return {status: 200, body: {weeks: 1, athletes: [{...ada, performance: {...ada.performance, hours: 9}}]}};
   }
   if (weeks === '8') return {status: 200, body: {weeks: 8, athletes: [row(21, 'Cy', {compliance: {completed: 1, planned: 1}, performance: {hours: 8, fitness: 40, fatigue: 30, form: 10, best_20min_watts: 200, best_20min_wkg: 3}})]}};
   return {status: 200, body: {weeks: 4, athletes: [ada]}};
  },
 });
 const team = page.getByRole('region', {name: 'Team'});
 const window = team.getByRole('combobox', {name: 'Last'});
 await expect(team.getByRole('cell', {name: '1.5 h'})).toBeVisible();

 await window.selectOption('1');
 await expect(team.getByText('Loading…')).toBeVisible();
 await window.selectOption('8');
 await expect(team.getByRole('rowheader', {name: 'Cy'})).toBeVisible();
 await expect(team.getByRole('cell', {name: '8 h'})).toBeVisible();

 // The old window's request ends one of two ways: delivered to the page, or cancelled by it.
 const oldWindow = (url: string) => url.includes('/coach/team/?weeks=1');
 const settled = Promise.race([
  page.waitForResponse(response => oldWindow(response.url())).then(response => response.finished()),
  page.waitForEvent('requestfailed', request => oldWindow(request.url())),
 ]);
 release();
 await settled;
 await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 100)))));
 await expect(team.getByRole('table', {name: /last 8 weeks/})).toBeVisible();
 await expect(team.getByRole('rowheader', {name: 'Cy'})).toBeVisible();
 await expect(team.getByRole('cell', {name: '9 h'})).toHaveCount(0);
 await expect(team.getByRole('cell', {name: '1.5 h'})).toHaveCount(0);
});

test('a failed report replaces the table, and an empty team says so', async ({page}) => {
 await openCoaching(page, {
  people: [person(11, 'Ada')],
  team: weeks => weeks === '12'
   ? {status: 500, body: {detail: 'Could not load the team.'}}
   : weeks === '8'
    ? {status: 200, body: {weeks: 8, athletes: []}}
    : {status: 200, body: {weeks: 4, athletes: [ada]}},
 });
 const team = page.getByRole('region', {name: 'Team'});
 await expect(team.getByRole('rowheader', {name: ada.athlete.label})).toBeVisible();

 await team.getByRole('combobox', {name: 'Last'}).selectOption('12');
 await expect(team.getByRole('alert')).toHaveText('Could not load the team.');
 await expect(team.getByRole('table')).toHaveCount(0);
 await expect(team.getByRole('rowheader')).toHaveCount(0);

 await team.getByRole('combobox', {name: 'Last'}).selectOption('8');
 await expect(team.getByText('No active athletes yet.')).toBeVisible();
 await expect(team.getByRole('alert')).toHaveCount(0);
 await expect(team.getByRole('table')).toHaveCount(0);
});

test('the team table follows the roster: hidden with no athletes, and reloaded when one is removed', async ({page}) => {
 const people = [person(11, 'Ada', ada.athlete.label), person(12, 'Bea')];
 const teamWeeks: string[] = [];
 const removed: number[] = [];
 await openCoaching(page, {
  people, removed, teamWeeks,
  team: () => ({status: 200, body: {weeks: 4, athletes: [ada, bea].filter(athlete => people.some(listed => listed.id === athlete.athlete.id))}}),
 });
 const team = page.getByRole('region', {name: 'Team'});
 await expect(team.getByRole('rowheader', {name: 'Bea'})).toBeVisible();
 expect(teamWeeks).toEqual(['4']);

 const roster = page.locator('section').filter({has: page.getByRole('heading', {name: 'Roster (2)'})});
 const again = page.waitForResponse(response => response.url().includes('/coach/team/'));
 await roster.getByRole('button', {name: 'Remove from roster'}).nth(1).click();
 await again;
 await expect(team.getByRole('rowheader', {name: 'Bea'})).toHaveCount(0);
 await expect(team.getByRole('rowheader', {name: ada.athlete.label})).toBeVisible();
 expect(teamWeeks).toEqual(['4', '4']);
 expect(removed).toEqual([12]);

 await page.locator('section').filter({has: page.getByRole('heading', {name: 'Roster (1)'})}).getByRole('button', {name: 'Remove from roster'}).click();
 await expect(page.getByRole('heading', {name: 'Team'})).toHaveCount(0);
 await expect(page.getByText('No athletes yet. Invite one by their email address above.')).toBeVisible();
});
