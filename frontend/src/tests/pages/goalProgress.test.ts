import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {GoalMetric, GoalProgress, PastGoal} from '../../api/goals';
import {formatGoalValue, formatRate, goalFinding, goalLine, pastGoalOutcome, valueRange} from '../../utils/goalProgress';

const progress = (changes: Partial<GoalProgress>, metric: GoalMetric = 'ftp', target = 280): GoalProgress => ({
 goal: {metric, target, target_date: '2026-09-30', set_by: 'you', updated_at: '', revision: 'r'},
 today: '2026-06-15', note: null, status: 'on_track', reason: null, points: [], current: 270,
 trend: {per_month: 5.4, projected: 288, since: '2025-12-31', points: 7}, needed_per_month: 2.8, ...changes,
});
const day = (iso: string) => iso;

test('the heading says whether the goal is on track at the current rate, naming the projection', () => {
 assert.equal(goalFinding(progress({}), day), 'On track: at the current rate FTP reaches 288 W by 2026-09-30, past the 280 W target');
 assert.equal(goalFinding(progress({status: 'behind', trend: {per_month: 1, projected: 274, since: '', points: 5}}), day),
  'Behind: at the current rate FTP reaches 274 W by 2026-09-30, short of 280 W');
 assert.equal(goalFinding(progress({status: 'reached', current: 282}), day), 'Goal reached: FTP is 282 W, at or past the 280 W target');
});

test('the heading says when there is too little data or the date has passed', () => {
 assert.equal(goalFinding(progress({status: 'too_little_data', trend: null}, 'cp', 300), day),
  'Critical power: too little data yet to say if it reaches 300 W by 2026-09-30');
 assert.equal(goalFinding(progress({status: 'missed', current: 3.9}, 'wkg', 4.2), day),
  'The target date passed before W/kg reached 4.20 W/kg');
 assert.equal(goalFinding(progress({status: 'reached', current: 276}), day), 'Goal reached: FTP met the 280 W target by 2026-09-30');
 assert.equal(goalFinding(progress({status: 'missed', current: null}), day), 'The target date passed before FTP reached 280 W');
 assert.equal(goalFinding(progress({status: 'no_consent'}), day), 'Progress toward 280 W needs training data consent');
});

test('values and rates carry their units and sign', () => {
 assert.equal(formatGoalValue('wkg', 4), '4.00 W/kg');
 assert.equal(formatGoalValue('cp', 251.6), '252 W');
 assert.equal(formatRate('ftp', 3.24), '+3.2 W a month');
 assert.equal(formatRate('wkg', -0.051), '−0.05 W/kg a month');
 assert.equal(formatRate('ftp', 0.02), 'no change a month');
});

test('the chart range covers every value with room around it', () => {
 assert.deepEqual(valueRange('ftp', [240, 288, 280]), {low: 230, high: 300});
 assert.deepEqual(valueRange('wkg', [3.71, 4.2]), {low: 3.5, high: 4.5});
});

test('best power goals name their duration and use W/kg only for the W/kg measures', () => {
 assert.equal(goalFinding(progress({}, 'p300', 340), day), 'On track: at the current rate best 5 min power reaches 288 W by 2026-09-30, past the 340 W target');
 assert.equal(goalFinding(progress({status: 'too_little_data', trend: null}, 'w60', 9.5), day),
  'Best 1 min W/kg: too little data yet to say if it reaches 9.50 W/kg by 2026-09-30');
 assert.equal(formatGoalValue('w1200', 4.1), '4.10 W/kg');
 assert.equal(formatGoalValue('p5', 1203.6), '1204 W');
 assert.equal(formatRate('w300', 0.05), '+0.05 W/kg a month');
});

test('a goal reads as one line, for the suggestion and the question before replacing a goal', () => {
 assert.equal(goalLine({metric: 'w5', target: 13.24, target_date: '2027-03-10'}, day), 'Best 5 s W/kg of 13.24 W/kg by 2027-03-10');
 assert.equal(goalLine({metric: 'p300', target: 351, target_date: '2027-03-10'}, day), 'Best 5 min power of 351 W by 2027-03-10');
});

test('a past goal says how it stood when it closed, telling closed early apart from too little data', () => {
 const past = (outcome: PastGoal['outcome']): PastGoal => ({id: 1, metric: 'ftp', target: 280, target_date: '2026-09-30', set_by: 'you',
  set_at: '', closed_by: 'you', closed_at: '2026-06-15T10:00:00Z', closed_on: '2026-06-15', closing: 'removed', outcome,
  closed_early: outcome !== 'reached' && outcome !== 'missed', last_value: 270});
 assert.equal(pastGoalOutcome(past('reached')), 'Reached');
 assert.equal(pastGoalOutcome(past('missed')), 'Missed');
 assert.equal(pastGoalOutcome(past('on_track')), 'Closed early, on track');
 assert.equal(pastGoalOutcome(past('behind')), 'Closed early, behind');
 assert.equal(pastGoalOutcome(past('too_little_data')), 'Too little data to judge');
});
