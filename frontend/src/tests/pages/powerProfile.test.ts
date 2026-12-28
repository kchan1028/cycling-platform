import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {PowerProfileData, PowerProfilePeriod} from '../../api/performance';
import {limiterNote, limiterRuleText, notJudgedReason, powerProfileFinding, profileChange, profileGapNote, profileHow, relativeLabel, teamProfileLine} from '../../utils/powerProfile';

// Dates follow the reader's locale. Built here without the app's own formatter, so a fault in it shows up.
const longDate = new Intl.DateTimeFormat(undefined, {month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'});
const SEP_17 = longDate.format(Date.UTC(2026, 8, 17)), DEC_16 = longDate.format(Date.UTC(2026, 11, 16));

const durations = [
 {seconds: 5, duration: '5 s', tests: 'sprint'}, {seconds: 60, duration: '1 min', tests: 'anaerobic capacity'},
 {seconds: 300, duration: '5 min', tests: 'VO2max'}, {seconds: 1200, duration: '20 min', tests: 'threshold'},
];
const period = (fields: Partial<PowerProfilePeriod>): PowerProfilePeriod =>
 ({start: '2026-09-17', end: '2026-12-16', rides: 5, rides_with_power: 5, efforts: [], judged: true, ...fields});
const data = (...periods: PowerProfilePeriod[]): PowerProfileData =>
 ({durations, even_shape: [], margin_pct: 10, min_rides: 3, window_days: 90, periods});

const sprinter = period({relative: {'5': 120, '60': 100, '300': 98, '1200': 85}, strengths: [5], limiters: [1200], type: 'sprinter', type_label: 'Sprinter'});
const allRounder = period({end: '2026-09-17', relative: {'5': 100, '60': 100, '300': 100, '1200': 100}, strengths: [], limiters: [],
 type: 'all_rounder', type_label: 'All-rounder'});

test('the heading names relative strengths and limiters, or an even shape', () => {
 assert.equal(powerProfileFinding(data(sprinter)), 'Sprinter shape: 5 s is your relative strength; 20 min is your relative limiter');
 assert.equal(powerProfileFinding(data(period({strengths: [300, 1200], limiters: [], type_label: 'Time trial or climbing'}))),
  'Time trial or climbing shape: 5 min and 20 min are your relative strengths');
 const all = {'5': 100, '60': 100, '300': 100, '1200': 100};
 assert.equal(powerProfileFinding(data({...allRounder, relative: all})), 'Your 5 s, 1 min, 5 min and 20 min power are evenly matched: an all-rounder shape');
 assert.equal(powerProfileFinding(data({...allRounder, relative: {'5': 100, '300': 100, '1200': 100}})),
  'Your 5 s, 5 min and 20 min power are evenly matched: an all-rounder shape');
 assert.equal(powerProfileFinding(data(period({judged: false, reason: 'few_rides'}))), 'Not enough measured efforts to judge your power profile yet');
});

test('says what is missing instead of judging', () => {
 assert.match(notJudgedReason(period({judged: false, reason: 'few_rides', rides_with_power: 1}), 3), /Only 1 ride with power.*at least 3/);
 assert.match(notJudgedReason(period({judged: false, reason: 'few_rides', rides_with_power: 0}), 3), /power meter/);
 assert.match(notJudgedReason(period({judged: false, reason: 'no_20_min'}), 3), /No 20-minute/);
});

test('the change compares with the latest earlier block that could be judged', () => {
 const skipped = period({judged: false, reason: 'few_rides'});
 assert.equal(profileChange(data(sprinter, skipped, allRounder)),
  `Since the 90 days to ${SEP_17}: All-rounder to sprinter, 5 s went from near your average to relative strength and 20 min went from near your average to relative limiter.`);
 assert.equal(profileChange(data(allRounder, allRounder)), `Same shape as the 90 days to ${SEP_17} (all-rounder).`);
 assert.equal(profileChange(data(sprinter, skipped)), null);
 assert.equal(relativeLabel(60, sprinter), 'Near your average');
 // A duration missing from either block never counts as a change.
 const noSprint = {...allRounder, relative: {'60': 100, '300': 100, '1200': 100}};
 assert.equal(profileChange(data({...sprinter, strengths: [], limiters: [1200], type: 'time_trial', type_label: 'Time trial or climbing'}, noSprint)),
  `Since the 90 days to ${SEP_17}: All-rounder to time trial or climbing and 20 min went from near your average to relative limiter.`);
 // Same memberships but a new strongest duration still reports the new type.
 const ttStrengths = period({end: '2026-09-17', relative: {'5': 112, '60': 100, '300': 115, '1200': 90}, strengths: [5, 300], limiters: [], type: 'time_trial', type_label: 'Time trial or climbing'});
 const spStrengths = {...ttStrengths, end: '2026-12-16', relative: {'5': 118, '60': 100, '300': 111, '1200': 88}, type: 'sprinter' as const, type_label: 'Sprinter'};
 assert.equal(profileChange(data(spStrengths, ttStrengths)), `Since the 90 days to ${SEP_17}: Time trial or climbing to sprinter.`);
 assert.equal(relativeLabel(5, noSprint), 'No best');
});

test('the coach note lists only limiters', () => {
 assert.equal(limiterNote(data(sprinter)), `Power profile, 90 days to ${DEC_16}: 20 min (threshold) relatively weak against their other durations.`);
 assert.equal(limiterNote(data(allRounder)), '');
 assert.equal(limiterNote(data(period({judged: false}))), '');
});

test('how the profile is worked out uses the API values and the rider’s own bests', () => {
 const effort = (seconds: number, duration: string, watts: number) =>
  ({seconds, duration, tests: '', watts, w_kg: null, weight_kg: null, ride_id: 1, ride: 'Ride', date: '2026-12-01'});
 const latest = period({relative: {'5': 100, '60': 100, '300': 96, '1200': 104}, strengths: [], limiters: [],
  efforts: [effort(5, '5 s', 1170), effort(300, '5 min', 320), effort(1200, '20 min', 300)]});
 const shaped = {...data(latest), even_shape: [{seconds: 5, ratio: 3.9}, {seconds: 300, ratio: 1.12}, {seconds: 1200, ratio: 1}], min_durations: 3};
 const how = profileHow(shaped);
 assert.match(how.method, /last 90 days.*\(5 s 3\.9×, 5 min 1\.12× of 20 min power\).*10% or more above.*3 rides with power, a 20 min best and 3 durations/);
 assert.ok(how.lines.includes('Your 5 min best, 320 W, is 1.07× your 20 min best of 300 W; the reference is 1.12×, so 5 min power sits at 96, 4% below your own average.'));
 assert.ok(how.lines.includes('Your 5 s best, 1170 W, is 3.90× your 20 min best of 300 W; the reference is 3.9×, so 5 s power sits at 100, on your own average.'));
 assert.match(how.lines.at(-1)!, /^Your 20 min best, 300 W, .* sits at 104, 4% above your own average\.$/);
 assert.match(profileHow(shaped, true).method, /their 20 min best.*describes this rider/);
 // Not judged: the method alone.
 assert.deepEqual(profileHow(data(period({judged: false, reason: 'few_rides'}))).lines, []);
});

test('the weekly-plan rule names each limiter’s session and the weeks that lean', () => {
 assert.equal(limiterRuleText({sessions: [{seconds: 5, duration: '5 s', session: 'Sprints'}, {seconds: 300, duration: '5 min', session: 'VO2max'}],
  weeks: ['Maintain fitness', 'Progressive overload'], confirmed: false}),
  'Each limiter has its own session: 5 s, Sprints; 5 min, VO2max. Only Maintain fitness and Progressive overload weeks lean toward it.');
 assert.equal(limiterRuleText(undefined), '');
});

test('the team table names the type and limiters, or says there is too little data', () => {
 const profile = {judged: true as const, type: 'time_trial' as const, type_label: 'Time trial or climbing'};
 assert.equal(teamProfileLine({...profile, limiters: [{seconds: 5, duration: '5 s'}, {seconds: 60, duration: '1 min'}]}),
  'Time trial or climbing · limiter 5 s and 1 min');
 assert.equal(teamProfileLine({...profile, type: 'all_rounder', type_label: 'All-rounder', limiters: []}), 'All-rounder · no limiter');
 assert.equal(teamProfileLine({judged: false, reason: 'few_rides'}), 'Too little data');
});

test('the setup step says what rides would fill in the power profile', () => {
 const gap = {rides_with_power: 0, min_rides: 3, window_days: 90};
 assert.equal(profileGapNote({...gap, reason: 'few_rides'}),
  'No rides with power in the last 90 days. 3 rides with a power meter or smart trainer fill in your power profile.');
 assert.equal(profileGapNote({...gap, reason: 'few_rides', rides_with_power: 1}),
  'Only 1 ride with power in the last 90 days. 2 more fill in your power profile.');
 assert.equal(profileGapNote({...gap, reason: 'few_rides', rides_with_power: 2}),
  'Only 2 rides with power in the last 90 days. 1 more fills in your power profile.');
 assert.match(profileGapNote({...gap, reason: 'no_20_min', rides_with_power: 4}), /hard 20 minutes/);
 assert.match(profileGapNote({...gap, reason: 'few_durations', rides_with_power: 4}), /sprint, a hard minute or a hard 5 minutes/);
});
