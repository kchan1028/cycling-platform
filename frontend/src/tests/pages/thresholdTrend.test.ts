import {test} from 'node:test';
import assert from 'node:assert/strict';
import {gapReason, gapSummary, thresholdFinding, wkgSentence} from '../../utils/thresholdTrend';
import type {ThresholdTrend, TrendMonth} from '../../utils/thresholdTrend';

const month = (date: string, cp: number | null, wPrime: number | null, fields: Partial<TrendMonth> = {}): TrendMonth => ({
 date, status: cp === null ? 'insufficient_efforts' : 'estimated', efforts: cp === null ? 0 : 4, cp_watts: cp,
 w_prime_joules: wPrime, ftp: 260, wkg: 3.8, ...fields,
});
const trend = (months: TrendMonth[]): ThresholdTrend => ({months, ftp_changes: [], wkg_change: null, a_race: null, goal: null});

test('the heading says how critical power and W′ moved since the first month with a fit', () => {
 const months = [month('2026-05-31', null, null), month('2026-06-30', 268, 19800), month('2026-11-30', 280, 20100)];
 assert.equal(thresholdFinding(trend(months)), 'Critical power up 12 W since June; W′ flat');
 assert.equal(thresholdFinding(trend([month('2026-06-30', 280, 18000), month('2026-07-31', 279, 20500)])),
  'Critical power steady at 279 W since June; W′ up 2.5 kJ');
 assert.equal(thresholdFinding(trend([month('2026-06-30', 290, 21000), month('2026-07-31', 280, 18000)])),
  'Critical power down 10 W since June; W′ down 3.0 kJ');
 assert.equal(thresholdFinding(trend([month('2026-06-30', 268, 18000), month('2026-07-31', 280, 18000), month('2026-12-11', null, null)])),
  'Critical power up 12 W from June to July; W′ flat');
 assert.equal(thresholdFinding(trend([month('2026-06-30', null, null), month('2026-07-31', 280, 18000)])),
  'Critical power 280 W in July, the only month with a reliable fit');
 assert.equal(thresholdFinding(trend([month('2026-06-30', null, null)])), 'No reliable critical power fit in the last 12 months');
});

test('the W/kg sentence names whether watts or weight moved it', () => {
 const change = {since: '2026-01-31', from: 3.57, to: 3.9, watts_part: 0.21, weight_part: 0.12};
 assert.equal(wkgSentence({...change, driver: 'both'}), 'W/kg up 0.33 since January (3.57 to 3.90), from more watts and lower weight.');
 assert.equal(wkgSentence({...change, driver: 'watts'}), 'W/kg up 0.33 since January (3.57 to 3.90), from more watts.');
 assert.equal(wkgSentence({since: '2026-01-31', from: 3.6, to: 3.4, watts_part: 0.05, weight_part: -0.25, driver: 'weight'}),
  'W/kg down 0.20 since January (3.60 to 3.40), from higher weight.');
 assert.equal(wkgSentence({...change, to: 3.59, driver: 'steady'}), 'W/kg steady at 3.59 since January.');
 assert.equal(wkgSentence(null), null);
});

test('months without a fit give their reason, grouped for the note under the chart', () => {
 assert.equal(gapReason(month('2026-06-30', 280, 18000)), null);
 assert.equal(gapReason(month('2026-06-30', null, null, {status: 'poor_fit', efforts: 4})), 'efforts don’t fit a reliable curve');
 assert.equal(gapReason(month('2026-06-30', null, null, {efforts: 2})), 'too few effort lengths');
 assert.equal(gapSummary([month('2026-07-31', null, null), month('2026-08-31', null, null), month('2026-09-30', null, null, {efforts: 1}),
  month('2026-10-31', 280, 18000)]), 'July, August (no hard efforts); September (too few effort lengths)');
 assert.equal(gapSummary([month('2026-10-31', 280, 18000)]), null);
});
