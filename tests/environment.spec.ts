// @covers frontend/src/components/EnvironmentComparison.tsx
// @covers frontend/src/components/RideScatter.tsx
// @covers frontend/src/components/rideScatter.css
// @covers frontend/src/utils/environment.ts
// @covers frontend/src/api/performance.ts
// @covers frontend/src/pages/Lab.tsx
// @covers backend/training/services/ride_environment.py
// @covers backend/training/views/ride_environment.py
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import {emptyPowerProfile} from './support/emptyPowerProfile';

const frontendDir = path.resolve(process.cwd(), 'frontend');
const athlete = {id: 7, name: 'Demo Athlete', ftp: 280, weight_kg: 72, weekly_hours: 10, primary_goal: 'Criterium', role: 'athlete'};

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
const ride = (id: number, temperature: number | null, altitude: number | null, watts: number | null, efficiency: number | null = null) =>
 ({id, name: `Ride ${id}`, date: daysAgo(120 - id), temperature, altitude, watts, efficiency});

const comparison = {
 today: daysAgo(0), considered: 15, indoor: 4, band: {low: 135, high: 144},
 rides: [
  ...[8, 9, 10, 11, 12].map((temperature, index) => ride(index + 1, temperature, 90 + index * 10, 160 + index)),
  ...[24, 25, 26, 27, 28].map((temperature, index) => ride(index + 11, temperature, 120, 150 + index)),
  {...ride(21, null, 310, null, 1.24), name: 'A steady ride along the coast with a name that has to wrap on a phone'},
 ],
 patterns: {
  temperature: {
   watts: {status: 'lower', rides: 10, split: 24, change_pct: -6.2, more: {rides: 5, average: 152}, less: {rides: 5, average: 162}},
   efficiency: {status: 'too_few', rides: 0},
  },
  altitude: {watts: {status: 'too_alike', rides: 10}, efficiency: {status: 'too_few', rides: 1}},
 },
 left_out: [{reason: 'waiting', count: 3}, {reason: 'no_steady_time', count: 1}],
 rules: {days: 365, min_minutes: 10, per_side: 5, temperature_gap: 5, altitude_gap: 300, change_pct: 3, confirmed: false},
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

async function install(page: Page, {failFirst = false, reply = comparison as unknown, consent = true} = {}) {
 const requests: string[] = [];
 let failed = false;
 await page.route('http://localhost:8000/**', async route => {
  const url = new URL(route.request().url());
  const json = (body: unknown, status = 200) => route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body)});
  if (url.pathname.endsWith('/auth/session/')) return json({user: {email: 'rider@example.com', username: 'rider', email_verified: true}, csrf_token: 'test'});
  if (url.pathname.endsWith('/performance/environment/')) {
   requests.push(url.pathname);
   if (failFirst && !failed) { failed = true; return json({detail: 'The service is down.'}, 503); }
   if (!consent) return json({detail: 'Turn on training data consent in My profile first.'}, 403);
   return json(reply);
  }
  if (url.pathname.includes('/power-profile/')) return json(emptyPowerProfile);
  if (url.pathname.endsWith('/dashboard/')) return json({athlete, state: {}, recommendation: null, upcoming: [], announcements: []});
  if (url.pathname.includes('/strava/status/')) return json({connected: false});
  if (url.pathname.includes('/garmin/status/')) return json({configured: false, connected: false});
  if (url.pathname.includes('/performance/')) return json({detail: 'not needed'}, 503);
  return json([]);
 });
 return requests;
}

test.beforeAll(async () => { await startVite(); });
test.afterAll(() => { devServer?.kill('SIGTERM'); });

const cardOf = (page: Page) => page.getByRole('article', {name: 'Heat/altitude', exact: true});

