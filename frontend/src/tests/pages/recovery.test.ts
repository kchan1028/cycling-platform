import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {RecoveryData, RecoveryDay} from '../../api/performance';
import {hardestWeek, latestRun, pastFlagLine, recoveryFinding} from '../../utils/recovery';

const rules = {sustained: 3, recent_days: 5, baseline_days: [6, 35] as [number, number], baseline_min: 5, resting_hr_rise: 5,
 hrv_drop_pct: 15, short_sleep_hours: 6, high_soreness: 4, illness_days: 2};
const empty = {resting_hr: null, hrv_ms: null, sleep_hours: null, soreness: null};

// 84 days ending 2026-12-17 with no check-ins, a usual resting HR of 48 (flag line 53) and 20 load a day.
function days(): RecoveryDay[] {
 return Array.from({length: 84}, (_, index) => ({
  date: new Date(Date.UTC(2026, 11, 17 - 83 + index)).toISOString().slice(0, 10),
  checked_in: false, status: null, ...empty,
  usual: {...empty, resting_hr: 48, hrv_ms: 80}, flag_line: {resting_hr: 53, hrv_ms: 68, sleep_hours: 6, soreness: 4},
  flags: [], load: 20, form: -5, weight_kg: null, w_per_kg: null,
 }));
}

function data(list: RecoveryDay[], current: RecoveryData['current_flags'] = []): RecoveryData {
 return {today: '2026-12-17', days: list, weeks: [], weight_unit: 'kg', check_ins: list.filter(day => day.checked_in).length, current_flags: current, rules};
}

const log = (list: RecoveryDay[], daysAgo: number, fields: Partial<RecoveryDay>) => {
 Object.assign(list[83 - daysAgo], {checked_in: true, status: 'well', ...fields});
};

test('the flag line is crossed on the side that raises the flag', () => {
 assert.equal(pastFlagLine('resting_hr', 53, 53), true);
 assert.equal(pastFlagLine('hrv_ms', 69, 68), false);
 assert.equal(pastFlagLine('sleep_hours', 6, 6), false);
 assert.equal(pastFlagLine('soreness', 4, 4), true);
});

test('the latest run skips days without the reading and stops at a normal one or the recent window', () => {
 const list = days();
 [0, 2, 3].forEach(ago => log(list, ago, {resting_hr: 55}));
 log(list, 1, {sleep_hours: 7});
 log(list, 4, {resting_hr: 49});
 assert.deepEqual(latestRun(data(list), 'resting_hr').map(day => day.date), ['2026-12-17', '2026-12-15', '2026-12-14']);
 log(list, 4, {resting_hr: 55});
 log(list, 5, {resting_hr: 55});   // outside the 5-day window the flags look at
 assert.equal(latestRun(data(list), 'resting_hr').length, 4);
});

test('the hardest week is the 7-day block with the most load', () => {
 const list = days();
 list.slice(70, 77).forEach(day => { day.load = 90; });
 assert.deepEqual(hardestWeek(list), ['2026-12-04', '2026-12-10']);
 assert.equal(hardestWeek(list.map(day => ({...day, load: null}))), null);
});

test('a raised resting heart rate flag titles the card, after the hardest week', () => {
 const list = days();
 list.slice(70, 77).forEach(day => { day.load = 90; });
 [0, 1, 2, 3].forEach(ago => log(list, ago, {resting_hr: 54}));
 log(list, 4, {resting_hr: 56});
 const flag = {kind: 'resting_hr' as const, message: 'Resting heart rate 54, 54, 54 bpm on the last 3 readings, against a usual 48 bpm.'};
 assert.equal(recoveryFinding(data(list, [flag])), 'Resting heart rate 6 bpm above usual on your last 5 readings after your hardest week');
 log(list, 4, {resting_hr: 48});
 assert.equal(recoveryFinding(data(list, [flag]), true), 'Resting heart rate 6 bpm above usual on their last 4 readings after their hardest week');
});

test('HRV, sleep and illness flags have their own titles', () => {
 const list = days();
 [0, 1, 2].forEach(ago => log(list, ago, {hrv_ms: 64, sleep_hours: 5}));
 assert.equal(recoveryFinding(data(list, [{kind: 'hrv', message: ''}])), 'HRV 20% below usual on your last 3 readings');
 assert.equal(recoveryFinding(data(list, [{kind: 'sleep', message: ''}])), 'Under 6 hours’ sleep on your last 3 readings');
 const label = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, {day: 'numeric', month: 'short'});
 // An earlier sick spell whose flag lapsed, with no check-ins since, is not part of today's.
 log(list, 60, {status: 'sick'});
 list[83 - 60].flags = [{kind: 'sick', message: ''}];
 log(list, 1, {status: 'sick'});
 log(list, 0, {status: 'sick'});
 list[83 - 1].flags = [{kind: 'sick', message: ''}];
 assert.equal(recoveryFinding(data(list, [{kind: 'sick', message: ''}])), `Marked sick since ${label('2026-12-16')}`);
 // Sick then injured: the injury is its own spell.
 log(list, 0, {status: 'injured'});
 list[83].flags = [{kind: 'injured', message: ''}];
 assert.equal(recoveryFinding(data(list, [{kind: 'injured', message: ''}])), `Marked injured on ${label('2026-12-17')}`);
});

test('without a flag now the title compares this week with the usual level', () => {
 const list = days();
 assert.equal(recoveryFinding(data(list)), 'No check-ins in the last 12 weeks');
 log(list, 2, {resting_hr: 46});
 log(list, 9, {resting_hr: 50});
 assert.equal(recoveryFinding(data(list)), 'Resting heart rate 2 bpm below usual this week, with no check-in flags in 12 weeks');
 list[40].flags = [{kind: 'sleep', message: ''}];
 assert.equal(recoveryFinding(data(list)), 'No check-in flags now, after 1 in the last 12 weeks');
 const noUsual = days().map(day => ({...day, usual: {...empty}}));
 log(noUsual, 1, {sleep_hours: 7});
 assert.equal(recoveryFinding(data(noUsual)), '1 check-in in 12 weeks, not yet enough for a usual range');
});
