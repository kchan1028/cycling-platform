// @covers frontend/src/components/AthleteProfilePanel.tsx
// @covers frontend/src/pages/CoachAthleteCalendar.tsx
// @covers frontend/src/api/coach.ts
// @covers frontend/src/components/week/WeekSuggestions.tsx
// @covers frontend/src/components/week/TrainingBlockReview.tsx
// @covers frontend/src/api/trainingWeek.ts
// @covers frontend/src/pages/Messages.tsx
// @covers frontend/src/pages/messages.css
// @covers frontend/src/components/MessageNotificationSettings.tsx
// @covers frontend/src/api/messaging.ts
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

type Person = {id: number; name: string; label?: string; primary_goal: string; ftp: number; weekly_hours: number};

function person(id: number, name: string, label?: string): Person {
 return {id, name, ...(label ? {label} : {}), primary_goal: 'Criterium', ftp: 250, weekly_hours: 8};
}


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

const ann = person(11, 'Ann');
const EMPTY = {goals: '', limiters: '', injury_history: '', notes: '', updated_at: null as string | null};

async function install(page: Page, profile: typeof EMPTY, saveStatus = 200, gate?: Promise<void>, latest?: typeof EMPTY) {
 const saves: unknown[] = [];
 await page.clock.setFixedTime(new Date('2026-12-11T20:00:00.000Z'));
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  const method = route.request().method();
  const json = (body: unknown, status = 200) => route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body)});
  if (url.includes('/power-profile/')) return json(emptyPowerProfile);
  if (url.includes('/auth/session/')) return json({user: signedInUser, csrf_token: 'test'});
  if (url.includes('/coach/athletes/11/profile/') && method === 'PUT') {
   const body = route.request().postDataJSON();
   saves.push(body);
   if (gate) await gate;
   if (saveStatus !== 200 && saves.length === 1) return json({detail: 'This profile changed in another window. Reload it before saving.'}, saveStatus);
   const {expected_updated_at: _, ...fields} = body;
   return json({...fields, updated_at: '2026-12-11T20:01:00Z'});
  }
  if (url.includes('/coach/athletes/11/profile/') && method === 'GET') return json(latest ?? profile);
  if (url.includes('/coach/athletes/11/workouts/')) return json({athlete: ann, profile, workouts: [], events: []});
  if (/\/coach\/athletes\/\d+\/rides\//.test(url)) return json([]);
  const body = url.includes('/coach/templates/') ? []
   : url.includes('/dashboard/') ? dashboard
   : url.includes('/strava/status/') ? {connected: false}
   : [];
  return json(body);
 });
 return saves;
}

test.beforeAll(async () => { await startVite(); });
test.afterAll(() => { devServer?.kill('SIGTERM'); });

test('a coach applies an adaptive change and the athlete calendar shows the updated workout @smoke', async ({page}) => {
 await page.clock.setFixedTime(new Date('2026-12-11T20:00:00.000Z'));
 const workout = {
  id: 9, athlete_id: 11, scheduled_date: '2026-12-11', name: 'Threshold repeats', workout_type: 'Threshold',
  duration_minutes: 60, target_intensity: 0.95, status: 'planned',
 };
 const suggestion = {
  key: 'make-up', workout_id: 9, action: 'replace', value: 'endurance', title: 'Threshold',
  change: 'Replace with an endurance ride', reason: 'The key session was missed.', ride_id: 70, coach_review: true,
 };
 const posts: {keys: string[]}[] = [];
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  const method = route.request().method();
  const json = (body: unknown, status = 200) => route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body)});
  if (url.includes('/auth/session/')) return json({user: signedInUser, csrf_token: 'test'});
  if (method === 'POST' && url.includes('/coach/athletes/11/suggestions/apply/')) {
   const posted = route.request().postDataJSON() as {keys: string[]};
   posts.push(posted);
   return json({
    applied: posted.keys, skipped: [], suggestions: [],
    workouts: [{...workout, name: 'Endurance ride', workout_type: 'Endurance'}],
   });
  }
  if (url.includes('/coach/athletes/11/profile/')) return json(EMPTY);
  if (url.includes('/coach/athletes/11/availability/')) return json({exceptions: [], conflicts: []});
  if (url.includes('/coach/athletes/11/workouts/')) return json({athlete: ann, profile: EMPTY, workouts: [workout], events: [], suggestions: [suggestion]});
  if (url.includes('/coach/templates/')) return json([]);
  if (url.includes('/dashboard/')) return json(dashboard);
  if (url.includes('/strava/status/')) return json({connected: false});
  return json([]);
 });
 await page.goto(baseURL + '/coaching/11');
 const changes = page.getByRole('region', {name: 'Suggested changes'});
 await expect(changes.getByRole('checkbox', {name: 'Select change for Threshold'})).toBeChecked();
 await expect(changes.getByText('Your coach reviews this change.')).toHaveCount(0);
 await expect(changes.getByRole('link', {name: 'View ride'})).toHaveAttribute('href', '/coaching/11/rides/70');
 await expect(page.getByText('Threshold repeats', {exact: true})).toBeVisible();
 await changes.getByRole('button', {name: 'Apply all'}).click();
 await expect(page.getByRole('status').filter({hasText: 'Applied 1 change.'})).toHaveText('Applied 1 change.');
 await expect(page.getByText('Endurance ride', {exact: true})).toBeVisible();
 await expect(page.getByText('Threshold repeats', {exact: true})).toHaveCount(0);
 expect(posts).toEqual([{keys: ['make-up']}]);
});

