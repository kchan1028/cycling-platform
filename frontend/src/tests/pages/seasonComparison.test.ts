import assert from 'node:assert/strict';
import test from 'node:test';
import {
 historyNotes, hoursSentence, isSeasonComparison, metricRange, metricText, quarterTicks, seasonFinding,
 type SeasonComparison, type SeasonValues, type SeasonWeek,
} from '../../utils/seasonComparison';

const values = (over: Partial<SeasonValues> = {}): SeasonValues => ({hours: 6.5, fitness: 61.6, best_power: {'300': 320, '1200': null}, ef: 1.4, ...over});
const weeks: SeasonWeek[] = Array.from({length: 52}, (_, index) => ({
 start: new Date(Date.UTC(2025, 11, 29 + index * 7)).toISOString().slice(0, 10),
 last_start: new Date(Date.UTC(2024, 11, 30 + index * 7)).toISOString().slice(0, 10),
 this: index <= 24 ? values() : null, last: values({fitness: 48, ef: null}),
}));
const data = (now: number | null, last: number | null, over: Partial<SeasonComparison> = {}): SeasonComparison => ({
 today: '2026-06-17', season: 2026, current: 24, rides_from: '2024-01-02', load_from: '2024-11-18', weeks,
 to_date: {this: {date: '2026-06-17', hours: 184.6, fitness: now}, last: {date: '2025-06-18', hours: 160.2, fitness: last}},
 ef_setting: 'outdoor', rule_confirmed: false, rule: {power_days: 28, ef_days: 28, min_power_rides: 3, min_steady_rides: 2}, ...over,
});

test('the heading compares fitness with the same point last season', () => {
 assert.equal(seasonFinding(data(61.6, 54.7)), 'Fitness is 62, 7 above this point last season');
 assert.equal(seasonFinding(data(50, 54.7)), 'Fitness is 50, 5 below this point last season');
 assert.equal(seasonFinding(data(54.6, 55.4)), 'Fitness is 55, the same as at this point last season');
});

test('the heading says when seasons can’t be compared', () => {
 assert.match(seasonFinding(data(61.6, null)), /doesn’t go back far enough/);
 assert.match(seasonFinding(data(null, null)), /needs six weeks of training/);
 assert.equal(seasonFinding(data(null, null, {rides_from: null, load_from: null})), 'No rides to compare yet');
});

test('notes say what a short history leaves out', () => {
 const day = (iso: string) => iso;
 assert.deepEqual(historyNotes(data(60, 50), day), []);
 assert.deepEqual(historyNotes(data(60, 50, {rides_from: '2025-01-07'}), day), []);
 // The hours comparison stops at a first ride after 7 January, so the note starts there, whatever day the weeks begin.
 assert.equal(historyNotes(data(60, 50, {season: 2024, rides_from: '2023-01-08'}), day).length, 1);
 assert.deepEqual(historyNotes(data(60, null, {rides_from: '2025-03-03', load_from: '2025-02-01'}), day), [
  'Your rides here start on 2025-03-03, so riding hours, power and Efficiency Factor are blank before then.',
  'Fitness reads low until about 2025-03-15, six weeks after your first recorded training.',
 ]);
});

test('hours so far need both seasons complete', () => {
 assert.equal(hoursSentence(data(60, 50)), 'You’ve ridden 185 h so far this season, against 160 h by the same point last season.');
 const partial = data(60, 50);
 partial.to_date.last.hours = null;
 assert.equal(hoursSentence(partial), null);
});

test('values, axis ranges and gaps', () => {
 assert.deepEqual((['fitness', 'hours', 'best5', 'best20', 'ef'] as const).map(metric => metricText(values(), metric)), ['62', '6.5 h', '320 W', '—', '1.40']);
 assert.equal(metricText(null, 'hours'), '—');
 assert.deepEqual(metricRange(weeks, 'fitness'), [0, 70]);
 assert.deepEqual(metricRange(weeks, 'best5'), [320, 340]);
});

test('quarter labels sit on the week holding the first of the month', () => {
 assert.deepEqual(quarterTicks(weeks, 2026).map(({index}) => weeks[index].start), ['2025-12-29', '2026-03-30', '2026-06-29', '2026-09-28']);
});

test('an unexpected response is refused', () => {
 assert.equal(isSeasonComparison({}), false);
 assert.equal(isSeasonComparison(data(1, 1, {weeks: []})), false);
 assert.equal(isSeasonComparison(null), false);
 assert.equal(isSeasonComparison(data(1, 1, {weeks: weeks.slice(0, 1), current: 0})), false);
 for (const current of [-1, 1.5, 52]) assert.equal(isSeasonComparison(data(1, 1, {current})), false);
 for (const load_from of ['2026-13-01', '2026-02-30', 'soon']) assert.equal(isSeasonComparison(data(1, 1, {load_from})), false);
 const broken = (week: unknown) => data(1, 1, {weeks: [week as SeasonWeek, ...weeks.slice(1)]});
 for (const week of [null, {...weeks[0], last_start: undefined}, {...weeks[0], this: undefined}, {...weeks[0], last: {hours: 1}},
  {...weeks[0], this: values({hours: '3' as unknown as number})}]) assert.equal(isSeasonComparison(broken(week)), false);
 assert.equal(isSeasonComparison(data(1, 1)), true);
});

test('a response with any one field missing or of the wrong kind is refused', () => {
 // Every path to a value in a small valid response, so a field added later is covered too.
 const valid = () => JSON.parse(JSON.stringify(data(1, 1, {weeks: weeks.slice(0, 2), current: 0})));
 assert.equal(isSeasonComparison(valid()), true);
 const paths = (value: unknown, path: string[] = []): string[][] => value !== null && typeof value === 'object'
  ? Object.entries(value).flatMap(([key, child]) => [[...path, key], ...paths(child, [...path, key])]) : [];
 const all = paths(valid());
 assert.ok(all.length > 40);
 for (const path of all) for (const bad of [undefined, {}, 'x']) {
  const response = valid();
  const parent = path.slice(0, -1).reduce((value, key) => value[key], response);
  parent[path[path.length - 1]] = bad;
  assert.equal(isSeasonComparison(response), false, `${path.join('.')} = ${JSON.stringify(bad)}`);
 }
});
