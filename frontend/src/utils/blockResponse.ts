// Block response (Training Analysis): weekly training dose against rolling best power and Efficiency Factor, with
// the plan's blocks and recovery weeks. The backend works out every value; this only words and scales them.

export type Duration = '300' | '1200';
export interface Best {watts: number; ride_id: number; date: string}
export interface PlanMark {objective: string; label: string; block: string | null; recovery: boolean}
export interface BlockWeek {
 start: string;
 rides: number;
 hours: number;
 load: number;
 high_pct: number | null;
 best_power: Record<Duration, Best | null>;
 power_rides: Record<Duration, number>;
 ef: number | null;
 ef_rides: number;
 plan: PlanMark | null;
}
export interface BlockResponse {
 today: string;
 weeks: BlockWeek[];
 ef_setting: 'outdoor' | 'indoor';
 high_metric: 'power' | 'heart_rate';
 rule_confirmed: boolean;
 rule: {power_days: number; ef_days: number; min_power_rides: number; min_steady_rides: number; high_zones: number[]};
}

export const DURATIONS: Duration[] = ['300', '1200'];
export const DURATION_LABEL: Record<Duration, string> = {'300': '5-minute', '1200': '20-minute'};
// Weeks back from a peak in which a recovery week is named in the heading.
const RECOVERY_LOOKBACK = 4;

export function isBlockResponse(data: unknown): data is BlockResponse {
 const value = data as BlockResponse | null;
 return Array.isArray(value?.weeks) && value.weeks.length > 0 && typeof value?.rule === 'object' && value.rule !== null;
}

/** The block a week belongs to on the timeline: its season block, else its objective, else none. */
export const blockName = (week: BlockWeek) => week.plan ? week.plan.block ?? week.plan.label : null;

/** Runs of consecutive weeks in the same block, for the marks above the chart. */
export function blockRuns(weeks: BlockWeek[]): {name: string; first: number; last: number}[] {
 const runs: {name: string; first: number; last: number}[] = [];
 weeks.forEach((week, index) => {
  const name = blockName(week);
  const previous = runs[runs.length - 1];
  if (name && previous?.name === name && previous.last === index - 1) previous.last = index;
  else if (name) runs.push({name, first: index, last: index});
 });
 return runs;
}

const weeksText = (count: number) => count === 1 ? 'a week' : `${count} weeks`;

/** The index of the week shown that holds a day, or -1 when the day is before the first week. */
export const weekOf = (weeks: BlockWeek[], day: string) => weeks.reduce((found, week, index) => week.start <= day ? index : found, -1);

// The heading names the highest value the rolling line reaches in the weeks shown and the ride that set it, and a
// recovery week shortly before that ride's week, as timing only. It is the line's top, not an all-time best: a
// week whose window has too few rides has no value, even if one of them was harder.
export function blockFinding(data: BlockResponse, dayName: (day: string) => string): string {
 const {weeks} = data;
 const count = weeks.length;
 if (!weeks.some(week => week.rides > 0)) return `No rides in the last ${count} weeks`;
 for (const duration of DURATIONS) {
  // Only rides within the weeks shown: the first weeks' rolling windows reach back before them.
  const bests = weeks.map(week => week.best_power[duration])
   .filter((best): best is Best => best !== null && best.date >= weeks[0].start);
  if (!bests.length) continue;
  const top = bests.reduce((best, value) => value.watts > best.watts ? value : best);
  let finding = `Your ${data.rule.power_days}-day best ${DURATION_LABEL[duration]} power reached ${top.watts} W, from a ride on ${dayName(top.date)}`;
  const peak = weekOf(weeks, top.date);
  for (let back = 1; back <= RECOVERY_LOOKBACK && peak - back >= 0; back += 1) {
   if (weeks[peak - back].plan?.recovery) {
    finding += `, ${weeksText(back)} after a recovery week`;
    break;
   }
  }
  return finding;
 }
 const efs = weeks.map(week => week.ef).filter((value): value is number => value !== null);
 if (efs.length) {
  const [first, latest] = [efs[0], efs[efs.length - 1]];
  return first === latest ? `Efficiency Factor on steady ${data.ef_setting} rides held at ${latest.toFixed(2)}`
   : `Efficiency Factor on steady ${data.ef_setting} rides went from ${first.toFixed(2)} to ${latest.toFixed(2)}`;
 }
 const hours = weeks.reduce((sum, week) => sum + week.hours, 0);
 return `${Math.round(hours)} h of riding over ${count} weeks, with too few rides yet for the fitness lines`;
}

/** A response value as text, or why the week has a gap. */
export function powerText(week: BlockWeek, duration: Duration, rule: BlockResponse['rule']): string {
 const best = week.best_power[duration];
 if (best) return `${best.watts} W`;
 const rides = week.power_rides[duration];
 return `Gap: ${rides} ${rides === 1 ? 'ride' : 'rides'} with a ${DURATION_LABEL[duration]} best (needs ${rule.min_power_rides})`;
}

export function efText(week: BlockWeek, rule: BlockResponse['rule']): string {
 if (week.ef !== null) return week.ef.toFixed(2);
 return `Gap: ${week.ef_rides} steady ${week.ef_rides === 1 ? 'ride' : 'rides'} (needs ${rule.min_steady_rides})`;
}

export const highText = (week: BlockWeek) => week.high_pct === null ? 'No zone time' : `${Math.round(week.high_pct)}%`;

export function hoursText(hours: number): string {
 if (!hours) return '0 h';
 return hours < 1 ? `${Math.round(hours * 60)} min` : `${hours.toFixed(1).replace(/\.0$/, '')} h`;
}

export function planText(week: BlockWeek): string {
 if (!week.plan) return 'No plan';
 const parts = [week.plan.block ? `${week.plan.block} block` : null, week.plan.label];
 return parts.filter(Boolean).join(' · ');
}

/** Round numbers that bracket the values for an axis, with a little room above and below. */
export function axisRange(values: (number | null)[], step: number): [number, number] {
 const known = values.filter((value): value is number => value !== null);
 if (!known.length) return [0, step];
 const low = Math.floor(Math.min(...known) / step) * step;
 const high = Math.ceil(Math.max(...known) / step) * step;
 return [low, high > low ? high : low + step];
}
