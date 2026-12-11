import {test} from 'node:test';
import assert from 'node:assert/strict';
import {editOptions, formatMinutes, sessionLine, shiftWeek, weekRange} from '../../components/week/weekFormat';
import type {PlanSession} from '../../types/types';

const session = (over: Partial<PlanSession>): PlanSession => ({
 id: 1, date: '2026-10-06', title: 'Endurance ride', workout_type: 'Endurance', session_type: 'endurance',
 duration_minutes: 60, hard: false, source: 'generated', purpose: '', why: '', guidance: {summary: '133–150 bpm'}, params: {},
 edited: false, original: null, structure: null, exportable: true, exercises: null, status: 'planned', completed: null, ...over,
});

test('durations and week ranges read naturally', () => {
 assert.equal(formatMinutes(45), '45m');
 assert.equal(formatMinutes(60), '1h');
 assert.equal(formatMinutes(330), '5h 30m');
 assert.equal(weekRange('2026-10-05', '2026-10-11'), 'Oct 5–11');
 assert.equal(weekRange('2026-09-28', '2026-10-04'), 'Sep 28 – Oct 4');
 assert.equal(shiftWeek('2026-10-05', -1), '2026-09-28');
 assert.equal(shiftWeek('2026-12-28', 1), '2027-01-04');
});

test('card line shows the duration, then the target', () => {
 assert.equal(sessionLine(session({})), '1h · 133–150 bpm');
 assert.equal(sessionLine(session({duration_minutes: 30, guidance: {summary: 'Easy · <132 bpm'}})), '30m · Easy · <132 bpm');
 assert.equal(sessionLine(session({status: 'rest', workout_type: 'Rest', session_type: 'rest'})), 'Rest');
});

test('edit controls match what each session supports', () => {
 assert.deepEqual(editOptions(session({})), {duration: true, reps: false, intensity: true, replace: true, rest: true});
 assert.deepEqual(editOptions(session({session_type: 'threshold'})), {duration: false, reps: true, intensity: true, replace: true, rest: true});
 assert.deepEqual(editOptions(session({session_type: 'strength', workout_type: 'Strength'})), {duration: false, reps: false, intensity: false, replace: false, rest: false});
 assert.equal(editOptions(session({session_type: 'rest', workout_type: 'Rest'})).rest, false);
});
