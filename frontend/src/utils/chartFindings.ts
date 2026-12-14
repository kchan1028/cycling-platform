// What each data view found, as its heading: "Your 5 min power is up 12 W on the previous
// 90 days", not "Power curve" (PRODUCT.md: every data view follows the same design rules).
import type {RideZoneSummary} from '../api/rideAnalysis';
import type {BestEffort} from '../api/trends';
import type {RideHighlight} from '../types/types';
import {effortDuration} from './rideFormat';

const number = new Intl.NumberFormat(undefined, {maximumFractionDigits: 2});
const percent = new Intl.NumberFormat(undefined, {maximumFractionDigits: 1, style: 'percent'});
const oneDecimal = (value: number) => Math.round(value * 10) / 10;

export function powerCurveFinding(seconds: number, latest?: BestEffort, previous?: BestEffort) {
 const effort = effortDuration(seconds);
 if (!latest) return previous ? `No ${effort} effort in the last 90 days` : `No ${effort} power saved yet`;
 if (!previous) return `Your ${effort} power is ${number.format(latest.value)} W in the last 90 days`;
 const change = latest.value - previous.value;
 if (!change) return `Your ${effort} power matches the previous 90 days at ${number.format(latest.value)} W`;
 return `Your ${effort} power is ${change > 0 ? 'up' : 'down'} ${number.format(Math.abs(change))} W on the previous 90 days`;
}

/** Where most of the recorded time went: power zones first, else heart rate. */
// The zone where this ride's share of power time differs most from the rider's usual share, in points.
export function usualZoneDifference(power: RideZoneSummary, kind: 'power' | 'heart-rate' = 'power'): string | null {
 const past = power.past;
 if (!past?.rides || !power.recorded_seconds || !power.zones.length) return null;
 if (!power.zones.some(zone => zone.seconds > 0)) return null;   // nothing zoned, nothing to compare
 // Both shares come from saved zone seconds classified the same way (each ride day's FTP, or the same
 // heart-rate zones), so both sides are classified alike.
 const differences = past.zones.filter(entry => entry.this_ride_pct !== null)
  .map(entry => ({zone: entry.zone, share: entry.this_ride_pct as number, usual: entry.pct}));
 if (!differences.length) return null;
 const biggest = differences.reduce((most, entry) =>
  Math.abs(entry.share - entry.usual) > Math.abs(most.share - most.usual) ? entry : most);
 if (Math.abs(biggest.share - biggest.usual) < 5) return `This ride’s ${kind} zones were close to your usual mix`;
 return `Biggest difference from your usual mix: ${biggest.zone}, ${biggest.share}% of this ride against ${biggest.usual}% usually`;
}

export function zonesFinding(power: RideZoneSummary, heartRate: RideZoneSummary) {
 for (const [summary, sensor] of [[power, 'power'], [heartRate, 'heart rate']] as const) {
  // Time outside the configured zones competes too, so a small zone is never called the largest share.
  const candidates = [...summary.zones.map(zone => ({where: `in ${zone.zone}`, name: zone.zone, seconds: zone.seconds})),
   {where: 'outside your zones', name: 'Time outside your zones', seconds: summary.outside_seconds}];
  const top = candidates.sort((a, b) => b.seconds - a.seconds)[0];
  // No zones set yet (heart rate without a maximum): nothing to rank, outside time included.
  if (summary.zones.length && summary.recorded_seconds && top?.seconds) {
   const share = top.seconds / summary.recorded_seconds;
   const of = `${percent.format(share)} of ${sensor} time`;
   return share >= 0.5 ? `Most of this ride was ${top.where} (${of})` : `${top.name} took the largest share of this ride (${of})`;
  }
 }
 return 'No zone time to show for this ride';
}

/** The headline effort; highlights arrive best first. */
const shortDate = new Intl.DateTimeFormat(undefined, {month: 'short', day: 'numeric', year: 'numeric'});

/** "all-time best" or "90-day best", or "best since Oct 24, 2026" while older unanalysed rides could hold a better effort. */
export function bestScope(effort: Pick<RideHighlight, 'scope' | 'partial' | 'since'>) {
 if (effort.partial && effort.since) {
  const [year, month, day] = effort.since.split('-').map(Number);  // the rider's calendar day, not an instant
  return `best since ${shortDate.format(new Date(year, month - 1, day))}`;
 }
 return effort.scope === 'recent' ? '90-day best' : 'all-time best';
}

export function highlightsFinding(highlights: RideHighlight[]) {
 const top = highlights[0];
 if (!top) return 'No efforts near your bests on this ride';
 const scope = bestScope(top);
 const what = top.kind === 'best' ? `New ${scope}` : top.kind === 'tied' ? `Matched your ${scope}` : `Close to your ${scope}`;
 const unit = top.metric === 'power' ? 'W' : 'rpm';
 return `${what}: ${effortDuration(top.seconds)} ${top.metric}, ${number.format(top.value)} ${unit}`;
}

const reading = (value: number, unit: string, digits: number) => `${value.toLocaleString(undefined, {maximumFractionDigits: digits})} ${unit}`;

