// Worked examples for the climb pacing guide, all from the climb calculator's
// model (climb.ts). Each scenario compares strategies at the same
// time-weighted average power, so only the distribution of effort differs.
import {CLIMB_DEFAULTS, ClimbInput, fromPower} from './climb';

export const RIDER = {kg: 70, bikeKg: 8, ftp: 260};
export const AVERAGE_W = 250;

export interface Segment {km: number; gradient: number}
// A climb that eases and then steepens: 4 km at 4%, then 4 km at 10%.
export const MIXED: Segment[] = [{km: 4, gradient: 4}, {km: 4, gradient: 10}];
// A steady 8 km climb at 7%: the first third, then the remaining two thirds.
export const STEADY: Segment[] = [{km: 8 / 3, gradient: 7}, {km: 16 / 3, gradient: 7}];

const input = (s: Segment): ClimbInput => ({...CLIMB_DEFAULTS, distanceKm: s.km, gradientPct: s.gradient, riderKg: RIDER.kg, bikeKg: RIDER.bikeKg});
const segTime = (s: Segment, watts: number) => fromPower(input(s), watts).seconds;

export function ride(segments: Segment[], watts: number[]) {
 const times = segments.map((s, i) => segTime(s, watts[i]));
 const seconds = times.reduce((a, b) => a + b, 0);
 const average = times.reduce((sum, t, i) => sum + t * watts[i], 0) / seconds;
 return {seconds, average, watts, times};
}

// Find the power for segment `free` so the whole ride averages `target` watts.
function balance(segments: Segment[], watts: number[], free: number, target = AVERAGE_W) {
 let lo = 50, hi = 600;
 for (let i = 0; i < 60; i++) {
  const mid = (lo + hi) / 2;
  const w = watts.slice(); w[free] = mid;
  if (ride(segments, w).average < target) lo = mid; else hi = mid;
 }
 const w = watts.slice(); w[free] = (lo + hi) / 2;
 return ride(segments, w);
}

// Even power vs pushing `pct`% harder on the steep half and easing on the shallow half.
export function mixedClimb(pct: number) {
 const even = ride(MIXED, [AVERAGE_W, AVERAGE_W]);
 const varied = balance(MIXED, [0, AVERAGE_W * (1 + pct / 100)], 0);
 return {even, varied, saved: even.seconds - varied.seconds};
}

// Even power vs starting `pct`% too hard for the first third, then easing to keep the same average.
export function fastStart(pct: number) {
 const even = ride(STEADY, [AVERAGE_W, AVERAGE_W]);
 const fast = balance(STEADY, [AVERAGE_W * (1 + pct / 100), 0], 1);
 return {even, fast, lost: fast.seconds - even.seconds};
}

export const pctFtp = (watts: number) => Math.round(watts / RIDER.ftp * 100);
