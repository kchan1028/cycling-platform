import {test} from 'node:test';
import assert from 'node:assert/strict';
import {renderer} from '../renderRoutes';
import {PAGES} from '../../public/site';

const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, '\u2019').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const launch = renderer('getsurgeiq.com', {VITE_STRAVA_ENABLED: 'false'});
const full = renderer('getsurgeiq.com', {VITE_STRAVA_ENABLED: 'true', VITE_DEVICE_SYNC_ENABLED: 'true', VITE_SENTRY_DSN: 'https://key@example.test/1'});
const NOT_YET = 'Sending workouts straight to Garmin Connect or Wahoo is not available yet.';
const SAYS_SO = ['/', '/cycling/', '/about/', '/accounts/', '/privacy/', '/guides/fit-workout-files/', '/guides/export-workout-to-garmin/'];

test('until Garmin and Wahoo work, every page that covers them says "not available yet" and none offers them', async () => {
 const render = await launch;
 for (const path of SAYS_SO) assert.ok(text(render(path)).includes(NOT_YET), path);
 assert.match(text(render('/guides/garmin-training-calendar/')), /Not available yet: needs Garmin\u2019s approval/);
 for (const {path} of PAGES) {
  const body = text(render(path));
  assert.ok(!/if you connect (it|Garmin|Wahoo)|Connecting (Garmin|Wahoo)|(sync|sending)[^.]{0,30} isn\u2019t available|is unavailable/i.test(body), path);
 }
});

test('once they work, the same pages describe them and none says "not available yet" about sending', async () => {
 const render = await full;
 for (const path of SAYS_SO.filter(path => path !== '/privacy/')) assert.match(text(render(path)), /If you connect Garmin or Wahoo, you can send a workout straight/, path);
 for (const {path} of PAGES) assert.ok(!text(render(path)).includes(NOT_YET), path);
 assert.match(text(render('/privacy/')), /Connecting Garmin is optional.*Connecting Wahoo is optional/);
 assert.match(text(render('/privacy/')), /Strava, Garmin and Wahoo tokens are encrypted/);
});

test('the policy covers check-ins, coaching, emails, alerts and browser storage', async () => {
 for (const render of [await launch, await full]) {
  const privacy = text(render('/privacy/'));
  for (const fact of [/Daily check-ins:/, /private notes about you/, /Emails and browser alerts/, /Coaches also get a daily email unless they turn it off/,
   /\(local storage\)/, /Weekly summaries: eight weeks/, /except the note/, /Your FTP and weight, with their history/]) assert.match(privacy, fact);
  assert.doesNotMatch(privacy, /We don\u2019t use local storage|everything we store about you/);
  assert.match(text(render('/health-data-privacy/')), /sick or injured/);
 }
});

test('error reports are described only in a build that sends them, and participant lists only with events on', async () => {
 assert.doesNotMatch(text((await launch)('/privacy/')), /Sentry/);
 assert.match(text((await full)('/privacy/')), /Sentry receives a report when something breaks/);
 assert.doesNotMatch(text((await launch)('/privacy/')), /leaderboard/);
});
