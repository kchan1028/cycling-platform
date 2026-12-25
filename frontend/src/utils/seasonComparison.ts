// Season comparison (Training Analysis): this season's weeks over the same weeks last season. The backend pairs the
// weeks and works out every value; this only words and scales them.
import {axisRange, hoursText} from './blockResponse';

export type SeasonMetric = 'fitness' | 'hours' | 'best5' | 'best20' | 'ef';
export type Side = 'this' | 'last';
export interface SeasonValues {hours: number | null; fitness: number | null; best_power: Record<'300' | '1200', number | null>; ef: number | null}
export interface SeasonWeek {start: string; last_start: string; this: SeasonValues | null; last: SeasonValues | null}
export interface ToDate {date: string; hours: number | null; fitness: number | null}
export interface SeasonComparison {
 today: string;
 season: number;
 current: number;
 rides_from: string | null;
 load_from: string | null;
 weeks: SeasonWeek[];
 to_date: Record<Side, ToDate>;
 ef_setting: 'outdoor' | 'indoor';
 rule_confirmed: boolean;
 rule: {power_days: number; ef_days: number; min_power_rides: number; min_steady_rides: number};
}

// Fitness and hours start their axis at zero; power and Efficiency Factor zoom to their own range.
export const METRICS: {key: SeasonMetric; title: string; step: number; fromZero: boolean}[] = [
 {key: 'fitness', title: 'Fitness', step: 10, fromZero: true},
 {key: 'hours', title: 'Riding hours a week', step: 2, fromZero: true},
 {key: 'best5', title: 'Best 5 min (W)', step: 20, fromZero: false},
 {key: 'best20', title: 'Best 20 min (W)', step: 20, fromZero: false},
 {key: 'ef', title: 'Efficiency Factor', step: 0.1, fromZero: false},
];

const isNumberOrNull = (value: unknown) => value === null || Number.isFinite(value);
// A real calendar day: 2026-13-01 doesn't parse, and 2026-02-30 comes back as another day.
const isDay = (value: unknown): value is string => {
 if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
 const parsed = new Date(`${value}T00:00:00Z`);
 return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

function isSide(value: unknown): value is SeasonValues | null {
 if (value === null) return true;
 const side = value as SeasonValues | undefined;
 return Boolean(side?.best_power) && [side!.hours, side!.fitness, side!.ef, side!.best_power['300'], side!.best_power['1200']].every(isNumberOrNull);
}

/** Whether a response has everything the chart reads, so anything else shows the reload state instead of failing to draw. */
export function isSeasonComparison(data: unknown): data is SeasonComparison {
 const value = data as SeasonComparison | null | undefined;
 if (!value || !Array.isArray(value.weeks) || value.weeks.length < 2) return false;
 return Number.isInteger(value.season) && Number.isInteger(value.current) && value.current >= 0 && value.current < value.weeks.length
  && [value.rides_from, value.load_from].every(day => day === null || isDay(day))
  && value.weeks.every(week => isDay(week?.start) && isDay(week.last_start) && isSide(week.this) && isSide(week.last))
  && [value.to_date?.this, value.to_date?.last].every(side => Boolean(side) && isNumberOrNull(side.hours) && isNumberOrNull(side.fitness))
  && [value.to_date.this.date, value.to_date.last.date, value.today].every(isDay)
  && (value.ef_setting === 'outdoor' || value.ef_setting === 'indoor') && typeof value.rule_confirmed === 'boolean'
  && [value.rule?.power_days, value.rule?.ef_days, value.rule?.min_power_rides, value.rule?.min_steady_rides].every(Number.isFinite);
}

export function metricValue(values: SeasonValues | null, metric: SeasonMetric): number | null {
 if (!values) return null;
 if (metric === 'best5') return values.best_power['300'];
 if (metric === 'best20') return values.best_power['1200'];
 return values[metric];
}

export function metricText(values: SeasonValues | null, metric: SeasonMetric): string {
 const value = metricValue(values, metric);
 if (value === null) return '—';
 if (metric === 'hours') return hoursText(value);
 if (metric === 'fitness') return String(Math.round(value));
 return metric === 'ef' ? value.toFixed(2) : `${value} W`;
}

export function metricRange(weeks: SeasonWeek[], metric: SeasonMetric): [number, number] {
 const {step, fromZero} = METRICS.find(option => option.key === metric)!;
 return axisRange([...(fromZero ? [0] : []), ...weeks.flatMap(week => [metricValue(week.this, metric), metricValue(week.last, metric)])], step);
}

/** The heading: today's fitness against the same weekday 52 weeks ago, or why that can't be said yet. */
export function seasonFinding(data: SeasonComparison): string {
 const {this: now, last} = data.to_date;
 if (!data.rides_from && !data.load_from) return 'No rides to compare yet';
 if (now.fitness === null) return 'Fitness needs six weeks of training before seasons can be compared';
 const fitness = Math.round(now.fitness);
 if (last.fitness === null) return `Fitness is ${fitness}; your training doesn’t go back far enough to compare it with this point last season`;
 // From the rounded values, so the difference always matches the two numbers shown.
 const change = fitness - Math.round(last.fitness);
 if (change === 0) return `Fitness is ${fitness}, the same as at this point last season`;
 return `Fitness is ${fitness}, ${Math.abs(change)} ${change > 0 ? 'above' : 'below'} this point last season`;
}

/** Hours ridden so far against last season's up to the same weekday, or null when either season is incomplete. */
export function hoursSentence({to_date: {this: now, last}}: SeasonComparison): string | null {
 if (now.hours === null || last.hours === null) return null;
 return `You’ve ridden ${Math.round(now.hours)} h so far this season, against ${Math.round(last.hours)} h by the same point last season.`;
}

const SETTLE_DAYS = 42;
const addDays = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** What a history that starts partway through these two seasons leaves blank or reading low. */
export function historyNotes(data: SeasonComparison, dayName: (day: string) => string): string[] {
 const notes: string[] = [];
 // The backend's cutoff: a first ride by 7 January counts as a full season, and a later one drops the hours comparison.
 if (data.rides_from && data.rides_from > `${data.season - 1}-01-07`) {
  notes.push(`Your rides here start on ${dayName(data.rides_from)}, so riding hours, power and Efficiency Factor are blank before then.`);
 }
 const settled = data.load_from && addDays(data.load_from, SETTLE_DAYS);
 if (settled && settled > data.weeks[0].last_start) notes.push(`Fitness reads low until about ${dayName(settled)}, six weeks after your first recorded training.`);
 return notes;
}

/** Week positions where a new quarter starts, for the axis: the first week, then the week holding 1 Apr, Jul and Oct. */
export function quarterTicks(weeks: SeasonWeek[], season: number): {index: number; month: number}[] {
 return [0, 3, 6, 9].map(month => {
  const day = `${season}-${String(month + 1).padStart(2, '0')}-01`;
  return {month, index: weeks.reduce((found, week, index) => week.start <= day ? index : found, 0)};
 });
}
