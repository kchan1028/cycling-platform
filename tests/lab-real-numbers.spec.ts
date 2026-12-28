// @covers frontend/src/pages/Performance.tsx
// @covers frontend/src/pages/Lab.tsx
// @covers frontend/src/utils/performanceFindings.ts
// @covers frontend/src/components/MissingData.tsx
// @covers frontend/src/components/DurabilityTable.tsx
// @covers frontend/src/components/DurabilityTrend.tsx
// @covers frontend/src/components/durabilityTrend.css
// @covers frontend/src/utils/durabilityTrend.ts
// @covers frontend/src/types/types.ts
// @covers frontend/src/components/RiderProfileComparison.tsx
// @covers frontend/src/components/FuelingFade.tsx
// @covers frontend/src/components/RideScatter.tsx
// @covers frontend/src/components/fuelingFade.css
// @covers frontend/src/utils/fuelingFade.ts
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import {emptyPowerProfile} from './support/emptyPowerProfile';
import {riderProfile} from './support/riderProfile';

const frontendDir = path.resolve(process.cwd(), 'frontend');
const signedInUser = {email: 'rider@example.com', username: 'rider', email_verified: true};
const dashboard = {
 athlete: {id: 7, name: 'Demo Athlete', ftp: 280, weight_kg: 72, weekly_hours: 10, primary_goal: 'Criterium', role: 'athlete'},
 state: {readiness: 76, acute_load: 55, chronic_load: 42, form: 4},
 recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
 upcoming: [],
 announcements: [],
};

// Three long rides, none with carbohydrate logged.
const noFuelLogged = {
 min_minutes: 90, months: 12, kj: 2000, seconds: 1200, considered: 3, rides: [],
 left_out: [{reason: 'no_log', count: 3, rides: [
  {id: 31, name: 'Sunday loop', date: '2026-11-08'}, {id: 32, name: 'Gran fondo', date: '2026-11-01'},
  {id: 33, name: 'Club ride', date: '2026-10-25'},
 ]}],
 decoupling: {status: 'too_few', rides: 0, needed_per_side: 4, left_out: []},
 retention: {status: 'too_few', rides: 0, needed_per_side: 4, left_out: []},
 confirmed: false, how: 'Rides of 90 minutes or more from the last 12 months count when you logged carbohydrate on them.',
};

// Watts that are not FTP multiples, so a regression back to the estimated curve fails.
const filledPerformance = {
 athlete: dashboard.athlete,
 w_kg: 3.89,
 power_curve_window_days: 90,
 power_curve_rides: {in_window: 5, with_power: 2},
 power_curve: [
  {duration: '5s', seconds: 5, label: 'Sprint', watts: 912, w_kg: 12.7, ride: 'Hill repeats', date: '2026-11-02'},
  {duration: '20m', seconds: 1200, label: 'Threshold', watts: 305, w_kg: 4.2, ride: 'Long ride', date: '2026-11-08'},
 ],
 power_zones: [
  {zone: 'Z4 Threshold', min: 252, max: 294, color: '#ffb84d'},
  {zone: 'Z6 Anaerobic', min: 336, max: null, color: '#d170ff'},
 ],
 peak_performances: [
  {title: 'Peak 5s Sprint', value: '980 W', sub: '13.6 W/kg', detail: 'Old race · Jun 1, 2025', tag: 'All-Time Best'},
  {title: 'Highest NP Activity', value: '268 W', sub: 'Gran fondo', detail: 'Nov 8, 2026', tag: 'Ride Record'},
 ],
 training_load: {ctl: 42, atl: 55, tsb: 4},
 hr_vs_power: {efficiency_factor: 1.43, avg_hr: 150, avg_np: 214.5, rides: 4},
 cadence: {avg_rpm: 88.4, rides: 6},
 fueling_fade: noFuelLogged,
 durability: {rides_analysed: 3, levels: [
  {kj: 1000, efforts: [
   {duration: '5m', seconds: 300, watts: 341, fresh_watts: 372, retention_pct: 92, ride: 'Long race', date: '2026-11-08'},
   {duration: '20m', seconds: 1200, watts: 281, fresh_watts: 305, retention_pct: 92, ride: 'Long race', date: '2026-11-08'},
  ]},
  {kj: 2000, efforts: [
   {duration: '5m', seconds: 300, watts: 318, fresh_watts: 372, retention_pct: 85, ride: 'Gran fondo', date: '2026-11-01'},
  ]},
 ]},
};

const emptyPerformance = {
 athlete: {...dashboard.athlete, weight_kg: 0},
 w_kg: null,
 power_curve_window_days: 90,
 power_curve_rides: {in_window: 0, with_power: 0},
 power_curve: [],
 power_zones: [],
 peak_performances: [],
 training_load: {ctl: 0, atl: 0, tsb: 0},
 hr_vs_power: {efficiency_factor: null, avg_hr: null, avg_np: null, rides: 0},
 cadence: {avg_rpm: null, rides: 0},
 durability: {rides_analysed: 0, levels: []},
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

async function stubApi(page: Page, performance: unknown, status = 200) {
 await page.route('http://localhost:8000/**', async route => {
  const url = route.request().url();
  if (url.includes('/power-profile/')) {
   await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(emptyPowerProfile)});
   return;
  }
  if (url.includes('/rider-profile/')) {
   await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(riderProfile)});
   return;
  }
  if (url.includes('/api/performance/')) {
   await route.fulfill({status, contentType: 'application/json', body: JSON.stringify(status === 200 ? performance : {detail: 'unavailable'})});
   return;
  }
  const body = url.includes('/auth/session/') ? {user: signedInUser, csrf_token: 'test'}
   : url.includes('/activities/') ? []
   : url.includes('/dashboard/') ? dashboard
   : url.includes('/strava/status/') ? {connected: false}
   : url.includes('/garmin/status/') ? {configured: false, connected: false}
   : url.includes('/workouts/') || url.includes('/workout-templates/') || url.includes('/training-plans/') || url.includes('/events/') ? []
   : {};
  await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
 });
}

function labCard(page: Page, question: string) {
 return page.getByRole('article', {name: question, exact: true});
}

test.beforeAll(async () => {
 await startVite();
});

test.afterAll(() => {
 devServer?.kill('SIGTERM');
});

