// @covers frontend/src/components/PlanPreviewDialog.tsx
// @covers frontend/src/api/planPreview.ts
// @covers frontend/src/utils/planPreview.ts
// @covers frontend/src/pages/Calendar.tsx
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const TIMEZONE = 'America/Los_Angeles';
const FIXED_NOW = new Date(2026, 11, 9, 12, 0, 0);   // Wednesday 9 Dec 2026
test.use({timezoneId: TIMEZONE, locale: 'en-US'});

const frontendDir = path.resolve(process.cwd(), 'frontend');
const signedInUser = {email: 'rider@example.com', username: 'rider', email_verified: true};
const dashboard = {
 athlete: {id: 7, name: 'Demo Athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete', timezone: TIMEZONE},
 state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [],
 announcements: [],
};

const SESSIONS = [
 {id: 1, date: '2026-12-10', name: 'Tempo', workout_type: 'Tempo', minutes: 60, load: 72.3, generated: false,
  shorten: [{key: 'shorter', minutes: 45, load: 54.2}]},
 {id: 2, date: '2026-12-12', name: 'Long ride', workout_type: 'Endurance', minutes: 180, load: 147, generated: true, shorten: []},
 {id: 3, date: '2026-12-15', name: 'Easy spin', workout_type: 'Recovery', minutes: 40, load: null, generated: false, shorten: []},
];
const week = (start: string, end: string, load: number, fitness: number, form: number, ramp: number, steep = false) =>
 ({start, end, planned_load: load, fitness, fatigue: fitness - form, form, ramp, steep});
const SAVED = {planned_load: 219, start: {fitness: 40, fatigue: 45, form: -5}, end: {fitness: 38.2, fatigue: 30.1, form: 8.1},
 weeks: [week('2026-12-09', '2026-12-15', 219, 41.5, -2.0, 1.5), week('2026-12-16', '2026-12-22', 0, 40.1, 3.0, -1.4),
  week('2026-12-23', '2026-12-29', 0, 39.1, 6.0, -1.0), week('2026-12-30', '2027-01-05', 0, 38.2, 8.1, -0.9)]};
const PROPOSED = {planned_load: 147, start: SAVED.start, end: {fitness: 36.4, fatigue: 27.0, form: 9.4},
 weeks: [week('2026-12-09', '2026-12-15', 147, 39.8, 0.5, -0.2), ...SAVED.weeks.slice(1)]};

