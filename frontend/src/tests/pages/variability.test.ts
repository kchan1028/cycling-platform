import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
 axisRange, comparisonLine, hasTypicalLine, leftOutSummary, racesLine, variabilityFinding,
 type Comparison, type Variability, type VariabilityRide,
} from '../../utils/variability';

const few = (rides: number): Comparison => ({rides, typical: rides ? 1.16 : null, status: 'too_few', recent: null, before: null, since: null});
const compared = (status: 'less_even' | 'more_even' | 'same', recent: number, rides = 30): Comparison =>
 ({rides, typical: 1.15, status, recent, before: 1.15, since: '2026-09-03'});
const data = (settings: Variability['settings'], fields: Partial<Variability> = {}): Variability => ({
 today: '2026-12-17', rides: [], settings, races: {rides: 0, typical: null}, left_out: [], considered: 0,
 typical_rides: 10, how: '', rule_confirmed: false, ...fields,
});

test('the heading states the change, and prefers a setting that changed, then one that could be compared', () => {
 assert.equal(variabilityFinding(data({outdoor: compared('less_even', 1.2), indoor: few(0)})),
  'Outdoor endurance rides are less even lately: Variability Index 1.20, 1.15 before');
 assert.equal(variabilityFinding(data({outdoor: few(19), indoor: compared('more_even', 1.05, 20)})),
  'Indoor endurance rides are more even lately: Variability Index 1.05, 1.15 before');
 assert.equal(variabilityFinding(data({outdoor: compared('same', 1.16)})),
  'Outdoor endurance rides are about as even as before: Variability Index 1.16, 1.15 before');
 assert.equal(variabilityFinding(data({outdoor: compared('same', 1.16, 90), indoor: compared('less_even', 1.2, 48)})),
  'Indoor endurance rides are less even lately: Variability Index 1.20, 1.15 before');
 assert.equal(variabilityFinding(data({outdoor: few(3), indoor: few(5)})), 'Indoor endurance rides: typical Variability Index 1.16');
 assert.equal(variabilityFinding(data({outdoor: few(0)})), 'No endurance rides with power and a confirmed FTP yet');
});

test('each setting, the races and the rides left out are put into words', () => {
 const all = data({outdoor: compared('same', 1.16), indoor: few(1)}, {races: {rides: 1, typical: 1.2}, considered: 9,
  left_out: [{reason: 'no_power', count: 2}, {reason: 'hard', count: 1}]});
 assert.equal(comparisonLine(all, 'outdoor', () => 'Sep 3'), 'Outdoor: 1.16 over the last 10 rides (since Sep 3), 1.15 over the 20 before.');
 assert.equal(comparisonLine(all, 'indoor', () => ''), 'Indoor: typically 1.16 over 1 ride. A comparison needs 20.');
 assert.equal(racesLine(all), 'Races: typically 1.20 over 1 race, at any intensity and not part of the comparison.');
 assert.equal(leftOutSummary(all), '3 of 9 rides in the last 12 months are left out: 2 with no power recorded, 1 harder than endurance.');
 assert.equal(leftOutSummary(data({})), null);
});

test('the axis stops at 1.50 and counts the rides above it', () => {
 assert.deepEqual(axisRange([1.05, 1.12]), {low: 1, high: 1.2, above: 0});
 assert.deepEqual(axisRange([1.05, 1.84]), {low: 1, high: 1.5, above: 1});
 assert.deepEqual(axisRange([0.99, 1.31]), {low: 0.9, high: 1.4, above: 0});
});

test('a line is promised only once its medians span two days', () => {
 const ride = (date: string, typical: number | null): VariabilityRide =>
  ({id: 1, name: '', date, kind: 'outdoor', vi: 1.1, avg_power: 160, normalized_power: 176, typical});
 assert.equal(hasTypicalLine([ride('2026-01-01', null), ride('2026-01-02', 1.1)], 'outdoor'), false);
 assert.equal(hasTypicalLine([ride('2026-01-02', 1.1), ride('2026-01-03', 1.1)], 'outdoor'), true);
 assert.equal(hasTypicalLine([ride('2026-01-02', 1.1), ride('2026-01-02', 1.2)], 'outdoor'), false);
 assert.equal(hasTypicalLine([ride('2026-01-02', 1.1), ride('2026-01-03', 1.1)], 'indoor'), false);
});
