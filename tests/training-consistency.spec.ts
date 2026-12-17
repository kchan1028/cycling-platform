// @covers frontend/src/components/TrainingConsistency.tsx
// @covers frontend/src/components/trainingConsistency.css
// @covers frontend/src/utils/trainingConsistency.ts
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

const TODAY = '2026-12-11';   // a Friday
const FIRST = '2025-12-08';   // the Monday on or before 365 days back

function addDays(key: string, count: number) {
 const date = new Date(`${key}T12:00:00Z`);
 date.setUTCDate(date.getUTCDate() + count);
 return date.toISOString().slice(0, 10);
}

// Before mid-March no data; then a ride most days, a sick spell, a missed session and rest days.
function consistency() {
 const days = [];
 for (let index = 0, date = FIRST; date <= TODAY; index += 1, date = addDays(date, 1)) {
  const kind = date < '2026-03-16' ? 'no_data' : date === '2026-06-02' || date === '2026-06-03' ? 'paused'
   : date === '2026-06-10' ? 'planned' : index % 7 === 0 ? 'rest' : 'trained';
  const trained = kind === 'trained';
  days.push({date, kind, load: trained ? 40 + (index % 5) * 20 : 0, hours: trained ? 1 + (index % 3) * 0.5 : 0,
   status: kind === 'paused' ? 'sick' : null});
 }
 const weeks = [];
 for (let date = FIRST; date <= TODAY; date = addDays(date, 7)) {
  const ramp = date < '2026-03-16' ? null : date === '2026-04-06' ? 9.4 : date === '2026-06-01' ? -6.2 : 4.1;
  weeks.push({start: date, ramp, band: ramp === null ? null : ramp > 7 ? 'above' : ramp < 3 ? 'below' : 'within',
   at_risk: ramp !== null && ramp > 7, partial: date === '2026-12-07'});
 }
 return {days, weeks, band: {low: 3, high: 7}, band_confirmed: false};
}

const analysis = {
 athlete_name: 'Rider Lee', today: TODAY,
 power_model: {date: TODAY, cp_watts: null, w_prime_joules: null, status: 'insufficient_efforts', efforts: []},
 power_history: [],
 load: {race_date: null, projected_form: null, power_rides: 0, estimated_rides: 0, strength_sessions: 0,
  days: [{date: TODAY, fitness: 40, fatigue: 32, form: 8, projected: false}]},
 consistency: consistency(),
};

async function install(page: Page) {
 await page.route('http://localhost:8000/**', async route => {
  const pathname = new URL(route.request().url()).pathname;
  const json = (body: unknown) => route.fulfill({contentType: 'application/json', body: JSON.stringify(body)});
  if (pathname === '/api/performance/analysis/') return json(analysis);
  if (pathname === '/api/auth/session/') return json({user: signedInUser, csrf_token: 'test'});
  if (pathname === '/api/dashboard/') return json({
   athlete: {id: 7, name: 'Rider Lee', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium', role: 'athlete', timezone: TIMEZONE},
   state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
   recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
   upcoming: [], announcements: [],
  });
  if (pathname === '/api/goal/') return json({goal: null, today: TODAY});
  if (pathname === '/api/goal/suggestion/') return json({suggestion: null, reason: 'few_rides'});
  if (pathname === '/api/strava/status/') return json({connected: false});
  if (pathname === '/api/activities/' || pathname === '/api/workouts/') return json([]);
  if (pathname.includes('/power-profile/')) return json(emptyPowerProfile);
  return json({});
 });
}

test.beforeAll(async () => {
 await startVite();
});

test.afterAll(() => {
 devServer?.kill('SIGTERM');
});

test('a rider reads a year of training days and weekly ramps at 360 px, every value in words @smoke', async ({page}) => {
 await page.setViewportSize({width: 360, height: 800});
 await install(page);
 await page.goto(baseURL + '/performance/analysis');

 const heatmap = page.getByRole('region', {name: 'Training consistency'});
 const trained = analysis.consistency.days.slice(-365).filter(day => day.kind === 'trained');
 const totalLoad = trained.reduce((sum, day) => sum + day.load, 0);
 await expect(heatmap.getByRole('heading', {level: 2})).toHaveText(
  `Trained on ${trained.length} of the last 365 days, total load ${totalLoad.toLocaleString('en-US')}`);
 await expect(heatmap.getByRole('status')).toHaveText(/^Fri, Dec 11, 2026: Load \d+, \d\.\d h$/);

 // Each kind of day reads differently, in words as well as by its mark.
 await expect(heatmap.getByText('Tue, Jun 2, 2026: Marked sick: paused, no training', {exact: true})).toBeAttached();
 await expect(heatmap.getByText('Wed, Jun 10, 2026: Session planned, not ridden', {exact: true})).toBeAttached();
 await expect(heatmap.getByText('Mon, Jan 5, 2026: No data recorded', {exact: true})).toBeAttached();
 await expect(page.locator('td[data-date="2025-12-11"]')).toHaveCount(0);   // before the 365 days
 await expect(page.locator('td[data-date="2025-12-12"]')).toHaveCount(1);
 const restDay = analysis.consistency.days.find(day => day.kind === 'rest')!;
 const paused = page.locator('td[data-date="2026-06-02"] .consistency-day');
 const rest = page.locator(`td[data-date="${restDay.date}"] .consistency-day`);
 const missing = page.locator('td[data-date="2026-01-05"] .consistency-day');
 const styles = await Promise.all([paused, rest, missing].map(cell => cell.evaluate(element => {
  const style = getComputedStyle(element);
  return `${style.backgroundImage}|${style.borderStyle}`;
 })));
 expect(new Set(styles).size).toBe(3);

 // Tapping a day shows its value; the rider can shade by hours instead.
 await page.locator('td[data-date="2026-06-10"]').click();
 await expect(heatmap.getByRole('status')).toHaveText('Wed, Jun 10, 2026: Session planned, not ridden');
 await heatmap.getByRole('radio', {name: 'Hours'}).check();
 await expect(heatmap.getByRole('heading', {level: 2})).toHaveText(/^Trained on \d+ of the last 365 days, \d+ hours$/);

 const ramp = page.getByRole('region', {name: 'Weekly fitness ramp'});
 await expect(ramp.getByRole('heading', {level: 2})).toHaveText('1 week raised fitness by more than 7, at risk of overreaching; latest the week of Apr 6');
 await expect(ramp.getByRole('status')).toHaveText('Week of Dec 7: Fitness +4.1 so far, within the band');
 await ramp.getByText('How this is worked out').click();
 await expect(ramp.getByText('Working estimate: the app’s own values, not a published standard.')).toBeVisible();
 await expect(ramp.getByText(/A rise of 3 to 7 a week counts as sustainable/)).toBeVisible();
 await ramp.getByText('Every week', {exact: true}).click();
 const table = ramp.getByRole('table');
 await expect(table.getByRole('row', {name: 'Apr 6 Fitness +9.4, above the band: at risk of overreaching'})).toBeVisible();
 await expect(table.getByRole('row', {name: 'Jun 1 Fitness −6.2, below the band'})).toBeVisible();
 await expect(table.getByRole('row', {name: 'Dec 8 No data'})).toBeVisible();

 const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
 expect(overflow).toBeLessThanOrEqual(0);
});
