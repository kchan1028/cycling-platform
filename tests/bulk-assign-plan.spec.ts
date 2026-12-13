// @covers frontend/src/components/BulkAssignPlan.tsx
// @covers frontend/src/pages/Coaching.tsx
// @covers frontend/src/api/coach.ts
// @covers frontend/src/api/index.ts
import {expect, test, type Page, type Route} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const TIMEZONE = 'America/Los_Angeles';
process.env.TZ = TIMEZONE;
test.use({locale: 'en-US', timezoneId: TIMEZONE});

// Friday 11 Dec 2026, noon Pacific. The week list starts on the Monday of this week.
const FIXED_NOW = '2026-12-11T20:00:00.000Z';
const WEEK = '2026-12-07';
const NEXT_WEEK = '2026-12-14';

const frontendDir = path.resolve(process.cwd(), 'frontend');
const signedInUser = {email: 'coach@example.com', username: 'coach', email_verified: true};
const dashboard = {
 athlete: {id: 3, name: 'Coach Kim', ftp: 280, weekly_hours: 10, primary_goal: 'Coaching', role: 'coach'},
 state: {readiness: 80, acute_load: 70, chronic_load: 65, form: 5},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [],
 announcements: [],
};
const basePlan = {id: 1, key: 'base', name: 'Base block', description: 'Easy weeks', items: []};
const buildPlan = {id: 2, key: 'build', name: 'Build', description: 'Harder weeks', items: []};
const ann = {id: 11, name: 'Ann', primary_goal: 'Criterium', ftp: 250, weekly_hours: 8};
const bo = {id: 12, name: 'Bo', primary_goal: 'Gran fondo', ftp: 220, weekly_hours: 6};
const zero = {completed: 0, missed: 0, planned: 0, drafts: 0, changed: 0};

type Answer = {status: number; body: unknown};
type Posted = {url: string; body: unknown; csrf: string | undefined};
type Controls = {
 athletes: {id: number; name: string}[];
 templates: {key: string; name: string}[];
 previewQueue: Answer[];
 publishQueue: Answer[];
 previews: Posted[];
 publishes: Posted[];
 rosterUrls: string[];
 holdPublish: Promise<void> | null;
 holdPreview: Promise<void> | null;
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

function posted(route: Route): Posted {
 return {
  url: new URL(route.request().url()).pathname,
  body: route.request().postDataJSON(),
  csrf: route.request().headers()['x-csrftoken'],
 };
}

function take(queue: Answer[], fallback: string): Answer {
 return queue.shift() ?? {status: 500, body: {detail: fallback}};
}

function session(id: number | undefined, date: string, name: string, minutes: number, changes?: string[]) {
 return {id, date, name, workout_type: name, duration_minutes: minutes, ...(changes ? {changes} : {})};
}

function planPreview(token: string, athletes: unknown[], end = '2026-12-13') {
 return {
  plan: {key: 'base', name: 'Base block'},
  start: WEEK,
  end,
  preview_token: token,
  athletes,
 };
}

const ok = (body: unknown): Answer => ({status: 200, body});

function athleteRow(id: number, name: string, extra: Record<string, unknown> = {}) {
 return {
  athlete: {id, name},
  add: [session(undefined, '2026-12-08', 'Tempo', 60), session(undefined, '2026-12-12', 'Long', 180)],
  replace: [],
  keep_edited: [],
  keep_completed: [],
  keep_other: [],
  ...extra,
 };
}

function controls(athletes: Controls['athletes'], templates: Controls['templates']): Controls {
 return {
  athletes, templates, previewQueue: [], publishQueue: [], previews: [], publishes: [], rosterUrls: [], holdPublish: null, holdPreview: null,
 };
}

async function openCoaching(page: Page, state: Controls) {
 await page.clock.setFixedTime(new Date(FIXED_NOW));
 await page.unroute('http://localhost:8000/**');
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  const method = route.request().method();
  if (url.includes('/auth/session/')) {
   await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({user: signedInUser, csrf_token: 'test'})});
   return;
  }
  if (url.includes('/coach/plan-assignments/preview/') && method === 'POST') {
   state.previews.push(posted(route));
   if (state.holdPreview) await state.holdPreview;
   const answer = take(state.previewQueue, 'No preview was staged for this test.');
   await route.fulfill({status: answer.status, contentType: 'application/json', body: JSON.stringify(answer.body)});
   return;
  }
  if (url.includes('/coach/plan-assignments/') && method === 'POST') {
   state.publishes.push(posted(route));
   if (state.holdPublish) await state.holdPublish;
   const answer = take(state.publishQueue, 'No publish was staged for this test.');
   await route.fulfill({status: answer.status, contentType: 'application/json', body: JSON.stringify(answer.body)});
   return;
  }
  if (url.includes('/coach/roster/')) {
   state.rosterUrls.push(url);
   const athletes = state.publishes.length
    ? [{
     athlete: {id: 11, name: 'Ann'},
     sessions: [{id: 8, date: '2026-12-08', name: 'Tempo', workout_type: 'Tempo', duration_minutes: 60, status: 'draft', from_coach: true, changes: []}],
     totals: {...zero, drafts: 1},
    }]
    : state.athletes.map(person => ({athlete: {id: person.id, name: person.name}, sessions: [], totals: zero}));
   await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({week_start: WEEK, week_end: '2026-12-13', athletes})});
   return;
  }
  if (method === 'DELETE' && /\/coach\/athletes\/\d+\/?$/.test(new URL(url).pathname)) {
   const id = Number(new URL(url).pathname.match(/\/(\d+)\/?$/)?.[1]);
   const index = state.athletes.findIndex(person => person.id === id);
   if (index >= 0) state.athletes.splice(index, 1);
   await route.fulfill({status: 204, body: ''});
   return;
  }
  const body = url.includes('/coach/athletes/') ? state.athletes
   : url.includes('/coach/templates/') ? state.templates
   : url.includes('/coach/invitations/') || url.includes('/activities/') ? []
   : url.includes('/dashboard/') ? dashboard
   : url.includes('/strava/status/') ? {connected: false}
   : {};
  await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
 });
 await page.goto(baseURL + '/coaching');
 await expect(page.getByRole('heading', {name: 'My Athletes'})).toBeVisible();
 return page.getByRole('region', {name: 'Assign a plan to several athletes'});
}