test('shows saved efforts on Performance and Lab instead of estimated watts @smoke', async ({page}) => {
 await stubApi(page, filledPerformance);
 await page.goto(baseURL + '/performance');
 await expect(page.getByRole('heading', {name: 'Performance Metrics'})).toBeVisible();
 await expect(page.getByText('calculated from your own rides.')).toBeVisible();

 await expect(page.getByRole('heading', {name: 'Your 20m best is 305 W'})).toBeVisible();
 const best20 = page.locator('article.card').filter({hasText: 'Best 20 min (90 days)'});
 await expect(best20.locator('strong')).toHaveText('305 W');
 await expect(best20.locator('small')).toHaveText('Long ride · Nov 8, 2026');
 const form = page.locator('article.card').filter({hasText: 'Form (TSB)'});
 await expect(form.locator('strong')).toHaveText('+4');
 await expect(form.locator('small')).toHaveText('Fitness 42 · Fatigue 55');
 await expect(page.locator('article.card').filter({hasText: 'FTP / Threshold'}).locator('strong')).toHaveText('280 W');
 await expect(page.locator('article.card').filter({hasText: 'Power-to-Weight'}).locator('strong')).toHaveText('3.89 W/kg');
 await expect(page.getByRole('heading', {name: 'Your threshold power is 3.89 W/kg'})).toBeVisible();
 await expect(page.getByText('Cat 3 / Competitive Benchmark')).toHaveCount(0);
 await expect(page.getByText('3.0 - 3.8 W/kg')).toHaveCount(0);

 await expect(page.getByTestId('power-curve-source')).toHaveText(
  '2 of 5 rides in the last 90 days have saved power efforts. FIT uploads save efforts on import. Analyze Strava rides in Performance Trends.',
 );
 await expect(page.getByText('5s — Sprint')).toBeVisible();
 await expect(page.getByText('912 W', {exact: true})).toBeVisible();
 await expect(page.getByText('12.7 W/kg')).toBeVisible();
 await expect(page.getByText('Hill repeats · Nov 2, 2026')).toBeVisible();
 await expect(page.getByText('20m — Threshold')).toBeVisible();
 await expect(page.getByText('305 W', {exact: true}).nth(1)).toBeVisible();
 await expect(page.getByText('30s')).toHaveCount(0);
 await expect(page.getByText('+3.5% progression')).toHaveCount(0);

 const peaks = page.locator('section').filter({has: page.getByRole('heading', {name: 'Peak 5s Sprint at 980 W'})});
 await expect(peaks.getByText('Peak 5s Sprint', {exact: true})).toBeVisible();
 await expect(peaks.getByText('980 W', {exact: true})).toBeVisible();
 await expect(peaks.getByText('Old race · Jun 1, 2025')).toBeVisible();
 await expect(peaks.getByText('Highest NP Activity')).toBeVisible();
 await expect(peaks.getByText('268 W')).toBeVisible();
 await expect(peaks.getByText('Gran fondo')).toBeVisible();

 await expect(page.getByRole('heading', {name: 'Your zones are based on 280 W FTP'})).toBeVisible();
 await expect(page.getByText('Z4 Threshold')).toBeVisible();
 await expect(page.getByText('252–293 W')).toBeVisible();
 await expect(page.getByText('Z6 Anaerobic')).toBeVisible();
 await expect(page.getByText('336+ W')).toBeVisible();
 await expect(page.getByText('42', {exact: true}).first()).toBeVisible();
 await expect(page.getByText('+4', {exact: true}).nth(1)).toBeVisible();

 const efficiency = page.locator('section').filter({has: page.getByRole('heading', {name: 'Your average efficiency factor is 1.43'})});
 await expect(efficiency.getByText('Efficiency Factor (EF = NP / HR), 4 rides')).toBeVisible();
 await expect(efficiency.getByText('1.43', {exact: true})).toBeVisible();
 await expect(efficiency.getByText('214.5 W @ 150 bpm')).toBeVisible();
 const cadence = page.locator('section').filter({has: page.getByRole('heading', {name: 'You averaged 88.4 RPM'})});
 await expect(cadence.getByText('Avg cadence, all 6 rides')).toBeVisible();
 await expect(cadence.getByText('88.4 RPM', {exact: true})).toBeVisible();
 await expect(page.getByText(/Last \d+ days:/)).toHaveCount(0);
 await expect(page.getByRole('heading', {name: '85% of your 5m best after 2,000 kJ'})).toBeVisible();
 const durability = page.locator('section').filter({has: page.getByRole('heading', {name: '85% of your 5m best after 2,000 kJ'})}).getByRole('table');
 await expect(durability.getByRole('row', {name: /1,000 kJ/}).getByRole('cell')).toHaveText(['341 W92%', '281 W92%']);
 await expect(durability.getByRole('row', {name: /2,000 kJ/}).getByRole('cell')).toHaveText(['318 W85%', '—']);
 await expect(page.getByText('Workout Completion')).toHaveCount(0);
 await expect(page.getByText('Readiness Score')).toHaveCount(0);
 await expect(page.getByText('Low Drift')).toHaveCount(0);
 await expect(page.getByRole('heading', {name: /RPE/})).toHaveCount(0);

 await page.getByRole('navigation', {name: 'App'}).getByRole('link', {name: 'Performance Lab'}).click();
 await expect(page.getByRole('heading', {name: 'Performance Lab'})).toBeVisible();
 const simulator = page.locator('section').filter({has: page.getByRole('heading', {name: 'Interactive Physiology Simulator'})});
 await expect(simulator.getByText('280 W', {exact: true})).toBeVisible();
 await expect(simulator.getByText('72 kg', {exact: true})).toBeVisible();
 await expect(simulator.getByText('10 Hours/wk')).toBeVisible();

 await expect(labCard(page, 'Training load').getByRole('heading')).toHaveText('Estimated fatigue is above fitness');
 await expect(labCard(page, 'Recovery/readiness').getByRole('heading')).toHaveText('Recovery/readiness');
 await expect(labCard(page, 'Durability').getByRole('heading')).toHaveText('85% of your 5m best after 2,000 kJ');
 const curve = labCard(page, 'Power-duration curve');
 await expect(curve.getByRole('heading')).toHaveText('Your 20m best is 305 W');
 await expect(curve).toContainText('Best 5s, 1m, 5m, 20m and 1h power from your recent rides');
 await expect(curve.getByText('912W')).toBeVisible();
 await expect(curve.getByText('305W')).toBeVisible();
 await expect(curve).toContainText('Last 90 days, from 2 of 5 rides with saved power efforts.');
 await expect(curve.getByText('30s')).toHaveCount(0);
 await expect(page.getByText('Minimal Fatigue')).toHaveCount(0);
 await expect(page.getByText('94% Time in Target Zone')).toHaveCount(0);
 await expect(page.getByText('5 / 6 Successful Reps')).toHaveCount(0);

 await expect(labCard(page, 'Durability').getByRole('row', {name: /1,000 kJ/})).toContainText('341 W');
 await expect(labCard(page, 'Repeatability')).toContainText('Couldn’t load repeatability.');   // charted in repeatability.spec.ts
 await expect(labCard(page, 'Race demands').getByRole('table')).toContainText('12.9 W/kg');
 await expect(labCard(page, 'Interval execution')).toContainText('Couldn’t load interval execution.');   // charted in interval-execution.spec.ts
 const load = labCard(page, 'Training load');
 await expect(load.getByText('42', {exact: true})).toBeVisible();
 await expect(load.getByText('55', {exact: true})).toBeVisible();
 await expect(load.getByText('4', {exact: true})).toBeVisible();
 await expect(load).toContainText('Fitness (CTL) is your 42-day load, fatigue (ATL) your 7-day load, and form (TSB) the difference.');
 const powerHr = labCard(page, 'Power/HR relationship');
 await expect(powerHr.getByRole('heading')).toHaveText('Your average efficiency factor is 1.43');
 await expect(powerHr.getByText('Efficiency Factor (EF), 4 rides:')).toBeVisible();
 await expect(powerHr.getByText('1.43', {exact: true})).toBeVisible();
 await expect(powerHr.getByRole('link', {name: 'Compare with your earlier rides in Performance Trends'})).toHaveAttribute('href', '/performance/trends');
 // Recovery loads on its own (tests/recovery.spec.ts); its failure here leaves the rest of Lab.
 await expect(labCard(page, 'Recovery/readiness').getByRole('status')).toContainText('Couldn’t load recovery.');
 await expect(labCard(page, 'Repeatability').getByRole('heading')).toHaveText('Repeatability');
 await expect(labCard(page, 'Race demands').getByRole('heading')).toHaveText('5 s is your weakest axis');
 await expect(labCard(page, 'Interval execution').getByRole('heading')).toHaveText('Interval execution');
 await expect(labCard(page, 'Fueling').getByRole('heading')).toHaveText('No carbohydrate logged on rides of 90 minutes or more');
 await expect(labCard(page, 'Fueling')).toContainText('0 of 3 rides of 90 minutes or more in the last 12 months have carbohydrate logged and measured power.');
 await expect(labCard(page, 'Fueling')).toContainText('Log the carbohydrate you took in the Fueling section of a ride’s page');
 await expect(labCard(page, 'Fueling')).not.toContainText('Fuelling isn\'t logged');
 await expect(labCard(page, 'Heat/altitude').getByRole('heading')).toHaveText('Heat/altitude');
 await expect(labCard(page, 'Heat/altitude')).toContainText('Couldn’t load the heat and altitude comparison.');   // charted in environment.spec.ts
 await expect(labCard(page, 'Aerodynamics').getByRole('heading')).toHaveText('No aerodynamic estimate yet');
 await expect(labCard(page, 'Aerodynamics')).toContainText('Not calculated yet. Estimating CdA needs steady efforts on flat roads with speed, power and wind.');
 await expect(labCard(page, 'Body composition').getByRole('heading')).toHaveText('Your threshold power is 3.89 W/kg');
 await expect(labCard(page, 'Body composition')).toContainText('3.89 W/kg');
 await expect(labCard(page, 'Body composition')).toContainText('280 W FTP at 72 kg, from your profile.');
});

