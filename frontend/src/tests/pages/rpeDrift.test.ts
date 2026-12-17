import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bandRange, comparisonText, leftOutSummary, rpeDriftFinding, type Comparison, type RpeDrift} from '../../utils/rpeDrift';

const compare = (fields: Partial<Comparison>): Comparison => ({
 band: 'steady', status: 'too_few', recent_rides: 0, baseline_rides: 0, recent_rpe: null, baseline_rpe: null,
 recent_if: null, baseline_if: null, change: null, ...fields,
});

const drift = (comparisons: Comparison[], fields: Partial<RpeDrift> = {}): RpeDrift => ({
 today: '2026-12-17', comparisons, considered: 10, left_out: [], chart_days: 182, window_days: 21, baseline_days: 42,
 rise: 1, min_rides: 2, if_tolerance: 0.03, how: '', rule_confirmed: false,
 rides: [{id: 1, name: 'Ride', date: '2026-12-16', rpe: 6, intensity_factor: 0.7, band: 'steady', rolling_rpe: 6}],
 bands: [
  {key: 'easy', label: 'Easy', low: null, high: 0.65}, {key: 'steady', label: 'Steady', low: 0.65, high: 0.8},
  {key: 'hard', label: 'Hard', low: 0.8, high: 0.95}, {key: 'very_hard', label: 'Very hard', low: 0.95, high: null},
 ],
 ...fields,
});

const harder = compare({status: 'harder', recent_rides: 3, baseline_rides: 3, recent_rpe: 6, baseline_rpe: 4.5, change: 1.5});

test('the heading names the clearest rise at the same intensity with both averages', () => {
 const easier = compare({band: 'easy', status: 'easier', recent_rides: 4, recent_rpe: 2, baseline_rpe: 3.5, change: -1.5});
 assert.equal(rpeDriftFinding(drift([easier, harder])), 'Steady rides feel harder: RPE 6.0 in the last 3 weeks, 4.5 before');
 assert.equal(rpeDriftFinding(drift([easier])), 'Easy rides feel easier: RPE 2.0 in the last 3 weeks, 3.5 before');
 const same = compare({band: 'hard', status: 'same', recent_rides: 2, recent_rpe: 7, baseline_rpe: 6.5, change: 0.5});
 assert.equal(rpeDriftFinding(drift([same])), 'Hard rides feel about the same: RPE 7.0 in the last 3 weeks, 6.5 before');
});

test('the heading says when nothing can be compared yet', () => {
 assert.equal(rpeDriftFinding(drift([compare({})])), 'Not enough rides at the same intensity to compare the last 3 weeks with the 6 weeks before yet');
 assert.equal(rpeDriftFinding(drift([compare({status: 'harder_rides'})])), 'Your last 3 weeks of rides were harder, so a higher RPE is expected');
 assert.equal(rpeDriftFinding(drift([], {rides: []})), 'No rides with an RPE, power and a confirmed FTP yet');
});

test('each band and comparison is written out for the table', () => {
 const value = drift([harder]);
 assert.deepEqual(value.bands.map(bandRange), ['IF under 0.65', 'IF 0.65–0.80', 'IF 0.80–0.95', 'IF 0.95 or more']);
 assert.equal(comparisonText(value, harder), 'Clearly harder, up 1.5');
 assert.equal(comparisonText(value, compare({status: 'same', change: -0.5})), 'About the same (down 0.5)');
 assert.equal(comparisonText(value, compare({status: 'harder_rides', recent_if: 0.78, baseline_if: 0.7})),
  'Not compared: recent rides were harder (IF 0.78 against 0.70)');
 assert.equal(comparisonText(value, compare({})), 'Not compared: needs 2 rated rides in each period');
});

test('left-out rides are counted with their reasons', () => {
 assert.equal(leftOutSummary(drift([])), null);
 assert.equal(leftOutSummary(drift([], {left_out: [{reason: 'no_rpe', count: 7}, {reason: 'no_ftp', count: 1}]})),
  '8 of 10 rides in the last 26 weeks are left out: 7 with no RPE logged, 1 with no confirmed FTP.');
});