test.beforeAll(async () => {
 await startVite();
});

test.afterAll(() => {
 devServer?.kill('SIGTERM');
});

test('previews what a plan adds and replaces, then publishes it to those athletes @smoke', async ({page}) => {
 const state = controls([ann, bo], [basePlan, buildPlan]);
 const edited = session(44, '2026-12-09', 'Tempo', 60, ['moved from Tue', '90 → 60 min']);
 state.previewQueue.push(ok(planPreview('tok-1', [
  athleteRow(11, 'Ann', {
   replace: [session(31, '2026-12-08', 'Sweet spot', 45)],
   keep_edited: [edited],
   keep_completed: [session(18, '2026-12-07', 'Endurance', 75)],
   keep_other: [session(19, '2026-12-10', 'Spin', 40)],
  }),
  athleteRow(12, 'Bo', {keep_completed: [session(20, '2026-12-07', 'Recovery', 30)]}),
 ])));
 state.publishQueue.push({
  status: 200,
  body: {
   plan: {key: 'base', name: 'Base block'},
   start: WEEK,
   end: '2026-12-13',
   wahoo_removals_failed: 2,
   athletes: [
    {athlete: {id: 11, name: 'Ann'}, added: 2, replaced: 1, kept_edited: 1, kept_completed: 1},
    {athlete: {id: 12, name: 'Bo'}, added: 2, replaced: 0, kept_edited: 0, kept_completed: 1},
   ],
  },
 });
 const section = await openCoaching(page, state);
 await expect(section).toBeVisible();
 const previewButton = section.getByRole('button', {name: 'Preview', exact: true});
 await expect(previewButton).toBeDisabled();
 await expect(section.getByLabel('Plan').locator('option')).toHaveText(['Choose a plan', 'Base block', 'Build']);
 await expect(section.getByLabel('Starting week')).toHaveValue(WEEK);
 await expect(section.getByLabel('Starting week').locator('option')).toHaveText([
  'Mon Dec 7', 'Mon Dec 14', 'Mon Dec 21', 'Mon Dec 28', 'Mon Jan 4', 'Mon Jan 11', 'Mon Jan 18', 'Mon Jan 25',
 ]);

 await section.getByLabel('Plan').selectOption('Base block');
 await expect(previewButton).toBeDisabled();
 await section.getByRole('checkbox', {name: 'Ann'}).check();
 await expect(previewButton).toBeEnabled();
 await section.getByRole('checkbox', {name: 'Bo'}).check();
 await previewButton.click();

 const preview = section.getByRole('region', {name: 'Assignment preview'});
 await expect(preview).toContainText('Base block: Dec 7 to Dec 13. Added for each athlete:');
 await expect(preview.getByRole('list', {name: 'Sessions added'}).getByRole('listitem')).toHaveText([
  'Dec 8 · Tempo · 1h',
  'Dec 12 · Long · 3h',
 ]);
 const annCard = preview.getByRole('article', {name: 'Ann'});
 await expect(annCard.getByRole('listitem')).toHaveText([
  'Dec 8 · Sweet spot · 45m',
  'Dec 7 · Endurance · 1h 15m',
  'Dec 10 · Spin · 40m',
 ]);
 await expect(annCard).toContainText('Edited by Ann: kept unless ticked');
 await expect(annCard).toContainText('Kept: athlete’s own or another coach’s');
 const replaceEdited = annCard.getByRole('checkbox', {name: 'Replace Dec 9 · Tempo · 1h (moved from Tue, 90 → 60 min)'});
 await expect(replaceEdited).not.toBeChecked();
 const boCard = preview.getByRole('article', {name: 'Bo'});
 await expect(boCard).toContainText('Nothing to replace.');
 await expect(boCard).toContainText('Kept: completed');
 await expect(boCard.getByRole('listitem')).toHaveText(['Dec 7 · Recovery · 30m']);
 await expect(boCard).not.toContainText('Edited by');
 await replaceEdited.check();

 const roster = page.getByRole('region', {name: 'Roster this week'});
 await expect(roster.getByRole('article', {name: 'Ann'})).toContainText('Nothing scheduled this week.');
 await expect.poll(() => state.rosterUrls.length).toBe(2);
 let releasePublish = () => {};
 state.holdPublish = new Promise(resolve => { releasePublish = resolve; });
 try {
  await preview.getByRole('button', {name: 'Publish to 2 athletes'}).click();
  await expect(preview.getByRole('button', {name: 'Publishing…'})).toBeDisabled();
  await expect(previewButton).toBeDisabled();
  await expect(roster.getByRole('article', {name: 'Ann'})).toContainText('Nothing scheduled this week.');
  // Waits for the route handler to record the POST before checking its body.
  await expect.poll(() => state.publishes.map(call => call.body)).toEqual([{
   group_key: 'base', week_start: WEEK, athlete_ids: [11, 12], preview_token: 'tok-1', replace_edited_ids: [44],
  }]);
  releasePublish();
  await expect(page.getByText('Published Base block to 2 athletes, starting Dec 7. 2 replaced sessions are still on Wahoo; we’ll keep trying to remove them. If Wahoo keeps refusing, the athlete can delete them in the Wahoo app.')).toBeVisible();
 } finally {
  releasePublish();
  state.holdPublish = null;
 }

 await expect(preview).toHaveCount(0);
 await expect(section.getByRole('checkbox', {name: 'Ann'})).not.toBeChecked();
 await expect(section.getByRole('checkbox', {name: 'Bo'})).not.toBeChecked();
 await expect(previewButton).toBeDisabled();
 await expect(section.getByLabel('Plan')).toHaveValue('base');
 await expect(section.getByLabel('Starting week')).toHaveValue(WEEK);
 await expect(section.getByRole('alert')).toHaveCount(0);
 await expect(roster.getByRole('article', {name: 'Ann'}).getByRole('listitem')).toHaveText(['DraftDec 8 · Tempo · 1h']);
 await expect(roster.getByRole('article', {name: 'Bo'})).toHaveCount(0);
 await expect.poll(() => state.rosterUrls.length).toBe(3);
 expect(state.previews.map(call => call.body)).toEqual([{group_key: 'base', week_start: WEEK, athlete_ids: [11, 12]}]);
 expect(state.previews[0]).toMatchObject({url: '/api/coach/plan-assignments/preview/', csrf: 'test'});
 expect(state.publishes[0]).toMatchObject({url: '/api/coach/plan-assignments/', csrf: 'test'});
});

