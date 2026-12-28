// @covers frontend/src/components/CoachRoster.tsx
// @covers frontend/src/components/AssignPlanControl.tsx
// @covers frontend/src/components/BulkAssignPlan.tsx
// @covers frontend/src/pages/Coaching.tsx
// @covers frontend/src/pages/CoachAthleteCalendar.tsx
// @covers frontend/src/pages/CoachingTemplates.tsx
// @covers frontend/src/api/coach.ts
// @covers frontend/src/types/types.ts
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import {emptyPowerProfile} from './support/emptyPowerProfile';

const TIMEZONE = 'America/Los_Angeles';
process.env.TZ = TIMEZONE;
test.use({locale: 'en-US', timezoneId: TIMEZONE});

const frontendDir = path.resolve(process.cwd(), 'frontend');
const signedInUser = {email: 'coach@example.com', username: 'coach', email_verified: true};
const dashboard = {
 athlete: {id: 3, name: 'Coach Kim', ftp: 280, weekly_hours: 10, primary_goal: 'Coaching', role: 'coach'},
 state: {readiness: 80, acute_load: 70, chronic_load: 65, form: 5},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [],
 announcements: [],
};
const plan = {id: 1, key: 'base', name: 'Base block', description: 'Easy weeks', items: [], created_by: 3};
const EARLY = 'Ann (invited 5 Oct 2026)';
const LATE = 'Ann (invited 2 Nov 2026)';
const TIED = 'Ann (invited 5 Oct 2026) #13';

type Person = {id: number; name: string; label?: string; primary_goal: string; ftp: number; weekly_hours: number};
type Posted = {url: string; body: unknown};

function person(id: number, name: string, label?: string): Person {
 return {id, name, ...(label ? {label} : {}), primary_goal: 'Criterium', ftp: 250, weekly_hours: 8};
}

const early = person(11, 'Ann', EARLY);
const late = person(12, 'Ann', LATE);
const tied = person(13, 'Ann', TIED);
const bo = person(14, 'Bo');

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

function rosterFor(list: Person[]) {
 return {
  week_start: '2026-12-07',
  week_end: '2026-12-13',
  athletes: list.map(athlete => ({
   athlete: {id: athlete.id, name: athlete.name, ...(athlete.label ? {label: athlete.label} : {})},
   sessions: [],
   totals: {completed: 0, missed: 0, planned: 0, drafts: 0, changed: 0},
  })),
 };
}

async function install(page: Page, list: Person[], previewBody?: unknown, publishBody?: unknown) {
 const posts: Posted[] = [];
 await page.clock.setFixedTime(new Date('2026-12-11T20:00:00.000Z'));
 await page.unroute('http://localhost:8000/**').catch(() => {});
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  const method = route.request().method();
  const json = (body: unknown) => route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
  if (url.includes('/auth/session/')) {
   await json({user: signedInUser, csrf_token: 'test'});
   return;
  }
  if (url.includes('/coach/roster/')) {
   await json(rosterFor(list));
   return;
  }
  if (url.includes('/assign-plan/') && method === 'POST') {
   const body = route.request().postDataJSON();
   posts.push({url, body});
   await json([{
    id: 99, name: 'Tempo', workout_type: 'Endurance', duration_minutes: 60, target_intensity: 0.7,
    scheduled_date: body.week_start, status: 'planned', is_draft: true,
   }]);
   return;
  }
  if (url.includes('/plan-assignments/preview/') && method === 'POST') {
   posts.push({url, body: route.request().postDataJSON()});
   await json(previewBody);
   return;
  }
  if (url.includes('/plan-assignments/') && method === 'POST') {
   posts.push({url, body: route.request().postDataJSON()});
   await json(publishBody);
   return;
  }
  const workouts = url.match(/\/coach\/athletes\/(\d+)\/workouts\//);
  if (workouts && method === 'GET') {
   const athlete = list.find(item => item.id === Number(workouts[1]));
   await json({athlete, workouts: [], events: []});
   return;
  }
  if (/\/coach\/athletes\/\d+\/rides\//.test(url)) {
   await json([]);
   return;
  }
  if (url.includes('/power-profile/')) {
   await json(emptyPowerProfile);
   return;
  }
  if (url.includes('/coach/athletes/')) {
   await json(list);
   return;
  }
  const body = url.includes('/coach/templates/') ? [plan]
   : url.includes('/coach/invitations/') ? [{id: 1, athlete_id: 99, name: 'Ann'}]
   : url.includes('/dashboard/') ? dashboard
   : url.includes('/strava/status/') ? {connected: false}
   : [];
  await json(body);
 });
 return posts;
}