test('a coach adds goals and limiters, and sees them beside the athlete\u2019s week on a phone @smoke', async ({page}) => {
 await page.setViewportSize({width: 360, height: 800});
 const saves = await install(page, EMPTY);
 await page.goto(baseURL + '/coaching/11');
 const panel = page.getByRole('region', {name: 'Athlete profile'});
 await expect(panel.getByText("Private to you. Ann can't see it.")).toBeVisible();
 await expect(panel.getByText('No goals or limiters yet.', {exact: false})).toBeVisible();

 await panel.getByRole('button', {name: 'Add profile'}).click();
 await panel.getByLabel('Goals').fill('Podium at the state crit');
 await panel.getByLabel('Limiters').fill('Sustained climbing');
 await panel.getByLabel('Injury history').fill('Left knee, 2025');
 await panel.getByRole('button', {name: 'Save profile'}).click();

 await expect(panel.getByText('Podium at the state crit', {exact: true})).toBeVisible();
 await expect(panel.getByText('Sustained climbing', {exact: true})).toBeVisible();
 await expect(panel.getByText('Left knee, 2025', {exact: true})).toHaveCount(0);   // shown only in the form
 expect(saves).toEqual([{goals: 'Podium at the state crit', limiters: 'Sustained climbing', injury_history: 'Left knee, 2025',
  notes: '', expected_updated_at: null}]);
 expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);

 await panel.getByRole('button', {name: 'Edit profile'}).click();
 await expect(panel.getByLabel('Injury history')).toHaveValue('Left knee, 2025');
});

test('after a stale save, the other window\u2019s changes join the coach\u2019s, and a field both changed is named', async ({page}) => {
 const saved = {...EMPTY, goals: 'Win the club TT', notes: 'Old note', updated_at: '2026-12-10T10:00:00Z'};
 // The other window changed Goals and Private notes; this coach changes Private notes and Limiters.
 const latest = {...saved, goals: 'Podium at nationals', notes: 'Saved elsewhere', updated_at: '2026-12-11T09:00:00Z'};
 const saves = await install(page, saved, 409, undefined, latest);
 await page.goto(baseURL + '/coaching/11');
 const panel = page.getByRole('region', {name: 'Athlete profile'});
 await panel.getByRole('button', {name: 'Edit profile'}).click();
 await panel.getByLabel('Private notes').fill('New note');
 await panel.getByLabel('Limiters').fill('Sprint');
 await panel.getByRole('button', {name: 'Save profile'}).click();

 await expect(panel.getByRole('alert')).toContainText('Private notes changed there too');
 await expect(panel.getByLabel('Goals')).toHaveValue('Podium at nationals');   // only the other window changed it
 await expect(panel.getByLabel('Limiters')).toHaveValue('Sprint');            // only this coach changed it
 await expect(panel.getByLabel('Private notes')).toHaveValue('New note');     // both: the coach's text is kept
 const other = panel.getByLabel('Saved in another window');
 await expect(other.getByRole('definition')).toHaveText(['Saved elsewhere']);

 await panel.getByRole('button', {name: 'Save profile'}).click();
 await expect(panel.getByRole('button', {name: 'Edit profile'})).toBeVisible();
 expect(saves.map(save => (save as {expected_updated_at: string}).expected_updated_at))
  .toEqual(['2026-12-10T10:00:00Z', '2026-12-11T09:00:00Z']);
 expect(saves[1]).toMatchObject({goals: 'Podium at nationals', limiters: 'Sprint', notes: 'New note'});
});