test('shows the updated preview when the calendar changed, and keeps it when publishing fails @smoke', async ({page}) => {
 const state = controls([ann, bo], [basePlan]);
 const edited = session(44, '2026-12-09', 'Tempo', 60, ['moved from Tue', '90 → 60 min']);
 state.previewQueue.push(
  ok(planPreview('tok-1', [athleteRow(11, 'Ann', {keep_edited: [edited]})])),
  ok(planPreview('tok-2', [athleteRow(11, 'Ann', {
   add: [session(undefined, '2026-12-11', 'VO2', 30)],
   keep_edited: [edited],
  })], '2026-12-20')),
 );
 state.publishQueue.push(
  {status: 409, body: {detail: 'Stale preview.'}},
  {status: 400, body: {detail: 'That week is closed.'}},
 );
 const section = await openCoaching(page, state);
 await section.getByLabel('Plan').selectOption('Base block');
 await section.getByRole('checkbox', {name: 'Ann'}).check();
 await section.getByRole('button', {name: 'Preview', exact: true}).click();
 const preview = section.getByRole('region', {name: 'Assignment preview'});
 const replaceEdited = preview.getByRole('checkbox', {name: /Replace Dec 9 · Tempo · 1h/});
 await replaceEdited.check();
 await preview.getByRole('button', {name: 'Publish to 1 athlete'}).click();

 await expect(section.getByRole('alert')).toHaveText('Something changed since the preview. This is the updated preview; check it and publish again.');
 await expect(preview).toContainText('Base block: Dec 7 to Dec 20.');
 await expect(preview.getByRole('list', {name: 'Sessions added'}).getByRole('listitem')).toHaveText(['Dec 11 · VO2 · 30m']);
 await expect(replaceEdited).not.toBeChecked();
 await expect(section.getByRole('checkbox', {name: 'Ann'})).toBeChecked();
 expect(state.publishes.map(call => call.body)).toEqual([{
  group_key: 'base', week_start: WEEK, athlete_ids: [11], preview_token: 'tok-1', replace_edited_ids: [44],
 }]);

 await preview.getByRole('button', {name: 'Publish to 1 athlete'}).click();
 await expect(section.getByRole('alert')).toHaveText('That week is closed.');
 await expect(preview.getByRole('list', {name: 'Sessions added'})).toContainText('Dec 11 · VO2 · 30m');
 await expect(replaceEdited).not.toBeChecked();
 await expect(preview.getByRole('button', {name: 'Publish to 1 athlete'})).toBeEnabled();
 expect(state.previews).toHaveLength(2);
 expect(state.publishes.map(call => call.body)).toEqual([
  {group_key: 'base', week_start: WEEK, athlete_ids: [11], preview_token: 'tok-1', replace_edited_ids: [44]},
  {group_key: 'base', week_start: WEEK, athlete_ids: [11], preview_token: 'tok-2', replace_edited_ids: []},
 ]);
});