test('Lab compares warmer and cooler rides at the same heart rate, with a link and a table row per ride, on a 360 px phone @smoke', async ({page}) => {
 await page.setViewportSize({width: 360, height: 800});
 const requests = await install(page);
 await page.goto(baseURL + '/lab');
 const card = cardOf(page);
 await expect(card.getByRole('heading', {level: 4})).toHaveText('Power at 135–144 bpm: 152 W at 24 °C or more, 162 W on cooler rides');
 await expect(card).toContainText('Is your power different at the same heart rate on warmer or higher rides?');
 expect(requests).toEqual(['/api/performance/environment/']);
 await expect(card).toContainText('11 of 15 outdoor rides in the last 365 days can be compared.');
 await expect(card).toContainText('A pattern, not a cause.');
 await expect(card).toContainText('Left out: not worked out yet (3), too little steady time (1), indoor (4).');

 const temperature = card.getByRole('region', {name: 'Temperature'});
 await expect(temperature).toContainText('From 5 rides at 24 °C or more and 5 cooler. That is 6.2% lower.');
 await expect(temperature).toContainText('Efficiency Factor on steady rides: too few rides to compare yet');
 // A measure without rides has no empty chart.
 await expect(temperature.locator('svg.ride-scatter')).toHaveCount(1);
 await expect(temperature.locator('svg.ride-scatter').getByRole('link')).toHaveCount(10);
 const altitude = card.getByRole('region', {name: 'Altitude'});
 await expect(altitude).toContainText('Power at 135–144 bpm: your rides were at much the same altitude');
 await expect(altitude).toContainText('1 ride so far. A comparison needs at least 10: 5 higher and 5 lower.');
 await expect(altitude.locator('svg.ride-scatter')).toHaveCount(2);

 await card.getByText('View compared rides (11)').click();
 const rows = card.getByRole('table').getByRole('row');
 await expect(rows).toHaveCount(12);
 await expect(rows.nth(1).getByRole('cell').nth(1)).toHaveText('Not recorded');
 await expect(rows.nth(1).getByRole('cell').nth(3)).toHaveText('Not available');
 await expect(rows.nth(1).getByRole('cell').nth(4)).toHaveText('1.24');
 await expect(rows.nth(2).getByRole('cell').nth(4)).toHaveText('Not a steady ride');
 await expect(card.getByRole('table').locator('caption')).toHaveText('Compared rides, newest first');

 await card.getByText('How this is worked out').click();
 await expect(card).toContainText('Working estimate: the app’s own values, not a published standard.');
 await expect(card).toContainText('Indoor rides are left out');
 await expect(card).toContainText('at least 5 °C or 300 m apart. A difference under 3% is called about the same.');

 const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
 expect(overflow).toBeLessThanOrEqual(0);
 await temperature.getByRole('link', {name: /^Ride 1, .*: 8 °C, 160 W$/}).focus();
 await page.keyboard.press('Enter');
 await expect(page).toHaveURL(/\/activities\/1$/);
});

test('dots show their group by shape, and rides with the same values stay apart', async ({page}) => {
 // Eight cooler rides a hair from the split, and eight alike at the end of the axis.
 const rides = [...Array(8).fill(19), ...Array(8).fill(20)].map((temperature, index) => ride(index + 1, temperature, 100, 160));
 const pattern = {status: 'same', rides: 16, split: 20, change_pct: 0, more: {rides: 8, average: 160}, less: {rides: 8, average: 160}};
 await install(page, {reply: {...comparison, rides, patterns: {...comparison.patterns, temperature: {...comparison.patterns.temperature, watts: pattern}}}});
 await page.goto(baseURL + '/lab');
 const temperature = cardOf(page).getByRole('region', {name: 'Temperature'});
 await expect(temperature.getByRole('list', {name: 'Chart key'}).getByRole('listitem')).toHaveText(['20 °C or more', 'Cooler']);
 const dots = await temperature.locator('svg.ride-scatter .ride-scatter-point').evaluateAll(nodes =>
  nodes.map(node => ({x: Number(node.getAttribute('cx')), y: Number(node.getAttribute('cy')), filled: node.getAttribute('fill') === node.getAttribute('stroke')})));
 expect(dots.map(dot => dot.filled)).toEqual([...Array(8).fill(false), ...Array(8).fill(true)]);
 dots.forEach((dot, index) => dots.slice(index + 1).forEach(other => expect(Math.hypot(dot.x - other.x, dot.y - other.y)).toBeGreaterThanOrEqual(9.99)));
 // The split is the right end of the axis. Each dot still sits fully inside the plot.
 dots.forEach(dot => {
  expect(dot.x).toBeGreaterThanOrEqual(53);
  expect(dot.x).toBeLessThanOrEqual(401);
  expect(dot.y).toBeGreaterThanOrEqual(24);
  expect(dot.y).toBeLessThanOrEqual(196);
 });
});

