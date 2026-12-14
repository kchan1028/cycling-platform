import {test} from 'node:test';
import assert from 'node:assert/strict';
import {wPrimePastFinding} from '../../utils/chartFindings';

const balance = (deeper_than: number, rides: number, lowest_pct: number | null = 15) =>
 ({minimum_kj: 5, capacity_kj: 20, past: {days: 90, rides, deeper_than, lowest_pct}});

test('says how deep the ride went against earlier modeled rides', () => {
 assert.equal(wPrimePastFinding(balance(2, 3)), 'Lowest at 25% of W′: deeper than 2 of your 3 modeled rides in the previous 90 days (deepest 15%).');
 assert.equal(wPrimePastFinding(balance(3, 3)), 'Lowest at 25% of W′: deeper than all 3 modeled rides in the previous 90 days.');
 assert.equal(wPrimePastFinding(balance(0, 1, 10)), 'Lowest at 25% of W′: not as deep as your one modeled ride in the previous 90 days (deepest 10%).');
});

test('names the missing comparison, or stays silent for an older backend', () => {
 assert.match(wPrimePastFinding(balance(0, 0, null))!, /^No modeled ride in the 90 days before this one/);
 assert.equal(wPrimePastFinding({minimum_kj: 5, capacity_kj: 20}), null);
});
