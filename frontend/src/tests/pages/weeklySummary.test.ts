import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {WeeklySummary} from '../../api/weeklySummary';
import {fitnessLine, goalLine, hoursAndMinutes, localDate, weekHeadline} from '../../utils/weeklySummary';

const summary = (changes: Partial<WeeklySummary> = {}): WeeklySummary => ({
 week_start: '2026-12-14', week_end: '2026-12-20', planned_minutes: 300, ridden_minutes: 245, rides: 3,
 planned_load: 234, done_load: 180, fitness: {start: 50.2, end: 52, change: 1.8}, key_sessions: [], new_bests: [],
 goal: null, next_key_sessions: [], ...changes,
});

test('the headline gives ridden against planned hours and load, as the email does', () => {
 assert.equal(weekHeadline(summary()), 'You rode 4h 05m of 5h 00m planned, for a training load of 180 of 234.');
 assert.equal(weekHeadline(summary({planned_minutes: 0, ridden_minutes: 40, done_load: 30})),
  'You rode 40 min, for a training load of 30. Nothing was planned.');
 assert.equal(hoursAndMinutes(60), '1h 00m');
});

test('fitness and goal lines carry their sign and units', () => {
 assert.equal(fitnessLine(summary().fitness), 'Fitness went from 50.2 to 52 (+1.8).');
 assert.equal(fitnessLine({start: 52, end: 50, change: -2}), 'Fitness went from 52 to 50 (-2).');
 assert.equal(fitnessLine(null), '');
 assert.equal(goalLine({metric: 'wkg', target: 4.2, target_date: '2027-06-01', status: 'on_track', current: 3.9}, iso => iso),
  "W/kg 4.2 W/kg by 2027-06-01, on track. You're at 3.9 W/kg.");
});

test('summary dates are local calendar days', () => {
 assert.equal(localDate('2026-12-20').getDate(), 20);
});
