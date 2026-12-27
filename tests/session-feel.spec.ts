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
 rpe: null as number | null, rider_comment: '', coach_feedback: [], feedback: [],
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

async function stubApi(page: Page, saves: Saved[], activity: typeof ride = ride,
 onFeel?: (body: Saved) => Promise<{status: number; json: unknown} | undefined> | {status: number; json: unknown} | undefined) {
 await page.route('http://localhost:8000/**', async route => {
  const request = route.request();
  const url = request.url();
  if (url.endsWith('/activities/31/feel/') && request.method() === 'PUT') {
   const body = request.postDataJSON() as Saved;
   const result = onFeel ? await onFeel(body) : undefined;
   if (result) {
    await route.fulfill({status: result.status, json: result.json});
    return;
   }
   saves.push(body);
   await route.fulfill({json: {rpe: body.rpe, rider_comment: body.comment}});
   return;
  }
  if (url.endsWith('/activities/31/timeline/')) {
   await route.fulfill({status: 404, json: {detail: 'No stream for this ride.'}});
   return;
  }
  const body = url.includes('/auth/session/') ? {user: signedInUser, csrf_token: 'test'}
   : url.endsWith('/activities/31/') ? activity
   : url.includes('/dashboard/') ? dashboard
   : url.includes('/activities/') || url.includes('/workouts/') ? []
   : url.includes('/strava/status/') ? {connected: false}
   : {};
  await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
 });
}

