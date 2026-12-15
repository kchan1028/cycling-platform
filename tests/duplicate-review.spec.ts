// @covers frontend/src/components/DuplicateReview.tsx
// @covers frontend/src/api/duplicateRides.ts
// @covers frontend/src/pages/Activities.tsx
// @covers frontend/src/pages/activities.css
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const TIMEZONE = 'America/Los_Angeles';
test.use({timezoneId: TIMEZONE, locale: 'en-US'});

const frontendDir = path.resolve(process.cwd(), 'frontend');
const signedInUser = {email: 'rider@example.com', username: 'rider', email_verified: true};
const dashboard = {
 athlete: {id: 7, name: 'Demo Athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete', distance_unit: 'km', timezone: 'America/Los_Angeles'},
 state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [],
 announcements: [],
};

// 15:30 UTC is 08:30 in Los Angeles on Sunday 14 June 2026.
const STARTED = '2026-06-14T15:30:00.000Z';

type RideRecord = {
 id: number; name: string; source: string; started_at: string; duration_seconds: number;
 distance_km: number | null; avg_power: number | null; training_load: number | null;
};
type Review = {
 probable: {rides: [RideRecord, RideRecord]}[];
 confirmed: {kept: RideRecord; duplicate: RideRecord}[];
 separate: {rides: [RideRecord, RideRecord]}[];
};
type Decision = {method: string; path: string; body: unknown; csrf: string | undefined};

const STRAVA: RideRecord = {
 id: 11, name: 'Dawn Loop', source: 'strava', started_at: STARTED,
 duration_seconds: 5400, distance_km: 42.2, avg_power: 198, training_load: 90,
};
const FIT: RideRecord = {
 id: 12, name: 'Dawn Loop file', source: 'fit', started_at: STARTED,
 duration_seconds: 5100, distance_km: 41.8, avg_power: 210, training_load: 80,
};
const BARE: RideRecord = {
 id: 13, name: 'Head unit', source: 'headunit', started_at: STARTED,
 duration_seconds: 2700, distance_km: null, avg_power: null, training_load: 20,
};

