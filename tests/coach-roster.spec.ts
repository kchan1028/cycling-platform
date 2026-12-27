// @covers frontend/src/components/CoachRoster.tsx
// @covers frontend/src/components/AssignPlanControl.tsx
// @covers frontend/src/pages/Coaching.tsx
// @covers frontend/src/api/coach.ts
// @covers frontend/src/utils/calendarDates.ts
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const frontendDir = path.resolve(process.cwd(), 'frontend');
const signedInUser = {email: 'coach@example.com', username: 'coach', email_verified: true};
const dashboard = {
 athlete: {id: 3, name: 'Coach Kim', ftp: 280, weekly_hours: 10, primary_goal: 'Coaching', role: 'coach'},
 state: {readiness: 80, acute_load: 70, chronic_load: 65, form: 5},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [],
 announcements: [],
};

type Session = {
 id: number; date: string; name: string; workout_type: string; duration_minutes: number;
 status: 'completed' | 'missed' | 'planned' | 'draft' | 'rest' | 'moved_out'; from_coach: boolean; changes: string[];
};
type Totals = {completed: number; missed: number; planned: number; drafts: number; changed: number};
type CheckInFlag = {kind: string; message: string};
type RosterAthlete = {athlete: {id: number; name: string}; sessions: Session[]; totals: Totals; check_in_flags?: CheckInFlag[]};
type Roster = {week_start: string; week_end: string; athletes: RosterAthlete[]};
type RosterResult = {status: number; body: unknown};

const zero: Totals = {completed: 0, missed: 0, planned: 0, drafts: 0, changed: 0};

function session(id: number, date: string, name: string, status: Session['status'], minutes: number, changes: string[] = []): Session {
 return {id, date, name, workout_type: status === 'rest' ? 'Rest' : 'Endurance', duration_minutes: minutes, status, from_coach: changes.length > 0 || status === 'draft', changes};
}

function person(id: number, name: string, goal = 'Criterium') {
 return {id, name, primary_goal: goal, ftp: 250, weekly_hours: 8};
}

function week(start: string, end: string, athletes: RosterAthlete[]): Roster {
 return {week_start: start, week_end: end, athletes};
}

const annSessions: Session[] = [
 session(1, '2026-12-07', 'Endurance', 'completed', 60),
 session(2, '2026-12-08', 'Sweet spot', 'missed', 90),
 session(3, '2026-12-11', 'Threshold', 'planned', 45, ['moved from Fri 11 Dec', '60 → 45 min']),
 session(4, '2026-12-12', 'Tempo', 'draft', 75),
 session(5, '2026-12-13', 'Rest', 'rest', 0),
 session(6, '2026-12-14', 'VO2', 'moved_out', 30, ['moved from Sun 13 Dec']),
];
const ann: RosterAthlete = {
 athlete: {id: 11, name: 'Ann'},
 sessions: annSessions,
 totals: {completed: 1, missed: 1, planned: 1, drafts: 1, changed: 2},
};
const bo: RosterAthlete = {
 athlete: {id: 12, name: 'Bo'},
 sessions: [session(7, '2026-12-09', 'Recovery', 'draft', 30), session(8, '2026-12-10', 'Spin', 'draft', 40)],
 totals: {...zero, drafts: 2},
};
const thisWeek = week('2026-12-07', '2026-12-13', [ann, bo]);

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

function json(status: number, body: unknown): RosterResult {
 return {status, body};
}

async function openCoaching(page: Page, options: {
 athletes: () => unknown[];
 roster: (start: string | null) => RosterResult | Promise<RosterResult>;
 removed?: string[];
 rosterUrls?: string[];
 templates?: unknown[];
 assigned?: {url: string; body: unknown}[];
}) {
 await page.unroute('http://localhost:8000/**');
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  const method = route.request().method();
  if (url.includes('/auth/session/')) {
   await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({user: signedInUser, csrf_token: 'test'})});
   return;
  }
  if (url.includes('/coach/roster/')) {
   options.rosterUrls?.push(url);
   const start = new URL(url).searchParams.get('start');
   const result = await options.roster(start);
   await route.fulfill({status: result.status, contentType: 'application/json', body: JSON.stringify(result.body)});
   return;
  }
  if (url.includes('/assign-plan/') && method === 'POST') {
   options.assigned?.push({url, body: route.request().postDataJSON()});
   await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify([{id: 99}])});
   return;
  }
  if (url.includes('/coach/athletes/') && method === 'DELETE') {
   options.removed?.push(url);
   await route.fulfill({status: 200, contentType: 'application/json', body: '{}'});
   return;
  }
  const body = url.includes('/coach/athletes/') ? options.athletes()
   : url.includes('/coach/templates/') ? (options.templates ?? [])
   : url.includes('/coach/invitations/') || url.includes('/activities/') ? []
   : url.includes('/dashboard/') ? dashboard
   : url.includes('/strava/status/') ? {connected: false}
   : {};
  await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
 });
 await page.goto(baseURL + '/coaching');
 await expect(page.getByRole('heading', {name: 'My Athletes'})).toBeVisible();
 return page.getByRole('region', {name: 'Roster this week'});
}