/** Compares the first period's average with the second's (the periods can be any two the rider picks). */
export function sensorFinding(label: string, unit: string, a: number | null | undefined, b: number | null | undefined,
 first: string, second: string, digits = 1) {
 const name = `Average ${label.toLowerCase()}`;
 if (a == null) return b == null ? `No ${label.toLowerCase()} data in either period` : `${name} ${reading(b, unit, digits)} in ${second}`;
 if (b == null) return `${name} ${reading(a, unit, digits)} in ${first}`;
 const rounded = (value: number) => Number(value.toFixed(digits));
 const change = rounded(rounded(a) - rounded(b));
 if (!change) return `${name} ${reading(a, unit, digits)} in ${first}, the same as ${second}`;
 return `${name} ${reading(a, unit, digits)} in ${first}, ${reading(Math.abs(change), unit, digits)} ${change > 0 ? 'higher' : 'lower'} than ${second}`;
}

const FITNESS_DAYS = 42;

/** Today's fitness against six weeks before, with race-day form when it's projected. */
export function loadFinding(days: {fitness: number}[], todayIndex: number, projectedForm: number | null) {
 const today = days[todayIndex];
 if (!today) return 'No training load this season yet';
 const before = days[todayIndex - FITNESS_DAYS];
 const change = before ? oneDecimal(today.fitness - before.fitness) : null;
 const trend = change === null ? '' : change ? `, ${change > 0 ? 'up' : 'down'} ${Math.abs(change)} on six weeks ago` : ', level with six weeks ago';
 const race = projectedForm !== null ? `; form ${projectedForm > 0 ? '+' : ''}${projectedForm} projected for race day` : '';
 return `Fitness ${today.fitness} today${trend}${race}`;
}

export function wPrimeFinding(balance: {minimum_kj: number; capacity_kj: number}) {
 // Decided on the unrounded drop, so a small dip is never reported as "all kept".
 const used = balance.capacity_kj - balance.minimum_kj;
 return used > 0 ? `Used ${number.format(used)} of ${balance.capacity_kj} kJ above critical power, down to ${balance.minimum_kj} kJ`
  : `W′ balance held at ${balance.capacity_kj} kJ: no drop recorded`;
}

// How deep this ride's W′ balance went against the rider's modeled rides before it, or null without any.
export function wPrimePastFinding(balance: {minimum_kj: number; capacity_kj: number;
 past?: {days: number; rides: number; low_pct?: number; deeper_than: number; shallower_than?: number; lowest_pct: number | null} | null}): string | null {
 const past = balance.past;
 if (!past) return null;
 // The percentage the backend ranked with, so a tie is never shown beside different numbers.
 const low = past.low_pct ?? Math.round(1000 * balance.minimum_kj / balance.capacity_kj) / 10;
 if (!past.rides) return `No modeled ride in the ${past.days} days before this one to compare with. Races and rides with a planned workout are modeled once opened.`;
 const span = `in the previous ${past.days} days`;
 const rides = `${past.rides} modeled ${past.rides === 1 ? 'ride' : 'rides'} ${span}`;
 if (past.deeper_than === past.rides) return `Lowest at ${low}% of W′: deeper than all ${rides}.`;
 // Ties count as neither deeper nor shallower: "as deep as" when no earlier ride went deeper still.
 if (past.deeper_than === 0 && past.shallower_than !== undefined && past.shallower_than < past.rides) {
  return past.shallower_than === 0
   ? `Lowest at ${low}% of W′: level with your deepest modeled ${past.rides === 1 ? 'ride' : 'rides'} ${span}.`
   : `Lowest at ${low}% of W′: level with ${past.rides - past.shallower_than} of your ${rides}, with ${past.shallower_than} going deeper (deepest ${past.lowest_pct}%).`;
 }
 if (past.deeper_than === 0) {
  const others = past.rides === 1 ? `your one modeled ride ${span}` : `any of your ${rides}`;
  return `Lowest at ${low}% of W′: not as deep as ${others} (deepest ${past.lowest_pct}%).`;
 }
 return `Lowest at ${low}% of W′: deeper than ${past.deeper_than} of your ${rides} (deepest ${past.lowest_pct}%).`;
}

const signedNumber = (value: number) => `${value > 0 ? '+' : ''}${value}`;

/** The three numbers as the backend sends them. Form isn't always today's fitness minus today's
 * fatigue (it can lag a day), so the heading doesn't infer which one is ahead. */
export function formFinding(fitness: number, fatigue: number, form: number) {
 return `Form ${signedNumber(form)}, with fitness ${fitness} and fatigue ${fatigue}`;
}

/** "Higher at 4 of 9 durations in Last 30 days than in Previous 30 days" (cadence or speed being higher isn't always better). */
export function bestEffortsFinding(first: Record<string, {value: number}>, second: Record<string, {value: number}>,
 firstLabel: string, secondLabel: string) {
 const both = Object.keys(first).filter(key => second[key]);
 if (!both.length) return `No durations recorded in both ${firstLabel} and ${secondLabel}`;
 const higher = both.filter(key => first[key].value > second[key].value).length;
 return `Higher at ${higher} of ${both.length} ${both.length === 1 ? 'duration' : 'durations'} in ${firstLabel} than in ${secondLabel}`;
}

export function weekRidesFinding(count: number, duration: string) {
 return count ? `${count} ${count === 1 ? 'ride' : 'rides'}, ${duration} so far this week` : 'No rides yet this week';
}
