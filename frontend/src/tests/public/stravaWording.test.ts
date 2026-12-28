import {test} from 'node:test';
import assert from 'node:assert/strict';
import {renderer} from '../renderRoutes';
import {PAGES} from '../../public/site';

const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, '\u2019').replace(/\s+/g, ' ');
const off = renderer('getsurgeiq.com', {VITE_STRAVA_ENABLED: 'false', VITE_GARMIN_ENABLED: 'false', VITE_WAHOO_ENABLED: 'false'});
const on = renderer('getsurgeiq.com', {VITE_STRAVA_ENABLED: 'true'});

// Pages that mention Strava as a place riders know, not as something SurgeIQ Lab imports from.
const GENERAL = ['/guides/berkeley-omnium/', '/guides/normalized-power/', '/guides/garmin-workout-troubleshooting/'];
const FOLLOWS = ['/', '/athletes/', '/coaches/', '/accounts/', '/about/', '/privacy/', '/health-data-privacy/', '/terms/',
 '/guides/efficiency-factor/', '/guides/export-workout-to-garmin/'];

test('with Strava off, no public page offers it or says we handle its data', async () => {
 const render = await off;
 for (const {path} of PAGES) {
  const body = text(render(path));
  if (!GENERAL.includes(path)) assert.ok(!/strava/i.test(body), `${path} mentions Strava`);
  assert.ok(!/(imported?|rides) from Strava|connect(ing)? Strava/i.test(body), `${path} offers Strava import`);
  assert.ok(!/\b(undefined|false|true)\b(?=[.,;])/.test(body), `${path} prints a raw value`);
 }
});

test('with Strava on, each of those pages describes it', async () => {
 const render = await on;
 for (const path of FOLLOWS) assert.match(text(render(path)), /Strava/, path);
 assert.match(text(render('/privacy/')), /Connecting Strava is optional/);
});

test('with Strava off, the pages say rides are uploaded as FIT files', async () => {
 const render = await off;
 for (const path of ['/', '/athletes/', '/accounts/', '/about/']) assert.match(text(render(path)), /upload (your )?rides as FIT files/i, path);
 assert.match(text(render('/accounts/')), /Do accounts sync with my bike computer\?/);
 assert.match(text(render('/guides/normalized-power/')), /the figure your bike computer saved in the file, and training load/);
});

test('the policies say what an uploaded ride stores, with Strava on or off', async () => {
 for (const render of [await off, await on]) {
  const privacy = text(render('/privacy/'));
  assert.match(privacy, /Rides you upload/);
  assert.match(privacy, /where each climb starts and ends/);
  assert.match(privacy, /including its GPS route and second-by-second data, only if you choose to keep it/);
  assert.match(privacy, /Uploaded rides: until you withdraw consent or delete your account/);
  assert.match(text(render('/health-data-privacy/')), /We keep the file itself.*only if you choose to keep it/);
  assert.doesNotMatch(text(render('/health-data-privacy/')), /never the GPS track/);
 }
});