test.beforeAll(async () => {
 await startVite();
});

test.afterAll(() => {
 devServer?.kill('SIGTERM');
});

test('shows who finished, missed, changed, or moved a session, and steps between weeks @smoke', async ({page}) => {
 const rosterUrls: string[] = [];
 const roster = await openCoaching(page, {
  athletes: () => [person(11, 'Ann'), person(12, 'Bo')],
  rosterUrls,
  roster: start => {
   if (start === '2026-12-14') return json(200, week('2026-12-14', '2026-12-20', [{athlete: {id: 21, name: 'Bea'}, sessions: [session(21, '2026-12-14', 'Tempo', 'planned', 50)], totals: {...zero, planned: 1}}]));
   if (start === '2026-11-30') return json(200, week('2026-11-30', '2026-12-06', [{athlete: {id: 31, name: 'Nia'}, sessions: [session(31, '2026-11-30', 'Openers', 'planned', 40)], totals: {...zero, planned: 1}}]));
   return json(200, thisWeek);
  },
 });

 await expect(roster.getByRole('heading')).toHaveText('Dec 7–13');
 const annCard = roster.getByRole('article', {name: 'Ann'});
 await expect(annCard.getByRole('link', {name: 'Ann'})).toHaveAttribute('href', '/coaching/11');
 await expect(annCard).toContainText('1 done · 1 missed · 1 to come · 1 draft · 2 changed by athlete');
 await expect(annCard.getByRole('listitem')).toHaveText([
  'DoneDec 7 · Endurance · 1h',
  'MissedDec 8 · Sweet spot · 1h 30m',
  'PlannedDec 11 · Threshold · 45m · athlete moved from Fri 11 Dec, 60 → 45 min',
  'DraftDec 12 · Tempo · 1h 15m',
  'RestDec 13 · Rest · 0m',
  'MovedDec 14 · VO2 · 30m · athlete moved from Sun 13 Dec',
 ]);
 const boCard = roster.getByRole('article', {name: 'Bo'});
 await expect(boCard).toContainText('0 done · 0 missed · 0 to come · 2 drafts');
 await expect(boCard).not.toContainText('changed by athlete');
 await expect(boCard.getByRole('listitem')).toHaveText(['DraftDec 9 · Recovery · 30m', 'DraftDec 10 · Spin · 40m']);
 // The athlete list arrives after the first paint, and that key change loads the week again.
 await expect.poll(() => rosterUrls.map(url => new URL(url).search)).toEqual(['', '']);

 await roster.getByRole('button', {name: 'Next week'}).click();
 await expect(roster.getByRole('heading')).toHaveText('Dec 14–20');
 await expect(roster.getByRole('article', {name: 'Bea'})).toContainText('PlannedDec 14 · Tempo · 50m');
 await expect(roster.getByRole('article', {name: 'Ann'})).toHaveCount(0);

 await roster.getByRole('button', {name: 'Previous week'}).click();
 await expect(roster.getByRole('heading')).toHaveText('Dec 7–13');
 await expect(roster.getByRole('article', {name: 'Ann'})).toBeVisible();

 await roster.getByRole('button', {name: 'Previous week'}).click();
 await expect(roster.getByRole('heading')).toHaveText('Nov 30 – Dec 6');
 await expect(roster.getByRole('article', {name: 'Nia'})).toContainText('Openers');
 await expect.poll(() => rosterUrls.map(url => new URL(url).search)).toEqual(['', '', '?start=2026-12-14', '?start=2026-12-07', '?start=2026-11-30']);
});

