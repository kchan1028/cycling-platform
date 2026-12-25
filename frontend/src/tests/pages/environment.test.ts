import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {EnvironmentData, EnvironmentPattern} from '../../api/performance';
import {environmentFinding, leftOutSummary, patternBasis, patternFinding, roundRange} from '../../utils/environment';

const few: EnvironmentPattern = {status: 'too_few', rides: 0};
const alike: EnvironmentPattern = {status: 'too_alike', rides: 12};
const lower: EnvironmentPattern = {status: 'lower', rides: 12, split: 22, change_pct: -6.2,
 more: {rides: 5, average: 150}, less: {rides: 7, average: 160}};
const ride = {id: 1, name: 'Ride', date: '2026-07-01', temperature: 22, altitude: 100, watts: 150, efficiency: null};
const data = (temperature: EnvironmentPattern[], altitude: EnvironmentPattern[] = [few, few], more: Partial<EnvironmentData> = {}): EnvironmentData => ({
 today: '2026-12-25', considered: 20, indoor: 0, rides: [ride], band: {low: 135, high: 144}, left_out: [],
 patterns: {temperature: {watts: temperature[0], efficiency: temperature[1]}, altitude: {watts: altitude[0], efficiency: altitude[1]}},
 rules: {days: 365, min_minutes: 10, per_side: 5, temperature_gap: 5, altitude_gap: 300, change_pct: 3, confirmed: false}, ...more,
});

test('a difference gives both sides and how far apart they are, without claiming a cause', () => {
 const found = data([lower, few]);
 assert.equal(patternFinding(found, 'temperature', 'watts'), 'Power at 135–144 bpm: 150 W at 22 °C or more, 160 W on cooler rides');
 assert.equal(patternBasis(found, 'temperature', 'watts'), 'From 5 rides at 22 °C or more and 7 cooler. That is 6.2% lower.');
 const same = data([few, few], [few, {...lower, status: 'same', split: 1200, change_pct: 0.8, more: {rides: 5, average: 1.21}, less: {rides: 7, average: 1.2}}]);
 assert.equal(patternFinding(same, 'altitude', 'efficiency'), 'Efficiency Factor on steady rides: about the same at 1,200 m or more as on lower rides');
 assert.equal(patternBasis(same, 'altitude', 'efficiency'), 'From 5 rides at 1,200 m or more and 7 lower. They averaged 1.21 and 1.20.');
});

test('too few or too alike rides say what a comparison needs', () => {
 const none = data([alike, few], [alike, {...few, rides: 1}]);
 assert.equal(patternFinding(none, 'temperature', 'efficiency'), 'Efficiency Factor on steady rides: too few rides to compare yet');
 assert.equal(patternBasis(none, 'temperature', 'efficiency'), 'No rides so far. A comparison needs at least 10: 5 warmer and 5 cooler.');
 assert.equal(patternBasis(none, 'altitude', 'efficiency'), '1 ride so far. A comparison needs at least 10: 5 higher and 5 lower.');
 assert.equal(patternFinding(none, 'altitude', 'watts'), 'Power at 135–144 bpm: your rides were at much the same altitude');
 assert.equal(patternBasis(none, 'altitude', 'watts'), '12 rides, but a comparison needs 5 on each side averaging at least 300 m apart.');
});

test('enough rides but nearly all on one side is not called too alike', () => {
 const found = data([{status: 'one_sided', rides: 10}, few], [alike, few]);
 assert.equal(patternFinding(found, 'temperature', 'watts'), 'Power at 135–144 bpm: too few warmer or cooler rides to compare yet');
 assert.equal(patternBasis(found, 'temperature', 'watts'), '10 rides, nearly all on one side. A comparison needs 5 on each side.');
 assert.equal(environmentFinding(found), 'Too few rides to compare heat or altitude yet');
});

test('the card heading leads with a difference, then a comparison, then why there is none', () => {
 const same: EnvironmentPattern = {...lower, status: 'same'};
 assert.match(environmentFinding(data([same, few], [lower, few])), /150 W at 22 m or more, 160 W on lower rides/);
 assert.match(environmentFinding(data([same, few])), /about the same at 22 °C or more as on cooler rides/);
 assert.equal(environmentFinding(data([alike, few])), 'Your rides were in conditions too alike to compare');
 assert.equal(environmentFinding(data([few, few])), 'Too few rides to compare heat or altitude yet');
 assert.equal(environmentFinding(data([few, few], [few, few], {rides: []})), 'No rides to compare by heat or altitude yet');
 assert.equal(environmentFinding(data([few, few], [few, few], {rides: [], considered: 0})), 'No outdoor rides in the last 365 days');
});

test('left-out rides are counted with the reason, indoor rides last', () => {
 assert.equal(leftOutSummary(data([few, few])), '');
 assert.equal(leftOutSummary(data([few, few], [few, few], {indoor: 3, left_out: [{reason: 'waiting', count: 2}]})),
  'Left out: not worked out yet (2), indoor (3).');
});

test('axes have round ends and are never flat', () => {
 assert.deepEqual(roundRange([8, 28], 5), {low: 5, high: 30});
 assert.deepEqual(roundRange([-3, -3], 5), {low: -5, high: 0});
 assert.deepEqual(roundRange([1.2, 1.2], 0.1), {low: 1.2, high: 1.3});
 assert.deepEqual(roundRange([100], 100), {low: 100, high: 200});
});
