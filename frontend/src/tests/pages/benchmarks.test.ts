import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {BenchmarkAttempt, BenchmarkProgress} from '../../api/benchmarks';
import {axisRange, conditions, datePositions, missingReason, progressFinding, sameSpotOffsets} from '../../utils/benchmarks';

const attempt = (id: string, fields: Partial<BenchmarkAttempt> = {}): BenchmarkAttempt => ({
 id, ride_id: 1, ride_name: 'Ride', date: '2026-05-01', seconds: 600, avg_power: 250, watts_per_kg: 3.5, avg_hr: 150,
 efficiency_factor: 1.67, indoor: false, partial: false, estimated_power: false, no_weight: false, hr_unread: null, ...fields,
});

const progress = (attempts: BenchmarkAttempt[], fields: Partial<BenchmarkProgress> = {}): BenchmarkProgress => ({
 benchmark: {kind: 'climb', key: '1', name: '', ef_power: 'average', weight_confirmed: true},
 attempts, best_id: attempts[0]?.id ?? null, latest_id: attempts[attempts.length - 1].id, ...fields,
});

test('a missing value says why rather than charting zero', () => {
 const data = progress([attempt('a')]);
 assert.equal(missingReason(attempt('a', {avg_hr: null, efficiency_factor: null}), 'avg_hr', data), 'No heart rate for most of the climb');
 const route = progress([attempt('a')], {benchmark: {...data.benchmark, kind: 'route'}});
 assert.equal(missingReason(attempt('a', {avg_hr: null}), 'avg_hr', route), 'No heart rate recorded');
 assert.equal(missingReason(attempt('a', {avg_power: null, watts_per_kg: null}), 'watts_per_kg', route), 'No power recorded');
 assert.equal(missingReason(attempt('a', {avg_hr: null, efficiency_factor: null, hr_unread: 'pending'}), 'efficiency_factor', data),
  'Heart rate not read yet');
 assert.equal(missingReason(attempt('a', {avg_hr: null, hr_unread: 'unavailable'}), 'avg_hr', data),
  'Heart rate not read: saved before heart rate was kept');
 assert.equal(missingReason(attempt('a', {avg_power: null, watts_per_kg: null}), 'watts_per_kg', data), 'No power for most of the climb');
 assert.equal(missingReason(attempt('a', {watts_per_kg: null}), 'watts_per_kg', data), 'No weight for that day');
 assert.equal(missingReason(attempt('a', {watts_per_kg: null}), 'watts_per_kg',
  progress([attempt('a')], {benchmark: {...data.benchmark, weight_confirmed: false}})), 'Weight not confirmed in My profile');
 assert.equal(missingReason(attempt('a', {efficiency_factor: null}), 'efficiency_factor', data), 'No normalized power');
 assert.equal(missingReason(attempt('a'), 'avg_hr', data), null);
});

test('conditions name what changes the comparison', () => {
 assert.deepEqual(conditions(attempt('a', {indoor: true, partial: true, estimated_power: true})), ['Indoor', 'Partial', 'Estimated power']);
 assert.deepEqual(conditions(attempt('a')), []);
});

test('the finding compares the latest attempt with the best', () => {
 assert.equal(progressFinding(progress([attempt('a', {seconds: 500}), attempt('b', {seconds: 530})])),
  'Latest 8:50, 0:30 slower than your best');
 assert.equal(progressFinding(progress([attempt('a'), attempt('b', {seconds: 480})], {best_id: 'b'})),
  'Your latest attempt is your best: 8:00');
 assert.equal(progressFinding(progress([attempt('a', {date: '2026-05-03'})])), 'One attempt so far: 10:00 on May 3, 2026');
 assert.equal(progressFinding(progress([attempt('a', {avg_power: 320}), attempt('b', {avg_power: 300})],
  {benchmark: {kind: 'interval', key: 'x', name: 'x', ef_power: 'average', weight_confirmed: true}})), 'Latest 300 W, 20 W under your best');
 assert.equal(progressFinding(progress([attempt('a'), attempt('b')])), 'Your latest attempt matches your best: 10:00');
 const interval = {kind: 'interval' as const, key: 'x', name: 'x', ef_power: 'average' as const, weight_confirmed: true};
 assert.equal(progressFinding(progress([attempt('a', {avg_power: null}), attempt('b', {partial: true})], {benchmark: interval, best_id: null})),
  'Only partial attempts have power, so there is no best to compare yet');
 assert.equal(progressFinding(progress([attempt('a'), attempt('b', {partial: true, seconds: 300})])),
  'Your latest attempt was partial. Your best is 10:00');
});

test('axis and date positions', () => {
 const {bottom, top, ticks} = axisRange([10, 20]);
 assert.deepEqual([bottom, top], [9, 21]);
 assert.equal(ticks.length, 3);
 assert.deepEqual(axisRange([5]).top > 5, true);
 assert.deepEqual(datePositions(['2026-01-01', '2026-01-11', '2026-01-21']), [0, 0.5, 1]);
 assert.deepEqual(datePositions(['2026-01-01']), [0.5]);
});

test('attempts at the same spot are spread apart so each can be opened', () => {
 assert.deepEqual(sameSpotOffsets(['a', 'b', 'a', 'a']), [-14, 0, 0, 14]);
 assert.deepEqual(sameSpotOffsets(['a', 'a']), [-7, 7]);
});
