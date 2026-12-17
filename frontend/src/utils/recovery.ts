import type {CheckInFlag, RecoveryData, RecoveryDay, RecoveryMeasure} from '../api/performance';

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
export const dayLabel = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, {day: 'numeric', month: 'short'});

const FLAG_MEASURE: Partial<Record<CheckInFlag['kind'], RecoveryMeasure>> = {
 resting_hr: 'resting_hr', hrv: 'hrv_ms', sleep: 'sleep_hours', soreness: 'soreness',
};

// Whether a reading is past its flag line: the side on which a run of readings raises the check-in flag.
export function pastFlagLine(measure: RecoveryMeasure, value: number, line: number) {
 if (measure === 'hrv_ms') return value <= line;
 if (measure === 'sleep_hours') return value < line;
 return value >= line;
}

// The latest readings of a measure within the flag rules' recent window, newest first, that are all past today's
// flag line (days without the reading are skipped, as the flag rules skip them).
export function latestRun(data: RecoveryData, measure: RecoveryMeasure) {
 const line = data.days.at(-1)?.flag_line[measure];
 const run: RecoveryDay[] = [];
 if (line === null || line === undefined) return run;
 for (const day of data.days.slice(-data.rules.recent_days).reverse()) {
  const value = day[measure];
  if (value === null) continue;
  if (!pastFlagLine(measure, value, line)) break;
  run.push(day);
 }
 return run;
}

// The 7-day block (counted back from today) with the most recorded load, as [first, last] dates, or null.
export function hardestWeek(days: RecoveryDay[]): [string, string] | null {
 let best: [string, string] | null = null;
 let most = 0;
 for (let end = days.length; end >= 7; end -= 7) {
  const week = days.slice(end - 7, end);
  const load = week.reduce((sum, day) => sum + (day.load ?? 0), 0);
  if (load > most) { most = load; best = [week[0].date, week[6].date]; }
 }
 return best;
}

function afterHardestWeek(data: RecoveryData, start: string, whose: string) {
 const week = hardestWeek(data.days);
 if (!week) return '';
 const end = Date.parse(`${week[1]}T00:00:00Z`);
 const gap = (Date.parse(`${start}T00:00:00Z`) - end) / 86_400_000;
 return gap >= 1 && gap <= 7 ? ` after ${whose} hardest week` : '';
}

function flagFinding(data: RecoveryData, flag: CheckInFlag, whose: string) {
 const today = data.days.at(-1)!;
 if (flag.kind === 'sick' || flag.kind === 'injured') {
  const marked = [...data.days].reverse().filter(day => day.checked_in);
  // The latest run of check-ins marked the same way: sick then injured is two spells.
  const other = marked.findIndex(day => day.status !== flag.kind);
  const spell = other === -1 ? marked : marked.slice(0, other);
  const first = spell.at(-1)!.date;
  return `Marked ${flag.kind} ${first === spell[0].date ? 'on' : 'since'} ${dayLabel(first)}`;
 }
 const measure = FLAG_MEASURE[flag.kind]!;
 const run = latestRun(data, measure);
 if (!run.length) return flag.message.replace(/\.$/, '');
 const values = run.map(day => day[measure]!);
 const tail = ` on ${whose} last ${plural(run.length, 'reading')}${afterHardestWeek(data, run.at(-1)!.date, whose)}`;
 if (measure === 'resting_hr') {
  return `Resting heart rate ${Math.round(average(values) - today.usual.resting_hr!)} bpm above usual${tail}`;
 }
 if (measure === 'hrv_ms') return `HRV ${Math.round(100 * (1 - average(values) / today.usual.hrv_ms!))}% below usual${tail}`;
 if (measure === 'sleep_hours') return `Under ${data.rules.short_sleep_hours} hours’ sleep${tail}`;
 return `Soreness ${data.rules.high_soreness} or higher${tail}`;
}

// The card's title: the check-in flag raised now, else how the latest week compares with the rider's usual level.
export function recoveryFinding(data: RecoveryData, coach = false) {
 const whose = coach ? 'their' : 'your';
 const weeks = Math.round(data.days.length / 7);
 if (!data.check_ins) return `No check-ins in the last ${weeks} weeks`;
 if (data.current_flags.length) return flagFinding(data, data.current_flags[0], whose);
 const raised = data.days.reduce((sum, day) => sum + day.flags.length, 0);
 if (raised) return `No check-in flags now, after ${raised} in the last ${weeks} weeks`;
 const today = data.days.at(-1)!;
 const usual = today.usual.resting_hr;
 const week = data.days.slice(-7).flatMap(day => day.resting_hr === null ? [] : [day.resting_hr]);
 if (usual !== null && week.length) {
  const change = Math.round(average(week) - usual);
  const level = change === 0 ? `at ${whose} usual ${usual} bpm` : `${Math.abs(change)} bpm ${change > 0 ? 'above' : 'below'} usual`;
  return `Resting heart rate ${level} this week, with no check-in flags in ${weeks} weeks`;
 }
 if (!data.days.some(day => Object.values(day.usual).some(value => value !== null))) {
  return `${plural(data.check_ins, 'check-in')} in ${weeks} weeks, not yet enough for a usual range`;
 }
 return `No check-in flags in the last ${weeks} weeks (${plural(data.check_ins, 'check-in')})`;
}