const compared = {
 ...filledPerformance,
 period_comparison: {
  days: 28,
  efficiency: {current: {value: 1.59, rides: 3}, previous: {value: 1.43, rides: 2}},
  cadence: {current: {value: 86, rides: 3}, previous: {value: 88.5, rides: 2}},
  form: {current: 3.2, previous: -12},
 },
};

test('compares efficiency, cadence and form with the previous 28 days @smoke', async ({page}) => {
 await stubApi(page, compared);
 await page.goto(baseURL + '/performance');

 const efficiency = page.locator('section').filter({has: page.getByRole('heading', {name: 'Your efficiency factor is 1.59, up 0.16 on the previous 28 days'})});
 await expect(efficiency.getByText('Efficiency Factor (EF = NP / HR), 4 rides')).toBeVisible();
 await expect(efficiency.getByText('1.43', {exact: true})).toBeVisible();
 await expect(efficiency.getByText('214.5 W @ 150 bpm')).toBeVisible();
 await expect(efficiency.getByText('Last 28 days: 1.59 (3 rides). The 28 days before: 1.43 (2 rides).')).toBeVisible();

 const cadence = page.locator('section').filter({has: page.getByRole('heading', {name: 'You averaged 86 RPM, down 2.5 on the previous 28 days'})});
 await expect(cadence.getByText('Avg cadence, all 6 rides')).toBeVisible();
 await expect(cadence.getByText('88.4 RPM', {exact: true})).toBeVisible();
 await expect(cadence.getByText('Last 28 days: 86 RPM (3 rides). The 28 days before: 88.5 RPM (2 rides).')).toBeVisible();

 const load = page.locator('section').filter({hasText: 'PMC Metrics'});
 await expect(load.getByRole('heading')).toHaveText('Estimated fatigue is above fitness');
 await expect(load.getByText('Form is up 15.2 on 28 days ago: -12 then, +3.2 today.')).toBeVisible();
 await expect(load.getByText('+4', {exact: true})).toBeVisible();

 await page.goto(baseURL + '/lab');
 await expect(labCard(page, 'Power/HR relationship').getByRole('heading')).toHaveText('Your efficiency factor is 1.59, up 0.16 on the previous 28 days');
 await expect(labCard(page, 'Power/HR relationship').getByText('Efficiency Factor (EF), 4 rides:')).toBeVisible();
 await expect(labCard(page, 'Power/HR relationship').getByText('1.43', {exact: true})).toBeVisible();
 await expect(labCard(page, 'Recovery/readiness').getByRole('heading')).toHaveText('Recovery/readiness');
 await expect(page.getByText('Form is up 15.2 on 28 days ago')).toHaveCount(0);
});

test('names a one-sided or level period and keeps the all-time heading when the recent average is missing', async ({page}) => {
 await stubApi(page, {
  ...filledPerformance,
  period_comparison: {
   days: 28,
   efficiency: {current: {value: 1.5, rides: 1}, previous: {value: null, rides: 0}},
   cadence: {current: {value: null, rides: 0}, previous: {value: 90, rides: 1}},
   form: {current: -2.5, previous: 2},
  },
 });
 await page.goto(baseURL + '/performance');

 const efficiency = page.locator('section').filter({has: page.getByRole('heading', {name: 'Your efficiency factor is 1.5 over the last 28 days'})});
 await expect(efficiency.getByText('Last 28 days: 1.5 (1 ride). The 28 days before: no rides with the data.')).toBeVisible();
 await expect(efficiency.getByText('1.43', {exact: true})).toBeVisible();

 const cadence = page.locator('section').filter({has: page.getByRole('heading', {name: 'You averaged 88.4 RPM'})});
 await expect(cadence.getByText('Avg cadence, all 6 rides')).toBeVisible();
 await expect(cadence.getByText('Last 28 days: no rides with the data. The 28 days before: 90 RPM (1 ride).')).toBeVisible();

 const load = page.locator('section').filter({hasText: 'PMC Metrics'});
 await expect(load.getByText('Form is down 4.5 on 28 days ago: +2 then, -2.5 today.')).toBeVisible();

 await page.goto(baseURL + '/lab');
 await expect(labCard(page, 'Power/HR relationship').getByRole('heading')).toHaveText('Your efficiency factor is 1.5 over the last 28 days');
 await expect(page.getByText('Last 28 days:')).toHaveCount(0);

 await stubApi(page, {
  ...filledPerformance,
  period_comparison: {
   days: 28,
   efficiency: {current: {value: 1.4, rides: 4}, previous: {value: 1.4, rides: 2}},
   cadence: {current: {value: 86, rides: 2}, previous: {value: 86, rides: 2}},
   form: {current: 0, previous: 0},
  },
 });
 await page.goto(baseURL + '/performance');
 await expect(page.getByRole('heading', {name: 'Your efficiency factor is 1.4, level with the previous 28 days'})).toBeVisible();
 await expect(page.getByRole('heading', {name: 'You averaged 86 RPM, level with the previous 28 days'})).toBeVisible();
 await expect(page.getByText('Last 28 days: 1.4 (4 rides). The 28 days before: 1.4 (2 rides).')).toBeVisible();
 await expect(page.getByText('Last 28 days: 86 RPM (2 rides). The 28 days before: 86 RPM (2 rides).')).toBeVisible();
 await expect(page.getByText('Form is level with 28 days ago: 0 then, 0 today.')).toBeVisible();
});