test('rides nearly all on one side are not called alike, and a missing altitude stays unrecorded', async ({page}) => {
 const pattern = {status: 'one_sided' as const, rides: 10};
 const alike = {status: 'too_alike' as const, rides: 12};
 await install(page, {reply: {...comparison, rides: [ride(1, 28, null, 160)], considered: 10, indoor: 0, left_out: [],
  patterns: {temperature: {watts: pattern, efficiency: {status: 'too_few', rides: 0}},
   altitude: {watts: alike, efficiency: {status: 'too_few', rides: 0}}}}});
 await page.goto(baseURL + '/lab');
 const card = cardOf(page);
 await expect(card.getByRole('heading', {level: 4})).toHaveText('Too few rides to compare heat or altitude yet');
 await expect(card).toContainText('1 of 10 outdoor rides in the last 365 days can be compared.');
 const temperature = card.getByRole('region', {name: 'Temperature'});
 await expect(temperature).toContainText('Power at 135–144 bpm: too few warmer or cooler rides to compare yet');
 await expect(temperature).toContainText('10 rides, nearly all on one side. A comparison needs 5 on each side.');
 await expect(temperature).not.toContainText('much the same temperature');
 await expect(temperature.getByRole('list', {name: 'Chart key'})).toHaveCount(0);
 await expect(card.getByRole('region', {name: 'Altitude'})).toContainText('your rides were at much the same altitude');
 await card.getByText('View compared rides (1)').click();
 await expect(card.getByRole('row').nth(1).getByRole('cell').nth(2)).toHaveText('Not recorded');
});

test('without comparable rides the card says what a ride needs', async ({page}) => {
 const none = {status: 'too_few', rides: 0};
 await install(page, {reply: {...comparison, rides: [], band: null,
  patterns: {temperature: {watts: none, efficiency: none}, altitude: {watts: none, efficiency: none}}}});
 await page.goto(baseURL + '/lab');
 await expect(cardOf(page).getByRole('heading', {level: 4})).toHaveText('No rides to compare by heat or altitude yet');
 await expect(cardOf(page)).toContainText('A ride counts once it has power, heart rate and a recorded temperature or altitude');
 await expect(cardOf(page).locator('svg.ride-scatter')).toHaveCount(0);
});

