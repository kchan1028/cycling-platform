import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {PreviewChange} from '../../api/planPreview';
import {changeText, confirmNotes, difference, editList, savedMessage, sessionLine, signedChange} from '../../utils/planPreview';

const ON = {garmin: true, wahoo: true}, OFF = {garmin: false, wahoo: false};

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

test('edits are sent in a fixed order, so the same choices send the same request', () => {
 assert.deepEqual(editList({5: {workout_id: 5, action: 'skip'}, 2: {workout_id: 2, action: 'skip'}}).map(e => e.workout_id), [2, 5]);
});

test('the confirmation says what happens on the calendar and each bike computer', () => {
 assert.deepEqual(confirmNotes([change({action: 'skip', devices: {garmin: true, wahoo: true}}), change({devices: {garmin: false, wahoo: true}})], ON), [
  'Skipping removes the session from your calendar.',
  'Sessions sent to Garmin Connect are updated or removed there too.',
  '1 session sent to Wahoo will need sending again.',
  '1 skipped session is removed from Wahoo too.',
 ]);
 assert.deepEqual(confirmNotes([change({})]), []);
});

test('the result says how many changes were saved, then what the rider still has to do', () => {
 const saved = {saved: 1, garmin_sync: {}, garmin_removal: 'unchanged', wahoo_removal: 'unchanged', wahoo_resend: 0};
 assert.equal(savedMessage({...saved, garmin_sync: {4: 'updated'}}, ON), 'Saved 1 change.');
 assert.equal(savedMessage({saved: 3, garmin_sync: {4: 'failed', 5: 'updated'}, garmin_removal: 'removed', wahoo_removal: 'failed', wahoo_resend: 2}, ON),
  'Saved 3 changes. Couldn’t update 1 on Garmin Connect. Open it and send again. ' +
  'Couldn’t remove every skipped session from Garmin or Wahoo yet. We’ll keep trying. 2 sessions on Wahoo still have the old version. Send them again.');
});

test('with Garmin and Wahoo off, the rider is told to make the change there instead of sending again', () => {
 assert.deepEqual(confirmNotes([change({devices: {garmin: false, wahoo: true}})], OFF), [
  '1 session sent to Wahoo won’t change there. Sending to Wahoo isn’t available at the moment, so make the change in your Wahoo account.']);
 assert.equal(savedMessage({saved: 2, garmin_sync: {4: 'failed'}, garmin_removal: 'unchanged', wahoo_removal: 'unchanged', wahoo_resend: 1}, OFF),
  'Saved 2 changes. Couldn’t update 1 on Garmin Connect. Sending to Garmin isn’t available at the moment, so make the change in your Garmin account. ' +
  '1 session on Wahoo still has the old version. Sending to Wahoo isn’t available at the moment, so make the change in your Wahoo account.');
});
