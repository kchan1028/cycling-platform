import {parseDateKey} from './calendarDates';

// What the training analysis reply carries for the consistency heatmap and the weekly fitness ramp.
export type DayKind = 'trained' | 'rest' | 'planned' | 'paused' | 'no_data';
export interface ConsistencyDay {date: string; kind: DayKind; load: number; hours: number; status: 'sick' | 'injured' | null}
export type RampBand = 'below' | 'within' | 'above';
export interface ConsistencyWeek {start: string; ramp: number | null; band: RampBand | null; at_risk: boolean; partial: boolean}
export interface Consistency {
 days: ConsistencyDay[];
 weeks: ConsistencyWeek[];
 band: {low: number; high: number};
 band_confirmed: boolean;
}
export type ConsistencyMetric = 'load' | 'hours';

const DAYS_SHOWN = 365;
const shortDate = (key: string) => parseDateKey(key).toLocaleDateString(undefined, {month: 'short', day: 'numeric'});
const longDate = (key: string) => parseDateKey(key).toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric', year: 'numeric'});
const signed = (value: number) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(1)}`;
export const hoursText = (hours: number) => `${hours.toFixed(1)} h`;

// The last 365 days: the reply starts on a Monday, a few days earlier, so its weeks are whole.
export const lastYear = (days: ConsistencyDay[]) => days.slice(-DAYS_SHOWN);

export function dayText(day: ConsistencyDay, today: string): string {
 const status = day.status ? `marked ${day.status}` : '';
 switch (day.kind) {
  case 'trained': return `Load ${Math.round(day.load)}, ${hoursText(day.hours)}${status ? `, ${status}` : ''}`;
  case 'paused': return `Marked ${day.status}: paused, no training`;
  case 'planned': return day.date === today ? 'Session planned, not ridden yet' : 'Session planned, not ridden';
  case 'rest': return 'Rest day';
  default: return 'No data: before the first recorded ride';
 }
}

export const dayLabel = (day: ConsistencyDay, today: string) => `${longDate(day.date)}: ${dayText(day, today)}`;

// Shade 1 to 4 from this rider's own trained days: the quarter of them each day's value falls in.
export function levels(days: ConsistencyDay[], metric: ConsistencyMetric): (day: ConsistencyDay) => number {
 const values = days.filter(day => day.kind === 'trained').map(day => day[metric]).sort((a, b) => a - b);
 const cut = (share: number) => values[Math.floor(share * (values.length - 1))] ?? 0;
 const edges = [cut(0.25), cut(0.5), cut(0.75)];
 return day => day.kind !== 'trained' ? 0 : 1 + edges.filter(edge => day[metric] > edge).length;
}

// The heatmap as month blocks, Monday-first, each with blanks before its first day.
export function months(days: ConsistencyDay[]) {
 const blocks: {key: string; label: string; offset: number; days: ConsistencyDay[]}[] = [];
 for (const day of days) {
  const key = day.date.slice(0, 7);
  let block = blocks[blocks.length - 1];
  if (!block || block.key !== key) {
   const date = parseDateKey(day.date);
   block = {key, label: date.toLocaleDateString(undefined, {month: 'short', year: 'numeric'}), offset: (date.getDay() + 6) % 7, days: []};
   blocks.push(block);
  }
  block.days.push(day);
 }
 return blocks;
}

export function monthTotal(days: ConsistencyDay[], metric: ConsistencyMetric) {
 const trained = days.filter(day => day.kind === 'trained');
 const total = trained.reduce((sum, day) => sum + day[metric], 0);
 const amount = metric === 'load' ? `load ${Math.round(total)}` : hoursText(total);
 return `${trained.length} ${trained.length === 1 ? 'day' : 'days'}, ${amount}`;
}

export function consistencyFinding(days: ConsistencyDay[], metric: ConsistencyMetric) {
 const year = lastYear(days);
 const trained = year.filter(day => day.kind === 'trained');
 if (!trained.length) return 'No training recorded in the last 12 months';
 const total = trained.reduce((sum, day) => sum + day[metric], 0);
 const amount = metric === 'load' ? `total load ${Math.round(total).toLocaleString()}` : `${Math.round(total).toLocaleString()} hours`;
 return `Trained on ${trained.length} of the last ${year.length} days, ${amount}`;
}

export function weekText(week: ConsistencyWeek) {
 if (week.ramp === null) return 'No data';
 const so = week.partial ? ' so far' : '';
 const where = week.band === 'above' ? 'above the band: at risk of overreaching' : `${week.band} the band`;
 return `Fitness ${signed(week.ramp)}${so}, ${where}`;
}

export const weekStart = (week: ConsistencyWeek) => shortDate(week.start);
export const weekLabel = (week: ConsistencyWeek) => `Week of ${weekStart(week)}: ${weekText(week)}`;

export function rampFinding(weeks: ConsistencyWeek[], band: Consistency['band']) {
 const measured = weeks.filter(week => week.ramp !== null);
 if (!measured.length) return 'No weekly fitness change to show yet';
 const risky = measured.filter(week => week.at_risk);
 if (!risky.length) return `No week raised fitness by more than ${band.high}`;
 const latest = risky[risky.length - 1];
 return `${risky.length} ${risky.length === 1 ? 'week' : 'weeks'} raised fitness by more than ${band.high}, at risk of overreaching; latest the week of ${shortDate(latest.start)}`;
}