function previewFor(changes: {workout_id: number; action: string; date?: string}[], token: string) {
 const list = changes.map(c => c.workout_id === 1 && c.action === 'skip'
  ? {workout_id: 1, action: 'skip', name: 'Tempo', date: '2026-12-10', minutes: 60, load: 72.3,
     devices: {garmin: true, wahoo: false}, apply: {kind: 'remove'}, conflict: null}
  : {workout_id: 2, action: 'move', name: 'Long ride', date: '2026-12-12', minutes: 180, load: 147, new_date: c.date,
     devices: {garmin: false, wahoo: true}, apply: {kind: 'workout', fields: {scheduled_date: c.date}},
     conflict: {reason: 'blocked'}});
 return {start: '2026-12-09', end: '2027-01-05', history: true, sessions: SESSIONS, changes: list, saved: SAVED,
  proposed: list.some(c => c.action === 'skip') ? PROPOSED : SAVED, plan_token: token};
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
 const child = spawn(process.execPath, [path.join(frontendDir, 'node_modules/vite/bin/vite.js'), '--host', '127.0.0.1',
  '--port', String(port), '--strictPort'], {cwd: frontendDir, stdio: ['ignore', 'pipe', 'pipe'], env: {...process.env, BROWSER: 'none'}});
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

type Write = {method: string; path: string; body: unknown};

// tokens: the plan token each preview request returns in turn (the last one repeats).
async function stub(page: Page, {tokens = ['tok-1'], consent = true, saveStatus = 200} = {}) {
 const writes: Write[] = [];
 const previews: unknown[] = [];
 await page.route('http://localhost:8000/**', async route => {
  const request = route.request();
  const url = new URL(request.url());
  const reply = (body: unknown, status = 200) => route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body)});
  if (url.pathname === '/api/plan-preview/save/') {
   writes.push({method: request.method(), path: url.pathname, body: request.postDataJSON()});
   if (saveStatus === 409) return reply({detail: 'Your plan changed since this preview. Check the numbers again, then confirm.'}, 409);
   return reply({saved: 2, garmin_sync: {}, garmin_removal: 'removed', wahoo_removal: 'unchanged', wahoo_resend: 1});
  }
  if (url.pathname === '/api/plan-preview/') {
   if (!consent) return reply({detail: 'Turn on training data consent in My profile to preview your training load.'}, 403);
   const body = request.postDataJSON();
   previews.push(body);
   return reply(previewFor(body.changes, tokens[Math.min(previews.length - 1, tokens.length - 1)]));
  }
  if (request.method() !== 'GET' && /\/api\/(workouts|training-week\/sessions)\/\d+\/$/.test(url.pathname)) {
   writes.push({method: request.method(), path: url.pathname, body: request.postDataJSON()});
   return reply({});
  }
  if (url.pathname.endsWith('/workouts/')) return reply([]);
  if (url.pathname.includes('/dashboard/')) return reply(dashboard);
  const body = url.pathname.includes('/auth/session/') ? {user: signedInUser, csrf_token: 'test'}
   : url.pathname.includes('/activities/') || url.pathname.includes('/training-plans/') || url.pathname.includes('/workout-templates/') ? []
   : url.pathname.includes('/strava/status/') ? {connected: false}
   : url.pathname.includes('/account/timezones/') ? ['UTC', TIMEZONE]
   : url.pathname.includes('/training-week/availability/') ? {exceptions: [], conflicts: []}
   : {};
  return reply(body);
 });
 return {writes, previews};
}

async function openDialog(page: Page) {
 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + '/calendar');
 await expect(page.getByRole('region', {name: 'Training calendar'})).toBeVisible();
 await page.getByRole('button', {name: 'Preview changes'}).click();
 const dialog = page.getByRole('dialog', {name: 'Preview plan changes'});
 await expect(dialog).toBeVisible();
 return dialog;
}

const row = (dialog: ReturnType<Page['getByRole']>, name: string) =>
 dialog.getByRole('table').getByRole('row', {name: new RegExp(`^${name}`)});

test.beforeAll(async () => {
 await startVite();
});

test.afterAll(() => {
 devServer?.kill('SIGTERM');
});

