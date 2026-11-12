// Worked examples for the cadence guide. Power = torque × angular velocity,
// so the same watts need less force at a higher cadence. Pure physics, plus
// example workouts in the app's canonical format.
import type {CanonicalStep, CanonicalStructure, CanonicalTarget} from '../types/types';

export const EXAMPLE_WATTS = 250;
export const CRANK_M = 0.1725; // a common 172.5 mm crank
export const CADENCES = [60, 75, 90, 105] as const;

// Average crank torque (N·m) and average tangential pedal force (N) for a power and cadence.
export const torque = (watts: number, rpm: number) => watts / (rpm * 2 * Math.PI / 60);
export const pedalForce = (watts: number, rpm: number, crank = CRANK_M) => torque(watts, rpm) / crank;

export function forceTable(watts = EXAMPLE_WATTS) {
 return CADENCES.map(rpm => ({rpm, torque: torque(watts, rpm), force: pedalForce(watts, rpm)}));
}

const step = (kind: CanonicalStep['kind'], seconds: number, target: CanonicalTarget, label: string,
 cadence: {low: number; high: number} | null = null, instruction = ''): CanonicalStep =>
 ({kind, label, instruction, duration: {type: 'time', seconds}, target, cadence, ramp: false});
const ftp = (low: number, high: number): CanonicalTarget => ({type: 'power_ftp', low, high});

// A cadence session: high-cadence spin-ups and low-cadence efforts, both at
// moderate power, so cadence changes while the effort stays controlled.
export function cadenceSession(): CanonicalStructure {
 return {version: 1, steps: [
  step('warmup', 600, ftp(50, 65), 'Warmup'),
  {kind: 'repeat', count: 4, steps: [
   step('work', 60, ftp(60, 70), 'High cadence', {low: 105, high: 115}, 'Smooth and quiet on the saddle; ease off if you bounce.'),
   step('recovery', 60, ftp(50, 60), 'Easy', {low: 85, high: 95}),
  ]},
  step('recovery', 300, ftp(50, 60), 'Easy spin'),
  {kind: 'repeat', count: 3, steps: [
   step('work', 300, ftp(80, 88), 'Low cadence', {low: 60, high: 70}, 'Seated, steady pressure; stop if your knees complain.'),
   step('recovery', 180, ftp(50, 60), 'Recover', {low: 85, high: 95}),
  ]},
  step('cooldown', 600, ftp(0, 60), 'Cooldown'),
 ]};
}