test('says when no athlete has accepted, and when a week has no sessions @smoke', async ({page}) => {
 const empty = await openCoaching(page, {
  athletes: () => [],
  roster: () => json(200, week('2026-12-07', '2026-12-13', [])),
 });
 await expect(empty.getByRole('heading')).toHaveText('Dec 7–13');
 await expect(empty).toContainText('No active athletes yet. Athletes appear here once they accept your invitation.');
 await expect(empty.getByRole('article')).toHaveCount(0);

 const quiet = await openCoaching(page, {
  athletes: () => [person(11, 'Ann')],
  roster: () => json(200, week('2026-12-07', '2026-12-13', [{athlete: {id: 11, name: 'Ann'}, sessions: [], totals: zero}])),
 });
 const annCard = quiet.getByRole('article', {name: 'Ann'});
 await expect(annCard).toContainText('Nothing scheduled this week.');
 await expect(annCard).toContainText('0 done · 0 missed · 0 to come');
 await expect(annCard).not.toContainText('draft');
 await expect(annCard.getByRole('listitem')).toHaveCount(0);
});

test('clears the previous week when a load fails, and loads it again from Try again @smoke', async ({page}) => {
 let fail = true;
 const roster = await openCoaching(page, {
  athletes: () => [person(11, 'Ann')],
  roster: start => fail
   ? json(503, {detail: 'Could not load this week.'})
   : json(200, start === '2026-12-14'
    ? week('2026-12-14', '2026-12-20', [{athlete: {id: 21, name: 'Bea'}, sessions: [session(21, '2026-12-16', 'Tempo', 'planned', 50)], totals: {...zero, planned: 1}}])
    : week('2026-12-07', '2026-12-13', [ann])),
 });

 await expect(roster.getByRole('heading')).toHaveText('This week');
 await expect(roster.getByRole('button', {name: 'Next week'})).toHaveCount(0);
 await expect(roster.getByRole('alert')).toContainText('Could not load this week.');
 await expect(roster.getByRole('article')).toHaveCount(0);

 fail = false;
 await roster.getByRole('button', {name: 'Try again'}).click();
 await expect(roster.getByRole('heading')).toHaveText('Dec 7–13');
 await expect(roster.getByRole('article', {name: 'Ann'})).toBeVisible();
 await expect(roster.getByRole('alert')).toHaveCount(0);

 fail = true;
 await roster.getByRole('button', {name: 'Next week'}).click();
 await expect(roster.getByRole('heading')).toHaveText('Week of Dec 14');
 await expect(roster.getByRole('article', {name: 'Ann'})).toHaveCount(0);
 await expect(roster.getByRole('alert')).toContainText('Could not load this week.');

 fail = false;
 await roster.getByRole('button', {name: 'Try again'}).click();
 await expect(roster.getByRole('heading')).toHaveText('Dec 14–20');
 await expect(roster.getByRole('article', {name: 'Bea'})).toContainText('Dec 16 · Tempo · 50m');
 await expect(roster.getByRole('article', {name: 'Ann'})).toHaveCount(0);
 await expect(roster.getByRole('alert')).toHaveCount(0);
});

test('ignores a roster response for a week the coach has already left', async ({page}) => {
 const gates = new Map<string, Promise<void>>();
 const release = new Map<string, () => void>();
 const seen: string[] = [];
 const hold = (start: string) => {
  let open!: () => void;
  gates.set(start, new Promise(resolve => { open = () => resolve(); }));
  release.set(start, open);
 };
 const roster = await openCoaching(page, {
  athletes: () => [person(11, 'Ann')],
  roster: async start => {
   const key = start ?? 'current';
   seen.push(key);
   const gate = gates.get(key);
   if (gate) await gate;
   if (start === '2026-12-21') return json(200, week('2026-12-21', '2026-12-27', [{athlete: {id: 41, name: 'Cy'}, sessions: [session(41, '2026-12-21', 'Endurance', 'planned', 60)], totals: {...zero, planned: 1}}]));
   if (start === '2026-12-14') return json(200, week('2026-12-14', '2026-12-20', [{athlete: {id: 21, name: 'Bea'}, sessions: [session(21, '2026-12-14', 'Tempo', 'planned', 50)], totals: {...zero, planned: 1}}]));
   return json(200, week('2026-12-07', '2026-12-13', [ann]));
  },
 });
 await expect(roster.getByRole('heading')).toHaveText('Dec 7–13');

 // The next click must see the updated week, so wait until that request exists.
 hold('2026-12-14');
 await roster.getByRole('button', {name: 'Next week'}).click();
 await expect.poll(() => seen.join(',')).toContain('2026-12-14');
 hold('2026-12-21');
 await roster.getByRole('button', {name: 'Next week'}).click();
 await expect.poll(() => seen.join(',')).toContain('2026-12-21');

 release.get('2026-12-21')!();
 await expect(roster.getByRole('heading')).toHaveText('Dec 21–27');
 await expect(roster.getByRole('article', {name: 'Cy'})).toBeVisible();

 const late = page.waitForResponse(response => response.url().includes('start=2026-12-14'));
 release.get('2026-12-14')!();
 // Wait for the body to arrive and the app to run its handlers and render,
 // so a late response that wrongly replaced the week would show by now.
 await (await late).finished();
 await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 100)))));
 await expect(roster.getByRole('heading')).toHaveText('Dec 21–27');
 await expect(roster.getByRole('article', {name: 'Cy'})).toBeVisible();
 await expect(roster.getByRole('article', {name: 'Bea'})).toHaveCount(0);
});

