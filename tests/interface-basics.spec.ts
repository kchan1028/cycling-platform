// @covers frontend/src/styles.css
// @covers frontend/src/pages/PageNotFound.tsx
// @covers frontend/src/components/LoadProblem.tsx
// @covers frontend/src/pages/Climbs.tsx
// @covers frontend/src/pages/Benchmarks.tsx
// @covers frontend/src/pages/MonthlyRecap.tsx
// @covers frontend/src/routes/AppRoutes.tsx
// @covers frontend/src/utils/calendarDates.ts
// @covers frontend/src/utils/weight.ts
// @covers frontend/src/components/PrivacyPanel.tsx
// @covers frontend/src/pages/RideAnalysis.tsx
// @covers frontend/src/pages/Lab.tsx
// @covers frontend/src/pages/Profile.tsx
// @covers frontend/src/pages/AdminJobs.tsx
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const frontendDir = path.resolve(process.cwd(), 'frontend');
const signedInUser = {email: 'a.rider.with.a.long.address@example.com', username: 'rider', email_verified: true, health_consent: false};
const athlete = {id: 7, name: 'Sam Rider', ftp: 241, weight_kg: 70, weight_unit: 'kg', distance_unit: 'km', timezone: 'UTC',
 weekly_hours: 8, primary_goal: 'Gran fondo', role: 'athlete', gender: '', performance_data_confirmed: true, home_location: ''};
const dashboard = {
 athlete, state: {readiness: 64, acute_load: 41, chronic_load: 37, form: -4},
 recommendation: {workout: {name: 'Tempo builder', workout_type: 'Tempo', duration_minutes: 60, target_intensity: 0.8, notes: ''}, reasons: []},
 upcoming: [], announcements: [],
};

let devServer: ChildProcess | undefined;
let baseURL = '';

function freePort(): Promise<number> {
 return new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
   const address = server.address();
   if (!address || typeof address === 'string') { server.close(); reject(new Error('No port')); return; }
   const {port} = address;
   server.close(error => error ? reject(error) : resolve(port));
  });
 });
}

