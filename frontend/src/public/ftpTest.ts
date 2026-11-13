// Worked examples for the FTP test guide, in the app's canonical workout
// format so the figures use the same chart as the workout builder.
import type {CanonicalStep, CanonicalStructure, CanonicalTarget} from '../types/types';

export const EXAMPLE_FTP = 250;
export const watts = (pct: number, ftp = EXAMPLE_FTP) => Math.round(ftp * pct / 100);

// One rider, three protocols. `tested` is the power the conversion is applied to.
export const FTP_TESTS = [
 {key: 'twenty', name: '20-minute test', factor: 0.95, tested: 263, basis: '20-minute average'},
 {key: 'eight', name: '8-minute test', factor: 0.90, tested: 278, basis: 'higher 8-minute average'},
 {key: 'ramp', name: 'Ramp test', factor: 0.75, tested: 333, basis: 'best 1-minute power'},
] as const;

export const ftpFrom = (tested: number, factor: number) => Math.round(tested * factor);
export const cutPct = (factor: number) => Math.round((1 - factor) * 100);

const step = (kind: CanonicalStep['kind'], seconds: number, target: CanonicalTarget, label: string, instruction = ''): CanonicalStep =>
 ({kind, label, instruction, duration: {type: 'time', seconds}, target, cadence: null, ramp: false});
const ftp = (low: number, high = low): CanonicalTarget => ({type: 'power_ftp', low, high});
const pctOf = (w: number) => Math.round(w / EXAMPLE_FTP * 100);
const MIN = 60;

// Test efforts are open ("No target") in a real file; the figures draw them at
// the worked example's power so the profiles have their true shape.
export function twentyMinuteTest(): CanonicalStructure {
 return {version: 1, steps: [
  step('warmup', 20 * MIN, ftp(50, 65), 'Warmup', 'Include a few short, fast efforts.'),
  step('work', 5 * MIN, ftp(120), '5-minute effort', 'All-out, evenly paced (drawn at about 120% FTP).'),
  step('recovery', 10 * MIN, ftp(0, 55), 'Recover'),
  step('work', 20 * MIN, ftp(pctOf(263)), '20-minute test', 'Best even effort.'),
  step('cooldown', 10 * MIN, ftp(0, 55), 'Cooldown'),
 ]};
}

export function eightMinuteTest(): CanonicalStructure {
 return {version: 1, steps: [
  step('warmup', 20 * MIN, ftp(50, 65), 'Warmup'),
  step('work', 8 * MIN, ftp(pctOf(278)), 'First 8 minutes', 'Best even effort.'),
  step('recovery', 10 * MIN, ftp(0, 55), 'Recover'),
  step('work', 8 * MIN, ftp(pctOf(271)), 'Second 8 minutes', 'Best even effort.'),
  step('cooldown', 10 * MIN, ftp(0, 55), 'Cooldown'),
 ]};
}

// Starts at 100 W and adds 20 W a minute. This rider completes the 320 W step
// and holds 340 W for 40 s, so the best rolling minute is
// (20 s × 320 + 40 s × 340) / 60 ≈ 333 W.
export function rampTest(): CanonicalStructure {
 const steps: CanonicalStep[] = [step('warmup', 10 * MIN, ftp(40, 55), 'Warmup')];
 for (let w = 100; w <= 320; w += 20) steps.push(step('work', MIN, ftp(pctOf(w)), `${w} W`));
 steps.push(step('work', 40, ftp(pctOf(340)), '340 W', 'Can’t hold the target: test ends.'));
 steps.push(step('cooldown', 5 * MIN, ftp(0, 55), 'Cooldown'));
 return {version: 1, steps};
}