test('tries a skip and a move, compares load, fitness, fatigue and form, then saves through the usual edits', async ({page}) => {
 const {writes, previews} = await stub(page);
 const dialog = await openDialog(page);
 await expect(dialog).toContainText('Tempo');
 await expect(dialog).toContainText('Thu 10 Dec · 60 min · load 72');
 await expect(dialog).toContainText('Tue 15 Dec · 40 min · no load estimate');
 await expect(dialog).toContainText('No load estimate for Easy spin (Tue 15 Dec), so it adds nothing to these numbers.');
 await expect(dialog).toContainText('Both start from your recorded rides: fitness 40.0, fatigue 45.0 and form -5.0 yesterday.');
 await expect(row(dialog, 'Planned load')).toHaveText(/219\s*219\s*no change/);
 await expect(dialog.getByRole('button', {name: /^Review/})).toBeDisabled();

 await dialog.getByLabel('Change for Tempo, Thu 10 Dec').selectOption('skip');
 await expect(row(dialog, 'Planned load')).toHaveText(/219\s*147\s*−72/);
 await expect(row(dialog, 'Form')).toHaveText(/8\.1\s*9\.4\s*\+1\.3/);
 await expect(dialog).toContainText('Load 219 → 147 · Fitness change +1.5 → −0.2 · Form at the end -2.0 → 0.5');

 await dialog.getByLabel('Change for Long ride, Sat 12 Dec').selectOption('move');
 await expect(dialog.getByLabel('New date for Long ride, Sat 12 Dec')).toHaveValue('2026-12-13');
 await dialog.getByLabel('New date for Long ride, Sat 12 Dec').fill('2026-12-14');
 await expect(dialog).toContainText('Move Long ride from Sat 12 Dec to Mon 14 Dec · No riding on this date.');
 expect(previews.at(-1)).toEqual({changes: [{workout_id: 1, action: 'skip'}, {workout_id: 2, action: 'move', date: '2026-12-14'}]});
 expect(writes).toEqual([]);   // nothing saved while trying changes

 await dialog.getByRole('button', {name: 'Review 2 changes'}).click();
 const confirm = dialog.getByRole('region', {name: 'Confirm changes'});
 await expect(confirm).toContainText('Skip Tempo on Thu 10 Dec');
 await expect(confirm).toContainText('Skipping removes the session from your calendar.');
 await expect(confirm).toContainText('Sessions sent to Garmin Connect are updated or removed there too.');
 await expect(confirm).toContainText('1 session sent to Wahoo will need sending again.');
 await confirm.getByRole('button', {name: 'Save 2 changes'}).click();
 await expect(dialog).toHaveCount(0);
 expect(writes).toEqual([{method: 'POST', path: '/api/plan-preview/save/', body: {
  changes: [{workout_id: 1, action: 'skip'}, {workout_id: 2, action: 'move', date: '2026-12-14'}], plan_token: 'tok-1'}}]);
 await expect(page.getByText('Saved 2 changes. 1 session on Wahoo still has the old version. Send it again.')).toBeVisible();
});

test('a plan changed since the preview is refused and shows the numbers as they are now', async ({page}) => {
 const {writes, previews} = await stub(page, {saveStatus: 409});
 const dialog = await openDialog(page);
 await dialog.getByLabel('Change for Tempo, Thu 10 Dec').selectOption('skip');
 await dialog.getByRole('button', {name: 'Review 1 change'}).click();
 await dialog.getByRole('button', {name: 'Save 1 change'}).click();
 await expect(dialog.getByRole('alert')).toHaveText('Your plan changed since this preview. Check the numbers again, then confirm.');
 await expect(dialog.getByRole('button', {name: 'Review 1 change'})).toBeEnabled();
 expect(writes.map(w => w.path)).toEqual(['/api/plan-preview/save/']);
 expect(previews.length).toBe(3);   // opened, the skip, and again after the refusal
});

test('discarding saves nothing, and without consent the reason is given', async ({page}) => {
 const {writes} = await stub(page);
 const dialog = await openDialog(page);
 await dialog.getByLabel('Change for Tempo, Thu 10 Dec').selectOption('skip');
 await dialog.getByRole('button', {name: 'Discard'}).click();
 await expect(dialog).toHaveCount(0);
 expect(writes).toEqual([]);

 await page.unrouteAll({behavior: 'ignoreErrors'});
 await stub(page, {consent: false});
 await page.getByRole('button', {name: 'Preview changes'}).click();
 await expect(page.getByRole('dialog', {name: 'Preview plan changes'}).getByRole('status'))
  .toHaveText('Turn on training data consent in My profile to preview your training load.');
});

test('fits a 360 px screen with every number as text', async ({page}) => {
 await page.setViewportSize({width: 360, height: 740});
 await stub(page);
 const dialog = await openDialog(page);
 await dialog.getByLabel('Change for Tempo, Thu 10 Dec').selectOption('skip');
 await expect(row(dialog, 'Planned load')).toHaveText(/219\s*147\s*−72/);
 const box = await dialog.boundingBox();
 expect(box && box.x >= 0 && box.x + box.width <= 360).toBeTruthy();
 expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});