test('the fields stay read-only while a save is on its way', async ({page}) => {
 let release = () => {};
 const gate = new Promise<void>(resolve => { release = resolve; });
 await install(page, EMPTY, 200, gate);
 await page.goto(baseURL + '/coaching/11');
 const panel = page.getByRole('region', {name: 'Athlete profile'});
 await panel.getByRole('button', {name: 'Add profile'}).click();
 await panel.getByLabel('Goals').fill('Podium');
 await panel.getByRole('button', {name: 'Save profile'}).click();
 await expect(panel.getByRole('button', {name: 'Save profile', exact: true})).toBeDisabled();
 await expect(panel.getByLabel('Goals')).not.toBeEditable();
 release();
 await expect(panel.getByText('Podium', {exact: true})).toBeVisible();
});

test('a late reply for the athlete the coach just left never replaces the current one', async ({page}) => {
 const bo = person(12, 'Bo');
 let release = () => {};
 const gate = new Promise<void>(resolve => { release = resolve; });
 await page.clock.setFixedTime(new Date('2026-12-11T20:00:00.000Z'));
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  const json = (body: unknown) => route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
  if (url.includes('/power-profile/')) return json(emptyPowerProfile);
  if (url.includes('/auth/session/')) return json({user: signedInUser, csrf_token: 'test'});
  if (url.includes('/coach/athletes/11/workouts/')) {
   await gate;
   return json({athlete: ann, profile: {...EMPTY, goals: 'Ann goal'}, workouts: [], events: []});
  }
  if (url.includes('/coach/athletes/12/workouts/')) return json({athlete: bo, profile: {...EMPTY, goals: 'Bo goal'}, workouts: [], events: []});
  if (url.includes('/coach/athletes/')) return json([]);
  return json(url.includes('/dashboard/') ? dashboard : url.includes('/strava/status/') ? {connected: false} : []);
 });
 await page.goto(baseURL + '/coaching/11');
 await page.evaluate(() => { window.history.pushState({}, '', '/coaching/12'); window.dispatchEvent(new PopStateEvent('popstate')); });
 await expect(page.getByRole('heading', {name: "Bo's Calendar"})).toBeVisible();
 release();
 await page.waitForTimeout(300);
 await expect(page.getByRole('heading', {name: "Bo's Calendar"})).toBeVisible();
 await expect(page.getByRole('region', {name: 'Athlete profile'}).getByText('Bo goal', {exact: true})).toBeVisible();
});

test('returning to an athlete before the other one loads shows their fresh profile, not an old one', async ({page}) => {
 const bo = person(12, 'Bo');
 let annGoal = 'Old goal';
 let releaseAnn = () => {};
 let annGate = Promise.resolve();
 const boGate = new Promise<void>(() => {});   // Bo's calendar never answers in this test
 await page.clock.setFixedTime(new Date('2026-12-11T20:00:00.000Z'));
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  const json = (body: unknown) => route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
  if (url.includes('/power-profile/')) return json(emptyPowerProfile);
  if (url.includes('/auth/session/')) return json({user: signedInUser, csrf_token: 'test'});
  if (url.includes('/coach/athletes/11/workouts/')) {
   const goal = annGoal;
   await annGate;
   return json({athlete: ann, profile: {...EMPTY, goals: goal, updated_at: '2026-12-11T09:00:00Z'}, workouts: [], events: []});
  }
  if (url.includes('/coach/athletes/12/workouts/')) { await boGate; return json({athlete: bo, profile: EMPTY, workouts: [], events: []}); }
  if (url.includes('/coach/athletes/')) return json([]);
  return json(url.includes('/dashboard/') ? dashboard : url.includes('/strava/status/') ? {connected: false} : []);
 });
 const go = (path: string) => page.evaluate(to => { window.history.pushState({}, '', to); window.dispatchEvent(new PopStateEvent('popstate')); }, path);
 const panel = page.getByRole('region', {name: 'Athlete profile'});
 await page.goto(baseURL + '/coaching/11');
 await expect(panel.getByText('Old goal', {exact: true})).toBeVisible();

 await go('/coaching/12');
 await expect(panel).toHaveCount(0);                 // Bo still loading: nothing of Ann's left on screen
 annGoal = 'New goal';                               // saved elsewhere meanwhile
 annGate = new Promise<void>(resolve => { releaseAnn = resolve; });
 await go('/coaching/11');
 await expect(page.getByText('Loading…')).toBeVisible();
 await expect(panel).toHaveCount(0);                 // no stale profile while Ann reloads
 releaseAnn();
 await expect(panel.getByText('New goal', {exact: true})).toBeVisible();
});

