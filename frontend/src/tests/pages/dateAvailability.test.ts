import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {DateException} from '../../api/availability';
import {availabilityLabel, conflictText, exceptionOn} from '../../utils/dateAvailability';

const exc = (id: string, start: string, end: string, hours: number | null, note = ''): DateException => ({id, start, end, hours, note});

test('the exception that sets a date matches the server: no riding first, then the fewest hours', () => {
 const list = [exc('week', '2027-01-04', '2027-01-08', 2), exc('off', '2027-01-06', '2027-01-06', null), exc('short', '2027-01-07', '2027-01-07', 1)];
 assert.equal(exceptionOn(list, '2027-01-04')?.id, 'week');
 assert.equal(exceptionOn(list, '2027-01-06')?.id, 'off');
 assert.equal(exceptionOn(list, '2027-01-07')?.id, 'short');
 assert.equal(exceptionOn(list, '2027-01-09'), null);
 assert.equal(exceptionOn([], '2027-01-04'), null);
});

test('labels say no riding or the hours, with the note', () => {
 assert.equal(availabilityLabel({hours: null, note: 'Work trip'}), 'No riding · Work trip');
 assert.equal(availabilityLabel({hours: 1.5, note: ''}), 'Up to 1 h 30 min');
 assert.equal(availabilityLabel({hours: 0.5, note: ''}), 'Up to 30 min');
 assert.equal(availabilityLabel({hours: 2, note: ''}), 'Up to 2 h');
});

test('a conflict says why the workout needs review', () => {
 assert.equal(conflictText({reason: 'blocked'}), 'You marked this date as no riding.');
 assert.equal(conflictText({reason: 'too_long', limit_minutes: 45}), 'You have up to 45 min this date.');
});
