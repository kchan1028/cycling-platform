import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {BlockResult} from '../../api/workoutBlocks';
import {blockActionLabel, blockConflictText, blockDay, blockPreviewSummary, blockResultMessage} from '../../utils/workoutBlock';

const result = (over: Partial<BlockResult>): BlockResult =>
 ({mode: 'move', workouts: [], skipped: [], garmin_sync: {}, wahoo_resend: 0, ...over});
const placement = {id: 1, date: '2027-01-04', new_date: '2027-01-11', name: 'Tempo', workout_type: 'Tempo',
 duration_minutes: 60, is_draft: false, existing: [], conflict: null};

test('the preview says how many workouts change and by how much, answer first', () => {
 assert.equal(blockPreviewSummary({mode: 'move', placements: [placement, placement], shift_days: 7}), '2 workouts move 7 days later.');
 assert.equal(blockPreviewSummary({mode: 'copy', placements: [placement], shift_days: -1}), '1 workout is copied 1 day earlier.');
 assert.equal(blockPreviewSummary({mode: 'move', placements: [], shift_days: 7}), 'No planned workouts to change in these dates.');
 assert.equal(blockActionLabel('copy', 1), 'Copy 1 workout');
 assert.equal(blockDay('2027-01-04'), 'Mon 4 Jan');
});

test('conflicts name the rider’s availability', () => {
 assert.equal(blockConflictText({reason: 'blocked'}), 'No riding on this date.');
 assert.equal(blockConflictText({reason: 'too_long', limit_minutes: 90, day_minutes: 120}), 'Over the time available: 120 of 90 min.');
});

test('the result covers skipped workouts and each bike computer', () => {
 const workouts = [{id: 1}, {id: 2}] as BlockResult['workouts'];
 assert.equal(blockResultMessage(result({workouts})), 'Moved 2 workouts.');
 assert.equal(blockResultMessage(result({mode: 'copy', workouts, skipped: [{...placement, reason: 'completed'}]})),
  'Copied 2 workouts. Left 1 done or ride-linked workout in place.');
 assert.equal(blockResultMessage(result({workouts, garmin_sync: {1: 'updated', 2: 'failed'}, wahoo_resend: 1}), {garmin: true, wahoo: true}),
  'Moved 2 workouts. Updated 1 on Garmin Connect. Couldn’t update 1 on Garmin Connect. Open it and send again. ' +
  '1 workout on Wahoo still has the old date. Send it again.');
 assert.equal(blockResultMessage(result({workouts, garmin_sync: {1: 'updated', 2: 'failed'}, wahoo_resend: 1}), {garmin: false, wahoo: false}),
  'Moved 2 workouts. Updated 1 on Garmin Connect. Couldn’t update 1 on Garmin Connect. Sending to Garmin isn’t available at the moment, so make the change in your Garmin account. ' +
  '1 workout on Wahoo still has the old date. Sending to Wahoo isn’t available at the moment, so make the change in your Wahoo account.');
});

test('a Garmin copy still being removed is not reported as removed', () => {
 assert.equal(blockResultMessage(result({workouts: [{id: 1}] as BlockResult['workouts'], garmin_sync: {1: 'removal_pending'}})),
  'Moved 1 workout. 1 can no longer be sent to Garmin Connect, and its copy there couldn’t be removed yet. We’ll keep trying.');
});