test('names the missing ride data instead of filling in numbers @smoke', async ({page}) => {
 await stubApi(page, emptyPerformance);
 await page.goto(baseURL + '/performance');
 await expect(page.getByRole('heading', {name: 'Performance Metrics'})).toBeVisible();
 await expect(page.getByRole('heading', {name: 'No power efforts saved yet'})).toBeVisible();
 const best20 = page.locator('article.card').filter({hasText: 'Best 20 min (90 days)'});
 await expect(best20.locator('strong')).toHaveText('—');
 await expect(best20.locator('small')).toHaveText('No 20-minute power effort saved yet');
 await expect(page.getByTestId('power-curve-source')).toHaveText(
  '0 of 0 rides in the last 90 days have saved power efforts. FIT uploads save efforts on import. Analyze Strava rides in Performance Trends.',
 );
 await expect(page.locator('.missing-data')).toContainText([
  'No power best efforts saved for this period yet.',
  'Add your weight in Profile to see power-to-weight.',
  'Needs rides with both normalized power and heart rate: ride with a power meter and a heart-rate strap, then import from Strava or a FIT file.',
  'No rides in the last 90 days have durability data yet. Upload a FIT file or analyze Strava rides in Performance Trends.',
  'No rides with cadence recorded. A cadence sensor or smart trainer records it.',
 ]);
 await expect(page.locator('section').filter({hasText: 'Personal Bests'})).toHaveCount(0);
 await expect(page.getByText('1.43')).toHaveCount(0);
 await expect(page.getByText('88.4 RPM')).toHaveCount(0);
 await expect(page.getByRole('heading', {name: 'No cadence recorded yet'})).toBeVisible();
 await expect(page.getByRole('heading', {name: 'No rides with power and heart rate'})).toBeVisible();
 await expect(page.getByRole('heading', {name: 'Power-to-weight needs FTP and weight'})).toBeVisible();
 await expect(page.getByRole('heading', {name: 'No training load in the current model'})).toBeVisible();
 await expect(page.getByRole('heading', {name: 'No saved power effort after 1,000 kJ yet'})).toBeVisible();
 const powerToWeight = page.locator('article.card').filter({hasText: 'Power-to-Weight'});
 await expect(powerToWeight.locator('strong')).toHaveText('—');
 await expect(powerToWeight.locator('small')).toHaveText('Add your weight in Profile');
 await expect(page.getByText('0 W/kg')).toHaveCount(0);
 const form = page.locator('article.card').filter({hasText: 'Form (TSB)'});
 await expect(form.locator('strong')).toHaveText('0');

 await page.goto(baseURL + '/lab');
 await expect(page.getByRole('heading', {name: 'Performance Lab'})).toBeVisible();
 await expect(labCard(page, 'Power-duration curve')).toContainText(
  'No power best efforts saved in the last 90 days. Upload a FIT file or analyze Strava rides in Performance Trends.',
 );
 await expect(labCard(page, 'Power-duration curve').getByRole('heading')).toHaveText('No power efforts saved yet');
 await expect(labCard(page, 'Durability').getByRole('heading')).toHaveText('No saved power effort after 1,000 kJ yet');
 await expect(labCard(page, 'Training load').getByRole('heading')).toHaveText('No training load in the current model');
 await expect(labCard(page, 'Power/HR relationship').getByRole('heading')).toHaveText('No rides with power and heart rate');
 await expect(labCard(page, 'Power/HR relationship')).toContainText('Needs rides with both normalized power and heart rate: ride with a power meter and a heart-rate strap');
 await expect(labCard(page, 'Recovery/readiness').getByRole('heading')).toHaveText('Recovery/readiness');
 await expect(labCard(page, 'Body composition').getByRole('heading')).toHaveText('Power-to-weight needs FTP and weight');
 await expect(labCard(page, 'Body composition')).toContainText('Add your weight in Profile to see power-to-weight.');
 await expect(labCard(page, 'Training load').getByText('0', {exact: true})).toHaveCount(3);
 await expect(page.getByText('912W')).toHaveCount(0);
 await expect(page.getByText('Minimal Fatigue')).toHaveCount(0);
});

test('asks the rider to reload when performance data does not load', async ({page}) => {
 await stubApi(page, null, 503);
 await page.goto(baseURL + '/lab');
 await expect(page.getByRole('heading', {name: 'Performance Lab'})).toBeVisible();
 const reload = 'Your performance data didn\'t load. Reload the page to try again.';
 await expect(labCard(page, 'Power-duration curve').getByRole('heading')).toHaveText('Power-duration curve');
 await expect(labCard(page, 'Training load').getByRole('heading')).toHaveText('Training load');
 await expect(labCard(page, 'Durability').getByRole('heading')).toHaveText('Durability');
 await expect(labCard(page, 'Power/HR relationship').getByRole('heading')).toHaveText('Power/HR relationship');
 await expect(labCard(page, 'Recovery/readiness').getByRole('heading')).toHaveText('Recovery/readiness');
 await expect(labCard(page, 'Body composition').getByRole('heading')).toHaveText('Body composition');
 await expect(labCard(page, 'Power-duration curve')).toContainText(reload);
 await expect(labCard(page, 'Training load')).toContainText(reload);
 await expect(labCard(page, 'Power/HR relationship')).toContainText(reload);
 await expect(labCard(page, 'Body composition')).toContainText(reload);
 await expect(labCard(page, 'Durability')).toContainText(reload);
 await expect(page.getByText('3.2%')).toHaveCount(0);
});

test('keeps power zones, load and durability within a phone viewport', async ({page}) => {
 await page.setViewportSize({width: 360, height: 800});
 await stubApi(page, filledPerformance);
 await page.goto(baseURL + '/performance');
 await expect(page.getByRole('heading', {name: 'Performance Metrics'})).toBeVisible();
 await expect(page.getByRole('cell', {name: /341 W/})).toBeVisible();
 const overflow = await page.getByRole('main').evaluate(main => main.scrollWidth - main.clientWidth);
 expect(overflow).toBe(0);
});

