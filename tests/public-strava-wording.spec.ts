// @covers frontend/src/features.ts
// @covers frontend/src/public/site.ts
// @covers frontend/src/public/pages/HomePage.tsx
// @covers frontend/src/public/pages/Hubs.tsx
// @covers frontend/src/public/pages/Accounts.tsx
// @covers frontend/src/public/pages/Trust.tsx
// @covers frontend/src/public/pages/guides/NormalizedPower.tsx
// @covers frontend/src/public/pages/guides/EfficiencyFactor.tsx
// @covers frontend/src/public/pages/guides/FitWorkoutFiles.tsx
// @covers frontend/src/public/pages/guides/garmin/ExportToGarmin.tsx
// @covers frontend/src/public/pages/guides/garmin/TrainingCalendar.tsx
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const frontendDir = path.resolve(process.cwd(), 'frontend');
const OFFERS_STRAVA = /imported? from Strava|rides from Strava|connect(ing)? Strava/i;

let offServer: ChildProcess | undefined;
let onServer: ChildProcess | undefined;
let offURL = '';
let onURL = '';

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

async function startVite(strava: 'true' | 'false'): Promise<{child: ChildProcess; url: string}> {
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
  env: {...process.env, BROWSER: 'none', VITE_STRAVA_ENABLED: strava, VITE_GARMIN_ENABLED: 'false', VITE_WAHOO_ENABLED: 'false'},
 });
 child.stdout?.on('data', chunk => { log += chunk; });
 child.stderr?.on('data', chunk => { log += chunk; });
 try {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
   if (child.exitCode != null) throw new Error(`Vite exited early\n${log}`);
   try {
    const response = await fetch(url);
    if (response.ok) return {child, url};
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

async function quietApi(page: Page) {
 await page.route('http://localhost:8000/**', route => route.fulfill({
  status: 401, contentType: 'application/json', body: '{}',
 }));
}

async function open(page: Page, origin: string, pathName: string) {
 await page.goto(origin + pathName);
}

test.beforeAll(async () => {
 const off = await startVite('false');
 offServer = off.child;
 offURL = off.url;
 try {
  const on = await startVite('true');
  onServer = on.child;
  onURL = on.url;
 } catch (error) {
  offServer.kill('SIGTERM');
  throw error;
 }
});

test.afterAll(() => {
 offServer?.kill('SIGTERM');
 onServer?.kill('SIGTERM');
});

test('with Strava off, the public pages say rides are uploaded and do not offer Strava @smoke', async ({page}) => {
 await quietApi(page);

 await open(page, offURL, '/');
 await expect(page.getByRole('heading', {name: 'Track'})).toBeVisible();
 await expect(page.getByText('Upload your rides as FIT files, mark sessions complete, and see training load, FTP-based zones and trends.')).toBeVisible();
 await expect(page.locator('body')).not.toContainText(/strava/i);

 await open(page, offURL, '/athletes/');
 await expect(page.getByRole('heading', {name: 'Track'})).toBeVisible();
 await expect(page.getByText('Upload your rides as FIT files, mark sessions complete, and see training load, zones based on your FTP, and trends.')).toBeVisible();
 await expect(page.locator('body')).not.toContainText(/strava/i);

 await open(page, offURL, '/accounts/');
 await expect(page.getByText('Upload your rides as FIT files, mark sessions complete, and see how weeks and months of training add up.')).toBeVisible();
 await expect(page.getByText('Upload a ride’s FIT file to keep it with duration, distance, power, heart rate and cadence')).toBeVisible();
 await expect(page.getByRole('heading', {name: 'Do accounts sync with my bike computer?'})).toBeVisible();
 await expect(page.getByText('You add rides by uploading the FIT files your bike computer records.')).toBeVisible();
 await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /keep the rides you upload/);
 await expect(page.locator('body')).not.toContainText(/strava/i);

 await open(page, offURL, '/coaches/');
 await expect(page.getByText('coaches never handle athletes’ device credentials.')).toBeVisible();
 await expect(page.locator('body')).not.toContainText(/strava/i);
});

test('with Strava off, the policies describe an uploaded ride and do not say we connect Strava @smoke', async ({page}) => {
 await quietApi(page);

 await open(page, offURL, '/about/');
 await expect(page.getByText('Importing rides from Garmin or Wahoo is not available yet. Upload rides as FIT files.')).toBeVisible();
 await expect(page.locator('body')).not.toContainText(/strava/i);

 await open(page, offURL, '/privacy/');
 await expect(page.getByRole('heading', {name: 'Rides you upload'})).toBeVisible();
 await expect(page.getByText('where each climb starts and ends')).toBeVisible();
 await expect(page.getByText('including its GPS route and second-by-second data, only if you choose to keep it')).toBeVisible();
 await expect(page.getByText('Uploaded rides: until you withdraw consent or delete your account.')).toBeVisible();
 await expect(page.getByText('That deletes your rides with any coach feedback on them, FTP, weight and their history, heart-rate zones, power test results, readiness history, weekly summaries, daily check-ins and share links.')).toBeVisible();
 await expect(page.getByText('every line of the notes with a number in it is deleted, even if you or a coach typed it')).toBeVisible();
 await expect(page.getByText('a library workout with watt targets still named “Race pacing: …”')).toBeVisible();
 await expect(page.getByText('A step’s name loses its numbers too, except lengths, repeats, percentages, cadence, road numbers and single digits, such as “20 min” or “3 × 12”.')).toBeVisible();
 await expect(page.getByText('FTP, weight and heart-rate zones, with their history, power test results and check-ins: until you withdraw consent or delete your account.')).toBeVisible();
 await expect(page.getByText('Weekly summaries: eight weeks, or until you withdraw consent or delete your account.')).toBeVisible();
 await expect(page.getByRole('heading', {name: 'Strava', exact: true})).toHaveCount(0);
 await expect(page.locator('body')).not.toContainText(OFFERS_STRAVA);
 await expect(page.locator('body')).not.toContainText(/strava/i);
 await expect(page.getByRole('heading', {name: 'Garmin and Wahoo'})).toBeVisible();
 await expect(page.getByText('we don’t receive data from either company or send your data to them.')).toBeVisible();
 await expect(page.getByText('When you change or delete a workout you’ve already sent to Garmin, its copy there is updated or removed.')).toBeVisible();
 await expect(page.getByText('When you delete a workout you’ve already sent to Wahoo, its copy there is removed; other changes aren’t sent to Wahoo.')).toBeVisible();
 await expect(page.getByText('we keep your user ID for that account and the workout’s ID until it has been removed there or you delete your SurgeIQ Lab account.')).toBeVisible();
 await expect(page.getByText('Garmin, only if you connected an account while that was on offer, for updates to and removals of workouts you’ve already sent, until you disconnect it.')).toBeVisible();
 await expect(page.getByText('Wahoo, only if you connected an account while that was on offer, for removals of workouts you’ve already sent, until you disconnect it.')).toBeVisible();

 await open(page, offURL, '/health-data-privacy/');
 await expect(page.getByText('From you (profile, workouts, daily check-ins, and rides you upload as FIT files) and from a coach you’ve accepted. From an uploaded ride we keep a summary and the figures worked out from it. We keep the file itself, with its GPS route and second-by-second heart rate and power, only if you choose to keep it.')).toBeVisible();
 await expect(page.getByText('That deletes your rides with any coach feedback on them, FTP, weight and their history, heart-rate zones, power test results, readiness history, weekly summaries, daily check-ins and share links.')).toBeVisible();
 await expect(page.getByText('A step’s name loses its numbers too, except lengths, repeats, percentages, cadence, road numbers and single digits, such as “20 min” or “3 × 12”.')).toBeVisible();
 await expect(page.getByText('Garmin, only if you connected an account while that was on offer: updates to workouts you’ve already sent, with their targets and notes, until you disconnect it.')).toBeVisible();
 await expect(page.getByText('Wahoo, only if you connected an account while that was on offer: requests to remove workouts you’ve already sent, without their targets or notes, until you disconnect it.')).toBeVisible();
 await expect(page.getByText('never the GPS track')).toHaveCount(0);
 await expect(page.locator('body')).not.toContainText(/strava/i);

 await open(page, offURL, '/terms/');
 await expect(page.getByText('Workout files you download are used on devices and apps we don’t control; how they display a workout may vary.')).toBeVisible();
 await expect(page.locator('body')).not.toContainText(/strava/i);
});

test('with Strava off, the guides that describe bringing a ride back say to upload the FIT file', async ({page}) => {
 await quietApi(page);

 await open(page, offURL, '/guides/normalized-power/');
 await expect(page.getByText('for rides you upload as FIT files, the normalized power shown is the figure your bike computer saved in the file, and training load is calculated from it and your FTP.')).toBeVisible();
 await expect(page.locator('body')).not.toContainText(OFFERS_STRAVA);

 await open(page, offURL, '/guides/efficiency-factor/');
 await expect(page.getByText('for rides you upload as FIT files, normalized power is the figure your bike computer saved in the file.')).toBeVisible();
 await expect(page.locator('body')).not.toContainText(/strava/i);

 await open(page, offURL, '/guides/export-workout-to-garmin/');
 await expect(page.getByRole('heading', {name: 'After the ride: planned vs completed'})).toBeVisible();
 await expect(page.getByText('you add the ride’s FIT file')).toBeVisible();
 await expect(page.getByText('rides you upload as FIT files')).toBeVisible();
 await expect(page.getByText('The Upload step is yours: copy the ride’s FIT file from the Edge, or download it from Garmin Connect, and upload it to SurgeIQ Lab, which doesn’t read rides from Garmin.')).toBeVisible();
 await expect(page.locator('body')).not.toContainText(/strava/i);

 await open(page, offURL, '/guides/fit-workout-files/');
 await expect(page.getByRole('cell', {name: 'The ride file you upload'})).toBeVisible();
 await expect(page.locator('body')).not.toContainText(/strava/i);

 await open(page, offURL, '/guides/garmin-training-calendar/');
 await expect(page.getByRole('cell', {name: 'Each session linked to the ride that completed it'})).toBeVisible();
 await expect(page.locator('body')).not.toContainText(/strava/i);
});

test('with Strava on, those pages describe connecting it and still say what an uploaded ride stores @smoke', async ({page}) => {
 await quietApi(page);

 await open(page, onURL, '/');
 await expect(page.getByText('Import rides from Strava, mark sessions complete, and see training load, FTP-based zones and trends.')).toBeVisible();

 await open(page, onURL, '/accounts/');
 await expect(page.getByText('Connect Strava to import rides with duration, distance, power, heart rate and cadence')).toBeVisible();
 await expect(page.getByText('Strava is only involved if you connect it, and disconnecting revokes our access and deletes what was imported from Strava.')).toBeVisible();
 await expect(page.getByRole('heading', {name: 'Do accounts sync with Strava or my bike computer?'})).toBeVisible();
 await expect(page.getByText('You can import rides from Strava once you connect it.')).toBeVisible();
 await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /import rides from Strava/);

 await open(page, onURL, '/privacy/');
 await expect(page.getByRole('heading', {name: 'Strava', exact: true})).toBeVisible();
 await expect(page.getByText('Connecting Strava is optional.')).toBeVisible();
 await expect(page.getByText('We don’t store GPS routes, maps or second-by-second data streams from Strava.')).toBeVisible();
 await expect(page.getByRole('heading', {name: 'Rides you upload'})).toBeVisible();
 await expect(page.getByText('including its GPS route and second-by-second data, only if you choose to keep it')).toBeVisible();
 await expect(page.getByText('Strava data: until you disconnect Strava, revoke access, delete the activity on Strava, or withdraw consent.')).toBeVisible();
 await expect(page.getByText('FTP, weight and heart-rate zones, with their history, power test results and check-ins: until you withdraw consent or delete your account.')).toBeVisible();
 await expect(page.getByText('A step’s name loses its numbers too, except lengths, repeats, percentages, cadence, road numbers and single digits, such as “20 min” or “3 × 12”.')).toBeVisible();

 await open(page, onURL, '/terms/');
 await expect(page.getByText('Connecting Strava is optional and governed by Strava’s terms.')).toBeVisible();

 await open(page, onURL, '/health-data-privacy/');
 await expect(page.getByText('and, if you connect it, from Strava')).toBeVisible();
 await expect(page.getByText('We keep the file itself, with its GPS route and second-by-second heart rate and power, only if you choose to keep it.')).toBeVisible();
 await expect(page.getByText('That disconnects Strava and deletes your rides with any coach feedback on them, FTP, weight and their history, heart-rate zones, power test results, readiness history, weekly summaries, daily check-ins and share links.')).toBeVisible();
 await expect(page.getByText('A step’s name loses its numbers too, except lengths, repeats, percentages, cadence, road numbers and single digits, such as “20 min” or “3 × 12”.')).toBeVisible();
 await expect(page.getByText('never the GPS track')).toHaveCount(0);
});
