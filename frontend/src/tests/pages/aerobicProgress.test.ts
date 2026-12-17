import {test} from 'node:test';
import assert from 'node:assert/strict';
import {aerobicFinding, decouplingRange, efRange, headlineSetting, trendLine, type AerobicProgress, type Trend} from '../../utils/aerobicProgress';

const up: Trend = {status: 'up', rides: 8, since: '2026-03-04', first: 1.21, latest: 1.31, change_pct: 8.3};
const tooFew: Trend = {status: 'too_few', rides: 3, needed: 6, needed_days: 56};
const progress = (trends: AerobicProgress['trends']): AerobicProgress => ({
 window_days: 365, rolling_days: 28, decoupling_good_pct: 5, rides: [], trends, considered: 0, left_out: [],
 rule_confirmed: false, how: '',
});
const month = (iso: string) => ({'2026-03-04': 'March'})[iso] ?? iso;

test('the heading names the trend, and the setting when both are shown', () => {
 assert.equal(aerobicFinding(progress({outdoor: up}), month), 'More power at the same heart rate since March');
 assert.equal(aerobicFinding(progress({indoor: {...up, status: 'down'}}), month), 'Less power at the same heart rate since March');
 assert.equal(aerobicFinding(progress({outdoor: {...up, status: 'flat'}, indoor: tooFew}), month),
  'Outdoor: about the same power at the same heart rate since March');
});

test('a setting with a trend leads, then the one with more steady rides', () => {
 assert.equal(headlineSetting(progress({outdoor: tooFew, indoor: {...up, rides: 6}})), 'indoor');
 assert.equal(headlineSetting(progress({outdoor: {...tooFew, rides: 2}, indoor: tooFew})), 'indoor');
 assert.equal(headlineSetting(progress({outdoor: {...tooFew, rides: 0}})), null);
});

test('too few rides, or none, are said plainly', () => {
 assert.equal(aerobicFinding(progress({outdoor: tooFew, indoor: {...tooFew, rides: 1}}), month), 'Too few steady rides yet to show a trend');
 assert.equal(aerobicFinding(progress({outdoor: {...tooFew, rides: 0}}), month), 'No steady endurance rides in the last 12 months');
 assert.equal(trendLine('indoor', tooFew, 28), 'Indoor: 3 steady rides. A trend needs 6 at least 56 days apart.');
 assert.equal(trendLine('outdoor', up, 28),
  'Outdoor: Efficiency Factor 1.21 → 1.31 (+8.3%), first and latest 28-day averages, from 8 steady rides.');
});

test('chart ranges pad the values and keep the decoupling reference line in view', () => {
 assert.deepEqual(efRange([1.21, 1.42]), {low: 1.1, high: 1.5});
 assert.deepEqual(decouplingRange([1.2, 3.4], 5), {low: 0, high: 7});
 assert.deepEqual(decouplingRange([-2.5, 9.1], 5), {low: -3, high: 11});
});