test('hides zones and power-to-weight until the rider confirms FTP @smoke', async ({page}) => {
 const unconfirmed = {
  ...filledPerformance,
  athlete: {...filledPerformance.athlete, performance_data_confirmed: false},
  w_kg: null,
  power_zones: [],
  power_curve: filledPerformance.power_curve.map(point => ({...point, w_kg: null})),
  training_load: {ctl: 42, atl: 55, tsb: -8},
 };
 await stubApi(page, unconfirmed);
 await page.goto(baseURL + '/performance');
 await expect(page.getByRole('heading', {name: 'Performance Metrics'})).toBeVisible();

 const ftp = page.locator('article.card').filter({hasText: 'FTP / Threshold'});
 await expect(ftp.locator('strong')).toHaveText('—');
 await expect(ftp.locator('small')).toHaveText('Confirm your FTP in Profile');
 const powerToWeight = page.locator('article.card').filter({hasText: 'Power-to-Weight'});
 await expect(powerToWeight.locator('strong')).toHaveText('—');
 await expect(powerToWeight.locator('small')).toHaveText('Confirm your FTP and weight in Profile');
 await expect(page.locator('article.card').filter({hasText: 'Form (TSB)'}).locator('strong')).toHaveText('-8');
 await expect(page.getByText('280 W', {exact: true})).toHaveCount(0);
 await expect(page.getByText('3.89 W/kg')).toHaveCount(0);
 await expect(page.getByText('12.7 W/kg')).toHaveCount(0);

 await expect(page.getByRole('heading', {name: 'Confirm FTP to see your power zones'})).toBeVisible();
 await expect(page.getByRole('heading', {name: 'Your zones are based on 280 W FTP'})).toHaveCount(0);
 await expect(page.getByText('Confirm your FTP in Profile to see power zones.')).toBeVisible();
 await expect(page.getByText('Z4 Threshold')).toHaveCount(0);
 const wkg = page.locator('section').filter({has: page.getByRole('heading', {name: 'Power-to-weight needs FTP and weight'})});
 await expect(wkg.locator('.missing-data')).toHaveText('Confirm your FTP and weight in Profile to see power-to-weight.');
 await expect(page.getByText('912 W', {exact: true})).toBeVisible();
 const load = page.locator('section').filter({has: page.getByRole('heading', {name: 'Estimated fatigue is above fitness'})});
 await expect(load.getByText('-8', {exact: true})).toBeVisible();

 // Recovery has its own endpoint; it shows form whether or not FTP is confirmed.
 const recoveryDay = (date: string, form: number) => ({date, checked_in: false, status: null, resting_hr: null, hrv_ms: null,
  sleep_hours: null, soreness: null, usual: {resting_hr: null, hrv_ms: null, sleep_hours: null, soreness: null},
  flag_line: {resting_hr: null, hrv_ms: null, sleep_hours: 6, soreness: 4}, flags: [], load: 40, form, weight_kg: null, w_per_kg: null});
 await page.route('http://localhost:8000/**/performance/recovery/', route => route.fulfill({status: 200, contentType: 'application/json',
  body: JSON.stringify({today: '2026-12-17', days: Array.from({length: 84}, (_, index) => recoveryDay(new Date(Date.UTC(2026, 11, index - 66)).toISOString().slice(0, 10), index === 83 ? -8 : -3)), check_ins: 0,
   weeks: [], weight_unit: 'kg', current_flags: [], rules: {sustained: 3, recent_days: 5, baseline_days: [6, 35], baseline_min: 5, resting_hr_rise: 5,
    hrv_drop_pct: 15, short_sleep_hours: 6, high_soreness: 4, illness_days: 2}})}));
 await page.goto(baseURL + '/lab');
 await expect(labCard(page, 'Body composition')).toContainText('Confirm your FTP and weight in Profile to see power-to-weight.');
 await expect(labCard(page, 'Power-duration curve').getByText('912W')).toBeVisible();
 await expect(labCard(page, 'Power-duration curve').getByText('W/kg')).toHaveCount(0);
 await expect(labCard(page, 'Training load').getByText('-8', {exact: true})).toBeVisible();
 await expect(labCard(page, 'Recovery/readiness').getByRole('heading')).toHaveText('No check-ins in the last 12 weeks');
 await expect(labCard(page, 'Recovery/readiness').getByRole('img', {name: /^Form \(fitness minus fatigue\): latest -8 on /})).toBeVisible();
});

test('shows durability only for efforts that continued after the work', async ({page}) => {
 const analysedButShort = {
  ...filledPerformance,
  durability: {rides_analysed: 2, levels: []},
 };
 await stubApi(page, analysedButShort);
 await page.goto(baseURL + '/performance');
 const shortMessage = 'None of the 2 analysed rides in the last 90 days had a 5-minute or longer effort after 1,000 kJ of work.';
 await expect(page.locator('section').filter({has: page.getByRole('heading', {name: 'No saved power effort after 1,000 kJ yet'})}).locator('.missing-data')).toHaveText(shortMessage);
 await expect(page.getByRole('table')).toHaveCount(0);
 await page.goto(baseURL + '/lab');
 await expect(labCard(page, 'Durability')).toContainText(shortMessage);

 const partial = {
  ...filledPerformance,
  durability: {rides_analysed: 4, levels: [
   {kj: 1000, efforts: [
    {duration: '5m', seconds: 300, watts: 0, fresh_watts: 372, retention_pct: 0, ride: 'Coasting', date: '2026-11-08'},
   ]},
   {kj: 3000, efforts: [
    {duration: '1h', seconds: 3600, watts: 198, fresh_watts: null, retention_pct: null, ride: 'All day', date: '2026-10-02'},
   ]},
  ]},
 };
 await stubApi(page, partial);
 await page.goto(baseURL + '/performance');
 const table = page.getByRole('table', {name: /Best power after each amount of work, and as a share of your best for that duration \(last 90 days\)/});
 await expect(table.getByRole('columnheader', {name: '5m'})).toBeVisible();
 await expect(table.getByRole('columnheader', {name: '1h'})).toBeVisible();
 await expect(table.getByRole('row', {name: /1,000 kJ/}).getByRole('cell')).toHaveText(['0 W0%', '—']);
 await expect(table.getByRole('row', {name: /3,000 kJ/}).getByRole('cell')).toHaveText(['—', '198 W']);
 await expect(page.getByRole('heading', {name: '198 W for 1h after 3,000 kJ'})).toBeVisible();
 const sources = page.getByRole('group').filter({hasText: 'Rides behind these efforts'}).first();
 await page.getByText('Rides behind these efforts').first().click();
 await expect(sources.getByText('1h after 3,000 kJ: All day · Oct 2, 2026')).toBeVisible();
 await expect(sources.getByText('5m after 1,000 kJ: Coasting · Nov 8, 2026')).toBeVisible();
 await expect(page.getByText('From 4 analysed rides. A dash means no continuous power window was recorded after that amount of work.')).toBeVisible();

 await page.goto(baseURL + '/lab');
 const labTable = labCard(page, 'Durability').getByRole('table');
 await expect(labCard(page, 'Durability').getByRole('heading')).toHaveText('198 W for 1h after 3,000 kJ');
 await expect(labTable.getByRole('row', {name: /3,000 kJ/}).getByRole('cell')).toHaveText(['—', '198 W']);
 await expect(labTable.getByRole('cell', {name: '198 W'})).not.toContainText('%');
});