const emptyReview = (): Review => ({probable: [], confirmed: [], separate: []});
const pairReview = (left: RideRecord, right: RideRecord): Review => ({
 probable: [{rides: [left, right]}], confirmed: [], separate: [],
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

function listed(record: RideRecord) {
 return {...record, sport_type: 'Ride', normalized_power: record.avg_power};
}

function summaryValue(page: Page, label: string) {
 return page.locator('article.card', {has: page.locator('span', {hasText: new RegExp('^' + label + '$')})}).locator('strong');
}

function when(iso: string) {
 return new Date(iso).toLocaleString('en-US', {dateStyle: 'medium', timeStyle: 'short', timeZone: TIMEZONE}).replace(/\u202f/g, ' ');
}

// Stubs the signed-in app. `activities` and `review` are read when each response is sent,
// so a decision can change what the next reload returns.
async function stubActivities(page: Page, hooks: {
 activities: () => unknown[];
 review: (index: number) => unknown;
 onReviewRead?: (index: number) => Promise<void>;
 onDecision?: (kind: string, id: number, method: string) => {status: number; json: unknown} | Promise<{status: number; json: unknown}>;
}) {
 const decisions: Decision[] = [];
 let activityReads = 0;
 let duplicateReads = 0;
 await page.route('http://localhost:8000/**', async route => {
  const request = route.request();
  const {pathname} = new URL(request.url());
  const method = request.method();
  const send = (status: number, body: unknown) => route.fulfill({
   status, contentType: 'application/json', body: JSON.stringify(body),
  });
  if (pathname === '/api/auth/session/' && method === 'GET') return send(200, {user: signedInUser, csrf_token: 'test'});
  if (pathname === '/api/dashboard/') return send(200, dashboard);
  if (pathname === '/api/workouts/') return send(200, []);
  if (pathname === '/api/strava/status/') return send(200, {connected: false});
  if (pathname.endsWith('/status/')) return send(200, {configured: false, connected: false});
  if (pathname === '/api/activities/' && method === 'GET') {
   activityReads += 1;
   return send(200, hooks.activities());
  }
  if (pathname === '/api/activities/duplicates/' && method === 'GET') {
   const index = duplicateReads++;
   if (hooks.onReviewRead) await hooks.onReviewRead(index);
   return send(200, hooks.review(index));
  }
  const decision = pathname.match(/^\/api\/activities\/(\d+)\/(duplicate-of|separate-from)\/$/);
  if (decision && hooks.onDecision) {
   decisions.push({
    method, path: pathname, csrf: request.headers()['x-csrftoken'],
    body: request.postData() ? request.postDataJSON() : null,
   });
   const reply = await hooks.onDecision(decision[2], Number(decision[1]), method);
   return send(reply.status, reply.json);
  }
  return send(200, {});
 });
 return {
  decisions,
  activityReads: () => activityReads,
  duplicateReads: () => duplicateReads,
 };
}

async function openActivities(page: Page) {
 await page.goto(baseURL + '/activities');
 await expect(page.getByRole('region', {name: 'Activity summary'})).toBeVisible();
}

test.beforeAll(async () => {
 await startVite();
});

test.afterAll(() => {
 devServer?.kill('SIGTERM');
});

test('keeping either record counts the ride once, and undo lists both again @smoke', async ({page}) => {
 const started = when(STARTED);
 let activities = [listed(STRAVA), listed(FIT)];
 let review: Review = pairReview(STRAVA, FIT);
 const api = await stubActivities(page, {
  activities: () => activities,
  review: () => review,
  onDecision: (_kind, id, method) => {
   if (method === 'DELETE') {
    activities = [listed(STRAVA), listed(FIT)];
    review = pairReview(STRAVA, FIT);
   } else {
    const kept = id === FIT.id ? STRAVA : FIT;
    const duplicate = id === FIT.id ? FIT : STRAVA;
    activities = [listed(kept)];
    review = {probable: [], confirmed: [{kept, duplicate}], separate: []};
   }
   return {status: 200, json: review};
  },
 });

 await openActivities(page);
 await expect(page.getByRole('heading', {name: 'Activities (2)'})).toBeVisible();
 const reviewSection = page.getByRole('region', {name: 'Possible duplicate rides'});
 await expect(reviewSection.getByText('These records overlap in time. Keep the one that represents the ride: the other stays, with its workout match, notes and intervals, but counts once in load, totals and best efforts.')).toBeVisible();
 const pair = reviewSection.getByRole('listitem', {name: 'Possible duplicate: Dawn Loop and Dawn Loop file'});
 const sides = pair.locator('.dup-side');
 await expect(sides).toHaveCount(2);
 await expect(sides.nth(0)).toContainText('Dawn Loop');
 await expect(sides.nth(0)).toContainText(`Strava · ${started}`);
 await expect(sides.nth(0)).toContainText('1h 30m · 42.2 km · 198 W');
 await expect(sides.nth(1)).toContainText(`FIT file · ${started}`);
 await expect(sides.nth(1)).toContainText('1h 25m · 41.8 km · 210 W');
 const leftBox = await sides.nth(0).boundingBox();
 const rightBox = await sides.nth(1).boundingBox();
 expect(leftBox && rightBox && rightBox.x).toBeGreaterThan((leftBox?.x ?? 0) + (leftBox?.width ?? 0) - 1);
 await expect(summaryValue(page, 'Total Rides')).toHaveText('2');
 await expect(summaryValue(page, 'Total Distance')).toHaveText('84 km');
 await expect(summaryValue(page, 'Total Load')).toHaveText('170 TSS');

 const keeps = pair.getByRole('button', {name: 'Keep this one'});
 await keeps.nth(0).click();
 await expect(page.getByRole('heading', {name: 'Activities (1)'})).toBeVisible();
 const log = page.getByRole('region', {name: 'Activities (1)'});
 await expect(log.getByRole('link', {name: 'Dawn Loop'})).toBeVisible();
 await expect(log.getByText('Dawn Loop file')).toHaveCount(0);
 await expect(summaryValue(page, 'Total Distance')).toHaveText('42 km');
 await expect(summaryValue(page, 'Total Load')).toHaveText('90 TSS');
 await expect(reviewSection.getByText('These records overlap in time.')).toHaveCount(0);
 const decided = reviewSection.locator('details.dup-decided');
 await expect(decided.locator('summary')).toHaveText('Decided (1)');
 await decided.locator('summary').click();
 await expect(decided).toContainText(`Dawn Loop file (FIT file) counts as Dawn Loop (Strava), ${started}.`);
 expect(api.decisions[0]).toEqual({method: 'PUT', path: '/api/activities/12/duplicate-of/', body: {kept: 11}, csrf: 'test'});

 await decided.getByRole('button', {name: 'Undo'}).click();
 await expect(page.getByRole('heading', {name: 'Activities (2)'})).toBeVisible();
 await expect(page.getByRole('region', {name: 'Activities (2)'}).getByRole('link', {name: 'Dawn Loop file'})).toBeVisible();
 await expect(summaryValue(page, 'Total Load')).toHaveText('170 TSS');
 expect(api.decisions[1]).toEqual({method: 'DELETE', path: '/api/activities/12/duplicate-of/', body: null, csrf: 'test'});

 await page.getByRole('listitem', {name: 'Possible duplicate: Dawn Loop and Dawn Loop file'}).getByRole('button', {name: 'Keep this one'}).nth(1).click();
 await expect(page.getByRole('region', {name: 'Activities (1)'}).getByRole('link', {name: 'Dawn Loop file'})).toBeVisible();
 await expect(page.getByRole('region', {name: 'Activities (1)'}).getByText('Dawn Loop', {exact: true})).toHaveCount(0);
 await expect(summaryValue(page, 'Total Load')).toHaveText('80 TSS');
 await expect(page.locator('details.dup-decided')).toContainText(`Dawn Loop (Strava) counts as Dawn Loop file (FIT file), ${started}.`);
 expect(api.decisions[2]).toEqual({method: 'PUT', path: '/api/activities/11/duplicate-of/', body: {kept: 12}, csrf: 'test'});
 expect(api.activityReads()).toBeGreaterThanOrEqual(4);
});

test('separate rides can be undone, and the pair comes back @smoke', async ({page}) => {
 const started = when(STARTED);
 let activities = [listed(STRAVA), listed(FIT)];
 let review: Review = pairReview(STRAVA, FIT);
 const api = await stubActivities(page, {
  activities: () => activities,
  review: () => review,
  onDecision: (_kind, _id, method) => {
   review = method === 'DELETE'
    ? pairReview(STRAVA, FIT)
    : {probable: [], confirmed: [], separate: [{rides: [STRAVA, FIT]}]};
   return {status: 200, json: review};
  },
 });

 await openActivities(page);
 const pair = page.getByRole('listitem', {name: 'Possible duplicate: Dawn Loop and Dawn Loop file'});
 await pair.getByRole('button', {name: 'Separate rides'}).click();
 await expect(pair).toHaveCount(0);
 const decided = page.locator('details.dup-decided');
 await expect(decided.locator('summary')).toHaveText('Decided (1)');
 await decided.locator('summary').click();
 await expect(decided).toContainText(`Dawn Loop and Dawn Loop file are separate rides, ${started}.`);
 await expect(page.getByRole('heading', {name: 'Activities (2)'})).toBeVisible();
 expect(api.decisions[0]).toEqual({
  method: 'PUT', path: '/api/activities/11/separate-from/', body: {other: 12}, csrf: 'test',
 });

 await decided.getByRole('button', {name: 'Undo'}).click();
 await expect(page.getByRole('listitem', {name: 'Possible duplicate: Dawn Loop and Dawn Loop file'})).toBeVisible();
 await expect(page.locator('details.dup-decided')).toHaveCount(0);
 expect(api.decisions[1]).toEqual({
  method: 'DELETE', path: '/api/activities/11/separate-from/', body: {other: 12}, csrf: 'test',
 });
 expect(activities).toEqual([listed(STRAVA), listed(FIT)]);
});

test('a lost decision reply reloads the saved review and the ride totals', async ({page}) => {
 let activities = [listed(STRAVA), listed(FIT)];
 let review: unknown = pairReview(STRAVA, FIT);
 const api = await stubActivities(page, {
  activities: () => activities,
  review: () => review,
  onDecision: () => {
   activities = [listed(STRAVA)];
   review = {probable: [], confirmed: [{kept: STRAVA, duplicate: FIT}], separate: []};
   return {status: 200, json: {saved: true}};
  },
 });

 await openActivities(page);
 const before = api.activityReads();
 await page.getByRole('button', {name: 'Keep this one'}).first().click();
 await expect(page.getByRole('alert')).toHaveText('The server sent an unexpected reply.');
 await expect(page.locator('details.dup-decided summary')).toHaveText('Decided (1)');
 await expect(page.getByRole('heading', {name: 'Activities (1)'})).toBeVisible();
 await expect(summaryValue(page, 'Total Load')).toHaveText('90 TSS');
 expect(api.activityReads()).toBeGreaterThan(before);
});

test('a refused decision shows the reason, reloads the rides, and leaves the pair', async ({page}) => {
 let review: Review = pairReview(STRAVA, FIT);
 const activities = [listed(STRAVA), listed(FIT)];
 const api = await stubActivities(page, {
  activities: () => activities,
  review: () => review,
  onDecision: () => {
   review = pairReview(STRAVA, FIT);
   return {status: 400, json: {detail: "These rides don't overlap, so they can't be the same ride."}};
  },
 });

 await openActivities(page);
 const before = api.activityReads();
 await page.getByRole('button', {name: 'Keep this one'}).first().click();
 await expect(page.getByRole('alert')).toHaveText("These rides don't overlap, so they can't be the same ride.");
 await expect(page.getByRole('listitem', {name: 'Possible duplicate: Dawn Loop and Dawn Loop file'})).toBeVisible();
 await expect(page.getByRole('heading', {name: 'Activities (2)'})).toBeVisible();
 await expect(summaryValue(page, 'Total Load')).toHaveText('170 TSS');
 expect(api.activityReads()).toBeGreaterThan(before);
 expect(api.decisions[0].path).toBe('/api/activities/12/duplicate-of/');
});

test('an older review read cannot replace a newer one', async ({page}) => {
 let releaseStale = () => {};
 const staleGate = new Promise<void>(resolve => { releaseStale = resolve; });
 await stubActivities(page, {
  activities: () => [listed(STRAVA), listed(FIT)],
  // The first read starts before the ride list arrives. It answers late, and empty.
  review: index => index === 0 ? emptyReview() : pairReview(STRAVA, FIT),
  onReviewRead: index => index === 0 ? staleGate : Promise.resolve(),
 });

 await openActivities(page);
 const pair = page.getByRole('listitem', {name: 'Possible duplicate: Dawn Loop and Dawn Loop file'});
 await expect(pair).toBeVisible();
 const emptied = page.waitForResponse(async response => {
  if (!response.url().includes('/api/activities/duplicates/')) return false;
  const body = await response.json();
  return Array.isArray(body.probable) && body.probable.length === 0;
 });
 releaseStale();
 await emptied;
 await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
 await expect(pair).toBeVisible();
 await expect(page.getByRole('heading', {name: 'Possible duplicate rides'})).toBeVisible();
});

test('nothing to review, a broken reply, and a record without distance or power stay honest', async ({page}) => {
 let review: unknown = emptyReview();
 const activities = [listed(STRAVA)];
 await stubActivities(page, {
  activities: () => activities,
  review: () => review,
 });

 await openActivities(page);
 await expect(page.getByRole('heading', {name: 'Activities (1)'})).toBeVisible();
 await expect(page.getByRole('heading', {name: 'Possible duplicate rides'})).toHaveCount(0);

 review = {probable: null};
 await page.reload();
 await expect(page.getByRole('heading', {name: 'Activities (1)'})).toBeVisible();
 await expect(page.getByRole('heading', {name: 'Possible duplicate rides'})).toHaveCount(0);
 await expect(page.getByText('null')).toHaveCount(0);

 review = pairReview(STRAVA, BARE);
 await page.reload();
 const pair = page.getByRole('listitem', {name: 'Possible duplicate: Dawn Loop and Head unit'});
 const bare = pair.locator('.dup-side').nth(1);
 await expect(bare).toContainText('headunit');
 await expect(bare).toContainText('45 min');
 await expect(bare).not.toContainText('km');
 await expect(bare).not.toContainText('W');

 await page.setViewportSize({width: 360, height: 800});
 const sides = pair.locator('.dup-side');
 const first = await sides.nth(0).boundingBox();
 const second = await sides.nth(1).boundingBox();
 if (!first || !second) throw new Error('The duplicate pair did not render both records.');
 expect(second.y).toBeGreaterThanOrEqual(first.y + first.height - 1);
 expect(Math.abs(second.x - first.x)).toBeLessThan(2);
});

test('decision buttons stay disabled until the reply arrives', async ({page}) => {
 let release = () => {};
 const gate = new Promise<void>(resolve => { release = resolve; });
 let review: Review = pairReview(STRAVA, FIT);
 await stubActivities(page, {
  activities: () => [listed(STRAVA), listed(FIT)],
  review: () => review,
  onDecision: async () => {
   await gate;
   review = {probable: [], confirmed: [{kept: STRAVA, duplicate: FIT}], separate: []};
   return {status: 200, json: review};
  },
 });

 await openActivities(page);
 const pair = page.getByRole('listitem', {name: 'Possible duplicate: Dawn Loop and Dawn Loop file'});
 const keeps = pair.getByRole('button', {name: 'Keep this one'});
 const separate = pair.getByRole('button', {name: 'Separate rides'});
 await keeps.nth(0).click();
 await expect(keeps.nth(0)).toBeDisabled();
 await expect(keeps.nth(1)).toBeDisabled();
 await expect(separate).toBeDisabled();
 release();
 await expect(page.locator('details.dup-decided summary')).toHaveText('Decided (1)');
 await expect(keeps).toHaveCount(0);
});
