// @covers frontend/src/components/SessionFeel.tsx
// @covers frontend/src/components/sessionFeel.css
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
const ride = {
 id: 31, name: 'Tempo 2x20', source: 'strava', sport_type: 'Ride', started_at: '2026-12-13T18:11:22Z',
 duration_seconds: 11561, distance_km: 86.6, avg_power: 160, normalized_power: 169, training_load: 147,
 rpe: null, rider_comment: '', coach_feedback: [], feedback: [],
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

type Saved = {rpe: number | null; comment: string};

async function stubApi(page: Page, saves: Saved[]) {
 await page.route('http://localhost:8000/**', async route => {
  const request = route.request();
  const url = request.url();
  if (url.endsWith('/activities/31/feel/') && request.method() === 'PUT') {
   const body = request.postDataJSON() as Saved;
   saves.push(body);
   await route.fulfill({json: {rpe: body.rpe, rider_comment: body.comment}});
   return;
  }
  if (url.endsWith('/activities/31/timeline/')) {
   await route.fulfill({status: 404, json: {detail: 'No stream for this ride.'}});
   return;
  }
  const body = url.includes('/auth/session/') ? {user: signedInUser, csrf_token: 'test'}
   : url.endsWith('/activities/31/') ? ride
   : url.includes('/dashboard/') ? dashboard
   : url.includes('/activities/') || url.includes('/workouts/') ? []
   : url.includes('/strava/status/') ? {connected: false}
   : {};
  await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
 });
}

test.beforeAll(async () => {
 await startVite();
});

test.afterAll(() => {
 devServer?.kill('SIGTERM');
});

test('the rider rates effort on a 1 to 10 scale, comments, saves, and can clear the rating', async ({page}, testInfo) => {
 const saves: Saved[] = [];
 await stubApi(page, saves);
 await page.goto(baseURL + '/activities/31');
 const card = page.getByRole('region', {name: 'How did it feel?'});
 await expect(card.getByText('Not rated')).toBeVisible();
 const save = card.getByRole('button', {name: 'Save'});
 await expect(save).toBeDisabled();

 await card.getByRole('radio', {name: '7, hard'}).check();
 await expect(card.getByText('7 · Hard')).toBeVisible();
 // The chosen chip differs by shape (border and underline), not colour alone.
 const chosen = card.locator('.session-feel-chip[data-level="7"] span');
 const other = card.locator('.session-feel-chip[data-level="6"] span');
 const style = (chip: typeof chosen) => chip.evaluate(el => {
  const css = getComputedStyle(el);
  return `${css.borderTopWidth} ${css.borderTopStyle} ${css.textDecorationLine}`;
 });
 expect(await style(chosen)).toBe('3px double underline');
 expect(await style(other)).toBe('1px solid none');
 await card.getByRole('textbox', {name: 'Comment for your coach'}).fill('Legs heavy on the second set');
 await expect(card.getByText('28/500')).toBeVisible();
 await page.screenshot({path: testInfo.outputPath('session-feel-desktop.png'), fullPage: true, animations: 'disabled'});
 await save.click();
 await expect(card.getByText('Saved.')).toBeVisible();
 expect(saves).toEqual([{rpe: 7, comment: 'Legs heavy on the second set'}]);
 await expect(save).toBeDisabled();

 await card.getByRole('button', {name: 'Clear rating'}).focus();
 await page.keyboard.press('Enter');
 await expect(card.getByText('Not rated')).toBeVisible();
 await expect(card.getByRole('radio', {name: '1, very easy'})).toBeFocused();
 await expect(card.getByRole('radio', {name: '7, hard'})).not.toBeChecked();
 await card.getByRole('button', {name: 'Save'}).click();
 await expect.poll(() => saves.length).toBe(2);
 expect(saves[1]).toEqual({rpe: null, comment: 'Legs heavy on the second set'});
});

test('the effort scale fits a phone screen and works from the keyboard', async ({page}, testInfo) => {
 await page.setViewportSize({width: 360, height: 800});
 await stubApi(page, []);
 await page.goto(baseURL + '/activities/31');
 const card = page.getByRole('region', {name: 'How did it feel?'});
 const one = card.getByRole('radio', {name: '1, very easy'});
 await expect(one).toBeAttached();
 expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
 for (const chip of await card.locator('.session-feel-chip').all()) {
  const box = await chip.boundingBox();
  expect(box!.width).toBeGreaterThanOrEqual(24);
  expect(box!.height).toBeGreaterThanOrEqual(24);
 }
 await one.focus();
 await page.keyboard.press('ArrowRight');
 await expect(card.getByRole('radio', {name: '2, easy'})).toBeChecked();
 await expect(card.getByText('2 · Easy')).toBeVisible();
 await card.scrollIntoViewIfNeeded();
 await card.screenshot({path: testInfo.outputPath('session-feel-phone.png'), animations: 'disabled'});
});