async function stubCoach(page: Page, feels: Record<number, {rpe: number | null; rider_comment: string}>) {
 const coachDashboard = {...dashboard, athlete: {...dashboard.athlete, id: 3, name: 'Coach Kim', role: 'coach'}};
 await page.route('http://localhost:8000/**', async route => {
  const request = route.request();
  const pathname = new URL(request.url()).pathname;
  if (pathname.endsWith('/auth/session/')) {
   await route.fulfill({json: {user: {email: 'coach@example.com', username: 'coach', email_verified: true}, csrf_token: 'test'}});
   return;
  }
  const one = pathname.match(/^\/api\/coach\/athletes\/11\/rides\/(\d+)\/?$/);
  if (one && request.method() === 'GET') {
   const id = Number(one[1]);
   await route.fulfill({json: {...ride, id, name: 'Tempo', ...(feels[id] ?? {rpe: null, rider_comment: ''})}});
   return;
  }
  if (/^\/api\/coach\/athletes\/11\/rides\/\d+\/timeline\/$/.test(pathname)) {
   await route.fulfill({status: 404, json: {detail: 'No stream for this ride.'}});
   return;
  }
  const body = pathname.includes('/dashboard/') ? coachDashboard
   : pathname.includes('/activities/') || pathname.includes('/workouts/') ? []
   : pathname.includes('/strava/status/') ? {connected: false}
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

test('the rider rates effort on a 1 to 10 scale, comments, saves, and can clear the rating @smoke', async ({page}, testInfo) => {
 const saves: Saved[] = [];
 await stubApi(page, saves);
 await page.goto(baseURL + '/activities/31');
 const card = page.getByRole('region', {name: 'How did it feel?'});
 await expect(card.getByText('Not rated')).toBeVisible();
 await expect(card.getByRole('radio')).toHaveCount(10);
 await expect(card.getByText('Your coach sees this. Effort also sets the load of a ride without power or heart rate.')).toBeVisible();
 await expect(card.getByText('Very easy')).toBeVisible();
 await expect(card.getByText('Maximal')).toBeVisible();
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
 // The counter and the placeholder are small text, so they need 4.5:1 against the box behind them.
 const contrast = await card.getByRole('textbox', {name: 'Comment for your coach'}).evaluate(box => {
  const luminance = (color: string) => {
   const [r, g, b] = color.match(/[\d.]+/g)!.slice(0, 3).map(Number).map(value => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
   });
   return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const behind = luminance(getComputedStyle(box).backgroundColor);
  const ratio = (color: string) => (luminance(color) + 0.05) / (behind + 0.05);
  return {
   counter: ratio(getComputedStyle(document.querySelector('.session-feel-count')!).color),
   placeholder: ratio(getComputedStyle(box, '::placeholder').color),
  };
 });
 expect(contrast.counter).toBeGreaterThanOrEqual(4.5);
 expect(contrast.placeholder).toBeGreaterThanOrEqual(4.5);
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

test('a stored rating and comment stay, and Save turns on only while the draft differs @smoke', async ({page}) => {
 const saves: Saved[] = [];
 const stored = {...ride, rpe: 4, rider_comment: 'Slept badly'};
 await stubApi(page, saves, stored);
 await page.goto(baseURL + '/activities/31');
 const card = page.getByRole('region', {name: 'How did it feel?'});
 const save = card.getByRole('button', {name: 'Save'});
 const comment = card.getByRole('textbox', {name: 'Comment for your coach'});
 await expect(card.getByRole('radio', {name: '4, steady'})).toBeChecked();
 await expect(card.getByText('4 · Steady')).toBeVisible();
 await expect(comment).toHaveValue('Slept badly');
 await expect(card.getByText('11/500')).toBeVisible();
 await expect(save).toBeDisabled();
 const colors = await comment.evaluate(el => {
  const css = getComputedStyle(el);
  return {background: css.backgroundColor, color: css.color};
 });
 expect(colors).toEqual({background: 'rgb(12, 16, 23)', color: 'rgb(245, 247, 251)'});
 const chosen = card.locator('.session-feel-chip[data-level="4"] span');
 const other = card.locator('.session-feel-chip[data-level="5"] span');
 const marker = (chip: typeof chosen) => chip.evaluate(el => {
  const css = getComputedStyle(el);
  return `${css.borderTopWidth} ${css.borderTopStyle} ${css.textDecorationLine}`;
 });
 expect(await marker(chosen)).toBe('3px double underline');
 expect(await marker(other)).toBe('1px solid none');

 await card.getByRole('radio', {name: '8, very hard'}).check();
 await expect(card.getByText('8 · Very hard')).toBeVisible();
 await expect(card.getByRole('radio', {name: '4, steady'})).not.toBeChecked();
 await expect(save).toBeEnabled();
 await card.getByRole('radio', {name: '4, steady'}).check();
 await expect(save).toBeDisabled();

 await comment.fill('Slept badly.');
 await expect(card.getByText('12/500')).toBeVisible();
 await expect(save).toBeEnabled();
 await comment.fill('Slept badly');
 await expect(save).toBeDisabled();

 await card.getByRole('button', {name: 'Clear rating'}).click();
 await expect(card.getByText('Not rated')).toBeVisible();
 await expect(card.getByRole('button', {name: 'Clear rating'})).toHaveCount(0);
 await expect(save).toBeEnabled();
 await card.getByRole('radio', {name: '4, steady'}).check();
 await expect(save).toBeDisabled();

 await comment.fill('Slept badly, legs ok');
 await save.click();
 await expect(card.getByText('Saved.')).toBeVisible();
 expect(saves).toEqual([{rpe: 4, comment: 'Slept badly, legs ok'}]);
 await expect(save).toBeDisabled();
});

test('a save locks the scale until it finishes, and a failure keeps the draft', async ({page}) => {
 const saves: Saved[] = [];
 let release: (() => void) | undefined;
 let attempts = 0;
 await stubApi(page, saves, ride, async body => {
  attempts += 1;
  if (attempts === 1) {
   await new Promise<void>(resolve => { release = resolve; });
   return {status: 400, json: {detail: 'Could not save how the ride felt.'}};
  }
  saves.push(body);
  return {status: 200, json: {rpe: body.rpe, rider_comment: body.comment}};
 });
 try {
  await page.goto(baseURL + '/activities/31');
  const card = page.getByRole('region', {name: 'How did it feel?'});
  await card.getByRole('radio', {name: '9, very hard'}).check();
  await card.getByRole('button', {name: 'Save'}).click();
  await expect(card.getByRole('button', {name: 'Save', exact: true})).toBeDisabled();
  await expect(card.getByRole('radio', {name: '10, maximal'})).toBeDisabled();
  await expect.poll(() => release !== undefined).toBe(true);
  release?.();
  release = undefined;
  await expect(card.getByText('Could not save how the ride felt.')).toBeVisible();
  await expect(card.getByRole('radio', {name: '9, very hard'})).toBeChecked();
  await expect(card.getByRole('radio', {name: '9, very hard'})).toBeEnabled();
  await expect(card.getByRole('textbox', {name: 'Comment for your coach'})).toBeEnabled();
  await card.getByRole('button', {name: 'Save'}).click();
  await expect(card.getByText('Saved.')).toBeVisible();
  expect(saves).toEqual([{rpe: 9, comment: ''}]);
  await expect(card.getByRole('button', {name: 'Save'})).toBeDisabled();
 } finally {
  release?.();
 }
});

test('a coach reads how the ride felt and sees no editor when it was left blank', async ({page}) => {
 await stubCoach(page, {31: {rpe: 4, rider_comment: 'Slept badly'}, 32: {rpe: null, rider_comment: ''}});
 await page.goto(baseURL + '/coaching/11/rides/31');
 const card = page.getByRole('region', {name: 'How it felt'});
 await expect(card.getByText('RPE 4 of 10, steady')).toBeVisible();
 await expect(card.getByText('Slept badly')).toBeVisible();
 await expect(card.getByRole('radio')).toHaveCount(0);
 await expect(card.getByRole('button', {name: 'Save'})).toHaveCount(0);
 await expect(card.getByRole('textbox')).toHaveCount(0);

 await page.goto(baseURL + '/coaching/11/rides/32');
 await expect(page.getByRole('heading', {name: 'Tempo', level: 1})).toBeVisible();
 await expect(page.getByRole('region', {name: 'How it felt'})).toHaveCount(0);
 await expect(page.getByRole('heading', {name: 'How did it feel?'})).toHaveCount(0);
 await expect(page.getByRole('radio')).toHaveCount(0);
});