test('reloads the week when an athlete is removed from the roster', async ({page}) => {
 let calls = 0;
 const removed: string[] = [];
 const roster = await openCoaching(page, {
  athletes: () => [person(11, 'Ann'), person(12, 'Bo')],
  removed,
  roster: () => {
   calls += 1;
   // The list load refetches before anyone is removed; only the delete drops Bo.
   return json(200, week('2026-12-07', '2026-12-13', removed.length ? [ann] : [ann, bo]));
  },
 });
 await expect(roster.getByRole('article', {name: 'Bo'})).toBeVisible();
 await expect.poll(() => calls).toBe(2);

 const managed = page.locator('section').filter({has: page.getByRole('heading', {name: 'Roster (2)'})});
 const again = page.waitForResponse(response => response.url().includes('/coach/roster/'));
 await managed.getByRole('button', {name: 'Remove from roster'}).nth(1).click();
 await again;

 await expect(roster.getByRole('article', {name: 'Bo'})).toHaveCount(0);
 await expect(roster.getByRole('article', {name: 'Ann'})).toBeVisible();
 await expect(page.getByRole('heading', {name: 'Roster (1)'})).toBeVisible();
 await expect.poll(() => calls).toBe(3);
 expect(removed.some(url => url.endsWith('/coach/athletes/12/'))).toBe(true);
});

test('hides the previous week while the next one loads @smoke', async ({page}) => {
 let release!: () => void;
 const gate = new Promise<void>(resolve => { release = () => resolve(); });
 let nextStarted = false;
 const roster = await openCoaching(page, {
  athletes: () => [person(11, 'Ann')],
  roster: async start => {
   if (start === '2026-12-14') {
    nextStarted = true;
    await gate;
    return json(200, week('2026-12-14', '2026-12-20', [{athlete: {id: 21, name: 'Bea'}, sessions: [session(21, '2026-12-14', 'Tempo', 'planned', 50)], totals: {...zero, planned: 1}}]));
   }
   return json(200, week('2026-12-07', '2026-12-13', [ann]));
  },
 });
 await expect(roster.getByRole('article', {name: 'Ann'})).toContainText('Dec 7 · Endurance · 1h');

 await roster.getByRole('button', {name: 'Next week'}).click();
 await expect.poll(() => nextStarted).toBe(true);
 await expect(roster.getByRole('heading')).toHaveText('Week of Dec 14');
 await expect(roster.getByText('Loading…')).toBeVisible();
 await expect(roster.getByRole('article')).toHaveCount(0);
 await expect(roster.getByRole('button', {name: 'Previous week'})).toBeVisible();
 await expect(roster.getByRole('button', {name: 'Next week'})).toBeVisible();

 release();
 await expect(roster.getByRole('heading')).toHaveText('Dec 14–20');
 await expect(roster.getByText('Loading…')).toHaveCount(0);
 await expect(roster.getByRole('article', {name: 'Bea'})).toContainText('PlannedDec 14 · Tempo · 50m');
 await expect(roster.getByRole('article', {name: 'Ann'})).toHaveCount(0);
});

