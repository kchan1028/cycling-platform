import type {DurabilityRetention, DurabilityTrendPoint} from '../types/types';

export type WorkAxis = 'kj' | 'kj_per_kg';

// Points for one effort length, on the chosen work axis; kJ/kg leaves out points without a weight for their day.
export function trendPoints(points: DurabilityTrendPoint[], seconds: number, axis: WorkAxis) {
 return points
  .filter(point => point.seconds === seconds && point[axis] !== null)
  .map(point => ({...point, work: point[axis] as number}));
}

// Mean watts at each work level, lowest work first.
export function meanByLevel(points: DurabilityTrendPoint[], seconds: number) {
 const levels = new Map<number, number[]>();
 for (const point of points) {
  if (point.seconds === seconds) levels.set(point.kj, [...(levels.get(point.kj) ?? []), point.watts]);
 }
 return [...levels].sort((a, b) => a[0] - b[0])
  .map(([kj, watts]) => ({kj, watts: Math.round(watts.reduce((sum, value) => sum + value, 0) / watts.length), rides: watts.length}));
}

// The heading: how the effort holds up as work builds, from the same rides at both amounts of work,
// or what is missing. Averages of different rides at each level would mix in who rode longer.
export function durabilityTrendFinding(points: DurabilityTrendPoint[], seconds: number, label: string) {
 const byRide = new Map<number, Map<number, number>>();
 for (const point of points) {
  if (point.seconds !== seconds) continue;
  byRide.set(point.ride_id, (byRide.get(point.ride_id) ?? new Map()).set(point.kj, point.watts));
 }
 const levels = meanByLevel(points, seconds);
 if (!levels.length) return `No ${label} efforts after 1,000 kJ of work yet`;
 const kj = (value: number) => value.toLocaleString('en-US');
 const low = levels[0].kj;
 for (const {kj: high} of [...levels].reverse()) {
  if (high === low) break;
  const changes = [...byRide.values()].filter(ride => ride.has(low) && ride.has(high))
   .map(ride => ride.get(high)! - ride.get(low)!);
  if (!changes.length) continue;
  const change = Math.round(changes.reduce((sum, value) => sum + value, 0) / changes.length);
  const rides = changes.length === 1 ? 'the same ride' : `the same ${changes.length} rides`;
  if (change === 0) return `Your ${label} power held steady from ${kj(low)} to ${kj(high)} kJ on ${rides}`;
  return `Your ${label} power was ${Math.abs(change)} W ${change < 0 ? 'lower' : 'higher'} after ${kj(high)} kJ than after ${kj(low)} kJ on ${rides}`;
 }
 const first = levels[0];
 return `Your ${label} power averages ${first.watts} W after ${kj(first.kj)} kJ`;
}

export type RetentionMonth = {month: string; name: string; pct: number | null; rides: number; watts: number | null; fresh: number | null};

const monthName = (month: string, style: 'short' | 'long' = 'short') =>
 new Date(`${month}-15T12:00:00`).toLocaleDateString('en-US', {month: style});

// One effort length's monthly retention, oldest month first.
export function retentionSeries(retention: DurabilityRetention, seconds: number): RetentionMonth[] {
 return retention.months.map(({month, durations}) => {
  const value = durations.find(duration => duration.seconds === seconds);
  return {month, name: monthName(month), pct: value?.retention_pct ?? null, rides: value?.rides ?? 0,
   watts: value?.watts ?? null, fresh: value?.fresh_watts ?? null};
 });
}

// The retention chart's title: the first shown month against the latest, or what is missing.
export function retentionFinding(series: RetentionMonth[], seconds: number, kj: number) {
 const effort = `${seconds / 60}-minute power after ${kj.toLocaleString('en-US')} kJ`;
 const shown = series.filter(month => month.pct !== null);
 if (!shown.length) return `Too few rides after ${kj.toLocaleString('en-US')} kJ yet to show ${seconds / 60}-minute power by month`;
 const first = shown[0], last = shown[shown.length - 1];
 if (shown.length === 1) return `${effort} was ${last.pct}% of fresh in ${monthName(last.month, 'long')}`;
 const [from, to] = [first.pct!, last.pct!];
 if (from === to) return `${effort} held at ${to}% of fresh`;
 return `${effort} ${to > from ? 'up' : 'down'} from ${from}% to ${to}% of fresh`;
}