test('leads with a level load, the first power best, and the longest deep effort @smoke', async ({page}) => {
 const level = {
  ...filledPerformance,
  power_curve: [
   {duration: '1m', seconds: 60, label: 'Anaerobic', watts: 640, w_kg: 8.9, ride: 'Hill repeats', date: '2026-11-02'},
  ],
  training_load: {ctl: 48, atl: 48, tsb: 0},
  durability: {rides_analysed: 2, levels: [
   {kj: 1000, efforts: [
    {duration: '20m', seconds: 1200, watts: 280, fresh_watts: 305, retention_pct: 92, ride: 'Long race', date: '2026-11-08'},
   ]},
   {kj: 2000, efforts: [
    {duration: '5m', seconds: 300, watts: 300, fresh_watts: null, retention_pct: 90, ride: 'Gran fondo', date: '2026-11-01'},
    {duration: '1h', seconds: 3600, watts: 210, fresh_watts: 248, retention_pct: 85, ride: 'All day', date: '2026-10-02'},
   ]},
  ]},
 };
 await stubApi(page, level);
 await page.goto(baseURL + '/performance');
 await expect(page.getByRole('heading', {name: 'Your 1m best is 640 W'})).toBeVisible();
 await expect(page.getByRole('heading', {name: 'Your 20m best is 305 W'})).toHaveCount(0);
 await expect(page.getByRole('heading', {name: 'Estimated fitness and fatigue are level'})).toBeVisible();
 await expect(page.getByRole('heading', {name: '85% of your 1h best after 2,000 kJ'})).toBeVisible();

 await page.goto(baseURL + '/lab');
 await expect(labCard(page, 'Power-duration curve').getByRole('heading')).toHaveText('Your 1m best is 640 W');
 await expect(labCard(page, 'Training load').getByRole('heading')).toHaveText('Estimated fitness and fatigue are level');
 await expect(labCard(page, 'Recovery/readiness').getByRole('heading')).toHaveText('Recovery/readiness');
 await expect(labCard(page, 'Durability').getByRole('heading')).toHaveText('85% of your 1h best after 2,000 kJ');
 const search = page.getByPlaceholder('Search questions or metrics...');
 await search.fill('your 1m best');
 await expect(page.getByRole('article')).toHaveCount(1);
 await expect(labCard(page, 'Power-duration curve')).toBeVisible();
 await search.fill('no such finding');
 await expect(page.getByRole('article')).toHaveCount(0);

 const fresher = {
  ...filledPerformance,
  training_load: {ctl: 60, atl: 40, tsb: 20},
 };
 await stubApi(page, fresher);
 await page.goto(baseURL + '/performance');
 await expect(page.getByRole('heading', {name: 'Estimated fitness is above fatigue'})).toBeVisible();
 await page.goto(baseURL + '/lab');
 await expect(labCard(page, 'Training load').getByRole('heading')).toHaveText('Estimated fitness is above fatigue');
 await expect(labCard(page, 'Recovery/readiness').getByRole('heading')).toHaveText('Recovery/readiness');
});