test('drops the preview when the plan, the week, or the athletes change', async ({page}) => {
 const state = controls([ann, bo], [basePlan, buildPlan]);
 state.previewQueue.push(
  ok(planPreview('tok-1', [athleteRow(11, 'Ann'), athleteRow(12, 'Bo')])),
  ok(planPreview('tok-2', [athleteRow(11, 'Ann'), athleteRow(12, 'Bo')])),
  ok(planPreview('tok-3', [athleteRow(12, 'Bo')])),
  ok(planPreview('tok-4', [athleteRow(12, 'Bo')])),
 );
 const section = await openCoaching(page, state);
 await section.getByLabel('Plan').selectOption('Base block');
 await section.getByRole('checkbox', {name: 'Ann'}).check();
 await section.getByRole('checkbox', {name: 'Bo'}).check();
 await section.getByRole('button', {name: 'Preview', exact: true}).click();
 const preview = section.getByRole('region', {name: 'Assignment preview'});
 await expect(preview.getByRole('button', {name: 'Publish to 2 athletes'})).toBeVisible();

 await section.getByLabel('Starting week').selectOption(NEXT_WEEK);
 await expect(preview).toHaveCount(0);
 await section.getByRole('button', {name: 'Preview', exact: true}).click();
 await expect(preview.getByRole('button', {name: 'Publish to 2 athletes'})).toBeVisible();

 await section.getByRole('checkbox', {name: 'Ann'}).uncheck();
 await expect(preview).toHaveCount(0);
 await section.getByRole('button', {name: 'Preview', exact: true}).click();
 await expect(preview.getByRole('button', {name: 'Publish to 1 athlete'})).toBeVisible();

 await section.getByLabel('Plan').selectOption('Build');
 await expect(preview).toHaveCount(0);
 await section.getByRole('button', {name: 'Preview', exact: true}).click();
 await expect(preview.getByRole('button', {name: 'Publish to 1 athlete'})).toBeVisible();

 expect(state.previews.map(call => call.body)).toEqual([
  {group_key: 'base', week_start: WEEK, athlete_ids: [11, 12]},
  {group_key: 'base', week_start: NEXT_WEEK, athlete_ids: [11, 12]},
  {group_key: 'base', week_start: NEXT_WEEK, athlete_ids: [12]},
  {group_key: 'build', week_start: NEXT_WEEK, athlete_ids: [12]},
 ]);
 expect(state.publishes).toHaveLength(0);
});

