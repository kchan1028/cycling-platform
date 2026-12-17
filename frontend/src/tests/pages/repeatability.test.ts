import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {RepeatabilityData, RepeatabilityRide} from '../../api/performance';
import {effortsFinding, fadeFinding, leftOutNotes, splitRecent, thresholdFinding} from '../../utils/repeatability';

const rules = {w_prime_drop_pct: 20, cp_share_pct: 150, min_seconds: 5, gap_seconds: 30, fade_effort: 5, tte_share_pct: 95,
 tte_dip_seconds: 10, tte_min_minutes: 5, days: 365, recent_days: 42, confirmed: false};

function ride(id: number, date: string, fields: Partial<RepeatabilityRide> = {}): RepeatabilityRide {
 return {id, name: `Ride ${id}`, date, hard_efforts: 0, effort_watts: [], fade_pct: null, cp_watts: 260,
  tte_seconds: null, threshold_watts: 285, threshold_basis: 'ftp', ...fields};
}

function season(rides: RepeatabilityRide[], leftOut: RepeatabilityData['left_out'] = {not_worked_out: 0, no_cp: 0, no_threshold: 0}): RepeatabilityData {
 return {today: '2026-12-17', rides, left_out: leftOut, rules};
}

test('recent rides are those within the last six weeks', () => {
 const data = season([ride(1, '2026-11-05'), ride(2, '2026-11-06'), ride(3, '2026-12-17')]);
 const {recent, earlier} = splitRecent(data);
 assert.deepEqual(recent.map(item => item.id), [2, 3]);
 assert.deepEqual(earlier.map(item => item.id), [1]);
});

test('the title names the most hard efforts lately against earlier in the season', () => {
 const data = season([ride(1, '2026-08-01', {hard_efforts: 4}), ride(2, '2026-12-10', {hard_efforts: 7}), ride(3, '2026-12-12', {hard_efforts: 2})]);
 assert.equal(effortsFinding(data), 'Up to 7 hard efforts a ride in the last 6 weeks, against 4 earlier in the season');
 assert.equal(effortsFinding(season([ride(2, '2026-12-10', {hard_efforts: 1})])), 'Up to 1 hard effort a ride in the last 6 weeks');
 assert.equal(effortsFinding(season([ride(1, '2026-08-01', {hard_efforts: 3})])),
  'Up to 3 hard efforts a ride this season, none counted in the last 6 weeks');
 assert.equal(effortsFinding(season([ride(1, '2026-12-01', {hard_efforts: null})])), 'Hard efforts need a critical power estimate');
 assert.equal(effortsFinding(season([])), 'No rides with power checked for hard efforts yet');
});

test('fade averages recent rides with five hard efforts, else the season', () => {
 const data = season([ride(1, '2026-08-01', {fade_pct: 20}), ride(2, '2026-12-10', {fade_pct: 6.4}), ride(3, '2026-12-12', {fade_pct: 9.8})]);
 assert.equal(fadeFinding(data), 'The fifth hard effort averaged 8% below the first in the last 6 weeks (2 rides)');
 assert.equal(fadeFinding(season([ride(1, '2026-08-01', {fade_pct: -3})])), 'The fifth hard effort averaged 3% above the first this season (1 ride)');
 assert.equal(fadeFinding(season([ride(1, '2026-12-01')])), 'No ride had 5 hard efforts to compare yet');
});

test('time at threshold compares the longest stretch lately with earlier in the season', () => {
 const data = season([ride(1, '2026-08-01', {tte_seconds: 720}), ride(2, '2026-12-10', {tte_seconds: 1440})]);
 assert.equal(thresholdFinding(data), 'Threshold held for 24 min in the last 6 weeks, up from 12 min earlier in the season');
 assert.equal(thresholdFinding(season([ride(1, '2026-08-01', {tte_seconds: 1440}), ride(2, '2026-12-10', {tte_seconds: 720})])),
  'Threshold held for 12 min in the last 6 weeks, down from 24 min earlier in the season');
 assert.equal(thresholdFinding(season([ride(2, '2026-12-10', {tte_seconds: 600})])), 'Threshold held for 10 min in the last 6 weeks');
 assert.equal(thresholdFinding(season([ride(2, '2026-12-10')])), 'No stretch of 5 minutes or more at threshold yet');
});

test('rides left out are explained', () => {
 assert.deepEqual(leftOutNotes(season([], {not_worked_out: 2, no_recording: 1, no_cp: 1, no_threshold: 0})), [
  '2 rides with power haven’t been checked yet. Opening a ride checks it.',
  '1 ride with power has no recording left to check, so it isn’t shown.',
  '1 ride had no critical power estimate for its date, so hard efforts weren’t counted.',
 ]);
});
