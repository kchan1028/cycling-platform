// @covers frontend/src/pages/AdminRules.tsx
// @covers frontend/src/pages/adminRules.css
// @covers frontend/src/api/analysisRules.ts
// @covers frontend/src/utils/analysisRulesDoc.ts
// @covers frontend/src/routes/AppRoutes.tsx
// @covers frontend/src/components/layout/Sidebar.tsx
// @covers frontend/vite.config.ts
// @covers docs/analysis-rules.md
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

// The confirmation date is shown in the browser's locale and time zone.
test.use({locale: 'en-US', timezoneId: 'America/Los_Angeles'});

const frontendDir = path.resolve(process.cwd(), 'frontend');
const athlete = (role: string) => ({id: 1, name: 'The owner', ftp: 280, weight_kg: 72, weekly_hours: 10, primary_goal: 'Criterium', role});
const KEYS = ['power_profile', 'ramp_band', 'limiter_sessions', 'suggested_goal', 'polarization', 'rpe_drift',
 'aerobic_progress', 'variability', 'block_response', 'durability_retention', 'repeatability', 'power_at_heart_rate', 'fueling_fade', 'pedal_quadrants', 'ride_environment', 'drag_test', 'interval_execution'];

type Rule = {key: string; values: {name: string; value: string}[]; fingerprint: string; confirmed: boolean;
 confirmation: {id: number; by: string; at: string; current: boolean} | null};

function rules(): Rule[] {
 return KEYS.map(key => ({key, values: key === 'ramp_band' ? [{name: 'RAMP_BAND_LOW', value: '3'}, {name: 'RAMP_BAND_HIGH', value: '7'}] : [],
  fingerprint: `${key}-now`, confirmed: false, confirmation: null}));
}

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
 const child = spawn(process.execPath, [
  path.join(frontendDir, 'node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', String(port), '--strictPort',
 ], {cwd: frontendDir, stdio: ['ignore', 'pipe', 'pipe'], env: {...process.env, BROWSER: 'none'}});
 child.stdout?.on('data', chunk => { log += chunk; });
 child.stderr?.on('data', chunk => { log += chunk; });
 const deadline = Date.now() + 20_000;
 while (Date.now() < deadline) {
  if (child.exitCode != null) throw new Error(`Vite exited early\n${log}`);
  try {
   if ((await fetch(url)).ok) { devServer = child; baseURL = url; return; }
  } catch { /* not accepting connections yet */ }
  await new Promise(resolve => setTimeout(resolve, 200));
 }
 child.kill('SIGTERM');
 throw new Error(`Vite did not start\n${log}`);
}

async function install(page: Page, {role = 'admin', list = rules(), refuse = false} = {}) {
 const sent: {method: string; path: string; body: unknown}[] = [];
 await page.route('http://localhost:8000/**', async route => {
  const request = route.request();
  const url = new URL(request.url());
  const json = (body: unknown, status = 200) => route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body)});
  if (url.pathname.endsWith('/auth/session/')) return json({user: {email: 'owner@example.com', username: 'owner', email_verified: true}, csrf_token: 'test'});
  if (url.pathname.endsWith('/dashboard/')) {
   return json({athlete: athlete(role), state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
    recommendation: {workout: {name: 'Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
    upcoming: [], announcements: []});
  }
  if (url.pathname.endsWith('/admin/rules/')) return role === 'admin' ? json({rules: list}) : json({detail: 'Only admin accounts can review the analysis rules.'}, 403);
  const confirming = url.pathname.match(/\/admin\/rules\/(\w+)\/confirmation\/$/);
  if (confirming) {
   sent.push({method: request.method(), path: url.pathname, body: request.postDataJSON()});
   if (refuse) return json({detail: "This rule's values have changed since the page loaded. Reload to see them."}, 409);
   const rule = list.find(item => item.key === confirming[1])!;
   const changed = request.method() === 'DELETE' ? {...rule, confirmed: false, confirmation: null}
    : {...rule, confirmed: true, confirmation: {id: 41, by: 'The owner', at: '2026-12-17T18:00:00Z', current: true}};
   list = list.map(item => item.key === changed.key ? changed : item);
   return json(changed);
  }
  if (url.pathname.includes('/strava/status/')) return json({connected: false});
  if (url.pathname.includes('/garmin/status/')) return json({configured: false, connected: false});
  return json([]);
 });
 return sent;
}