test('shows a preview error and clears it when the choice changes', async ({page}) => {
 const state = controls([ann], [basePlan]);
 state.previewQueue.push(
  ok(planPreview('tok-1', [athleteRow(11, 'Ann')])),
  {status: 400, body: {week_start: ['Enter a Monday.']}},
 );
 const section = await openCoaching(page, state);
 await section.getByLabel('Plan').selectOption('Base block');
 await section.getByRole('checkbox', {name: 'Ann'}).check();
 const previewButton = section.getByRole('button', {name: 'Preview', exact: true});
 await previewButton.click();
 const preview = section.getByRole('region', {name: 'Assignment preview'});
 await expect(preview.getByRole('list', {name: 'Sessions added'})).toContainText('Dec 8 · Tempo · 1h');

 await previewButton.click();
 await expect(preview).toHaveCount(0);
 await expect(section.getByRole('alert')).toHaveText('week_start: Enter a Monday.');
 await expect(previewButton).toBeEnabled();

 await section.getByLabel('Starting week').selectOption(NEXT_WEEK);
 await expect(section.getByRole('alert')).toHaveCount(0);
 await expect(section.getByLabel('Starting week')).toHaveValue(NEXT_WEEK);
});

test('says when a changed calendar cannot be previewed again', async ({page}) => {
 const state = controls([ann], [basePlan]);
 state.previewQueue.push(
  ok(planPreview('tok-1', [athleteRow(11, 'Ann')])),
  {status: 503, body: {detail: 'Preview unavailable.'}},
 );
 state.publishQueue.push({status: 409, body: {detail: 'Stale preview.'}});
 const section = await openCoaching(page, state);
 await section.getByLabel('Plan').selectOption('Base block');
 await section.getByRole('checkbox', {name: 'Ann'}).check();
 await section.getByRole('button', {name: 'Preview', exact: true}).click();
 const preview = section.getByRole('region', {name: 'Assignment preview'});
 await preview.getByRole('button', {name: 'Publish to 1 athlete'}).click();

 await expect(section.getByRole('alert')).toHaveText('Preview unavailable.');
 await expect(preview).toHaveCount(0);
 await expect(page.getByText('Something changed since the preview')).toHaveCount(0);
 await expect(section.getByRole('checkbox', {name: 'Ann'})).toBeChecked();
 expect(state.previews).toHaveLength(2);
 expect(state.publishes).toHaveLength(1);
});

test('stays hidden until the coach has an athlete and a plan', async ({page}) => {
 const nobody = controls([], [basePlan]);
 const first = await openCoaching(page, nobody);
 await expect(page.getByText('No athletes yet. Invite one by their email address above.')).toBeVisible();
 await expect(first).toHaveCount(0);

 const noPlan = controls([ann], []);
 const second = await openCoaching(page, noPlan);
 await expect(page.getByRole('heading', {name: 'Roster (1)'})).toBeVisible();
 await expect(second).toHaveCount(0);
 await expect(page.getByRole('button', {name: 'Assign a plan…'})).toBeVisible();
});