test('higher rides, a confirmed rule, and every reason a ride is left out', async ({page}) => {
 const same = {status: 'same' as const, rides: 10, split: 22, change_pct: 0.8, more: {rides: 5, average: 160}, less: {rides: 5, average: 161}};
 const higher = {status: 'higher' as const, rides: 10, split: 1200, change_pct: 4.1, more: {rides: 5, average: 158}, less: {rides: 5, average: 152}};
 const rides = [
  ...[8, 9, 10, 11, 12].map((temperature, index) => ride(index + 1, temperature, 800, 152, 1.2)),
  ...[24, 25, 26, 27, 28].map((temperature, index) => ride(index + 6, temperature, 1600, 158, 1.21)),
 ];
 await install(page, {reply: {...comparison, rides, considered: 16, indoor: 2,
  patterns: {temperature: {watts: same, efficiency: {...same, more: {rides: 5, average: 1.21}, less: {rides: 5, average: 1.2}}},
   altitude: {watts: higher, efficiency: {status: 'too_few', rides: 0}}},
  left_out: [
   {reason: 'no_power_or_heart_rate', count: 1}, {reason: 'waiting', count: 1}, {reason: 'denied', count: 1},
   {reason: 'unavailable', count: 1}, {reason: 'no_conditions', count: 1}, {reason: 'no_steady_time', count: 1},
  ],
  rules: {...comparison.rules, confirmed: true}}});
 await page.goto(baseURL + '/lab');
 const card = cardOf(page);
 await expect(card.getByRole('heading', {level: 4})).toHaveText('Power at 135–144 bpm: 158 W at 1,200 m or more, 152 W on lower rides');
 const altitude = card.getByRole('region', {name: 'Altitude'});
 await expect(altitude).toContainText('From 5 rides at 1,200 m or more and 5 lower. That is 4.1% higher.');
 await expect(altitude.getByRole('list', {name: 'Chart key'})).toHaveCount(1);
 await expect(altitude.getByRole('list', {name: 'Chart key'}).getByRole('listitem')).toHaveText(['1,200 m or more', 'Lower']);
 // Efficiency has rides to plot but no split, so those dots are not grouped.
 const altitudeDots = await altitude.locator('svg.ride-scatter').first().locator('.ride-scatter-point').evaluateAll(nodes =>
  nodes.map(node => node.getAttribute('fill') === node.getAttribute('stroke')));
 expect(altitudeDots).toEqual([...Array(5).fill(false), ...Array(5).fill(true)]);
 const temperature = card.getByRole('region', {name: 'Temperature'});
 await expect(temperature).toContainText('Efficiency Factor on steady rides: about the same at 22 °C or more as on cooler rides');
 await expect(temperature).toContainText('They averaged 1.21 and 1.20.');
 await expect(card).toContainText('Left out: no measured power with heart rate (1), not worked out yet (1), Strava refused access (1), recording no longer available (1), no temperature or altitude recorded (1), too little steady time (1), indoor (2).');
 await card.getByText('How this is worked out').click();
 await expect(card).not.toContainText('Working estimate');
 await expect(card).toContainText('Indoor rides are left out');
});

test('no outdoor rides names the year, and one ride is singular with power named without a band', async ({page}) => {
 const none = {status: 'too_few' as const, rides: 0};
 await install(page, {reply: {...comparison, rides: [], considered: 0, indoor: 0, left_out: [], band: null,
  patterns: {temperature: {watts: none, efficiency: none}, altitude: {watts: none, efficiency: none}}}});
 await page.goto(baseURL + '/lab');
 const card = cardOf(page);
 await expect(card.getByRole('heading', {level: 4})).toHaveText('No outdoor rides in the last 365 days');
 await expect(card).toContainText('0 of 0 outdoor rides in the last 365 days can be compared.');

 await page.unrouteAll({behavior: 'ignoreErrors'});
 const one = {status: 'too_few' as const, rides: 1};
 await install(page, {reply: {...comparison, considered: 1, indoor: 0, left_out: [], band: null, rides: [ride(1, 18, 400, 150)],
  patterns: {temperature: {watts: one, efficiency: none}, altitude: {watts: one, efficiency: none}}}});
 await page.goto(baseURL + '/lab');
 await expect(cardOf(page)).toContainText('1 of 1 outdoor ride in the last 365 days can be compared.');
 await cardOf(page).getByText('View compared rides (1)').click();
 await expect(cardOf(page).getByRole('columnheader', {name: 'Power at the same heart rate'})).toBeVisible();
});

test('a refusal without training-data consent stays on Lab', async ({page}) => {
 await install(page, {consent: false});
 await page.goto(baseURL + '/lab');
 await expect(cardOf(page).getByRole('status')).toContainText('Couldn’t load the heat and altitude comparison. Turn on training data consent in My profile first.');
 await expect(page.getByRole('article', {name: 'Durability', exact: true})).toBeVisible();
 await expect(page).toHaveURL(/\/lab$/);
});

test('a failed load says so without breaking Lab, and tries again', async ({page}) => {
 await install(page, {failFirst: true});
 await page.goto(baseURL + '/lab');
 await expect(cardOf(page).getByRole('status')).toContainText('Couldn’t load the heat and altitude comparison.');
 await expect(page.getByRole('article', {name: 'Durability', exact: true})).toBeVisible();
 await cardOf(page).getByRole('button', {name: 'Try again'}).click();
 await expect(cardOf(page).getByRole('heading', {level: 4})).toHaveText(/^Power at 135–144 bpm/);
});
