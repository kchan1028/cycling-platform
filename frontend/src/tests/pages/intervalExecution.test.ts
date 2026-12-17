import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {IntervalExecutionData} from '../../api/performance';
import {intervalExecutionFinding, intervalLeftOutNotes} from '../../utils/intervalExecution';

function season(recent: IntervalExecutionData['recent'], earlier: IntervalExecutionData['earlier'],
                leftOut: IntervalExecutionData['left_out'] = {waiting: 0, no_usable_time: 0}): IntervalExecutionData {
 return {today: '2026-12-17', rides: [], recent, earlier, left_out: leftOut,
  rules: {days: 365, recent_days: 42, coverage_pct: 75, own_hard_pct: 88, confirmed: false}};
}

test('the title compares recent time in target with earlier in the season', () => {
 assert.equal(intervalExecutionFinding(season({rides: 3, within_pct: 82}, {rides: 9, within_pct: 70})),
  '82% of interval time in target in the last 6 weeks, up from 70% earlier in the season');
 assert.equal(intervalExecutionFinding(season({rides: 3, within_pct: 60}, {rides: 9, within_pct: 70})),
  '60% of interval time in target in the last 6 weeks, down from 70% earlier in the season');
 assert.equal(intervalExecutionFinding(season({rides: 1, within_pct: 70}, {rides: 2, within_pct: 70})),
  '70% of interval time in target in the last 6 weeks, the same as earlier in the season');
 assert.equal(intervalExecutionFinding(season({rides: 1, within_pct: 90}, null)),
  '90% of interval time in target in the last 6 weeks (1 key session)');
 assert.equal(intervalExecutionFinding(season(null, {rides: 4, within_pct: 75})),
  '75% of interval time in target earlier in the season, none counted in the last 6 weeks');
 assert.equal(intervalExecutionFinding(season(null, null)), 'No key sessions with interval time in target yet');
});

test('left-out key sessions are explained', () => {
 assert.deepEqual(intervalLeftOutNotes(season(null, null, {waiting: 1, no_usable_time: 2})), [
  '1 key session is waiting for analysis.',
  '2 key sessions had too little power or heart-rate time against a target to count.',
 ]);
 assert.deepEqual(intervalLeftOutNotes(season(null, null, {waiting: 0, no_usable_time: 0, needs_file: 1})), [
  '1 key session needs its FIT file: open the ride and add the file to check it.',
 ]);
 assert.deepEqual(intervalLeftOutNotes(season(null, null)), []);
});
