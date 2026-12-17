import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
 type ConsistencyDay, type ConsistencyWeek, consistencyFinding, dayText, levels, monthTotal, months, rampFinding, weekText,
} from '../../utils/trainingConsistency';

process.env.TZ = 'UTC';
const band = {low: 3, high: 7};
const day = (date: string, fields: Partial<ConsistencyDay> = {}): ConsistencyDay =>
 ({date, kind: 'rest', load: 0, hours: 0, status: null, ...fields});
const week = (start: string, ramp: number | null, fields: Partial<ConsistencyWeek> = {}): ConsistencyWeek =>
 ({start, ramp, band: ramp === null ? null : ramp > 7 ? 'above' : ramp < 3 ? 'below' : 'within', at_risk: ramp !== null && ramp > 7, partial: false, ...fields});

test('every kind of day has its own text, so colour is never the only signal', () => {
 const today = '2026-10-07';
 assert.equal(dayText(day('2026-10-01', {kind: 'trained', load: 121.4, hours: 1.5}), today), 'Load 121, 1.5 h');
 assert.equal(monthTotal(Array.from({length: 100}, (_, index) => day(`d${index}`, {kind: 'trained', load: 50.4, hours: 1})), 'load'), '100 days, load 5040');
 assert.equal(dayText(day('2026-10-01', {kind: 'trained', load: 80, hours: 1, status: 'injured'}), today), 'Load 80, 1.0 h, marked injured');
 assert.equal(dayText(day('2026-10-02', {kind: 'paused', status: 'sick'}), today), 'Marked sick: paused, no training');
 assert.equal(dayText(day('2026-10-03', {kind: 'planned'}), today), 'Session planned, not ridden');
 assert.equal(dayText(day(today, {kind: 'planned'}), today), 'Session planned, not ridden yet');
 assert.equal(dayText(day('2026-10-04'), today), 'Rest day');
 assert.equal(dayText(day('2025-10-04', {kind: 'no_data'}), today), 'No data: before the first recorded ride');
});

test('shade levels are quarters of the rider’s own trained days, by the chosen measure', () => {
 const days = [10, 20, 30, 40, 50, 60, 70, 80].map((load, index) =>
  day(`2026-09-0${index + 1}`, {kind: 'trained', load, hours: 9 - index}));
 const byLoad = levels([...days, day('2026-09-09')], 'load');
 assert.deepEqual(days.map(byLoad), [1, 1, 2, 2, 3, 3, 4, 4]);
 assert.equal(byLoad(day('2026-09-09')), 0);
 assert.deepEqual(days.map(levels(days, 'hours')), [4, 4, 3, 3, 2, 2, 1, 1]);
});

test('months start on the right weekday and total their trained days', () => {
 const days = [day('2026-09-29'), day('2026-09-30', {kind: 'trained', load: 50, hours: 1.25}), day('2026-10-01', {kind: 'trained', load: 70, hours: 2})];
 const blocks = months(days);
 assert.deepEqual(blocks.map(block => [block.key, block.offset, block.days.length]), [['2026-09', 1, 2], ['2026-10', 3, 1]]);
 assert.equal(monthTotal(blocks[0].days, 'load'), '1 day, load 50');
 assert.equal(monthTotal(days, 'hours'), '2 days, 3.3 h');
});

test('the heatmap finding counts trained days in the last 365', () => {
 const days = Array.from({length: 370}, (_, index) => day(`d${index}`, index % 2 ? {kind: 'trained', load: 10, hours: 0.5} : {}));
 assert.equal(consistencyFinding(days, 'load'), 'Trained on 183 of the last 365 days, total load 1,830');
 assert.equal(consistencyFinding(days, 'hours'), 'Trained on 183 of the last 365 days, 92 hours');
 assert.equal(consistencyFinding([day('2026-01-01')], 'load'), 'No training recorded in the last 12 months');
});

test('each week says where it sits against the band, and weeks above it are named at risk', () => {
 assert.equal(weekText(week('2026-09-07', 12.4)), 'Fitness +12.4, above the band: at risk of overreaching');
 assert.equal(weekText(week('2026-09-14', 5)), 'Fitness +5.0, within the band');
 assert.equal(weekText(week('2026-09-21', -2.3)), 'Fitness −2.3, below the band');
 assert.equal(weekText(week('2026-10-05', 1.2, {partial: true})), 'Fitness +1.2 so far, below the band');
 assert.equal(weekText(week('2026-01-05', null)), 'No data');
 assert.equal(rampFinding([week('2026-09-07', 12.4), week('2026-09-21', 8), week('2026-09-28', 2)], band),
  '2 weeks raised fitness by more than 7, at risk of overreaching; latest the week of Sep 21');
 assert.equal(rampFinding([week('2026-09-14', 5)], band), 'No week raised fitness by more than 7');
 assert.equal(rampFinding([week('2026-09-14', null)], band), 'No weekly fitness change to show yet');
});
