import {test} from 'node:test';
import assert from 'node:assert/strict';
import {axisRange, blockFinding, blockRuns, efText, isBlockResponse, planText, powerText, type BlockResponse, type BlockWeek} from '../../utils/blockResponse';

const rule = {power_days: 28, ef_days: 28, min_power_rides: 3, min_steady_rides: 2, high_zones: [5, 6]};
const week = (start: string, five: number | null, extra: Partial<BlockWeek> = {}): BlockWeek => ({
 start, rides: 3, hours: 6, load: 300, high_pct: 10, ef: null, ef_rides: 0, plan: null,
 best_power: {'300': five === null ? null : {watts: five, ride_id: 1, date: start}, '1200': null}, power_rides: {'300': five === null ? 1 : 4, '1200': 0},
 ...extra,
});
const data = (weeks: BlockWeek[]): BlockResponse => ({today: '2026-12-16', weeks, ef_setting: 'outdoor', high_metric: 'power', rule_confirmed: false, rule});
const name = (start: string) => start.slice(5);
const recovery = {objective: 'recovery', label: 'Recovery', block: 'Peak', recovery: true};

test('the heading dates the ride that set the best and a recovery week shortly before it', () => {
 const weeks = [week('2026-11-02', 300), week('2026-11-09', 305, {plan: recovery}), week('2026-11-16', 320), week('2026-11-23', 330), week('2026-11-30', 310)];
 assert.equal(blockFinding(data(weeks), name), 'Your 28-day best 5-minute power reached 330 W, from a ride on 11-23, 2 weeks after a recovery week');
 // A best ridden before the recovery week, first shown by the rolling line after it, makes no recovery claim.
 const late = [week('2026-11-02', null), week('2026-11-09', null, {plan: recovery}),
  week('2026-11-16', null, {best_power: {'300': {watts: 340, ride_id: 2, date: '2026-11-04'}, '1200': null}})];
 assert.equal(blockFinding(data(late), name), 'Your 28-day best 5-minute power reached 340 W, from a ride on 11-04');
 // A best ridden before the weeks shown is left out of the heading.
 const early = [week('2026-11-02', null, {ef: 1.3, best_power: {'300': {watts: 350, ride_id: 3, date: '2026-10-20'}, '1200': null}})];
 assert.equal(blockFinding(data(early), name), 'Efficiency Factor on steady outdoor rides held at 1.30');
});

test('without power the heading falls back to Efficiency Factor, then to hours', () => {
 assert.equal(blockFinding(data([week('a', null, {ef: 1.2}), week('b', null, {ef: 1.31})]), name),
  'Efficiency Factor on steady outdoor rides went from 1.20 to 1.31');
 assert.equal(blockFinding(data([week('a', null, {hours: 4.4}), week('b', null, {hours: 3})]), name),
  '7 h of riding over 2 weeks, with too few rides yet for the fitness lines');
 assert.equal(blockFinding(data([week('a', null, {rides: 0})]), name), 'No rides in the last 1 weeks');
});

test('gaps say how many rides there were and how many are needed', () => {
 assert.equal(powerText(week('a', null), '300', rule), 'Gap: 1 ride with a 5-minute best (needs 3)');
 assert.equal(powerText(week('a', 312), '300', rule), '312 W');
 assert.equal(efText(week('a', null, {ef_rides: 0}), rule), 'Gap: 0 steady rides (needs 2)');
 assert.equal(efText(week('a', null, {ef: 1.3}), rule), '1.30');
});

test('blocks run across consecutive weeks and recovery weeks are named', () => {
 const build = {objective: 'threshold_development', label: 'Threshold development', block: 'Build', recovery: false};
 const weeks = [week('a', null), week('b', null, {plan: build}), week('c', null, {plan: build}), week('d', null, {plan: recovery})];
 assert.deepEqual(blockRuns(weeks), [{name: 'Build', first: 1, last: 2}, {name: 'Peak', first: 3, last: 3}]);
 assert.equal(planText(weeks[3]), 'Peak block · Recovery');
 assert.equal(planText(weeks[0]), 'No plan');
});

test('axis ranges round outward and a malformed response is refused', () => {
 assert.deepEqual(axisRange([287, null, 331], 20), [280, 340]);
 assert.deepEqual(axisRange([null], 20), [0, 20]);
 assert.equal(isBlockResponse({}), false);
 assert.equal(isBlockResponse(data([])), false);
 assert.equal(isBlockResponse(data([week('a', null)])), true);
});