async function startVite(): Promise<void> {
 const port = await freePort();
 const url = `http://127.0.0.1:${port}`;
 let log = '';
 const child = spawn(process.execPath, [path.join(frontendDir, 'node_modules/vite/bin/vite.js'),
  '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
 {cwd: frontendDir, stdio: ['ignore', 'pipe', 'pipe'], env: {...process.env, BROWSER: 'none'}});
 child.stdout?.on('data', chunk => { log += chunk; });
 child.stderr?.on('data', chunk => { log += chunk; });
 const deadline = Date.now() + 20_000;
 while (Date.now() < deadline) {
  if (child.exitCode != null) throw new Error(`Vite exited early\n${log}`);
  try {
   if ((await fetch(url)).ok) { devServer = child; baseURL = url; return; }
  } catch {
   // Not accepting connections yet.
  }
  await new Promise(resolve => setTimeout(resolve, 200));
 }
 child.kill('SIGTERM');
 throw new Error(`Vite did not start\n${log}`);
}

// `refusals` answers a path with an error; everything else loads. Editing FTP or weight needs `consent`.
async function stub(page: Page, refusals: Record<string, {status: number; detail: string}> = {}, role = athlete.role, consent = false) {
 const who = {...athlete, role};
 const home = {...dashboard, athlete: who};
 const saved: Record<string, unknown>[] = [];
 await page.route('http://localhost:8000/**', async route => {
  const {pathname} = new URL(route.request().url());
  // The training data endpoints aren't stubbed one by one: pages show their own error for them.
  const refusal = refusals[pathname] ?? (pathname.startsWith('/api/performance/') ? {status: 500, detail: 'Not stubbed'} : undefined);
  if (refusal) {
   await route.fulfill({status: refusal.status, contentType: 'application/json', body: JSON.stringify({detail: refusal.detail})});
   return;
  }
  if (route.request().method() === 'PATCH') saved.push(route.request().postDataJSON());
  const body = pathname.includes('/auth/session/') ? {user: {...signedInUser, health_consent: consent}, csrf_token: 'test'}
   : pathname === '/api/dashboard/' ? home
   : pathname.includes('/notifications/') ? {health_consent: false}
   : pathname.includes('/my-coaches/') ? {invitations: [], coaches: []}
   : pathname.includes('/messages/') ? {threads: [], announcements_unread: 0, can_announce: false}
   : pathname === '/api/athletes/' ? [who]
   : pathname === '/api/athletes/7/' ? who
   : pathname === '/api/account/' ? signedInUser
   : pathname === '/api/account/timezones/' ? ['UTC']
   : pathname.includes('/strava/status/') ? {connected: false}
   : [];
  await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
 });
 return saved;
}

test.beforeAll(async () => { await startVite(); });
test.afterAll(() => { devServer?.kill('SIGTERM'); });

test('an address with no page explains itself inside the app @smoke', async ({page}) => {
 await stub(page);
 for (const address of ['/not-a-page', '/admin/announcements', '/admin/jobs']) {
  await page.goto(baseURL + address);
  await expect(page.getByRole('heading', {name: 'Page not found'})).toBeVisible();
 }
 // Links without their own colour are light blue on the dark page, not the browser's dark blue.
 const link = page.getByRole('link', {name: 'Go to Today'});
 await expect(link).toHaveCSS('color', 'rgb(142, 203, 255)');
 await link.click();
 await expect(page).toHaveURL(/\/today$/);
});

test('the phone Menu button leaves the account bar readable and Log out tappable @smoke', async ({page}) => {
 await stub(page);
 for (const width of [320, 360, 390, 768]) {
  await page.setViewportSize({width, height: 740});
  await page.goto(baseURL + '/not-a-page');
  const menu = (await page.getByRole('button', {name: 'Menu'}).boundingBox())!;
  for (const item of [page.getByText(signedInUser.email), page.getByRole('button', {name: 'Log out'}), page.getByRole('link', {name: 'My profile'})]) {
   const box = (await item.first().boundingBox())!;
   const apart = box.x + box.width <= menu.x || box.x >= menu.x + menu.width || box.y >= menu.y + menu.height || box.y + box.height <= menu.y;
   expect(apart, `${width}px: ${await item.first().textContent()}`).toBe(true);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
 }
});

const consentPages = [
 ['/performance/climbs', '/api/climbs/', 'Turn on training data consent in My profile to see your climbs.'],
 ['/performance/benchmarks', '/api/benchmarks/', 'Turn on training data consent in My profile to see your benchmarks.'],
 ['/performance/recap', '/api/performance/monthly-recap/', 'Turn on training data consent in My profile to see your monthly recap.'],
];
for (const [address, api, detail] of consentPages) {
 test(`${address} links to consent instead of a retry that can't work`, async ({page}) => {
  await stub(page, {[api]: {status: 403, detail}});
  await page.goto(baseURL + address);
  await expect(page.getByRole('alert')).toHaveText(detail);
  await expect(page.getByRole('button', {name: 'Try again'})).toHaveCount(0);
  await page.getByRole('link', {name: 'Open consent settings in My profile'}).click();
  await expect(page.getByRole('button', {name: 'Give consent'})).toBeInViewport();
 });
}

test('a load that failed for another reason still offers a retry', async ({page}) => {
 await stub(page, {'/api/climbs/': {status: 500, detail: 'Server error'}});
 await page.goto(baseURL + '/performance/climbs');
 await expect(page.getByRole('button', {name: 'Try again'})).toBeVisible();
 await expect(page.getByRole('link', {name: 'Open consent settings in My profile'})).toHaveCount(0);
});

test.describe('climb dates west of UTC', () => {
 test.use({timezoneId: 'America/Los_Angeles', locale: 'en-US'});

 test('retry restores the best and latest ride dates in the list and detail @smoke', async ({page}) => {
  await stub(page, {'/api/climbs/': {status: 500, detail: 'Server error'}});
  await page.goto(baseURL + '/performance/climbs');
  await expect(page.getByRole('alert')).toBeVisible();

  const best = {id: 1, ride_id: 11, ride_name: 'Hill repeats', date: '2026-12-06', seconds: 600,
   avg_power: null, watts_per_kg: null, vam: 900, start_seconds: 0, end_seconds: 600};
  const latest = {...best, id: 2, ride_id: 12, ride_name: 'Sunday loop', date: '2027-01-03', seconds: 675, end_seconds: 675, vam: 800};
  const climb = {id: 4, distance_m: 2500, gain_m: 150, avg_grade: 6, efforts: 2, best, latest, change: {seconds: 75, avg_power: null}};
  await page.route('**/api/climbs/', route => route.fulfill({json: {climbs: [climb]}}));
  await page.route('**/api/climbs/4/', route => route.fulfill({json: {climb, efforts: [latest, best]}}));
  await page.getByRole('button', {name: 'Try again'}).click();
  await expect(page.getByText(/Best .* on Dec 6, 2026 · Latest .* on Jan 3, 2027/)).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByRole('heading', {level: 2, name: /150 m/}).getByRole('link').click();
  const efforts = page.getByRole('listitem');
  await expect(efforts.filter({hasText: 'Hill repeats'})).toContainText('Dec 6, 2026');
  await expect(efforts.filter({hasText: 'Sunday loop'})).toContainText('Jan 3, 2027');
 });
});

test('a ride that is gone says so in plain words, without a retry', async ({page}) => {
 await stub(page, {'/api/activities/999/': {status: 404, detail: 'No Activity matches the given query.'}});
 await page.goto(baseURL + '/activities/999');
 await expect(page.getByRole('alert')).toHaveText('We couldn’t find this ride. It may have been deleted, or the link may be wrong.');
 await expect(page.getByRole('button', {name: 'Try again'})).toHaveCount(0);
});

test('every Lab simulator slider has a name', async ({page}) => {
 await stub(page);
 await page.goto(baseURL + '/lab');
 for (const name of ['FTP (Threshold Power)', 'Athlete Weight', 'Weekly Training Availability', 'Ride Duration', 'Average / Normalized Power']) {
  await expect(page.getByRole('slider', {name})).toBeVisible();
 }
});

test('Profile refuses a weight no rider has', async ({page}) => {
 const saved = await stub(page, {}, athlete.role, true);
 await page.goto(baseURL + '/profile');
 const weight = page.getByLabel('Weight (kg)');
 await weight.fill('5');
 await page.getByRole('button', {name: 'Save changes'}).click();
 expect(await weight.evaluate((input: HTMLInputElement) => input.validity.rangeUnderflow)).toBe(true);
 expect(saved).toHaveLength(0);
 await weight.fill('400');
 await page.getByRole('button', {name: 'Save changes'}).click();
 expect(await weight.evaluate((input: HTMLInputElement) => input.validity.rangeOverflow)).toBe(true);
 expect(saved).toHaveLength(0);
 await weight.fill('62.5');
 await page.getByRole('button', {name: 'Save changes'}).click();
 await expect.poll(() => saved.length).toBe(1);
 expect(saved[0]).toMatchObject({weight_kg: 62.5});
});

test('Profile saves the rounded upper limit in pounds as exactly 300 kg @smoke', async ({page}) => {
 const saved = await stub(page, {}, athlete.role, true);
 await page.goto(baseURL + '/profile');
 await page.getByLabel('Weight units').selectOption('lb');
 const weight = page.getByLabel('Weight (lb)');
 const save = page.getByRole('button', {name: 'Save changes'});
 await weight.fill('661.40');
 await save.click();
 expect(await weight.evaluate((input: HTMLInputElement) => input.validity.rangeOverflow)).toBe(true);
 expect(saved).toHaveLength(0);
 // 661.39 lb converts to just over 300 kg before the profile clamps it.
 await weight.fill('661.39');
 await save.click();
 await expect.poll(() => saved.length).toBe(1);
 expect(saved[0]).toMatchObject({weight_unit: 'lb', weight_kg: 300});
});

for (const unit of ['kg', 'lb'] as const) {
 test(`a weight in ${unit} saved before the limits doesn't block other profile changes`, async ({page}) => {
  const saved = await stub(page, {}, athlete.role, true);
  await page.route('http://localhost:8000/api/athletes/', route => route.fulfill({json: [{...athlete, weight_kg: 20, weight_unit: unit}]}));
  await page.goto(baseURL + '/profile');
  const weight = page.getByLabel(`Weight (${unit})`);
  // A new weight outside the limits is still refused; the saved one left alone is not.
  const original = await weight.inputValue();
  await weight.fill('5');
  await page.getByRole('button', {name: 'Save changes'}).click();
  expect(await weight.evaluate((input: HTMLInputElement) => input.validity.rangeUnderflow)).toBe(true);
  expect(saved).toHaveLength(0);
  await page.reload();
  await expect(weight).toHaveValue(original);
  await page.getByLabel('Primary goal').fill('Hill climb');
  await page.getByRole('button', {name: 'Save changes'}).click();
  await expect.poll(() => saved.length).toBe(1);
  expect(saved[0]).toMatchObject({weight_kg: 20, primary_goal: 'Hill climb'});
 });
}

test('an admin can focus the jobs tables to scroll them sideways @smoke', async ({page}) => {
 await page.setViewportSize({width: 360, height: 800});
 await stub(page, {}, 'admin');
 await page.route(/\/api\/admin\/jobs/, route => route.fulfill({json: {
  owner_email_set: true,
  keep_runs_days: 30,
  jobs: [{
   name: 'plan_week', command: 'plan_week', schedule: 'Every day at 08:00', why: 'Builds the next training week',
   enabled: true, last_run: null, last_success: null, last_failure: null,
   running: false, cut_off: false, never_run: true, overdue: false, next_run_at: '2026-12-27T08:00:00Z',
  }],
  runs: [{
   id: 1, job: 'plan_week', started_at: '2026-12-26T08:00:00Z', finished_at: '2026-12-26T08:01:00Z',
   outcome: 'succeeded', output: 'ok', error: '', alerted: false,
  }],
 }}));
 await page.goto(baseURL + '/admin/jobs');
 await expect(page.getByRole('heading', {name: 'Background jobs'})).toBeVisible();
 for (const name of ['Jobs table', 'Recent runs table']) {
  const region = page.getByRole('region', {name});
  await expect(region.getByRole('table')).toBeVisible();
  expect(await region.evaluate(el => el.scrollWidth - el.clientWidth)).toBeGreaterThan(0);
  // Step off and Tab back on, so the region is proved to be in the keyboard order.
  await region.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(region).not.toBeFocused();
  await page.keyboard.press('Tab');
  await expect(region).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => region.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
 }
});