test('a coach reviews the athlete’s completed weeks and every link stays on that athlete', async ({page}) => {
 const requests: string[] = [];
 await install(page, EMPTY);
 await page.route(/\/api\/(coach\/athletes\/\d+\/)?training-block-review\//, route => {
  requests.push(new URL(route.request().url()).pathname);
  return route.fulfill({json: {
   start: '2026-11-23', end: '2026-11-30', latest_completed_date: '2026-12-06', blocks: [],
   weeks: [{
    start: '2026-11-23', end: '2026-11-29',
    planned: {seconds: 3600, load: 60, saved_at: '2026-11-23T10:00:00Z'},
    actual: {seconds: 3600, load: 62, rides: 2, rides_with_load: 2},
    sessions: [{id: 64, title: 'Sweet spot', date: '2026-11-25', seconds: 3600, key: true, status: 'completed',
     moved: false, workout_id: 64, scheduled_date: '2026-11-25',
     ride: {id: 18, title: 'Sweet spot ride', date: '2026-11-25', seconds: 3600}}],
    extra_rides: [{status: 'unplanned', ride: {id: 19, title: 'Cafe spin', date: '2026-11-28', seconds: 1800}}],
   }],
  }});
 });
 await page.goto(baseURL + '/coaching/11');
 await page.getByText('Training block review', {exact: true}).click();
 const panel = page.locator('.training-block-review');
 await expect(panel.getByRole('heading', {name: /Completed weeks/})).toBeVisible();
 expect(requests).toEqual(['/api/coach/athletes/11/training-block-review/']);

 await panel.getByText(/Sessions · 1 of 1 key rides recorded/).click();
 const session = panel.getByRole('listitem').filter({hasText: 'Sweet spot'}).first();
 await expect(session.getByRole('link', {name: 'Show Sweet spot on calendar'}))
  .toHaveAttribute('href', '/coaching/11?date=2026-11-25#calendar-workout-64');
 await expect(session.getByRole('link', {name: /Ride ·/})).toHaveAttribute('href', '/coaching/11/rides/18');
 await expect(panel.getByRole('listitem').filter({hasText: 'Cafe spin'}).getByRole('link', {name: 'Open ride'}))
  .toHaveAttribute('href', '/coaching/11/rides/19');
});