test.beforeAll(async () => {
 await startVite();
});

test.afterAll(() => {
 devServer?.kill('SIGTERM');
});

test('shows invite-date labels when athletes share a name, and the name when it is unique @smoke', async ({page}) => {
 const posts = await install(page, [early, late, tied, bo]);
 await page.goto(baseURL + '/coaching');
 await expect(page.getByRole('heading', {name: 'My Athletes'})).toBeVisible();

 const managed = page.locator('section').filter({has: page.getByRole('heading', {name: 'Roster (4)'})});
 await expect(managed.getByText(EARLY, {exact: true})).toBeVisible();
 await expect(managed.getByText(LATE, {exact: true})).toBeVisible();
 await expect(managed.getByText(TIED, {exact: true})).toBeVisible();
 await expect(managed.getByText('Bo', {exact: true})).toBeVisible();
 await expect(managed.getByText('Ann', {exact: true})).toHaveCount(0);

 const waiting = page.locator('section').filter({has: page.getByRole('heading', {name: 'Waiting for acceptance (1)'})});
 await expect(waiting.getByRole('listitem')).toContainText('Ann');
 await expect(waiting).not.toContainText('invited');
 await expect(waiting).not.toContainText('@');

 const week = page.getByRole('region', {name: 'Roster this week'});
 await expect(week.getByRole('heading')).toHaveText('Dec 7–13');
 await expect(week.getByRole('article', {name: 'Ann', exact: true})).toHaveCount(0);
 await expect(week.getByRole('article', {name: EARLY, exact: true}).getByRole('link')).toHaveAttribute('href', '/coaching/11');
 await expect(week.getByRole('article', {name: LATE, exact: true}).getByRole('link')).toHaveAttribute('href', '/coaching/12');
 await expect(week.getByRole('article', {name: TIED, exact: true}).getByRole('link')).toHaveAttribute('href', '/coaching/13');
 await expect(week.getByRole('article', {name: 'Bo', exact: true}).getByRole('link')).toHaveAttribute('href', '/coaching/14');

 await page.getByRole('button', {name: 'Assign a plan…', exact: true}).first().click();
 await page.getByText('Easy weeks').click();
 await expect(page.getByRole('heading', {name: 'Assign "Base block"'})).toBeVisible();
 await expect(page.getByText(`to ${EARLY}`, {exact: true})).toBeVisible();
 const startDate = await page.locator('input[type="date"]').inputValue();
 await page.getByRole('button', {name: 'Assign Plan', exact: true}).click();
 await expect(page.getByText(`Added 1 draft workouts to ${EARLY}'s calendar, starting ${new Date(`${startDate}T12:00:00`).toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric'})}. They're hidden from ${EARLY} until you review and publish from their Calendar page.`)).toBeVisible();
 expect(posts.some(call => call.url.includes('/coach/athletes/11/assign-plan/'))).toBe(true);
});

