import type {CanonicalStructure} from '../types/types';
import {EXAMPLES, estimateLoad} from './training-data';

// Worked numbers for the normalized power guide: SurgeIQ Lab's example
// workouts, ridden exactly at target by a rider with this FTP.
export const FTP = 250;
const WINDOW_S = 30;   // the standard 30-second rolling average

// Second-by-second target power for a workout, using the same midpoint rule as
// estimateLoad. Null when any step is untimed or not a %FTP target.
export function powerSeries(structure: CanonicalStructure, ftp = FTP): number[] | null {
 const watts: number[] = [];
 for (const item of structure.steps) {
  const children = item.kind === 'repeat' ? item.steps : [item];
  const count = item.kind === 'repeat' ? item.count : 1;
  for (let r = 0; r < count; r++) {
   for (const step of children) {
    if (step.duration.type !== 'time' || step.target.type !== 'power_ftp') return null;
    const {low, high} = step.target;
    const seconds = step.duration.seconds;
    for (let s = 0; s < seconds; s++) {
     const pct = step.ramp ? low + (high - low) * s / seconds : low === 0 ? high : (low + high) / 2;
     watts.push(pct / 100 * ftp);
    }
   }
  }
 }
 return watts;
}

// 30-second rolling averages, one per second once the first window is full.
export function rollingAverage(watts: number[], window = WINDOW_S): number[] {
 const out: number[] = [];
 let sum = 0;
 watts.forEach((w, i) => {
  sum += w;
  if (i >= window) sum -= watts[i - window];
  if (i >= window - 1) out.push(sum / window);
 });
 return out;
}

export const averagePower = (watts: number[]) => watts.reduce((a, w) => a + w, 0) / watts.length;

// Rolling average, fourth power, mean, fourth root (Allen, Coggan & McGregor, 2019).
export function normalizedPower(watts: number[]): number {
 const rolled = rollingAverage(watts);
 return (rolled.reduce((a, w) => a + w ** 4, 0) / rolled.length) ** 0.25;
}

// Training load from normalized power: hours × IF² × 100.
export const loadFromNp = (np: number, seconds: number, ftp = FTP) => seconds / 3600 * (np / ftp) ** 2 * 100;

export const TABLE_KEYS = ['endurance', 'threshold', 'critSurges', 'vo2'] as const;

export function workoutPower(key: keyof typeof EXAMPLES) {
 const example = EXAMPLES[key];
 const watts = powerSeries(example.structure)!;   // every TABLE_KEYS example is fully timed %FTP (pinned by the test)
 const np = normalizedPower(watts);
 const avg = averagePower(watts);
 return {
  key, name: example.name, watts,
  minutes: watts.length / 60,
  avg, np, variability: np / avg, intensity: np / FTP,
  load: loadFromNp(np, watts.length),
  builderLoad: estimateLoad(example.structure)?.load ?? null,
 };
}
