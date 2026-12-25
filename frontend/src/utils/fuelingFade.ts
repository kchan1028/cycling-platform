// Fueling and late-ride fade (Lab): the backend picks the rides, splits them by carbohydrate an hour and works out
// every average; this only words and scales them. The words describe a pattern and never claim a cause.
import type {
 FuelingDecouplingReason, FuelingFade, FuelingPattern, FuelingRetentionReason, FuelingRideReason,
} from '../types/types';

export type Measure = 'decoupling' | 'retention';

export const RIDE_REASON: Record<FuelingRideReason, string> = {
 no_log: 'No carbohydrate logged',
 no_power: 'No measured power',
 not_analysed: 'Not analysed yet',
};

export const DECOUPLING_REASON: Record<FuelingDecouplingReason, string> = {
 no_heart_rate: 'No heart rate',
 no_steady_hour: 'No steady hour',
 not_worked_out: 'Not worked out yet',
};

export const RETENTION_REASON: Record<FuelingRetentionReason, string> = {
 under_kj: 'Not 20 minutes past 2,000 kJ',
 no_fresh: 'No fresh best that month',
};

const count = (number: number, word: string) => `${number} ${word}${number === 1 ? '' : 's'}`;
const minutes = (fade: FuelingFade) => `${fade.seconds / 60}-minute`;
const kj = (fade: FuelingFade) => fade.kj.toLocaleString('en-US');

// The measure's name as a heading starts it, and its value with its unit.
export function measureName(fade: FuelingFade, measure: Measure): string {
 return measure === 'decoupling' ? 'Decoupling' : `${minutes(fade)} power after ${kj(fade)} kJ`;
}

export function measureValue(measure: Measure, value: number): string {
 return measure === 'decoupling' ? `${value}%` : `${value}% of fresh`;
}

// The finding for one measure: both sides' averages when there is a pattern, else why there isn't one yet.
export function measureFinding(fade: FuelingFade, measure: Measure): string {
 const pattern = fade[measure] as FuelingPattern<string>;
 const name = measureName(fade, measure);
 if (pattern.status === 'shown') {
  return `${name}: ${measureValue(measure, pattern.more.average)} at ${pattern.split_g_per_hour} g an hour or more, `
   + `${pattern.less.average}% below`;
 }
 if (pattern.status === 'too_alike') return `${name}: your long rides were fueled too alike to compare`;
 return `${name}: too few rides to see a pattern yet`;
}

// What a measure's pattern rests on, or what it still needs.
export function measureBasis(fade: FuelingFade, measure: Measure): string {
 const pattern = fade[measure] as FuelingPattern<string>;
 const needed = pattern.needed_per_side;
 if (pattern.status === 'shown') {
  return `From ${count(pattern.rides, 'ride')}: ${pattern.more.rides} at ${pattern.split_g_per_hour} g an hour or more `
   + `and ${pattern.less.rides} below. ${measure === 'decoupling' ? 'Lower means less heart-rate drift.' : 'Higher means less fade.'}`;
 }
 if (pattern.status === 'too_alike') {
  return `${count(pattern.rides, 'ride')} have a value, but most were logged at the same carbohydrate an hour. A pattern `
   + `needs at least ${needed} rides above and ${needed} below one amount.`;
 }
 return `${count(pattern.rides, 'ride')} ${pattern.rides === 1 ? 'has' : 'have'} a value. A pattern needs at least `
  + `${needed * 2}: ${needed} with more carbohydrate an hour and ${needed} with less.`;
}

// Whether some long rides had carbohydrate logged but were left out for missing power or analysis.
export function loggedButLeftOut(fade: FuelingFade): boolean {
 return fade.left_out.some(group => group.reason !== 'no_log');
}

