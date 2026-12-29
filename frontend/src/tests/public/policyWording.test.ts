import {test} from 'node:test';
import assert from 'node:assert/strict';
import {renderer} from '../renderRoutes';
import {PAGES} from '../../public/site';

const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, '\u2019').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const launch = renderer('getsurgeiq.com', {VITE_STRAVA_ENABLED: 'false', VITE_GARMIN_ENABLED: 'false', VITE_WAHOO_ENABLED: 'false'});
const full = renderer('getsurgeiq.com', {VITE_STRAVA_ENABLED: 'true', VITE_GARMIN_ENABLED: 'true', VITE_WAHOO_ENABLED: 'true', VITE_SENTRY_DSN: 'https://key@example.test/1'});
const garminOnly = renderer('getsurgeiq.com', {VITE_STRAVA_ENABLED: 'false', VITE_GARMIN_ENABLED: 'true', VITE_WAHOO_ENABLED: 'false'});
const wahooOnly = renderer('getsurgeiq.com', {VITE_STRAVA_ENABLED: 'false', VITE_GARMIN_ENABLED: 'false', VITE_WAHOO_ENABLED: 'true'});
const NOT_YET = 'Sending workouts straight to Garmin Connect or Wahoo is not available yet.';
const SAYS_SO = ['/', '/cycling/', '/about/', '/accounts/', '/guides/fit-workout-files/', '/guides/export-workout-to-garmin/'];

test('until Garmin and Wahoo work, every page that covers them says "not available yet" and none offers them', async () => {
 const render = await launch;
 for (const path of SAYS_SO) assert.ok(text(render(path)).includes(NOT_YET), path);
 assert.match(text(render('/privacy/')), /Connecting Garmin or Wahoo is not available yet\. Unless you connected an account while that was on offer, we don\u2019t receive data from either company/);
 assert.match(text(render('/guides/garmin-training-calendar/')), /Not available yet: needs Garmin\u2019s approval/);
 for (const {path} of PAGES) {
  const body = text(render(path));
  assert.ok(!/if you connect (it|Garmin|Wahoo)|Connecting (Garmin|Wahoo) is optional|(sync|sending)[^.]{0,30} isn\u2019t available|is unavailable/i.test(body), path);
 }
});

test('once they work, the same pages describe them and none says "not available yet" about sending', async () => {
 const render = await full;
 for (const path of SAYS_SO) assert.match(text(render(path)), /If you connect Garmin or Wahoo, you can send a workout straight/, path);
 for (const {path} of PAGES) assert.ok(!text(render(path)).includes(NOT_YET), path);
 assert.match(text(render('/privacy/')), /Connecting Garmin is optional.*Connecting Wahoo is optional/);
 assert.match(text(render('/privacy/')), /access tokens for services you connect are encrypted/);
});

test('the policy covers check-ins, coaching, emails, alerts and browser storage', async () => {
 for (const render of [await launch, await full]) {
  const privacy = text(render('/privacy/'));
  for (const fact of [/Daily check-ins:/, /private notes about you/, /Emails and browser alerts/, /Coaches also get a daily email unless they turn it off/,
   /\(local storage\)/, /Weekly summaries: eight weeks/, /except the note/, /FTP, weight and their\s+history/]) assert.match(privacy, fact);
  assert.doesNotMatch(privacy, /We don\u2019t use local storage|everything we store about you/);
  assert.match(text(render('/health-data-privacy/')), /sick or injured/);
 }
});

test('error reports are described only in a build that sends them, and participant lists only with events on', async () => {
 assert.doesNotMatch(text((await launch)('/privacy/')), /Sentry/);
 assert.match(text((await full)('/privacy/')), /Sentry receives a report when something breaks/);
 assert.doesNotMatch(text((await launch)('/privacy/')), /leaderboard/);
});

const WAHOO_FACTS = [/Connecting Wahoo is optional/, /we fetch your recent workouts with your consent and keep only completed cycling summaries/,
 /sport type, start time, duration, distance, ascent, power, heart rate, cadence and training load/, /delete the tokens, IDs, and imported Wahoo rides/,
 /Wahoo , only if you connect it, for workouts you send and rides you import/];
const GARMIN_FACTS = [/Connecting Garmin is optional/, /We don\u2019t read activities or health data from Garmin/, /delete the tokens and IDs/,
 /Garmin , only if you connect it, and only for workouts you send/];

test('with only one of them on, the policy covers that one and says the other is not available yet', async () => {
 const garmin = (await garminOnly)('/privacy/'), wahoo = (await wahooOnly)('/privacy/');
 for (const fact of GARMIN_FACTS) { assert.match(text(garmin), fact); assert.doesNotMatch(text(wahoo), fact); }
 for (const fact of WAHOO_FACTS) { assert.match(text(wahoo), fact); assert.doesNotMatch(text(garmin), fact); }
 assert.match(text(garmin), /Connecting Wahoo is not available yet\. Unless you connected an account while that was on offer, we don\u2019t receive data from it/);
 assert.match(text(wahoo), /Connecting Garmin is not available yet\. Unless you connected an account while that was on offer, we don\u2019t receive data from it/);
 assert.match(text((await wahooOnly)('/health-data-privacy/')), /If you connect Wahoo and import rides, we keep completed cycling summaries, including available power, heart rate and cadence averages/);
 for (const off of [await garminOnly, await launch]) assert.match(text(off('/health-data-privacy/')), /Connecting Wahoo is not available yet\. If you connected it while that was on offer, we keep the completed cycling summaries you imported, including available power, heart rate and cadence averages, until you disconnect it/);
 assert.match(text((await wahooOnly)('/about/')), /Importing rides from Garmin is not available yet\. Import rides from Wahoo or a FIT file/);
 assert.match(text((await garminOnly)('/')), /Sending to Wahoo is not available yet/);
 assert.match(text((await wahooOnly)('/')), /Sending to Garmin Connect is not available yet/);
});