test('bulk assign names the labelled athlete, not the shared name @smoke', async ({page}) => {
 const edited = {id: 44, date: '2026-12-09', name: 'Tempo', workout_type: 'Tempo', duration_minutes: 60, changes: ['moved from Tue']};
 const posts = await install(
  page,
  [early, late],
  {
   plan: {key: 'base', name: 'Base block'},
   start: '2026-12-07',
   end: '2026-12-13',
   preview_token: 'tok-1',
   athletes: [{
    athlete: {id: 11, name: 'Ann', label: EARLY},
    add: [],
    replace: [],
    keep_edited: [edited],
    keep_completed: [],
    keep_other: [],
   }],
  },
  {
   plan: {key: 'base', name: 'Base block'},
   start: '2026-12-07',
   end: '2026-12-13',
   wahoo_removals_failed: 0,
   athletes: [{athlete: {id: 11, name: 'Ann', label: EARLY}, added: 2, replaced: 0, kept_edited: 1, kept_completed: 0}],
  },
 );
 await page.goto(baseURL + '/coaching');
 const section = page.getByRole('region', {name: 'Assign a plan to several athletes'});
 await expect(section).toBeVisible();
 await section.getByLabel('Plan').selectOption('Base block');
 await section.getByRole('checkbox', {name: EARLY, exact: true}).check();
 await expect(section.getByRole('checkbox', {name: LATE, exact: true})).not.toBeChecked();
 await section.getByRole('button', {name: 'Preview', exact: true}).click();

 const preview = section.getByRole('region', {name: 'Assignment preview'});
 const card = preview.getByRole('article', {name: EARLY, exact: true});
 await expect(card).toContainText(`Edited by ${EARLY}: kept unless ticked`);
 await expect(preview.getByRole('article', {name: 'Ann', exact: true})).toHaveCount(0);
 await preview.getByRole('button', {name: 'Publish to 1 athlete'}).click();

 await expect(page.getByText(`Published Base block to ${EARLY}, starting Dec 7.`)).toBeVisible();
 await expect(page.getByText('Published Base block to Ann, starting Dec 7.')).toHaveCount(0);
 expect(posts.filter(call => call.url.includes('/plan-assignments/')).map(call => call.body)).toEqual([
  {group_key: 'base', week_start: '2026-12-07', athlete_ids: [11]},
  {group_key: 'base', week_start: '2026-12-07', athlete_ids: [11], preview_token: 'tok-1', replace_edited_ids: []},
 ]);
});

test('calendar and template assignment use the label, and the calendar still names the athlete when saying who cannot see drafts', async ({page}) => {
 const posts = await install(page, [early, late]);
 await page.goto(baseURL + '/coaching/11');
 await expect(page.getByRole('heading', {name: `${EARLY}'s Calendar`, exact: true})).toBeVisible();
 await expect(page.getByText("Draft workouts you've assigned stay hidden from Ann until you publish them. Remove any you don't want before then.")).toBeVisible();
 await expect(page.getByText(`Feedback you leave shows on the ride in ${EARLY}\u2019s calendar.`)).toBeVisible();

 await page.getByRole('button', {name: 'Assign a plan…', exact: true}).click();
 await page.getByText('Easy weeks').click();
 await expect(page.getByText(`to ${EARLY}`, {exact: true})).toBeVisible();
 const startDate = await page.locator('input[type="date"]').inputValue();
 await page.getByRole('button', {name: 'Assign Plan', exact: true}).click();
 await expect(page.getByText(`Added 1 draft workouts to ${EARLY}'s calendar, starting ${new Date(`${startDate}T12:00:00`).toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric'})}. They're hidden from ${EARLY} until you review and publish.`)).toBeVisible();

 await page.goto(baseURL + '/coaching/templates');
 await expect(page.getByRole('heading', {name: 'Training Plan Templates'})).toBeVisible();
 await page.getByRole('button', {name: 'Assign to athlete…', exact: true}).click();
 // The option's element also holds the goal and FTP, so the name is not its whole text.
 await page.getByText(LATE).click();
 await expect(page.getByText(`to ${LATE}`, {exact: true})).toBeVisible();
 const templateStart = await page.locator('input[type="date"]').inputValue();
 await page.getByRole('button', {name: 'Assign Plan', exact: true}).click();
 await expect(page.getByText(`Added 1 draft workouts to ${LATE}'s calendar, starting ${new Date(`${templateStart}T12:00:00`).toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric'})}. They're hidden from ${LATE} until you review and publish from their Calendar page.`)).toBeVisible();
 expect(posts.map(call => new URL(call.url).pathname)).toEqual([
  '/api/coach/athletes/11/assign-plan/',
  '/api/coach/athletes/12/assign-plan/',
 ]);
});