// The card's heading: the decoupling finding, or the power one, or why there is nothing to compare yet.
export function fuelingFinding(fade: FuelingFade): string {
 if (!fade.considered) return `No rides of ${fade.min_minutes} minutes or more in the last ${fade.months} months`;
 if (!fade.rides.length) {
  return loggedButLeftOut(fade) ? 'No fueled long rides with measured power to compare yet'
   : `No carbohydrate logged on rides of ${fade.min_minutes} minutes or more`;
 }
 const measures: Measure[] = ['decoupling', 'retention'];
 const shown = measures.find(measure => fade[measure].status === 'shown');
 if (shown) return measureFinding(fade, shown);
 // Enough rides for a comparison, but logged at much the same amount: more rides won't help until the amounts vary.
 if (measures.some(measure => fade[measure].status === 'too_alike')) return 'Your long rides were fueled too alike to compare';
 return 'Too few fueled long rides to see a pattern yet';
}

// A padded axis range with round ends: decoupling from 0 (or below), power as a share of fresh up to at least 100%.
export function valueRange(measure: Measure, values: number[]): {low: number; high: number} {
 if (measure === 'decoupling') {
  return {low: Math.min(0, Math.floor(Math.min(...values))), high: Math.max(5, Math.ceil(Math.max(...values)) + 1)};
 }
 return {low: Math.min(80, Math.floor(Math.min(...values) / 10) * 10), high: Math.max(100, Math.ceil(Math.max(...values) / 10) * 10)};
}

export function carbsRange(values: number[]): number {
 return Math.max(30, Math.ceil(Math.max(...values) / 30) * 30);
}

// Widens an axis by whole steps until the split has room beside it for the dots spread there.
const SPLIT_ROOM = 0.15;
export function roomForSplit({low, high}: {low: number; high: number}, split: number | undefined, step: number) {
 if (split === undefined) return {low, high};
 let end = high;
 while (end - split < SPLIT_ROOM * (end - low)) end += step;
 return {low, high: end};
}

// Points closer than `gap` are nudged to the nearest free spot on a half-gap grid around them (sideways first), inside
// the plot bounds, so two rides with the same values both show and each keeps its own tap area. Values in labels stay
// exact. sideOf, where given, keeps each point between its own left and right limits (its side of a split) unless
// that side is full: a ride that can be opened matters more than its side. A point with no free spot within MAX_RINGS half-gaps keeps its own place.
const MAX_RINGS = 12;
export function spreadPoints(points: [number, number][], gap: number,
 bounds: {left: number; right: number; top: number; bottom: number},
 sideOf: (x: number) => {left: number; right: number} = () => bounds): [number, number][] {
 const placed: [number, number][] = [];
 const free = ([cx, cy]: [number, number], side: {left: number; right: number}) => cx >= side.left && cx <= side.right && cy >= bounds.top
  && cy <= bounds.bottom && !placed.some(([px, py]) => Math.hypot(px - cx, py - cy) < gap);
 for (const point of points) {
  const side = sideOf(point[0]);
  let anywhere: [number, number] | undefined;
  let spot: [number, number] | undefined = free(point, side) ? point : undefined;
  for (let ring = 1; !spot && ring <= MAX_RINGS; ring += 1) {
   const candidates: [number, number][] = [];
   for (let dx = -ring; dx <= ring; dx += 1) {
    for (let dy = -ring; dy <= ring; dy += 1) {
     if (Math.max(Math.abs(dx), Math.abs(dy)) === ring) candidates.push([point[0] + dx * gap / 2, point[1] + dy * gap / 2]);
    }
   }
   // Nearest first; on a tie, sideways before up or down, then right before left.
   candidates.sort((a, b) => Math.hypot(a[0] - point[0], a[1] - point[1]) - Math.hypot(b[0] - point[0], b[1] - point[1])
    || Math.abs(a[1] - point[1]) - Math.abs(b[1] - point[1]) || b[0] - a[0]);
   spot = candidates.find(candidate => free(candidate, side));
   anywhere ??= candidates.find(candidate => free(candidate, bounds));
  }
  placed.push(spot ?? anywhere ?? point);
 }
 return placed;
}
