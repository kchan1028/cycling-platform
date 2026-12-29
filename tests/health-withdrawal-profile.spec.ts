// Withdrawing training data consent clears FTP and weight in the open Profile form, and saving can't put them back.
// @covers frontend/src/pages/Profile.tsx
// @covers frontend/src/components/PrivacyPanel.tsx
// @covers frontend/src/pages/Calendar.tsx
// @covers backend/training/services/health_withdrawal.py
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const frontendDir = path.resolve(process.cwd(), 'frontend');
const dashboard = {
 athlete: {id: 7, name: 'Demo Athlete', ftp: 262, weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete'},
 state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [], announcements: [],
};
let devServer: ChildProcess | undefined;
let baseURL = '';

function freePort(): Promise<number> {
 return new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
   const {port} = server.address() as net.AddressInfo;
   server.close(error => error ? reject(error) : resolve(port));
  });
 });
}

test.beforeAll(async () => {
 const port = await freePort();
 const url = `http://127.0.0.1:${port}`;
 let log = '';
 const child = spawn(process.execPath, [
  path.join(frontendDir, 'node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', String(port), '--strictPort',
 ], {cwd: frontendDir, stdio: ['ignore', 'pipe', 'pipe'],
  env: {...process.env, BROWSER: 'none', VITE_API_BASE_URL: 'http://localhost:8000/api'}});
 devServer = child;
 child.stdout?.on('data', chunk => { log += chunk; });
 child.stderr?.on('data', chunk => { log += chunk; });
 const deadline = Date.now() + 20_000;
 while (Date.now() < deadline) {
  if (child.exitCode != null) throw new Error(`Vite exited early\n${log}`);
  try {
   if ((await fetch(url)).ok) { baseURL = url; return; }
  } catch {
   // Not accepting connections yet.
  }
  await new Promise(resolve => setTimeout(resolve, 200));
 }
 throw new Error(`Vite did not start\n${log}`);
});
test.afterAll(() => { devServer?.kill('SIGTERM'); });

// A rider with consent; withdrawing resets the profile as the server does.
async function stubApp(page: Page, ftp = 262, confirmedBefore = true) {
 const saves: Record<string, unknown>[] = [];
 const failRereads = {on: false};
 const created: Record<string, unknown>[] = [];
 const held: {next: boolean; release?: () => void} = {next: false};   // holds back one answer about the session
 const heldSave: {next: boolean; release?: () => void} = {next: false};
 const consentPosts: Record<string, unknown>[] = [];
 let consent = true, given = 1;
 let athlete: Record<string, unknown> = {...dashboard.athlete, ftp, weight_kg: 64, consent_stamp: 'given-1', performance_data_confirmed: confirmedBefore, timezone: 'UTC',
  heart_rate_zones: {source: null, threshold_hr: null, zones: [], confirmed: false}};
 await page.route('http://localhost:8000/**', route => {
  const {pathname} = new URL(route.request().url());
  const reply = (json: unknown, status = 200) => route.fulfill({status, contentType: 'application/json', body: JSON.stringify(json)});
  if (pathname.endsWith('/account/health-consent/')) {
   const sent = route.request().postDataJSON();
   consentPosts.push(sent);
   if (sent.consent_stamp !== athlete.consent_stamp) return reply({detail: 'Out of date.'}, 409);   // each names what it changes
   consent = sent.consent;
   if (!consent) athlete = {...athlete, ftp: 250, weight_kg: 75, performance_data_confirmed: false, consent_stamp: `withdrawn-${given}`};
   else athlete = {...athlete, consent_stamp: `given-${++given}`};
   return reply({health_consent: consent, athlete});
  }
  if (pathname.endsWith('/athletes/7/') && route.request().method() !== 'GET') {
   const change = route.request().postDataJSON();
   saves.push(change);
   if ('ftp' in change && change.consent_stamp !== athlete.consent_stamp) return reply({detail: 'Your consent for training data changed since you opened this page. Reload it and make your change again.'}, 409);
   athlete = {...athlete, ...change};
   if (!heldSave.next) return reply(athlete);
   heldSave.release = () => reply({...athlete, category_estimate: {status: 'estimated', category: 'Cat 1', watts_per_kg: '5.00'}});
   return;
  }
  if (pathname.endsWith('/account/coach-route-sharing/')) return reply({coach_route_sharing: route.request().postDataJSON().share});
  if (failRereads.on) return reply({detail: 'Unavailable'}, 503);
  if (pathname.endsWith('/auth/session/')) {
   const session = {authenticated: true, csrf_token: 'token',
    user: {email: 'rider@example.com', username: 'rider', email_verified: true, health_consent: consent}};
   if (!held.next) return reply(session);
   held.next = false;
   held.release = () => reply(session);
   return;
  }
  if (pathname.endsWith('/strava/status/')) return reply({connected: false});
  if (pathname.endsWith('/dashboard/')) return reply({...dashboard, athlete: {...dashboard.athlete, consent_stamp: athlete.consent_stamp}});
  if (pathname.endsWith('/workouts/') && route.request().method() === 'POST') {
   created.push(route.request().postDataJSON());
   return reply({id: 1}, 201);
  }
  if (pathname.endsWith('/athletes/')) return reply([athlete]);
  if (pathname.endsWith('/activities/') || pathname.endsWith('/workouts/')) return reply([]);
  return reply({detail: 'Not stubbed'}, 404);
 });
 const changeElsewhere = () => { athlete = {...athlete, ftp: 250, weight_kg: 75, performance_data_confirmed: false, consent_stamp: `given-${++given}`}; };
 return {saves, created, failRereads, held, heldSave, changeElsewhere, consentPosts};
}

// 250 W is also a new account's placeholder, so the number doesn't change when it's reset.
for (const ftp of [262, 250]) {
 test(`withdrawing consent empties FTP (${ftp} W) and weight, and saving the form does not send them again`, async ({page}) => {
  const {saves} = await stubApp(page, ftp);
  let warning = '';
  page.on('dialog', dialog => { warning = dialog.message(); return dialog.accept(); });
  await page.goto(`${baseURL}/profile`);
  const ftpField = page.getByLabel('FTP (watts)'), weight = page.getByLabel('Weight (kg)');
  const confirmed = page.getByLabel('I confirm my FTP and weight reflect my current performance.');
  await expect(ftpField).toHaveValue(String(ftp));
  await expect(weight).toHaveValue('64');
  await expect(confirmed).toBeChecked();

  await page.getByRole('button', {name: 'Withdraw consent'}).click();
  await expect(ftpField).toBeDisabled();
  expect(warning).toContain('permanently deletes your rides, FTP, weight, heart-rate zones, readiness history, weekly summaries and check-ins');
  await expect(ftpField).toHaveValue('');
  await expect(weight).toBeDisabled();
  await expect(weight).toHaveValue('');
  await expect(confirmed).toBeDisabled();
  await expect(confirmed).not.toBeChecked();
  await expect(page.getByText('To add your FTP or weight, first give consent under Privacy & data on this page.')).toBeVisible();

  await page.getByLabel('Display name').fill('New Name');
  await page.getByRole('button', {name: 'Save changes'}).click();
  await expect(page.getByText('Your profile has been saved.')).toBeVisible();
  expect(saves[0].name).toBe('New Name');
  for (const field of ['ftp', 'weight_kg', 'performance_data_confirmed']) expect(saves[0]).not.toHaveProperty(field);

  await page.getByRole('button', {name: 'Give consent'}).click();
  await expect(ftpField).toBeEnabled();
  await expect(ftpField).toHaveValue('250');
  await expect(weight).toHaveValue('75');
  await ftpField.fill('280');
  await page.getByRole('button', {name: 'Save changes'}).click();
  await expect.poll(() => saves.length).toBe(2);
  expect(saves[1]).toMatchObject({ftp: 280, consent_stamp: 'given-2'});   // the consent given on this page
  await expect(page.getByText('Your profile has been saved.')).toBeVisible();
 });
}

test('a page left open while consent was withdrawn and given again elsewhere cannot restore the old figures', async ({page}) => {
 const {saves, changeElsewhere} = await stubApp(page);
 await page.goto(`${baseURL}/profile`);
 await expect(page.getByLabel('FTP (watts)')).toHaveValue('262');
 changeElsewhere();
 await page.getByLabel('Display name').fill('New Name');
 await page.getByRole('button', {name: 'Save changes'}).click();
 await expect(page.getByText('Reload it and make your change again.')).toBeVisible();
 expect(saves[0]).toMatchObject({ftp: 262, consent_stamp: 'given-1'});
 await page.reload();
 await expect(page.getByLabel('FTP (watts)')).toHaveValue('250');
});

test('the form still drops the deleted figures when nothing can be read again afterwards', async ({page}) => {
 const {saves, failRereads} = await stubApp(page);
 page.on('dialog', dialog => dialog.accept());
 await page.goto(`${baseURL}/profile`);
 await expect(page.getByLabel('FTP (watts)')).toHaveValue('262');
 failRereads.on = true;
 await page.getByRole('button', {name: 'Withdraw consent'}).click();
 await expect(page.getByText('Consent withdrawn and the related data deleted.')).toBeVisible();
 for (const label of ['FTP (watts)', 'Weight (kg)']) {
  await expect(page.getByLabel(label)).toBeDisabled();
  await expect(page.getByLabel(label)).toHaveValue('');
 }
 await page.getByRole('button', {name: 'Save changes'}).click();
 await expect(page.getByText('Your profile has been saved.')).toBeVisible();
 for (const field of ['ftp', 'weight_kg', 'performance_data_confirmed']) expect(saves[0]).not.toHaveProperty(field);
});

test('ticks and numbers not saved before a withdrawal are gone when consent is given again', async ({page}) => {
 await stubApp(page, 262, false);
 page.on('dialog', dialog => dialog.accept());
 await page.goto(`${baseURL}/profile`);
 const confirmed = page.getByLabel('I confirm my FTP and weight reflect my current performance.');
 const threshold = page.getByLabel('Threshold heart rate (bpm, optional)');
 await confirmed.check();
 await threshold.fill('171');
 await page.getByRole('button', {name: 'Withdraw consent'}).click();
 await expect(confirmed).not.toBeChecked();
 await expect(threshold).toHaveValue('');
 await page.getByRole('button', {name: 'Give consent'}).click();
 await expect(confirmed).toBeEnabled();
 await expect(confirmed).not.toBeChecked();
});

test('a late answer from giving consent does not undo the withdrawal after it', async ({page}) => {
 const {held} = await stubApp(page);
 page.on('dialog', dialog => dialog.accept());
 await page.goto(`${baseURL}/profile`);
 const ftpField = page.getByLabel('FTP (watts)');
 await page.getByRole('button', {name: 'Withdraw consent'}).click();
 await expect(ftpField).toBeDisabled();
 held.next = true;
 await page.getByRole('button', {name: 'Give consent'}).click();
 await expect(ftpField).toBeEnabled();
 await expect.poll(() => held.release).toBeTruthy();
 await page.getByRole('button', {name: 'Withdraw consent'}).click();
 await expect(ftpField).toBeDisabled();
 const late = page.waitForResponse(response => response.url().endsWith('/auth/session/'));
 held.release!();
 await (await late).finished();
 await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 100)));   // let the page act on it
 await expect(ftpField).toBeDisabled();
 await expect(page.getByRole('button', {name: 'Give consent'})).toBeVisible();
});