test.beforeAll(async () => { await startVite(); });
test.afterAll(() => { devServer?.kill('SIGTERM'); });

test('the owner reads every rule in the doc’s words and confirms one, then withdraws it, on a 360 px phone @smoke', async ({page}) => {
 await page.setViewportSize({width: 360, height: 800});
 const sent = await install(page);
 await page.goto(baseURL + '/admin/rules');
 await expect(page.getByRole('heading', {level: 1, name: 'Analysis rules'})).toBeVisible();
 const overview = page.getByRole('table');
 await expect(overview.getByRole('row')).toHaveCount(KEYS.length + 1);
 await expect(overview.getByRole('rowheader', {name: 'Fitness ramp band'})).toBeVisible();
 await expect(overview.getByRole('rowheader', {name: 'Variability Index over time'})).toBeVisible();
 await expect(overview.getByRole('row', {name: /Interval execution/})).toContainText('Working estimate');
 const variability = page.getByRole('region', {name: 'Variability Index over time'});
 await expect(variability).toContainText('STEADY_INTENSITY_BAND');
 await expect(variability).toContainText('Changing it clears the confirmation of both rules.');
 await expect(page.getByRole('region', {name: 'Aerobic progress'})).toContainText('STEADY_INTENSITY_BAND');
 await expect(page.getByRole('region', {name: 'Aerobic progress'})).not.toContainText('clears the confirmation of both rules');
 await expect(overview.getByRole('rowheader', {name: 'Power at the same heart rate'})).toBeVisible();
 const heartRate = page.getByRole('region', {name: 'Power at the same heart rate'});
 await expect(heartRate).toContainText('Working estimate: not confirmed yet.');
 await expect(heartRate).toContainText('135 to 144');
 await expect(heartRate).toContainText('while heart rate is still rising');
 await expect(overview.getByRole('rowheader', {name: 'Heat and altitude'})).toBeVisible();
 const heat = page.getByRole('region', {name: 'Heat and altitude'});
 await expect(heat).toContainText('ENVIRONMENT_DAYS');
 await expect(heat).toContainText('365 days');
 await expect(heat).toContainText('ENVIRONMENT_MIN_MINUTES');
 await expect(heat).toContainText('10 minutes');
 await expect(heat).toContainText('ENVIRONMENT_MIN_RIDES_PER_SIDE');
 await expect(heat).toContainText('5 rides');
 await expect(heat).toContainText('ENVIRONMENT_MIN_TEMPERATURE_GAP');
 await expect(heat).toContainText('5 °C');
 await expect(heat).toContainText('ENVIRONMENT_MIN_ALTITUDE_GAP');
 await expect(heat).toContainText('300 m');
 await expect(heat).toContainText('ENVIRONMENT_CHANGE_PCT');
 await expect(heat).toContainText('3%');
 await expect(heat).toContainText('A difference this large between the sides is named');

 const ramp = page.getByRole('region', {name: 'Fitness ramp band'});
 await expect(ramp).toContainText('Working estimate: not confirmed yet.');
 await expect(ramp).toContainText('+3 a week');
 await expect(ramp).toContainText('The top of the band. A week that raises fitness by more is a steep ramp');
 await expect(ramp.getByText('In code:').first()).toContainText('3');
 await ramp.getByRole('button', {name: 'Confirm these values'}).click();
 await expect(ramp).toContainText('Confirmed by The owner on Dec 17, 2026.');
 await expect(overview.getByRole('row', {name: /Fitness ramp band/})).toContainText('Confirmed');
 expect(sent).toEqual([{method: 'POST', path: '/api/admin/rules/ramp_band/confirmation/', body: {fingerprint: 'ramp_band-now'}}]);

 await ramp.getByRole('button', {name: 'Withdraw confirmation'}).click();
 await expect(ramp).toContainText('Working estimate: not confirmed yet.');
 expect(sent[1]).toEqual({method: 'DELETE', path: '/api/admin/rules/ramp_band/confirmation/', body: {id: 41}});

 const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
 expect(overflow).toBeLessThanOrEqual(0);
});

test('the rules table can be focused so the keyboard can scroll it sideways @smoke', async ({page}) => {
 await page.setViewportSize({width: 360, height: 800});
 await install(page);
 await page.goto(baseURL + '/admin/rules');
 const region = page.getByRole('region', {name: 'Rules table'});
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
});

