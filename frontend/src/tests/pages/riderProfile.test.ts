import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {RiderProfileAxis, RiderProfileData, RiderProfileSeries} from '../../api/performance';
import {axisDetail, axisReason, axisValue, radarShares, riderProfileFinding, seriesLabel, untypedLine, weakestLine} from '../../utils/riderProfile';

const axis = (name: string, value: number | null, fields: Partial<RiderProfileAxis> = {}): RiderProfileAxis =>
 ({axis: name, label: name === 'durability' ? 'Durability' : `${name} s`, tests: 'test', value, reason: value === null ? 'no_effort' : null, ...fields});
const series = (key: RiderProfileSeries['key'], values: (number | null)[], rides = 4): RiderProfileSeries =>
 ({key, label: key, rides, rides_with_power: rides, axes: ['5', '60', '300', '1200', 'durability'].map((name, i) => axis(name, values[i]))});
const data = (fields: Partial<RiderProfileData> = {}): RiderProfileData => ({
 series: [series('recent', [14, 8, 5, 4.5, 89]), series('previous', [15.7, null, 5.5, 4.2, null]),
  series('all_time', [16, 9, 6, 4.6, 95]), series('races', [null, null, null, null, null], 0)],
 weakest: {judged: true, axis: '5', label: '5 s', tests: 'sprint', relative: 85},
 race_type: 'all', ride_type: 'all', untyped_races: 0, durability_kj: 2000, window_days: 90, min_rides: 3, margin_pct: 10, rule_confirmed: false, weight_confirmed: true,
 ...fields,
});

test('the heading and sentence name the weakest axis, for the rider or their coach', () => {
 assert.equal(riderProfileFinding(data()), '5 s is your weakest axis');
 assert.equal(riderProfileFinding(data(), true), '5 s is their weakest axis');
 assert.equal(weakestLine(data()), 'Over the last 90 days your 5 s power (sprint) is 85 against your own average of 100, your lowest relative limiter.');
 const even = data({weakest: {judged: true, axis: null}});
 assert.equal(riderProfileFinding(even), 'No axis stands out as your weakest');
 assert.equal(weakestLine(even), 'Over the last 90 days none of 5 s, 1, 5 or 20-minute power is 10% or more below your own average.');
});

test('an unjudged block says why with the power profile’s reason', () => {
 const few = data({weakest: {judged: false, reason: 'few_rides', rides_with_power: 1}});
 assert.equal(riderProfileFinding(few), 'Not enough efforts to name your weakest axis yet');
 assert.equal(weakestLine(few), 'Over the last 90 days: Only 1 ride with power in this period; at least 3 are needed to judge the shape.');
});

test('values, details and empty reasons read as text', () => {
 assert.equal(axisValue(axis('5', 14, {watts: 980, weight_kg: 70, date: '2026-12-11'})), '14.0 W/kg');
 assert.equal(axisDetail(axis('5', 14, {watts: 980, weight_kg: 70, date: '2026-12-11'})), '980 W at 70 kg · 2026-12-11');
 assert.equal(axisValue(axis('durability', 89)), '89%');
 assert.equal(axisDetail(axis('durability', 89, {watts: 280, fresh_watts: 315, date: '2026-12-11'})), '280 W of 315 W fresh · 2026-12-11');
 const d = data();
 const [recent, previous, allTime, races] = d.series;
 assert.equal(axisReason(previous.axes[1], previous, d), 'No 60 s effort in these 90 days.');
 assert.equal(axisReason(allTime.axes[1], allTime, d), 'No 60 s effort saved yet.');
 assert.equal(axisReason(races.axes[0], races, d), 'No rides marked as races.');
 assert.equal(axisReason(previous.axes[4], previous, d), 'No 20-minute effort after 2,000 kJ on a ride with a fresh 20-minute best.');
 const noWeight = axis('5', null, {reason: 'no_weight', watts: 900, date: '2026-12-11'});
 assert.equal(axisReason(noWeight, recent, data({weight_confirmed: false})), '900 W. Confirm your FTP and weight in Profile to see W/kg.');
 assert.equal(axisReason(noWeight, recent, d), '900 W, but no weight saved for 2026-12-11.');
 assert.equal(seriesLabel(races, {race_type: 'all', ride_type: 'outdoor'}), 'Your outdoor races');
 assert.equal(seriesLabel(races, {race_type: 'all', ride_type: 'all'}, true), 'Their races');
 assert.equal(seriesLabel(races, {race_type: 'criterium', ride_type: 'outdoor'}), 'Your outdoor criteriums');
 assert.equal(seriesLabel(races, {race_type: 'time_trial', ride_type: 'all'}, true), 'Their time trials');
 assert.equal(axisReason(races.axes[0], races, data({race_type: 'gravel'})), 'No races of this kind.');
});

test('races with no race type are counted, for the rider or their coach', () => {
 assert.equal(untypedLine(data()), '');
 assert.equal(untypedLine(data({untyped_races: 1})),
  '1 of your races has no race type, so only All race types includes it. Set the type on the ride page.');
 assert.equal(untypedLine(data({untyped_races: 3, ride_type: 'indoor'}), true),
  '3 of their indoor races have no race type, so only All race types includes them.');
});

test('power axes run to the highest value on them and durability to 100%', () => {
 const [recent, previous, allTime, races] = radarShares(data());
 assert.equal(allTime[0], 1);
 assert.equal(recent[0], 14 / 16);
 assert.equal(recent[4], 0.89);
 assert.equal(previous[1], null);
 assert.deepEqual(races, [null, null, null, null, null]);
});