test('names the athlete and a session left on Wahoo', async ({page}) => {
 const state = controls([ann, bo], [basePlan]);
 state.previewQueue.push(ok(planPreview('tok-1', [athleteRow(11, 'Ann')])));
 state.publishQueue.push({
  status: 200,
  body: {
   plan: {key: 'base', name: 'Base block'},
   start: WEEK,
   end: '2026-12-13',
   wahoo_removals_failed: 1,
   athletes: [{athlete: {id: 11, name: 'Ann'}, added: 2, replaced: 1, kept_edited: 0, kept_completed: 0}],
  },
 });
 const section = await openCoaching(page, state);
 await section.getByLabel('Plan').selectOption('Base block');
 await section.getByRole('checkbox', {name: 'Ann'}).check();
 await section.getByRole('button', {name: 'Preview', exact: true}).click();
 const preview = section.getByRole('region', {name: 'Assignment preview'});
 await expect.poll(() => state.rosterUrls.length).toBe(2);
 await preview.getByRole('button', {name: 'Publish to 1 athlete'}).click();

 await expect(page.getByText('Published Base block to Ann, starting Dec 7. 1 replaced session is still on Wahoo; we’ll keep trying to remove it. If Wahoo keeps refusing, the athlete can delete it in the Wahoo app.')).toBeVisible();
 await expect(preview).toHaveCount(0);
 await expect(section.getByRole('checkbox', {name: 'Ann'})).not.toBeChecked();
 await expect(section.getByRole('checkbox', {name: 'Bo'})).not.toBeChecked();
 await expect.poll(() => state.rosterUrls.length).toBe(3);
 expect(state.publishes.map(call => call.body)).toEqual([{
  group_key: 'base', week_start: WEEK, athlete_ids: [11], preview_token: 'tok-1', replace_edited_ids: [],
 }]);
});

test('drops a removed athlete and the preview that included them @smoke', async ({page}) => {
 const state = controls([ann, bo], [basePlan]);
 const edited = session(44, '2026-12-09', 'Tempo', 60, ['moved from Tue']);
 state.previewQueue.push(
  ok(planPreview('tok-1', [athleteRow(11, 'Ann', {keep_edited: [edited]}), athleteRow(12, 'Bo')])),
  ok(planPreview('tok-2', [athleteRow(11, 'Ann', {keep_edited: [edited]})])),
 );
 const section = await openCoaching(page, state);
 await section.getByLabel('Plan').selectOption('Base block');
 await section.getByRole('checkbox', {name: 'Ann'}).check();
 await section.getByRole('checkbox', {name: 'Bo'}).check();
 await section.getByRole('button', {name: 'Preview', exact: true}).click();
 const preview = section.getByRole('region', {name: 'Assignment preview'});
 await preview.getByRole('checkbox', {name: /Replace Dec 9 · Tempo · 1h/}).check();
 await expect(preview.getByRole('button', {name: 'Publish to 2 athletes'})).toBeVisible();

 const managed = page.locator('section').filter({has: page.getByRole('heading', {name: 'Roster (2)'})});
 await managed.getByRole('button', {name: 'Remove from roster'}).nth(1).click();

 await expect(page.getByRole('heading', {name: 'Roster (1)'})).toBeVisible();
 await expect(section.getByRole('checkbox', {name: 'Bo'})).toHaveCount(0);
 await expect(section.getByRole('checkbox', {name: 'Ann'})).toBeChecked();
 await expect(preview).toHaveCount(0);

 await section.getByRole('button', {name: 'Preview', exact: true}).click();
 await expect(preview.getByRole('button', {name: 'Publish to 1 athlete'})).toBeVisible();
 await expect(preview.getByRole('article', {name: 'Bo'})).toHaveCount(0);
 await expect(preview.getByRole('article', {name: 'Ann'})).toBeVisible();
 await expect(preview.getByRole('checkbox', {name: /Replace Dec 9 · Tempo · 1h/})).not.toBeChecked();
 expect(state.previews.map(call => call.body)).toEqual([
  {group_key: 'base', week_start: WEEK, athlete_ids: [11, 12]},
  {group_key: 'base', week_start: WEEK, athlete_ids: [11]},
 ]);
 expect(state.publishes).toHaveLength(0);
});