test('a confirmation of values that have since changed asks for the new values, and a refused confirm says why', async ({page}) => {
 const list = rules().map(rule => rule.key === 'repeatability'
  ? {...rule, confirmation: {id: 40, by: 'The owner', at: '2026-12-01T18:00:00Z', current: false}} : rule);
 await install(page, {list, refuse: true});
 await page.goto(baseURL + '/admin/rules');
 const section = page.getByRole('region', {name: 'Repeatability and time to exhaustion'});
 await expect(section).toContainText('but a value has changed since');
 await expect(section.getByRole('button', {name: 'Withdraw confirmation'})).toBeVisible();
 await section.getByRole('button', {name: 'Confirm the new values'}).click();
 await expect(section.getByRole('alert')).toHaveText("This rule's values have changed since the page loaded. Reload to see them.");
});

test('a value in code the doc does not describe is shown, and the rule cannot be confirmed', async ({page}) => {
 const list = rules().map(rule => rule.key === 'ramp_band'
  ? {...rule, values: [...rule.values, {name: 'RAMP_BAND_NEW', value: '5'}]} : rule);
 await install(page, {list});
 await page.goto(baseURL + '/admin/rules');
 const ramp = page.getByRole('region', {name: 'Fitness ramp band'});
 await expect(ramp.getByText('RAMP_BAND_NEW', {exact: true})).toBeVisible();
 await expect(ramp).toContainText('RAMP_BAND_NEW isn’t described in docs/analysis-rules.md yet');
 await expect(ramp.getByRole('button', {name: 'Confirm these values'})).toBeDisabled();
});

test('the torque and cadence rule shows how the usual cadence is chosen', async ({page}) => {
 await install(page);
 await page.goto(baseURL + '/admin/rules');
 const section = page.getByRole('region', {name: 'Torque and cadence'});
 await expect(section.getByText('QUADRANT_CADENCE_DAYS', {exact: true})).toBeVisible();
 await expect(section).toContainText('90 days');
 await expect(section).toContainText('The usual cadence is the middle value, by time, of all pedalling');
 await expect(section.getByText('QUADRANT_CADENCE_MIN_RIDES', {exact: true})).toBeVisible();
 await expect(section).toContainText('5 rides');
 await expect(section).toContainText('a ride is never judged only against itself');
 await expect(page.getByRole('rowheader', {name: 'Torque and cadence'})).toBeVisible();
 await expect(section.getByRole('button', {name: 'Confirm these values'})).toBeEnabled();
});

test('the drag test rule shows how straight a pass must be @smoke', async ({page}) => {
 await install(page);
 await page.goto(baseURL + '/admin/rules');
 const section = page.getByRole('region', {name: 'Out-and-back drag test'});
 await expect(section.getByText('DRAG_MIN_STRAIGHT_SHARE', {exact: true})).toBeVisible();
 await expect(section).toContainText('80%');
 await expect(section).toContainText('How straight each pass must be: the distance between its ends, as a share of its length.');
 await expect(section).toContainText('A steady bend of about 130° in all is the most this allows.');
 await expect(section).toContainText('in a 4 m/s wind, a side wind alone can put a straight road up to 8% out, and at this limit the bends can add 3 points more.');
 await expect(section).toContainText('In a 1 m/s wind it is under 1% in all.');
 await expect(section).toContainText('Positions compared were ridden on the same road and day, so they share most of that error.');
 await expect(section.getByRole('button', {name: 'Confirm these values'})).toBeEnabled();
});

test('only admin accounts get the page and its link', async ({page}) => {
 await install(page);
 await page.goto(baseURL + '/today');
 await expect(page.getByRole('link', {name: 'Analysis rules'})).toBeVisible();
 await page.unrouteAll({behavior: 'ignoreErrors'});
 await install(page, {role: 'coach'});
 await page.goto(baseURL + '/admin/rules');
 // The coach's account has loaded (their own link shows), and there's no admin link or page.
 await expect(page.getByRole('link', {name: 'My Athletes'})).toBeVisible();
 await expect(page.getByRole('link', {name: 'Background jobs'})).toHaveCount(0);
 await expect(page.getByRole('link', {name: 'Analysis rules'})).toHaveCount(0);
 await expect(page.getByRole('heading', {name: 'Analysis rules'})).toHaveCount(0);
});
