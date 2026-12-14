import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dayHours, editOptions, formatMinutes, ftpChange, ftpFromTest, planPreferences, savedDays, raceNote, startingPoint, sessionLine, shiftWeek, weekRange, weeksToRace} from '../../components/week/weekFormat';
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
 assert.deepEqual(editOptions(session({session_type: 'ftp_test'})), {duration: false, reps: false, intensity: false, replace: true, rest: true});
 assert.deepEqual(editOptions(session({session_type: 'strength', workout_type: 'Strength'})), {duration: false, reps: false, intensity: false, replace: false, rest: false});
 assert.equal(editOptions(session({session_type: 'rest', workout_type: 'Rest'})).rest, false);
});

test('race date: weeks to go and the block the week falls in', () => {
 assert.equal(weeksToRace('2026-10-05', null), null);
 assert.equal(weeksToRace('2026-10-05', '2026-10-01'), null);           // already past
 assert.equal(weeksToRace('2026-10-05', '2026-11-23'), 7);
 assert.match(raceNote(7), /^7 weeks to go: your race date puts this week in the build block\..*shorter than a full 12-week build/);
 assert.match(raceNote(20), /^20 weeks to go: your race date puts this week in the base block\. A needed recovery or rebuilding week still comes first/);
 assert.match(raceNote(0), /taper block/);
 assert.equal(raceNote(null), '');
});

test('plan inputs map to preferences', () => {
 const form = {focus: 'build' as const, hours: '6.5', restDays: [4, 0], longDay: '6', strength: 1};
 assert.deepEqual(planPreferences({}, form),
  {focus: 'build', hours: 6.5, rest_days: [0, 4], ride_days: [], long_day: 6, strength_per_week: 1, ftp_test: false});
 // Standing riding days go back unchanged, even when blocked this week.
 assert.deepEqual(planPreferences({ride_days: [0, 1, 3, 5]}, form).ride_days, [0, 1, 3, 5]);
 // Old saves with true/false in place of weekdays are cleaned.
 assert.deepEqual(planPreferences({ride_days: [true, 2, false] as unknown as number[]}, form).ride_days, [2]);
 assert.deepEqual(planPreferences({}, {...form, hours: ' ', longDay: ''}),
  {focus: 'build', hours: null, rest_days: [0, 4], ride_days: [], long_day: null, strength_per_week: 1, ftp_test: false});
 assert.equal(planPreferences({}, {...form, ftpTest: true}).ftp_test, true);
});

test('race note says when the focus overrides the block', () => {
 assert.match(raceNote(7, 'maintain'), /^7 weeks to go: the build block, though the focus you picked sets this week/);
 assert.match(raceNote(1, 'easy'), /^1 week to go: the taper block, but you picked an easy week, so this week is easy\./);
});

test('FTP field: what to send, and the 20-minute test', () => {
 assert.equal(ftpFromTest(300), 285);
 assert.equal(ftpFromTest(300.5), 285);
 assert.equal(ftpChange('250', 250), undefined);
 assert.equal(ftpChange('', null), undefined);
 assert.equal(ftpChange('', 250), null);
 assert.equal(ftpChange(' 280 ', undefined), 280);
 for (const bad of ['0', '2001', '250.5', 'abc']) assert.equal(ftpChange(bad, null), 'invalid');
});

test('beginner answers: all three whole numbers within range', () => {
 assert.deepEqual(startingPoint({longest: '75', rides: '2', minutes: '50'}), {longest_minutes: 75, rides_per_week: 2, ride_minutes: 50});
 for (const bad of [{longest: '', rides: '2', minutes: '50'}, {longest: '75', rides: '8', minutes: '50'},
  {longest: '75', rides: '2', minutes: '45.5'}, {longest: '10', rides: '2', minutes: '50'}, {longest: '75', rides: '4', minutes: '20'}]) assert.equal(startingPoint(bad), null);
});

test('each weekday\'s hours: empty is no limit, 0.5 to 12 otherwise', () => {
 assert.deepEqual(dayHours(['', '1', '2.5', ' ', '12', '0.5', '']), [null, 1, 2.5, null, 12, 0.5, null]);
 for (const bad of ['0.25', '13', 'x', '-1']) assert.equal(dayHours([bad, '', '', '', '', '', '']), 'invalid', bad);
});

test('saved weekday settings fill seven days, falling back for missing or odd saves', () => {
 const kinds = (saved?: string[]) => savedDays(saved, 'either', v => ['either', 'hard', 'easy'].includes(v));
 assert.deepEqual(kinds(), Array(7).fill('either'));
 assert.deepEqual(kinds(['hard', 'easy', 'x', 'either', 'either', 'either', 'either']),
  ['hard', 'easy', 'either', 'either', 'either', 'either', 'either']);
 assert.deepEqual(kinds(['hard']), Array(7).fill('either'));
});

test('the day settings are sent only when the form gives them', () => {
 const form = {focus: 'auto' as const, hours: '', restDays: [], longDay: '', strength: 0};
 assert.equal('day_hours' in planPreferences({}, form), false);
 const sent = planPreferences({}, {...form, dayHours: [1, null, null, null, null, 4, null], dayKinds: ['hard', 'either', 'either', 'easy', 'either', 'either', 'either']});
 assert.deepEqual([sent.day_hours?.[5], sent.day_kinds?.[3]], [4, 'easy']);
});
