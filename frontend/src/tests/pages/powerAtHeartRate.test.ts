import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
 bandChoices, bandSeries, defaultBand, heartRateFinding, isPowerAtHeartRate, leftOutNotes, monthName, seriesSentence, wattRange,
 type BandChange, type BandSeries, type PowerAtHeartRate, type Setting,
} from '../../utils/powerAtHeartRate';

const MONTHS = ['2026-01', '2026-02', '2026-03', '2026-04'];
const change = (status: BandChange['status'], first: string | null, latest: string | null): BandChange => ({status, first, latest, pct: null});
const series = (setting: Setting, bpm: number, watts: (number | null)[], how: BandChange, minutes = 30): BandSeries => ({
 setting, bpm, low: bpm - 5, high: bpm + 4, change: how,
 months: MONTHS.map((month, index) => ({month, watts: watts[index], minutes: watts[index] === null ? 0 : minutes, rides: watts[index] === null ? 0 : 2})),
});
const data = (...items: BandSeries[]): PowerAtHeartRate => ({
 today: '2026-04-20', months: MONTHS, series: items, rides: 8, rule_confirmed: false,
 left_out: {no_power_or_heart_rate: 0, waiting: 0, denied: 0, unavailable: 0, no_minutes: 0},
 rule: {warmup_minutes: 10, window_minutes: 3, max_coasting_seconds: 15, surge_share: 2, surge_seconds: 5, min_minutes: 20, min_rides: 2, change_pct: 5},
});
const up = series('outdoor', 140, [195, null, 205, 218], change('up', '2026-01', '2026-04'));

test('the heading names the heart rate, the watts and both months', () => {
 assert.equal(heartRateFinding(data(up), 140), `At 140 bpm outdoors, power went up from 195 W in ${monthName('2026-01')} to 218 W in ${monthName('2026-04')}`);
 assert.equal(seriesSentence(series('indoor', 150, [200, 204, null, null], change('flat', '2026-01', '2026-02'))),
  `At 150 bpm indoors, power is about the same: 200 W in ${monthName('2026-01')}, 204 W in ${monthName('2026-02')}`);
 assert.equal(seriesSentence(series('outdoor', 150, [null, 200, null, null], change('too_few', '2026-02', null))),
  `At 150 bpm outdoors: 200 W in ${monthName('2026-02')}, the only month with enough riding so far`);
});

test('the band with the most months, then the most minutes, is shown first', () => {
 const busy = series('outdoor', 150, [200, null, 210, 220], change('up', '2026-01', '2026-04'), 90);
 const short = series('indoor', 130, [150, null, null, null], change('too_few', '2026-01', null), 900);
 const all = data(short, up, busy);
 assert.equal(defaultBand(all), 150);
 assert.deepEqual(bandChoices(all), [130, 140, 150]);
 const both = data(series('indoor', 140, [180, 182, 184, 186], change('flat', '2026-01', '2026-04')), up);
 assert.deepEqual(bandSeries(both, 140).map(item => item.setting), ['outdoor', 'indoor']);
 assert.match(heartRateFinding(both, 140), /indoors/);   // the fuller of the two
});

test('with nothing to show, the heading says whether rides are waiting', () => {
 const empty = data();
 assert.equal(defaultBand(empty), undefined);
 assert.equal(heartRateFinding(empty, undefined), 'Not enough riding with power and heart rate yet');
 const waiting = {...empty, left_out: {...empty.left_out, waiting: 1, denied: 1, no_minutes: 2}};
 assert.equal(heartRateFinding(waiting, undefined), 'Older rides still need their watts at each heart rate worked out');
 assert.deepEqual(leftOutNotes(waiting), ['1 ride not worked out yet. Open a ride to add it now.', '2 rides with no steady enough minutes after the warm-up.',
  '1 ride Strava didn’t share. Reconnecting Strava lets the app try again.']);
});

test('the axis is at least 40 W tall and holds every value', () => {
 assert.deepEqual(wattRange([up]), [180, 240]);
 const [low, high] = wattRange([series('outdoor', 140, [207, 208, null, null], change('flat', '2026-01', '2026-02'))]);
 assert.ok(high - low >= 40 && low < 207 && high > 208);
 assert.deepEqual(wattRange([series('outdoor', 90, [10, 12, null, null], change('up', '2026-01', '2026-02'))]), [0, 40]);
});

test('a response missing what the chart reads is refused', () => {
 assert.ok(isPowerAtHeartRate(data(up)));
 assert.ok(isPowerAtHeartRate(data()));
 assert.ok(isPowerAtHeartRate(data(series('outdoor', 150, [null, 200, null, null], change('too_few', '2026-02', null)))));
 for (const broken of [null, {}, {...data(up), months: ['2026-13', '2026-02']}, {...data(up), rule: {}}, {...data(up), left_out: undefined},
  data({...up, change: {...up.change, first: null}}), data({...up, change: {...up.change, latest: '2026-02'}}), data({...up, change: {...up.change, latest: '2027-01'}}),
  data({...up, months: up.months.slice(1)}), data({...up, change: undefined as never})]) assert.equal(isPowerAtHeartRate(broken), false);
});
