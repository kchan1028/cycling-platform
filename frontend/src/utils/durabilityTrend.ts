import type {DurabilityTrendPoint} from '../types/types';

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

// The heading: how the effort holds up as work builds, or what is missing.
export function durabilityTrendFinding(points: DurabilityTrendPoint[], seconds: number, label: string) {
 const levels = meanByLevel(points, seconds);
 if (!levels.length) return `No ${label} efforts after 1,000 kJ of work yet`;
 const first = levels[0];
 const last = levels[levels.length - 1];
 const kj = (value: number) => value.toLocaleString('en-US');
 if (levels.length === 1) return `Your ${label} power averages ${first.watts} W after ${kj(first.kj)} kJ`;
 const change = last.watts - first.watts;
 if (change === 0) return `Your ${label} power holds at ${first.watts} W from ${kj(first.kj)} to ${kj(last.kj)} kJ`;
 return `Your ${label} power averages ${Math.abs(change)} W ${change < 0 ? 'less' : 'more'} after ${kj(last.kj)} kJ than after ${kj(first.kj)} kJ`;
}