test('coach messages stay in their conversation and an announcement requires team confirmation on mobile @smoke', async ({page}) => {
 await install(page, EMPTY);
 await page.setViewportSize({width: 360, height: 800});
 const calls: {path: string; body: {body: string; client_id: string}}[] = [];
 const inbox = {
  threads: [
   {id: 71, name: 'Ann', athlete_id: 11, viewer_is_coach: true},
   {id: 72, name: 'Cameron', athlete_id: 12, viewer_is_coach: true},
  ],
  can_announce: true, message_daily_email: false, push_public_key: '',
 };
 const posts = new Map<string, {id: number; sender: string; body: string; created_at: string; mine: boolean}[]>();
 await page.route('http://localhost:8000/api/messages/**', async route => {
  const request = route.request();
  const path = new URL(request.url()).pathname;
  if (path === '/api/messages/') return route.fulfill({json: inbox});
  if (path === '/api/messages/email/') {
   expect(request.postDataJSON()).toEqual({enabled: true});
   inbox.message_daily_email = true;
   return route.fulfill({json: {message_daily_email: true}});
  }
  if (path.endsWith('/read/')) return route.fulfill({status: 204});
  const messages = posts.get(path) ?? [];
  if (request.method() === 'POST') {
   const body = request.postDataJSON();
   calls.push({path, body});
   const sent = {id: calls.length, sender: 'Coach Kim', body: body.body, created_at: '2026-12-11T20:10:00Z', mine: true};
   posts.set(path, [...messages, sent]);
   return route.fulfill({status: 201, json: sent});
  }
  return route.fulfill({json: {items: messages, before: null}});
 });

 await page.goto(baseURL + '/messages');
 const list = page.getByRole('navigation', {name: 'Coaching messages'});
 await list.getByRole('link', {name: 'Ann', exact: true}).click();
 await page.getByLabel('Message', {exact: true}).fill('Keep tomorrow easy.');
 await page.getByRole('button', {name: 'Send message'}).click();
 await expect(page.getByText('Keep tomorrow easy.', {exact: true})).toBeVisible();
 await expect.poll(() => calls[0]?.path).toBe('/api/messages/threads/71/');
 expect(calls[0].body.client_id).toMatch(/^[a-f0-9-]{36}$/);
 await list.getByRole('link', {name: 'Cameron'}).click();
 await expect(page.getByText('No messages yet.')).toBeVisible();
 await expect(page.getByText('Keep tomorrow easy.', {exact: true})).toHaveCount(0);

 await list.getByRole('link', {name: 'Team announcements'}).click();
 await page.getByLabel('Team announcement', {exact: true}).fill('Meet at the park Saturday.');
 await page.getByRole('button', {name: 'Review announcement'}).click();
 expect(calls).toHaveLength(1);
 await expect(page.getByText('Send this announcement to all your active athletes?')).toBeVisible();
 await page.getByRole('button', {name: 'Send to team'}).click();
 await expect(page.getByText('Meet at the park Saturday.', {exact: true})).toBeVisible();
 expect(calls[1].path).toBe('/api/messages/announcements/');

 await page.locator('summary').getByText('Notifications', {exact: true}).click();
 const email = page.getByRole('checkbox', {name: 'Daily email for updates from my coaches'});
 await email.click();
 await expect(email).toBeChecked();
 await expect(page.getByText('Email preference saved.')).toBeVisible();
 expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test('unread coaching updates are counted, listed first, and cleared when that conversation opens', async ({page}) => {
 await install(page, EMPTY);
 const reads: string[] = [];
 await page.route('http://localhost:8000/api/messages/**', async route => {
  const request = route.request();
  const path = new URL(request.url()).pathname;
  if (path.endsWith('/read/')) {
   reads.push(`${path}:${request.postDataJSON().last_read_id}`);
   return route.fulfill({status: 204});
  }
  if (path === '/api/messages/') return route.fulfill({json: {
   threads: [
    {id: 71, name: 'Cameron', athlete_id: 12, viewer_is_coach: true, unread: 0},
    {id: 72, name: 'Ann', athlete_id: 11, viewer_is_coach: true, unread: 2},
   ],
   announcements_unread: 4,
   can_announce: true, message_daily_email: false, push_public_key: '',
  }});
  if (path === '/api/messages/threads/72/') return route.fulfill({json: {
   items: [{id: 8, sender: 'Ann', body: 'See you there.', created_at: '2026-12-11T20:00:00Z', mine: false}], before: null,
  }});
  if (path === '/api/messages/announcements/') return route.fulfill({json: {
   items: [{id: 9, sender: 'Coach Kim', body: 'Saturday ride.', created_at: '2026-12-11T18:00:00Z', mine: true}], before: null,
  }});
  return route.fulfill({json: {items: [], before: null}});
 });

 await page.goto(baseURL + '/messages');
 const links = page.getByRole('navigation', {name: 'Coaching messages'}).getByRole('link');
 await expect(links).toHaveText([/Team announcements/, /Ann/, /Cameron/]);
 await expect(links.nth(0)).toContainText('4 unread');
 await expect(links.nth(1)).toContainText('2 unread');
 await expect(links.nth(2)).not.toContainText('unread');
 await links.nth(1).click();
 await expect(page.getByRole('heading', {name: 'Ann', level: 2})).toBeVisible();
 await expect(page.getByRole('link', {name: /Ann/})).not.toContainText('unread');
 await expect.poll(() => reads).toContain('/api/messages/threads/72/read/:8');
 await expect(links.nth(0)).toContainText('4 unread');
 await links.nth(0).click();
 await expect(page.getByRole('heading', {name: 'Team announcements', level: 2})).toBeVisible();
 await expect(links.nth(0)).not.toContainText('unread');
 await expect(page.getByRole('link', {name: /Ann/})).not.toContainText('unread');
 await expect.poll(() => reads).toContain('/api/messages/announcements/read/:9');
});

test('a failed acknowledgement leaves the unread count', async ({page}) => {
 await install(page, EMPTY);
 let reads = 0;
 await page.route('http://localhost:8000/api/messages/**', async route => {
  const path = new URL(route.request().url()).pathname;
  if (path.endsWith('/read/')) {
   reads += 1;
   return route.fulfill({status: 503, json: {detail: 'Messages are briefly unavailable.'}});
  }
  if (path === '/api/messages/') return route.fulfill({json: {
   threads: [{id: 72, name: 'Ann', athlete_id: 11, viewer_is_coach: true, unread: 2}],
   announcements_unread: 0, can_announce: false, message_daily_email: false, push_public_key: '',
  }});
  return route.fulfill({json: {
   items: [{id: 8, sender: 'Ann', body: 'See you there.', created_at: '2026-12-11T20:00:00Z', mine: false}], before: null,
  }});
 });

 await page.goto(baseURL + '/messages');
 await page.getByRole('link', {name: /Ann/}).click();
 await expect(page.getByText('See you there.')).toBeVisible();
 await expect.poll(() => reads).toBeGreaterThan(0);
 await expect(page.getByRole('link', {name: /Ann/})).toContainText('2 unread');
});

test('an athlete reads older coach messages, retries a failed reply with the same key, and cannot post announcements', async ({page}) => {
 await install(page, EMPTY);
 await page.route('http://localhost:8000/api/auth/session/', route => route.fulfill({json: {
  user: {email: 'ann@example.com', username: 'ann', email_verified: true}, csrf_token: 'test',
 }}));
 await page.route('http://localhost:8000/api/dashboard/**', route => route.fulfill({json: {
  ...dashboard, athlete: {...dashboard.athlete, id: 11, name: 'Ann', role: 'athlete'},
 }}));
 const sends: {body: string; client_id: string}[] = [];
 const coachPost = (id: number, body: string) => ({id, sender: 'Coach Kim', body, created_at: '2026-12-10T18:00:00Z', mine: false});
 await page.route('http://localhost:8000/api/messages/**', async route => {
  const request = route.request();
  const url = new URL(request.url());
  if (url.pathname === '/api/messages/') return route.fulfill({json: {
   threads: [{id: 81, name: 'Coach Kim', athlete_id: 3, viewer_is_coach: false}],
   can_announce: false, message_daily_email: false, push_public_key: '',
  }});
  if (url.pathname === '/api/messages/announcements/') return route.fulfill({json: {items: [coachPost(5, 'Club ride moved to 8am.')], before: null}});
  if (url.pathname.endsWith('/read/')) return route.fulfill({status: 204});
  expect(url.pathname).toBe('/api/messages/threads/81/');
  if (request.method() === 'POST') {
   sends.push(request.postDataJSON());
   if (sends.length === 1) return route.fulfill({status: 503, json: {detail: 'Messages are briefly unavailable.'}});
   return route.fulfill({status: 201, json: {id: 30, sender: 'Ann', body: sends[1].body, created_at: '2026-12-11T20:05:00Z', mine: true}});
  }
  if (url.searchParams.get('before') === '20') return route.fulfill({json: {items: [coachPost(10, 'Welcome to the team.')], before: null}});
  return route.fulfill({json: {items: [coachPost(20, 'How did the intervals feel?')], before: 20}});
 });

 await page.goto(baseURL + '/messages');
 await expect(page.getByRole('heading', {name: 'Coach Kim', level: 2})).toBeVisible();
 const thread = page.getByRole('list', {name: 'Messages'});
 await expect(thread.getByText('How did the intervals feel?')).toBeVisible();
 await page.getByRole('button', {name: 'Load older messages'}).click();
 await expect(thread.getByRole('listitem')).toHaveText([/Welcome to the team\./, /How did the intervals feel\?/]);
 await expect(page.getByRole('button', {name: 'Load older messages'})).toHaveCount(0);

 const composer = page.getByLabel('Message', {exact: true});
 await composer.fill('Legs felt good.');
 await page.getByRole('button', {name: 'Send message'}).click();
 await expect(page.getByRole('alert').filter({hasText: 'Messages are briefly unavailable.'})).toBeVisible();
 await expect(composer).toHaveValue('Legs felt good.');
 await page.getByRole('button', {name: 'Send message'}).click();
 await expect(thread.getByRole('listitem').last()).toContainText('You');
 await expect(thread.getByRole('listitem').last()).toContainText('Legs felt good.');
 expect(sends).toHaveLength(2);
 expect(sends[0].client_id).toMatch(/^[a-f0-9-]{36}$/);
 expect(sends[1].client_id).toBe(sends[0].client_id);
 await expect(composer).toHaveValue('');

 await page.getByRole('navigation', {name: 'Coaching messages'}).getByRole('link', {name: 'Team announcements'}).click();
 await expect(page.getByRole('list', {name: 'Team announcements'}).getByText('Club ride moved to 8am.')).toBeVisible();
 await expect(page.getByLabel('Team announcement', {exact: true})).toHaveCount(0);
 await expect(page.getByRole('button', {name: 'Review announcement'})).toHaveCount(0);

 await page.goto(baseURL + '/messages?thread=99');
 await expect(page.getByText('This conversation is no longer available.')).toBeVisible();
 await page.getByRole('button', {name: 'Back to inbox'}).click();
 await expect(page.getByRole('heading', {name: 'Coach Kim', level: 2})).toBeVisible();
});

test('declining the browser notification prompt explains how to allow alerts and saves no push subscription', async ({page}) => {
 await install(page, EMPTY);
 await page.addInitScript(() => {
  const state = window as unknown as {registered: string[]};
  state.registered = [];
  Object.defineProperty(Notification, 'requestPermission', {configurable: true, value: async () => 'denied'});
  navigator.serviceWorker.register = async (url: string | URL) => {
   state.registered.push(String(url));
   throw new Error('register should not run');
  };
 });
 const pushCalls: string[] = [];
 await page.route('http://localhost:8000/api/messages/**', async route => {
  const path = new URL(route.request().url()).pathname;
  if (path === '/api/messages/') return route.fulfill({json: {
   threads: [{id: 81, name: 'Coach Kim', athlete_id: 3, viewer_is_coach: false}],
   can_announce: false, message_daily_email: false,
   push_public_key: 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U',
  }});
  if (path === '/api/messages/push/') {
   pushCalls.push(route.request().method());
   return route.fulfill({status: 204});
  }
  return route.fulfill({json: {items: [], before: null}});
 });

 await page.goto(baseURL + '/messages');
 await page.locator('summary').getByText('Notifications', {exact: true}).click();
 const toggle = page.getByRole('button', {name: 'Turn on browser notifications'});
 await toggle.click();
 await expect(page.getByRole('alert').filter({hasText: 'Allow notifications in your browser to turn on alerts.'})).toBeVisible();
 await expect(toggle).toBeEnabled();
 await expect(page.getByRole('status').filter({hasText: 'Browser notifications'})).toHaveCount(0);
 expect(await page.evaluate(() => (window as unknown as {registered: string[]}).registered)).toEqual([]);
 expect(pushCalls).toEqual([]);
});

test('a newly polled message stays unread while the reader is scrolled up', async ({page}) => {
 await install(page, EMPTY);
 await page.clock.install();
 const received = (id: number) => ({
  id, sender: 'Ann', body: `Message ${id}`, created_at: '2026-12-11T20:00:00Z', mine: false,
 });
 let latest = 30;
 const reads: number[] = [];
 await page.route('http://localhost:8000/api/messages/**', async route => {
  const path = new URL(route.request().url()).pathname;
  if (path.endsWith('/read/')) {
   reads.push(route.request().postDataJSON().last_read_id);
   return route.fulfill({status: 204});
  }
  if (path === '/api/messages/') return route.fulfill({json: {
   threads: [{id: 72, name: 'Ann', athlete_id: 11, viewer_is_coach: true, unread: latest - (reads.at(-1) ?? 0)}],
   announcements_unread: 0, can_announce: false, message_daily_email: false, push_public_key: '',
  }});
  return route.fulfill({json: {items: Array.from({length: latest}, (_, index) => received(index + 1)), before: null}});
 });

 await page.goto(baseURL + '/messages?thread=72');
 const firstLatest = page.getByText('Message 30', {exact: true});
 await expect(firstLatest).toBeInViewport();
 await expect.poll(() => reads).toEqual([30]);

 const messages = page.locator('.message-scroll');
 await messages.evaluate(box => { box.scrollTop = 0; });
 await expect(firstLatest).not.toBeInViewport();
 latest = 31;
 await page.clock.fastForward(21_000);
 const newMessage = page.getByText('Message 31', {exact: true});
 await expect(newMessage).toBeAttached();
 await expect(newMessage).not.toBeInViewport();
 await expect(page.getByRole('link', {name: /Ann.*unread/})).toBeVisible();
 expect(reads).toEqual([30]);

 await messages.evaluate(box => { box.scrollTop = box.scrollHeight; });
 await expect.poll(() => reads).toEqual([30, 31]);
 await expect(page.getByRole('link', {name: /Ann.*unread/})).toHaveCount(0);
});

test('a message already on screen stays unread until the person comes back to the tab', async ({page}) => {
 await install(page, EMPTY);
 const reads: number[] = [];
 await page.addInitScript(() => {
  let state = 'hidden';
  Object.defineProperty(document, 'visibilityState', {configurable: true, get: () => state});
  (window as unknown as {showTab: () => void}).showTab = () => {
   state = 'visible';
   document.dispatchEvent(new Event('visibilitychange'));
  };
 });
 await page.route('http://localhost:8000/api/messages/**', async route => {
  const path = new URL(route.request().url()).pathname;
  if (path.endsWith('/read/')) {
   reads.push(route.request().postDataJSON().last_read_id);
   return route.fulfill({status: 204});
  }
  if (path === '/api/messages/') return route.fulfill({json: {
   threads: [{id: 72, name: 'Ann', athlete_id: 11, viewer_is_coach: true, unread: 2}],
   announcements_unread: 0, can_announce: false, message_daily_email: false, push_public_key: '',
  }});
  return route.fulfill({json: {
   items: [{id: 8, sender: 'Ann', body: 'See you there.', created_at: '2026-12-11T20:00:00Z', mine: false}], before: null,
  }});
 });

 await page.goto(baseURL + '/messages?thread=72');
 await expect(page.getByText('See you there.')).toBeVisible();
 await expect(page.getByRole('link', {name: /Ann/})).toContainText('2 unread');
 await page.waitForTimeout(300);
 expect(reads).toEqual([]);

 await page.evaluate(() => (window as unknown as {showTab: () => void}).showTab());
 await expect.poll(() => reads).toEqual([8]);
 await expect(page.getByRole('link', {name: /Ann/})).not.toContainText('unread');
});

test('an inbox refresh already in flight keeps a cleared count at zero, and the next one can show a newer count @smoke', async ({page}) => {
 await install(page, EMPTY);
 let inboxGets = 0;
 let threadUnread = 2;
 let releaseInbox = () => {};
 const inboxHeld = new Promise<void>(resolve => { releaseInbox = resolve; });
 let releaseRead = () => {};
 const readHeld = new Promise<void>(resolve => { releaseRead = resolve; });
 await page.route('http://localhost:8000/api/messages/**', async route => {
  const path = new URL(route.request().url()).pathname;
  if (path.endsWith('/read/')) {
   await readHeld;
   return route.fulfill({status: 204});
  }
  if (path === '/api/messages/') {
   inboxGets += 1;
   if (inboxGets === 2) await inboxHeld;
   return route.fulfill({json: {
    threads: [{id: 72, name: 'Ann', athlete_id: 11, viewer_is_coach: true, unread: threadUnread}],
    announcements_unread: 0, can_announce: false, message_daily_email: false, push_public_key: '',
   }});
  }
  return route.fulfill({json: {
   items: [{id: 8, sender: 'Ann', body: 'See you there.', created_at: '2026-12-11T20:00:00Z', mine: false}], before: null,
  }});
 });

 await page.goto(baseURL + '/messages');
 const ann = page.getByRole('link', {name: /Ann/});
 await expect(page.getByText('See you there.')).toBeVisible();
 await expect(ann).toContainText('2 unread');
 await page.clock.fastForward(21_000);
 await expect.poll(() => inboxGets).toBe(2);
 threadUnread = 1;
 releaseRead();
 await expect(ann).not.toContainText('unread');
 releaseInbox();
 await expect(ann).not.toContainText('unread');
 await page.clock.fastForward(21_000);
 await expect.poll(() => inboxGets).toBeGreaterThanOrEqual(3);
 await expect(ann).toContainText('1 unread');
});