test('keeps a five-point lab power curve inside a phone viewport', async ({page}) => {
 const wideCurve = {
  ...filledPerformance,
  power_curve: [
   {duration: '5s', seconds: 5, label: 'Sprint', watts: 912, w_kg: 12.7, ride: 'Hill repeats', date: '2026-11-02'},
   {duration: '1m', seconds: 60, label: 'Anaerobic', watts: 640, w_kg: 8.9, ride: 'Hill repeats', date: '2026-11-02'},
   {duration: '5m', seconds: 300, label: 'VO2max', watts: 372, w_kg: 5.2, ride: 'Hill repeats', date: '2026-11-02'},
   {duration: '20m', seconds: 1200, label: 'Threshold', watts: 305, w_kg: 4.2, ride: 'Long ride', date: '2026-11-08'},
   {duration: '1h', seconds: 3600, label: 'Hour', watts: 248, w_kg: 3.4, ride: 'Long ride', date: '2026-11-08'},
  ],
 };
 await page.setViewportSize({width: 360, height: 800});
 await stubApi(page, wideCurve);
 await page.goto(baseURL + '/lab');
 const curve = labCard(page, 'Power-duration curve');
 await expect(curve.getByText('912W')).toBeVisible();
 await expect(curve.getByText('640W')).toBeVisible();
 await expect(curve.getByText('372W')).toBeVisible();
 await expect(curve.getByText('305W')).toBeVisible();
 await expect(curve.getByText('248W')).toBeVisible();
 const fit = await curve.evaluate(card => {
  const main = card.closest('main');
  if (!main) return {cardOverflow: 1, pastMain: 1};
  const cardBox = card.getBoundingClientRect();
  const mainBox = main.getBoundingClientRect();
  return {
   cardOverflow: card.scrollWidth - card.clientWidth,
   pastMain: cardBox.right - mainBox.right,
  };
 });
 expect(fit.cardOverflow).toBe(0);
 expect(fit.pastMain).toBeLessThanOrEqual(1);
 // Every card grid, not just this card, fits the phone: no sideways scroll on the page.
 expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test('Power after work explains the chart and exposes ride details on a phone @smoke', async ({page}) => {
 await page.setViewportSize({width: 360, height: 800});
 const points = [
  {ride_id: 91, ride: 'Hill repeats', date: '2026-11-02', seconds: 300, kj: 1000, kj_per_kg: 14.2, watts: 240, recent: false},
  {ride_id: 92, ride: 'Long ride', date: '2026-11-08', seconds: 300, kj: 1000, kj_per_kg: null, watts: 200, recent: true},
  {ride_id: 92, ride: 'Long ride', date: '2026-11-08', seconds: 1200, kj: 1000, kj_per_kg: null, watts: 180, recent: true},
  {ride_id: 92, ride: 'Long ride', date: '2026-11-08', seconds: 1200, kj: 2000, kj_per_kg: null, watts: 162, recent: true},
 ];
 await stubApi(page, {...filledPerformance, durability_trend: {rides: 2, points}});
 await page.goto(baseURL + '/performance');

 const card = page.getByRole('region', {name: 'Power after work'});
 await expect(card.getByRole('list', {name: 'Chart legend'})).toHaveText(/Last 45 days \(1\).*45 days before \(1\).*Average at that work level/);
 await expect(card.getByText('Your 5 min power averages 220 W after 1,000 kJ', {exact: true})).toBeVisible();
 await expect(card.getByText('Efforts after 1,000 kJ', {exact: true})).toBeVisible();
 await expect(card.getByText('Best 5 min power (W)', {exact: true})).toBeVisible();
 const dot = card.getByRole('button', {name: /Hill repeats.*\(45 days before\), 240 W after 1,000 kJ/});
 await dot.focus();
 await page.keyboard.press('Enter');
 await expect(dot).toHaveAttribute('aria-pressed', 'true');
 await expect(card.getByRole('link', {name: 'Open ride'})).toHaveAttribute('href', '/activities/91');
 await card.getByRole('button', {name: 'kJ/kg', exact: true}).click();
 await expect(card.getByText(/1 effort is missing a ride-day weight/)).toBeVisible();
 await expect(card.getByRole('button', {name: /Long ride.*200 W/})).toHaveCount(0);
 await expect(card.getByRole('link', {name: 'Open ride'})).toHaveCount(0);
 await card.getByRole('button', {name: '20 min', exact: true}).click();
 await expect(card.getByText('No weight is recorded for these 20 min efforts. Choose kJ to see them.')).toBeVisible();
 await card.getByRole('button', {name: 'kJ', exact: true}).click();
 await expect(card.getByText('Work already done in the ride (kJ)', {exact: true})).toBeVisible();
 await expect(card.getByText('180 W average', {exact: true})).toBeVisible();
 await expect(card.getByText('162 W average', {exact: true})).toBeVisible();
 expect(await card.evaluate(element => element.scrollWidth)).toBeLessThanOrEqual(360);
});

test('Power after work marks recent efforts and charts monthly retention after 2,000 kJ on a phone', async ({page}) => {
 await page.setViewportSize({width: 360, height: 800});
 const points = [
  {ride_id: 91, ride: 'Early fondo', date: '2026-09-30', seconds: 1200, kj: 2000, kj_per_kg: null, watts: 240, recent: false},
  {ride_id: 92, ride: 'Late fondo', date: '2026-11-20', seconds: 1200, kj: 2000, kj_per_kg: null, watts: 255, recent: true},
 ];
 const month = (month: string, pct: number | null, rides: number) => ({month, durations: [
  {seconds: 300, rides: 0, watts: null, fresh_watts: null, retention_pct: null},
  {seconds: 1200, rides, watts: pct === null ? null : pct * 3, fresh_watts: pct === null ? null : 300, retention_pct: pct},
 ]});
 const durability_retention = {kj: 2000, min_rides: 2, confirmed: false, months: [
  month('2026-08', 88, 2), month('2026-09', null, 1), month('2026-10', 90, 3), month('2026-11', 93, 2),
 ]};
 await stubApi(page, {...filledPerformance, durability_trend: {rides: 2, points}, durability_retention});
 await page.goto(baseURL + '/performance');

 const card = page.getByRole('region', {name: 'Power after work'});
 await card.getByRole('button', {name: '20 min', exact: true}).click();
 await expect(card.getByRole('button', {name: /Late fondo.*\(last 45 days\)/})).toHaveClass(/is-recent/);
 await expect(card.getByRole('button', {name: /Early fondo.*\(45 days before\)/})).toHaveClass(/is-earlier/);
 await expect(card.getByRole('heading', {name: '20-minute power after 2,000 kJ up from 88% to 93% of fresh'})).toBeVisible();
 await expect(card.getByText(/Late fondo.*\(last 45 days\) · 255 W after 2,000 kJ/)).toBeAttached();
 const months = card.getByRole('list', {name: '20-minute power after 2,000 kJ by month'});
 await expect(months.getByRole('listitem')).toHaveCount(4);
 await expect(months.getByRole('listitem').nth(1)).toHaveText(/Sep 2026\s*Blank\s*1 ride/);
 await expect(months.getByRole('listitem').nth(3)).toHaveText(/Nov 2026\s*93%\s*279 of 300 W · 2 rides/);
 await card.getByText('How this is worked out').click();
 await expect(card.getByText(/Working estimate/)).toBeVisible();
 // The 5-minute effort has no month with enough rides, so its title says so and no line is drawn.
 await card.getByRole('button', {name: '5 min', exact: true}).click();
 await expect(card.getByRole('heading', {name: 'Too few rides after 2,000 kJ yet to show 5-minute power by month'})).toBeVisible();
 await expect(card.locator('.retention-point')).toHaveCount(0);
 expect(await card.evaluate(element => element.scrollWidth)).toBeLessThanOrEqual(360);
 expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test('Power after work keeps one dot style when an older backend sends no recency', async ({page}) => {
 await page.setViewportSize({width: 360, height: 800});
 const points = [{ride_id: 91, ride: 'Hill repeats', date: '2026-11-02', seconds: 300, kj: 1000, kj_per_kg: null, watts: 240}];
 await stubApi(page, {...filledPerformance, durability_trend: {rides: 1, points}});
 await page.goto(baseURL + '/performance');
 const card = page.getByRole('region', {name: 'Power after work'});
 await expect(card.getByRole('list', {name: 'Chart legend'})).toHaveText(/Ride effort/);
 const dot = card.getByRole('button', {name: 'Hill repeats, Nov 2, 240 W after 1,000 kJ'});
 await expect(dot).not.toHaveClass(/is-recent|is-earlier/);
 // An older payload has no monthly series, so the retention heading and its rule note stay absent.
 await expect(card.getByRole('heading', {level: 4})).toHaveCount(0);
 await expect(card.getByText('How this is worked out')).toHaveCount(0);
});

test('Power after work charts a falling monthly retention when the last 90 days have no efforts @smoke', async ({page}) => {
 await page.setViewportSize({width: 360, height: 800});
 const row = (seconds: number, pct: number | null, rides: number) => ({
  seconds, rides, watts: pct === null ? null : pct * 3, fresh_watts: pct === null ? null : 300, retention_pct: pct,
 });
 const month = (name: string, five: [number | null, number], twenty: [number | null, number]) => ({
  month: name, durations: [row(300, five[0], five[1]), row(1200, twenty[0], twenty[1])],
 });
 const durability_retention = {kj: 2000, min_rides: 2, confirmed: true, months: [
  month('2026-01', [null, 0], [95, 2]),
  month('2026-02', [92, 2], [91, 2]),
  month('2026-03', [null, 1], [null, 1]),
  month('2026-04', [null, 0], [88, 2]),
 ]};
 await stubApi(page, {...filledPerformance, durability_trend: {rides: 0, points: []}, durability_retention});
 await page.goto(baseURL + '/performance');

 const card = page.getByRole('region', {name: 'Power after work'});
 await expect(card.getByText('No rides in the last 90 days have 5 or 20 minutes of power after 1,000 kJ of work.')).toBeVisible();
 await expect(card.getByRole('list', {name: 'Chart legend'})).toHaveCount(0);
 await expect(card.getByRole('heading', {name: '5-minute power after 2,000 kJ was 92% of fresh in February'})).toBeVisible();
 await expect(card.getByText(/Months with fewer than 2 rides past 2,000 kJ are left blank/)).toBeVisible();
 await expect(card.locator('.retention-plot polyline')).toHaveCount(0);
 await expect(card.locator('.retention-point')).toHaveCount(1);

 await card.getByRole('button', {name: '20 min', exact: true}).click();
 await expect(card.getByRole('heading', {name: '20-minute power after 2,000 kJ down from 95% to 88% of fresh'})).toBeVisible();
 // January joins February. March is blank, so April does not continue that line.
 await expect(card.locator('.retention-plot polyline')).toHaveCount(1);
 const months = card.getByRole('list', {name: '20-minute power after 2,000 kJ by month'});
 await expect(months.getByRole('listitem')).toHaveCount(4);
 await expect(months.getByRole('listitem').nth(0)).toHaveText(/Jan 2026\s*95%\s*285 of 300 W · 2 rides/);
 await expect(months.getByRole('listitem').nth(2)).toHaveClass(/is-blank/);
 await expect(months.getByRole('listitem').nth(2)).toHaveText(/Mar 2026\s*Blank\s*1 ride/);
 await card.getByText('How this is worked out').click();
 await expect(card.getByText(/Working estimate/)).toHaveCount(0);
 await expect(card.getByText(/best 20-minute power that started after 2,000 kJ/)).toBeVisible();
 expect(await card.evaluate(element => element.scrollWidth)).toBeLessThanOrEqual(360);
 expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test('Fueling compares carbohydrate an hour with late-ride fade, ride by ride, on a phone @smoke', async ({page}) => {
 await page.setViewportSize({width: 360, height: 800});
 const ride = (id: number, grams: number, decoupling: number | null, retention: number | null) => ({
  id, name: `Long ride ${id}`, date: `2026-10-${String(id).padStart(2, '0')}`, carbs_per_hour: grams, decoupling,
  decoupling_missing: decoupling === null ? 'no_heart_rate' : null, retention_pct: retention,
  retention_missing: retention === null ? 'under_kj' : null,
 });
 const rides = [ride(1, 30, 8, 80), ride(2, 40, 7, 82), ride(3, 50, 6.5, 84), ride(4, 60, 6, 86),
  ride(5, 70, 4, 90), ride(6, 80, 3.5, 92), ride(7, 90, 3, 94), ride(8, 90, 2.5, 96), ride(9, 75, null, null)];
 const fueling_fade = {
  min_minutes: 90, months: 12, kj: 2000, seconds: 1200, considered: 11, rides,
  left_out: [{reason: 'no_log', count: 2, rides: [{id: 41, name: 'Unlogged epic', date: '2026-11-08'}, {id: 42, name: 'Club ride', date: '2026-11-01'}]}],
  decoupling: {status: 'shown', rides: 8, needed_per_side: 4, split_g_per_hour: 70, more: {rides: 4, average: 3.2}, less: {rides: 4, average: 6.9},
   left_out: [{reason: 'no_heart_rate', count: 1, rides: [{id: 9, name: 'Long ride 9', date: '2026-10-09'}]}]},
  retention: {status: 'too_alike', rides: 8, needed_per_side: 4,
   left_out: [{reason: 'under_kj', count: 1, rides: [{id: 9, name: 'Long ride 9', date: '2026-10-09'}]}]},
  confirmed: false, how: 'Rides of 90 minutes or more from the last 12 months count when you logged carbohydrate on them.',
 };
 await stubApi(page, {...filledPerformance, fueling_fade});
 await page.goto(baseURL + '/lab');

 const card = labCard(page, 'Fueling');
 await expect(card.getByRole('heading', {level: 4})).toHaveText('Decoupling: 3.2% at 70 g an hour or more, 6.9% below');
 await expect(card).toContainText('9 of 11 rides of 90 minutes or more in the last 12 months have carbohydrate logged and measured power.');
 await expect(card).toContainText('A pattern, not a cause.');
 await expect(card).toContainText('can’t show that fueling made the difference');
 await expect(card).toContainText('From 8 rides: 4 at 70 g an hour or more and 4 below. Lower means less heart-rate drift.');
 await expect(card.getByRole('heading', {name: '20-minute power after 2,000 kJ: your long rides were fueled too alike to compare'})).toBeVisible();
 await expect(card).toContainText('Left out: No heart rate (1)');
 await expect(card).toContainText('Left out: Not 20 minutes past 2,000 kJ (1)');

 // Each point is a link to its ride, named with its values, so nothing needs hover.
 const decouplingChart = card.getByRole('group', {name: /Decoupling against carbohydrate an hour/});
 await expect(decouplingChart.getByRole('link')).toHaveCount(8);
 await expect(decouplingChart.getByRole('link', {name: 'Long ride 5, Oct 5: 70 g an hour, 4%'})).toHaveAttribute('href', '/activities/5');
 // The two sides are the dots and the key. There is no line that a nudged dot can cross.
 await expect(card.getByRole('list', {name: 'Chart key'}).getByRole('listitem')).toHaveText(['70 g an hour or more', 'Less']);
 const fuelingDots = await decouplingChart.locator('.ride-scatter-point').evaluateAll(nodes =>
  nodes.map(node => node.getAttribute('fill') === node.getAttribute('stroke')));
 expect(fuelingDots).toEqual([false, false, false, false, true, true, true, true]);
 const verticalLines = await decouplingChart.locator('line').evaluateAll(nodes =>
  nodes.filter(node => node.getAttribute('x1') === node.getAttribute('x2')).length);
 expect(verticalLines).toBe(0);
 await expect(card.getByRole('group', {name: /20-minute power after 2,000 kJ against/}).getByRole('link')).toHaveCount(8);

 // The table is the text alternative, with the reason in place of a missing value.
 await card.getByText('Fueled long rides (9)').click();
 const row = card.getByRole('row', {name: /Long ride 9/});
 await expect(row.getByRole('cell')).toHaveText([/Long ride 9/, '75 g', 'No heart rate', 'Not 20 minutes past 2,000 kJ']);
 await expect(card.getByRole('row', {name: /Long ride 5/}).getByRole('cell')).toHaveText([/Long ride 5/, '70 g', '4%', '90% of fresh']);
 await card.getByText('Left out (2 rides)').click();
 await expect(card.getByRole('heading', {name: 'No carbohydrate logged (2)'})).toBeVisible();
 await expect(card.getByRole('link', {name: 'Unlogged epic'})).toHaveAttribute('href', '/activities/41');
 await card.getByText('How this is worked out').click();
 await expect(card.getByText(/Working estimate/)).toBeVisible();

 expect(await card.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
 expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

 // Rides 7 and 8 sit close together: a tap on ride 7's point opens ride 7, not its neighbour.
 await decouplingChart.scrollIntoViewIfNeeded();
 const point7 = await decouplingChart.getByRole('link', {name: /Long ride 7,/}).locator('.ride-scatter-point').boundingBox();
 await page.mouse.click(point7!.x + point7!.width / 2, point7!.y + point7!.height / 2);
 await expect(page).toHaveURL(/\/activities\/7$/);
});