test('keeps the preview when an athlete who was not chosen leaves the roster', async ({page}) => {
 const state = controls([ann, bo], [basePlan]);
 state.previewQueue.push(ok(planPreview('tok-1', [athleteRow(11, 'Ann')])));
 const section = await openCoaching(page, state);
 await section.getByLabel('Plan').selectOption('Base block');
 await section.getByRole('checkbox', {name: 'Ann'}).check();
 await section.getByRole('button', {name: 'Preview', exact: true}).click();
 const preview = section.getByRole('region', {name: 'Assignment preview'});
 await expect(preview.getByRole('button', {name: 'Publish to 1 athlete'})).toBeVisible();

 const managed = page.locator('section').filter({has: page.getByRole('heading', {name: 'Roster (2)'})});
 await managed.getByRole('button', {name: 'Remove from roster'}).nth(1).click();

 await expect(page.getByRole('heading', {name: 'Roster (1)'})).toBeVisible();
 await expect(section.getByRole('checkbox', {name: 'Bo'})).toHaveCount(0);
 await expect(section.getByRole('checkbox', {name: 'Ann'})).toBeChecked();
 await expect(preview.getByRole('button', {name: 'Publish to 1 athlete'})).toBeVisible();
 await expect(preview.getByRole('article', {name: 'Ann'})).toBeVisible();
 expect(state.previews.map(call => call.body)).toEqual([{group_key: 'base', week_start: WEEK, athlete_ids: [11]}]);
 expect(state.publishes).toHaveLength(0);
});

test('ignores a preview that answers a choice the coach has already left', async ({page}) => {
 const state = controls([ann, bo], [basePlan]);
 let releasePreview = () => {};
 state.holdPreview = new Promise(resolve => { releasePreview = resolve; });
 state.previewQueue.push(
  ok(planPreview('tok-old', [athleteRow(11, 'Ann', {add: [session(undefined, '2026-12-08', 'Sweet spot', 45)]}), athleteRow(12, 'Bo')])),
  ok(planPreview('tok-new', [athleteRow(11, 'Ann', {add: [session(undefined, '2026-12-11', 'VO2', 30)]})])),
 );
 const section = await openCoaching(page, state);
 await section.getByLabel('Plan').selectOption('Base block');
 await section.getByRole('checkbox', {name: 'Ann'}).check();
 await section.getByRole('checkbox', {name: 'Bo'}).check();
 await section.getByRole('button', {name: 'Preview', exact: true}).click();
 await expect.poll(() => state.previews.length).toBe(1);

 const managed = page.locator('section').filter({has: page.getByRole('heading', {name: 'Roster (2)'})});
 await managed.getByRole('button', {name: 'Remove from roster'}).nth(1).click();
 await expect(section.getByRole('checkbox', {name: 'Bo'})).toHaveCount(0);
 await expect(section.getByRole('checkbox', {name: 'Ann'})).toBeChecked();

 const stale = page.waitForResponse(response => response.url().includes('/coach/plan-assignments/preview/'));
 releasePreview();
 state.holdPreview = null;
 // Wait for the stale answer to arrive and the page to run its handlers and
 // render, so a wrongly applied preview would be on screen by now.
 await (await stale).finished();
 await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 100)))));
 // The button re-enables only after the request's handler has finished.
 await expect(section.getByRole('button', {name: 'Preview', exact: true})).toBeEnabled();
 const preview = section.getByRole('region', {name: 'Assignment preview'});
 await expect(preview).toHaveCount(0);
 await expect(section.getByText('Sweet spot')).toHaveCount(0);

 await section.getByRole('button', {name: 'Preview', exact: true}).click();
 await expect(preview.getByRole('button', {name: 'Publish to 1 athlete'})).toBeVisible();
 await expect(preview.getByRole('list', {name: 'Sessions added'}).getByRole('listitem')).toHaveText(['Dec 11 · VO2 · 30m']);
 await expect(preview.getByRole('article', {name: 'Bo'})).toHaveCount(0);
 expect(state.previews.map(call => call.body)).toEqual([
  {group_key: 'base', week_start: WEEK, athlete_ids: [11, 12]},
  {group_key: 'base', week_start: WEEK, athlete_ids: [11]},
 ]);
 expect(state.publishes).toHaveLength(0);
});