test('sharing route maps while a save is on its way does not lose what was saved', async ({page}) => {
 const {heldSave} = await stubApp(page);
 await page.goto(`${baseURL}/profile`);
 const summary = page.locator('.profile-summary');
 heldSave.next = true;
 await page.getByLabel('FTP (watts)').fill('320');
 await page.getByRole('button', {name: 'Save changes'}).click();
 await expect.poll(() => heldSave.release).toBeTruthy();
 await page.getByRole('button', {name: 'Share my route maps with my coach'}).click();
 await expect(page.getByText('Your coaches can now see your route maps.')).toBeVisible();
 heldSave.release!();
 await expect(page.getByText('Your profile has been saved.')).toBeVisible();
 await expect(summary.getByText('5.00 W/kg · 320 W FTP')).toBeVisible();
});

test('changing the steps of a planned workout names the version they were read from', async ({page}) => {
 await stubApp(page);
 const today = new Date();
 const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
 const structure = {version: 1, steps: [{kind: 'work', label: 'Climb', instruction: '', duration: {type: 'time', seconds: 600}, target: {type: 'none'}, cadence: null, ramp: false}]};
 const workout = {id: 31, name: 'Hill ride', workout_type: 'Tempo', scheduled_date: date, duration_minutes: 10, target_intensity: 0.8, status: 'planned', notes: '', structure, content_version: 'v-31'};
 const edits: Record<string, unknown>[] = [];
 const json = (body: unknown) => ({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
 await page.route('http://localhost:8000/api/workouts/', route => route.fulfill(json([workout])));
 await page.route('http://localhost:8000/api/workouts/31/**', route => {
  if (route.request().method() !== 'PATCH') return route.fulfill(json({status: 'ready', workout: structure, ftp: null, issues: [], platforms: [], trainer_files: [], unavailable: []}));
  edits.push(route.request().postDataJSON());
  return route.fulfill(json({...workout, ...edits[0], content_version: 'v-32'}));
 });
 await page.goto(`${baseURL}/calendar`);
 await page.getByText('Hill ride').first().click();
 await page.getByRole('button', {name: 'Edit steps'}).click();
 await page.getByRole('button', {name: 'Save steps'}).click();
 await expect.poll(() => edits.length).toBe(1);
 expect(edits[0]).toEqual({structure, content_version: 'v-31'});
});

test('a new workout names the consent its form was opened under', async ({page}) => {
 const {created} = await stubApp(page);
 await page.goto(`${baseURL}/calendar`);
 await page.getByRole('button', {name: 'Schedule Workout'}).click();
 await page.locator('#sched-title').fill('Tempo');
 await page.locator('form:has(#sched-title) button[type=submit]:not([value=library])').click();
 await expect.poll(() => created.length).toBe(1);
 expect(created[0]).toMatchObject({name: 'Tempo', page_stamp: 'given-1'});
});

for (const [change, stamp] of [[true, 'given-1'], [false, 'given-2']] as const) {
test(`a form ${change ? 'whose steps were changed keeps the consent it was opened under' : 'left untouched takes the consent in force when it is opened again'}`, async ({page}) => {
 const {created} = await stubApp(page);
 page.on('dialog', dialog => dialog.accept());
 await page.goto(`${baseURL}/calendar`);
 const open = page.getByRole('button', {name: 'Schedule Workout'});
 await open.click();
 const form = page.locator('form:has(#sched-title)');
 if (change) await form.getByLabel('Name', {exact: true}).first().fill('Climb');
 await page.keyboard.press('Escape');
 // Withdrawn and given again in this same tab, so the draft is still there.
 await page.evaluate(() => { history.pushState({}, '', '/profile'); dispatchEvent(new PopStateEvent('popstate')); });
 await page.getByRole('button', {name: 'Withdraw consent'}).click();
 await page.getByRole('button', {name: 'Give consent'}).click();
 await expect(page.getByRole('button', {name: 'Withdraw consent'})).toBeVisible();
 await page.evaluate(() => { history.pushState({}, '', '/calendar'); dispatchEvent(new PopStateEvent('popstate')); });
 await open.click();
 await page.locator('#sched-title').fill('Climb');
 await form.locator('button[type=submit]:not([value=library])').click();
 await expect.poll(() => created.length).toBe(1);
 expect(created[0].page_stamp).toBe(stamp);
});
}

test('withdrawing names the consent the page was opened under, and route sharing goes with it @smoke', async ({page}) => {
 const {consentPosts} = await stubApp(page);
 page.on('dialog', dialog => dialog.accept());
 await page.goto(`${baseURL}/profile`);
 await expect(page.getByRole('button', {name: 'Share my route maps with my coach'})).toBeVisible();
 await page.getByRole('button', {name: 'Withdraw consent'}).click();
 await expect(page.getByText('Consent withdrawn and the related data deleted.')).toBeVisible();
 expect(consentPosts[0]).toEqual({consent: false, consent_stamp: 'given-1'});
 await expect(page.getByRole('button', {name: 'Share my route maps with my coach'})).toHaveCount(0);
 await expect(page.getByText('no consent')).toBeVisible();
});

test('a withdrawal from a page opened before consent changed is refused and the figures stay', async ({page}) => {
 const {changeElsewhere, consentPosts} = await stubApp(page);
 page.on('dialog', dialog => dialog.accept());
 await page.goto(`${baseURL}/profile`);
 const ftpField = page.getByLabel('FTP (watts)');
 await expect(ftpField).toHaveValue('262');
 changeElsewhere();
 await page.getByRole('button', {name: 'Withdraw consent'}).click();
 await expect(page.getByText('Out of date.')).toBeVisible();
 expect(consentPosts[0]).toEqual({consent: false, consent_stamp: 'given-1'});
 await expect(ftpField).toBeEnabled();
 await expect(ftpField).toHaveValue('262');
 await expect(page.getByRole('button', {name: 'Withdraw consent'})).toBeVisible();
 await expect(page.getByText('consent given')).toBeVisible();
});

test('a new threshold heart rate is sent with the consent the form was opened under @smoke', async ({page}) => {
 const {saves} = await stubApp(page);
 await page.goto(`${baseURL}/profile`);
 await page.getByLabel('Threshold heart rate (bpm, optional)').fill('171');
 await page.getByRole('button', {name: 'Save changes'}).click();
 await expect(page.getByText('Your profile has been saved.')).toBeVisible();
 expect(saves[0]).toMatchObject({threshold_hr: 171, consent_stamp: 'given-1', ftp: 262});
});

test('a structured preset is not scheduled as a copy of a plan, and one without steps still is @smoke', async ({page}) => {
 const {created} = await stubApp(page);
 const planStructure = {version: 1, steps: [{kind: 'work', label: 'Climb', instruction: '', duration: {type: 'time', seconds: 600}, target: {type: 'none'}, cadence: null, ramp: false}]};
 const presetStructure = {version: 1, steps: [{kind: 'work', label: 'Spin', instruction: '', duration: {type: 'time', seconds: 2400}, target: {type: 'none'}, cadence: null, ramp: false}]};
 const saved = {id: 9, name: 'Plan copy', workout_type: 'Tempo', duration_minutes: 50, target_intensity: 0.8, notes: '220 W', structure: planStructure, from_plan: true, consent_stamp: 'old-plan'};
 await page.route('http://localhost:8000/api/workout-templates/', route => route.fulfill({json: [
  {id: 4, title: 'Easy spin', workout_type: 'Endurance', duration_minutes: 40, target_intensity: 0.6, notes: 'Easy', structure: presetStructure},
  {id: 5, title: 'Notes only', workout_type: 'Endurance', duration_minutes: 30, target_intensity: 0.55, notes: 'Keep it easy'},
 ]}));
 await page.route('http://localhost:8000/api/workout-library/', route => route.fulfill({json: [saved]}));
 await page.goto(`${baseURL}/calendar`);
 const open = page.getByRole('button', {name: 'Schedule Workout'});
 await open.click();
 const dialog = page.getByRole('dialog', {name: 'Schedule Structured Workout'});
 await dialog.getByRole('button', {name: 'Load from my library'}).click();
 await dialog.getByRole('button', {name: /Plan copy/}).click();
 await dialog.getByRole('combobox', {name: 'Workout preset', exact: true}).selectOption('4');
 await dialog.getByRole('button', {name: 'Save Structured Workout'}).click();
 await expect(dialog).toBeHidden();
 expect(created[0]).toMatchObject({name: 'Easy spin', from_plan: false, consent_stamp: null});

 await open.click();
 await dialog.getByRole('button', {name: 'Load from my library'}).click();
 await dialog.getByRole('button', {name: /Plan copy/}).click();
 await dialog.getByRole('combobox', {name: 'Workout preset', exact: true}).selectOption('5');
 await dialog.getByRole('button', {name: 'Save Structured Workout'}).click();
 await expect(dialog).toBeHidden();
 expect(created[1]).toMatchObject({name: 'Notes only', from_plan: true, consent_stamp: 'old-plan'});
});
