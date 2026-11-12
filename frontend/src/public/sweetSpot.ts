// Worked examples for the sweet spot guide, in the app's canonical workout
// format and scored with the same load estimate as the workout builder.
import type {CanonicalStep, CanonicalStructure, CanonicalTarget} from '../types/types';
import {EXAMPLES, estimateLoad} from './training-data';

// Two published definitions, as % of FTP.
export const SWEET_SPOT = {
 originator: {low: 84, high: 97, source: 'Frank Overton (FasCat Coaching), who coined the term'},
 narrow: {low: 88, high: 94, source: 'TrainerRoad and many training plans'},
};

export const EXAMPLE_FTP = 250;
export const watts = (pct: number, ftp = EXAMPLE_FTP) => Math.round(ftp * pct / 100);

const step = (kind: CanonicalStep['kind'], minutes: number, target: CanonicalTarget, label: string, instruction = ''): CanonicalStep =>
 ({kind, label, instruction, duration: {type: 'time', seconds: minutes * 60}, target, cadence: null, ramp: false});
const ftp = (low: number, high: number): CanonicalTarget => ({type: 'power_ftp', low, high});

export function sweetSpotSession(blocks: number, blockMinutes: number, recoveryMinutes = 5): CanonicalStructure {
 return {version: 1, steps: [
  step('warmup', 15, ftp(50, 70), 'Warmup'),
  {kind: 'repeat', count: blocks, steps: [
   step('work', blockMinutes, ftp(SWEET_SPOT.narrow.low, SWEET_SPOT.narrow.high), 'Sweet spot', 'Steady pressure; you could talk in short sentences.'),
   step('recovery', recoveryMinutes, ftp(50, 60), 'Recover'),
  ]},
  step('cooldown', 10, ftp(0, 60), 'Cooldown'),
 ]};
}

// Minutes at or above the given %FTP (range midpoint, as the load estimate uses).
function minutesAtOrAbove(structure: CanonicalStructure, pct: number) {
 let seconds = 0;
 for (const item of structure.steps) {
  const children = item.kind === 'repeat' ? item.steps : [item];
  const count = item.kind === 'repeat' ? item.count : 1;
  for (const s of children) {
   if (s.duration.type !== 'time' || s.target.type !== 'power_ftp') continue;
   const mid = s.target.low === 0 ? s.target.high : (s.target.low + s.target.high) / 2;
   if (mid >= pct) seconds += s.duration.seconds * count;
  }
 }
 return Math.round(seconds / 60);
}

// The same rider's endurance, sweet spot and threshold sessions side by side.
export function sessionComparison() {
 const rows = [
  {name: 'Endurance 90', summary: EXAMPLES.endurance.summary, structure: EXAMPLES.endurance.structure},
  {name: 'Sweet spot 3 × 15', summary: '3 × 15 min at 88–94% FTP with 5 min recovery', structure: sweetSpotSession(3, 15)},
  {name: 'Threshold 3 × 10', summary: EXAMPLES.threshold.summary, structure: EXAMPLES.threshold.structure},
 ];
 return rows.map(r => {
  const e = estimateLoad(r.structure)!;
  return {name: r.name, summary: r.summary, minutes: Math.round(e.seconds / 60), load: e.load!, hardMinutes: minutesAtOrAbove(r.structure, 88)};
 });
}

// Load per hour at a steady intensity: hours × intensity² × 100.
export const loadPerHour = (pct: number) => Math.round((pct / 100) ** 2 * 100);
