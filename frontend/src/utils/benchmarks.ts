import type {BenchmarkAttempt, BenchmarkProgress} from '../api/benchmarks';
import {elapsedTime} from './rideFormat';

export type MetricKey = 'seconds' | 'watts_per_kg' | 'avg_hr' | 'efficiency_factor';

export const METRICS: {key: MetricKey; label: string; axis: string; format: (value: number) => string}[] = [
 {key: 'seconds', label: 'Time', axis: 'Time (lower is faster)', format: elapsedTime},
 {key: 'watts_per_kg', label: 'W/kg', axis: 'Average W/kg', format: value => `${value.toFixed(2)} W/kg`},
 {key: 'avg_hr', label: 'Heart rate', axis: 'Average heart rate (bpm)', format: value => `${Math.round(value)} bpm`},
 {key: 'efficiency_factor', label: 'Efficiency Factor', axis: 'Efficiency Factor (W/bpm)', format: value => value.toFixed(2)},
];

export const metric = (key: MetricKey) => METRICS.find(item => item.key === key)!;

export const shortDate = (day: string) =>
 new Date(`${day}T12:00:00`).toLocaleDateString(undefined, {month: 'short', day: 'numeric', year: 'numeric'});

// A climb keeps an average only when the sensor covered most of it, so its gaps say so.
const heartRateGap = (attempt: BenchmarkAttempt, progress: BenchmarkProgress) =>
 attempt.hr_unread === 'pending' ? 'Heart rate not read yet'
  : attempt.hr_unread === 'unavailable' ? 'Heart rate not read: saved before heart rate was kept'
  : progress.benchmark.kind === 'climb' ? 'No heart rate for most of the climb' : 'No heart rate recorded';
const powerGap = (progress: BenchmarkProgress) =>
 progress.benchmark.kind === 'climb' ? 'No power for most of the climb' : 'No power recorded';

// Why an attempt has no value for a metric, or null when it has one.
export function missingReason(attempt: BenchmarkAttempt, key: MetricKey, progress: BenchmarkProgress): string | null {
 if (attempt[key] !== null) return null;
 if (key === 'avg_hr') return heartRateGap(attempt, progress);
 if (key === 'watts_per_kg') {
  if (attempt.avg_power === null) return powerGap(progress);
  return progress.benchmark.weight_confirmed ? 'No weight for that day' : 'Weight not confirmed in My profile';
 }
 if (key === 'efficiency_factor') {
  if (attempt.avg_hr === null) return heartRateGap(attempt, progress);
  if (attempt.avg_power === null) return powerGap(progress);
  return 'No normalized power';
 }
 return null;
}

// What changes the comparison with other attempts: indoor, partial, estimated power.
export function conditions(attempt: BenchmarkAttempt) {
 return [attempt.indoor && 'Indoor', attempt.partial && 'Partial', attempt.estimated_power && 'Estimated power']
  .filter((text): text is string => Boolean(text));
}

// The answer first: where the latest attempt stands against the best.
export function progressFinding(progress: BenchmarkProgress) {
 const {attempts, best_id, latest_id, benchmark} = progress;
 const latest = attempts.find(attempt => attempt.id === latest_id)!;
 const best = attempts.find(attempt => attempt.id === best_id);
 if (attempts.length === 1) return `One attempt so far: ${elapsedTime(latest.seconds)} on ${shortDate(latest.date)}`;
 if (!best) return attempts.some(attempt => attempt.avg_power !== null)
  ? 'Only partial attempts have power, so there is no best to compare yet' : `${attempts.length} attempts, none with power to compare`;
 if (best.id === latest.id) return `Your latest attempt is your best: ${benchmark.kind === 'interval' ? `${best.avg_power} W` : elapsedTime(best.seconds)}`;
 const value = (attempt: BenchmarkAttempt) => benchmark.kind === 'interval' ? attempt.avg_power : attempt.seconds;
 if (!latest.partial && value(latest) === value(best)) return `Your latest attempt matches your best: ${benchmark.kind === 'interval' ? `${best.avg_power} W` : elapsedTime(best.seconds)}`;
 if (latest.partial) return `Your latest attempt was partial. Your best is ${benchmark.kind === 'interval' ? `${best.avg_power} W` : elapsedTime(best.seconds)}`;
 if (benchmark.kind === 'interval') {
  return latest.avg_power === null ? `Your best is ${best.avg_power} W. The latest attempt has no power`
   : `Latest ${latest.avg_power} W, ${best.avg_power! - latest.avg_power} W under your best`;
 }
 return `Latest ${elapsedTime(latest.seconds)}, ${elapsedTime(latest.seconds - best.seconds)} slower than your best`;
}

// Axis bounds and three ticks around the plotted values, with a little room above and below.
export function axisRange(values: number[]) {
 const low = Math.min(...values);
 const high = Math.max(...values);
 const pad = (high - low) * 0.1 || Math.abs(high) * 0.05 || 1;
 const bottom = low - pad;
 const top = high + pad;
 return {bottom, top, ticks: [bottom + (top - bottom) * 0.1, (bottom + top) / 2, top - (top - bottom) * 0.1]};
}

// Each date's place along the x axis, 0 to 1; a single date sits in the middle.
export function datePositions(dates: string[]) {
 const times = dates.map(day => new Date(`${day}T12:00:00Z`).getTime());
 const first = Math.min(...times);
 const span = Math.max(...times) - first;
 return times.map(time => span ? (time - first) / span : 0.5);
}

// For points at the same spot, pixel offsets centred on it (0 for a point alone).
export function sameSpotOffsets(spots: string[]) {
 const counts = new Map<string, number>();
 for (const spot of spots) counts.set(spot, (counts.get(spot) ?? 0) + 1);
 const seen = new Map<string, number>();
 return spots.map(spot => {
  const index = seen.get(spot) ?? 0;
  seen.set(spot, index + 1);
  return (index - (counts.get(spot)! - 1) / 2) * 14;
 });
}