test('reloads the week after a plan is assigned @smoke', async ({page}) => {
 let calls = 0;
 const assigned: {url: string; body: {group_key?: string; week_start?: string}}[] = [];
 const roster = await openCoaching(page, {
  athletes: () => [person(11, 'Ann')],
  templates: [{id: 1, key: 'base', name: 'Base block', description: 'Easy weeks', items: []}],
  assigned,
  roster: () => {
   calls += 1;
   const sessions = assigned.length ? [session(4, '2026-12-12', 'Tempo', 'draft', 75)] : [];
   return json(200, week('2026-12-07', '2026-12-13', [{
    athlete: {id: 11, name: 'Ann'},
    sessions,
    totals: assigned.length ? {...zero, drafts: 1} : zero,
   }]));
  },
 });
 const annCard = roster.getByRole('article', {name: 'Ann'});
 await expect(annCard).toContainText('Nothing scheduled this week.');
 await expect.poll(() => calls).toBe(2);

 await page.getByRole('button', {name: 'Assign a plan…', exact: true}).click();
 await page.getByText('Easy weeks').click();
 await expect(page.getByRole('heading', {name: 'Assign "Base block"'})).toBeVisible();
 const startDate = await page.locator('input[type="date"]').inputValue();
 const dayLabel = (day: Date) => day.toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric'});
 const start = new Date(`${startDate}T12:00:00`);
 const end = new Date(start);
 end.setDate(start.getDate() + 6);
 await expect(page.getByText(`Runs ${dayLabel(start)} through ${dayLabel(end)}.`)).toBeVisible();
 const again = page.waitForResponse(response => response.url().includes('/coach/roster/'));
 await page.getByRole('button', {name: 'Assign Plan', exact: true}).click();
 await again;

 await expect(page.getByText(`Added 1 draft workouts to Ann's calendar, starting ${new Date(`${startDate}T12:00:00`).toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric'})}.`)).toBeVisible();
 await expect(annCard).toContainText('0 done · 0 missed · 0 to come · 1 draft');
 await expect(annCard.getByRole('listitem')).toHaveText(['DraftDec 12 · Tempo · 1h 15m']);
 await expect(annCard).not.toContainText('Nothing scheduled this week.');
 await expect.poll(() => calls).toBe(3);
 expect(assigned).toEqual([{url: expect.stringContaining('/coach/athletes/11/assign-plan/'), body: {group_key: 'base', week_start: startDate}}]);
});

test('shows an athlete\'s check-in flags and hides them when the roster sends none @smoke', async ({page}) => {
 const roster = await openCoaching(page, {
  athletes: () => [person(11, 'Ann'), person(12, 'Bo')],
  roster: () => json(200, week('2026-12-07', '2026-12-13', [
   {
    athlete: {id: 11, name: 'Ann'},
    sessions: [session(1, '2026-12-07', 'Endurance', 'completed', 60)],
    totals: {...zero, completed: 1},
    check_in_flags: [
     {kind: 'sick', message: 'Marked sick on 2026-12-12.'},
     {kind: 'resting_hr', message: 'Resting heart rate 54, 54, 54 bpm on the last 3 readings, against a usual 48 bpm.'},
     {kind: 'sleep', message: "Under 6 hours' sleep on the last 3 readings."},
    ],
   },
   {
    athlete: {id: 12, name: 'Bo'},
    sessions: [session(7, '2026-12-09', 'Recovery', 'draft', 30)],
    totals: {...zero, drafts: 1},
    check_in_flags: [],
   },
  ])),
 });

 const annCard = roster.getByRole('article', {name: 'Ann'});
 const flags = annCard.getByRole('list', {name: 'Check-in flags'});
 await expect(annCard.getByRole('list').first()).toHaveAttribute('aria-label', 'Check-in flags');
 await expect(flags.getByRole('listitem')).toHaveText([
  'Marked sick on 2026-12-12.',
  'Resting heart rate 54, 54, 54 bpm on the last 3 readings, against a usual 48 bpm.',
  "Under 6 hours' sleep on the last 3 readings.",
 ]);
 await expect(annCard.getByRole('listitem').filter({hasText: 'Endurance'})).toHaveText('DoneDec 7 · Endurance · 1h');

 const boCard = roster.getByRole('article', {name: 'Bo'});
 await expect(boCard.getByRole('list', {name: 'Check-in flags'})).toHaveCount(0);
 await expect(boCard.getByRole('listitem')).toHaveText(['DraftDec 9 · Recovery · 30m']);
});
