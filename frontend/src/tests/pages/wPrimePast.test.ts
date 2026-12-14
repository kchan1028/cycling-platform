import {test} from 'node:test';
import assert from 'node:assert/strict';
import {wPrimePastFinding} from '../../utils/chartFindings';

const balance = (deeper_than: number, rides: number, lowest_pct: number | null = 15, shallower_than = rides - deeper_than) =>
 ({minimum_kj: 5, capacity_kj: 20, past: {days: 90, rides, deeper_than, shallower_than, lowest_pct}});

test('says how deep the ride went against earlier modeled rides', () => {
 assert.equal(wPrimePastFinding(balance(2, 3)), 'Lowest at 25% of W′: deeper than 2 of your 3 modeled rides in the previous 90 days (deepest 15%).');
 assert.equal(wPrimePastFinding(balance(3, 3)), 'Lowest at 25% of W′: deeper than all 3 modeled rides in the previous 90 days.');
 assert.equal(wPrimePastFinding(balance(0, 1, 10, 1)), 'Lowest at 25% of W′: not as deep as your one modeled ride in the previous 90 days (deepest 10%).');
});

test('names the missing comparison, or stays silent for an older backend', () => {
 assert.match(wPrimePastFinding(balance(0, 0, null))!, /^No modeled ride in the 90 days before this one/);
 assert.equal(wPrimePastFinding({minimum_kj: 5, capacity_kj: 20}), null);
});

test('a tie with earlier rides is level, not shallower', () => {
 assert.equal(wPrimePastFinding({minimum_kj: 0, capacity_kj: 20, past: {days: 90, rides: 1, deeper_than: 0, shallower_than: 0, lowest_pct: 0}}),
  'Lowest at 0% of W′: level with your deepest modeled ride in the previous 90 days.');
 assert.equal(wPrimePastFinding({minimum_kj: 0, capacity_kj: 20, past: {days: 90, rides: 3, deeper_than: 0, shallower_than: 1, lowest_pct: -5}}),
  'Lowest at 0% of W′: level with 2 of your 3 modeled rides in the previous 90 days, with 1 going deeper (deepest -5%).');
});

test('shows the percentage the backend ranked with', () => {
 assert.equal(wPrimePastFinding({minimum_kj: 5.25, capacity_kj: 20, past: {days: 90, rides: 1, low_pct: 26.2, deeper_than: 0, shallower_than: 0, lowest_pct: 26.2}}),
  'Lowest at 26.2% of W′: level with your deepest modeled ride in the previous 90 days.');
});