test('with both on, the policy covers both in full', async () => {
 for (const fact of [...GARMIN_FACTS, ...WAHOO_FACTS]) assert.match(text((await full)('/privacy/')), fact);
});

test('the Garmin calendar guide says each workout is sent by hand and may need sending again', async () => {
 const guide = text((await garminOnly)('/guides/garmin-training-calendar/'));
 assert.match(guide, /you choose Send for each workout/);
 assert.match(guide, /tells you if an update didn\u2019t reach Garmin and the workout needs sending again/);
 assert.doesNotMatch(guide, /Garmin calendar automatically (With|Available)/);
});

test('the policies say what outlasts a withdrawal, a disconnect and a coach, and what Garmin and Wahoo receive', async () => {
 for (const render of [await launch, await full]) {
  for (const path of ['/privacy/', '/health-data-privacy/']) assert.match(text(render(path)), /plans and workouts stay until you delete your account, but without the targets, reasons and results we worked out from that data/, path);
  assert.match(text(render('/privacy/')), /Their feedback on your rides, and your replies, stay as long as the ride does\. Notes they wrote on your goal or power profile also stay/);
 }
 const all = text((await full)('/privacy/'));
 assert.match(all, /Garmin receives the workout\u2019s name, any notes on it/);
 assert.match(all, /Wahoo receives the workout\u2019s name, any notes on it.*your FTP if you\u2019ve confirmed it/);
 assert.match(all, /already worked out from those rides stay with your account/);
 assert.match(all, /we keep your Garmin user ID and that workout\u2019s ID until it has been\s+removed there or you delete your account\. We can only try again if you reconnect the same account/);
 assert.match(all, /we keep your Wahoo user ID and that workout\u2019s ID until it has been\s+removed there or you delete your account\. We can only try again if you reconnect the same account/);
 assert.match(text((await full)('/health-data-privacy/')), /Garmin or Wahoo, if you connect it, for each workout you send.*for Wahoo your FTP/);
 assert.doesNotMatch(text((await garminOnly)('/health-data-privacy/')), /for Wahoo your FTP/);
 assert.doesNotMatch(text((await launch)('/health-data-privacy/')), /for each workout you send/);
});

test('a service that is off is still named as a recipient for riders who connected it earlier', async () => {
 // Garmin copies follow edits; Wahoo copies change only when the rider sends again, so an off Wahoo gets removals alone.
 const FACTS = {
  Garmin: {'/privacy/': [/Garmin , only if you connected an account while that was on offer, for updates to and removals of workouts you\u2019ve already sent, until you disconnect it/,
    /When you change or delete a workout you\u2019ve already sent to Garmin, its copy there is updated or removed\./],
   '/health-data-privacy/': [/Garmin, only if you connected an account while that was on offer: updates to workouts you\u2019ve already sent, with their targets and notes, until you disconnect it/]},
  Wahoo: {'/privacy/': [/Wahoo , only if you connected an account while that was on offer, for removals of workouts you\u2019ve already sent, until you disconnect it/,
    /When you delete a workout you\u2019ve already sent to Wahoo, its copy there is removed; other changes aren\u2019t sent to Wahoo\./],
   '/health-data-privacy/': [/Wahoo, only if you connected an account while that was on offer: requests to remove workouts you\u2019ve already sent, without their targets or notes, until you disconnect it/]},
 };
 for (const [render, off] of [[await launch, ['Garmin', 'Wahoo']], [await garminOnly, ['Wahoo']], [await wahooOnly, ['Garmin']]] as const) {
  for (const [name, pages] of Object.entries(FACTS)) for (const [path, facts] of Object.entries(pages)) for (const fact of facts) {
   if ((off as readonly string[]).includes(name)) assert.match(text(render(path)), fact); else assert.doesNotMatch(text(render(path)), fact);
  }
  assert.match(text(render('/privacy/')), /we keep your user ID for that account and the workout\u2019s ID until it has been removed there or you delete your SurgeIQ Lab account/);
 }
 for (const path of ['/privacy/', '/health-data-privacy/']) assert.doesNotMatch(text((await full)(path)), /only if you connected an account while/);
});

test('the policies agree that messages and private notes go when coaching ends', async () => {
 const privacy = text((await launch)('/privacy/'));
 assert.match(privacy, /messages and a coach\u2019s private notes stay until the coaching ends/);
 assert.doesNotMatch(privacy, /messages and coaches\u2019 notes stay\s+until you delete your account/);
 assert.match(text((await launch)('/health-data-privacy/')), /A coach\u2019s private notes about you are also deleted when the coaching ends/);
});

test('the policies say coach feedback goes with the rides a withdrawal deletes', async () => {
 for (const path of ['/privacy/', '/health-data-privacy/']) {
  const policy = text((await launch)(path));
  assert.match(policy, /deletes\s+your rides with any coach feedback on them, FTP, weight and their\s+history,\s+heart-rate zones, power test results/, path);
  assert.doesNotMatch(policy, /notes and feedback stay/, path);
 }
 assert.match(text((await launch)('/privacy/')), /FTP, weight and heart-rate zones, with their history, power test results and check-ins: until you withdraw consent/);
 assert.match(text((await launch)('/privacy/')), /A coach\u2019s feedback on a ride, and your replies: until the ride is deleted/);
});
