import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {PreviewChange} from '../../api/planPreview';
import {appliedMessage, applyOrder, changeText, confirmNotes, difference, editList, sessionLine, signedChange} from '../../utils/planPreview';

const change = (over: Partial<PreviewChange>): PreviewChange => ({
 workout_id: 1, action: 'move', name: 'Tempo', date: '2027-01-04', minutes: 60, load: 49,
 devices: {garmin: false, wahoo: false}, apply: {kind: 'remove'}, conflict: null, ...over,
});

test('differences are signed text, with no change said in words', () => {
 assert.equal(signedChange(2.04), '+2.0');
 assert.equal(signedChange(-12.6, 0), '−13');
 assert.equal(signedChange(0.01), 'no change');
 assert.equal(difference(40, 37.5), '−2.5');
 assert.equal(difference(null, 37.5), '—');
});

test('a session line flags a missing load estimate in words', () => {
 assert.equal(sessionLine({minutes: 60, load: 48.6}), '60 min · load 49');
 assert.equal(sessionLine({minutes: 45, load: null}), '45 min · no load estimate');
});

test('each change is described in plain words', () => {
 assert.equal(changeText(change({new_date: '2027-01-07'})), 'Move Tempo from Mon 4 Jan to Thu 7 Jan');
 assert.equal(changeText(change({action: 'skip'})), 'Skip Tempo on Mon 4 Jan');
 assert.equal(changeText(change({action: 'shorten', new_minutes: 45})), 'Shorten Tempo on Mon 4 Jan from 60 to 45 min');
});

test('changes are saved with removals last, and edits are sent in a fixed order', () => {
 const order = applyOrder([change({workout_id: 1, action: 'skip'}), change({workout_id: 2}), change({workout_id: 3, action: 'shorten'})]);
 assert.deepEqual(order.map(c => c.workout_id), [3, 2, 1]);
 assert.deepEqual(editList({5: {workout_id: 5, action: 'skip'}, 2: {workout_id: 2, action: 'skip'}}).map(e => e.workout_id), [2, 5]);
});

test('the confirmation says what happens on the calendar and each bike computer', () => {
 assert.deepEqual(confirmNotes([change({action: 'skip', devices: {garmin: true, wahoo: true}}), change({devices: {garmin: false, wahoo: true}})]), [
  'Skipping removes the session from your calendar.',
  'Sessions sent to Garmin Connect are updated or removed there too.',
  '1 session sent to Wahoo will need sending again.',
 ]);
 assert.deepEqual(confirmNotes([change({})]), []);
});

test('the result says how many changes were saved, then what the rider still has to do', () => {
 assert.equal(appliedMessage([{change: change({}), result: {garmin_sync: 'updated'}}]), 'Saved 1 change.');
 assert.equal(appliedMessage([
  {change: change({devices: {garmin: true, wahoo: true}}), result: {garmin_sync: 'failed'}},
  {change: change({action: 'skip', devices: {garmin: false, wahoo: true}}), result: {wahoo_sync: 'failed'}},
 ], {change: change({action: 'skip', name: 'Long ride'}), error: 'Workout not found'}),
 'Saved 2 changes. Couldn’t update 1 on Garmin Connect. Open it and send again. Couldn’t remove 1 from Wahoo yet. We’ll keep trying. ' +
 '1 session on Wahoo still has the old version. Send it again. Stopped at “Skip Long ride on Mon 4 Jan”: Workout not found');
});
