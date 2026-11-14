// Worked examples for the heart rate zones guide. One example rider, three
// published zone systems, computed here so the prose, chart and tests agree.
import type {CanonicalStep, CanonicalStructure} from '../types/types';

// A hypothetical rider: 50 years old, with a measured max and a 30-minute-test LTHR.
export const RIDER = {age: 50, maxHr: 185, restHr: 50, lthr: 168};

// Age formulas: the classic 220 − age, and Tanaka, Monahan & Seals (2001).
export const ageMax220 = (age: number) => 220 - age;
export const ageMaxTanaka = (age: number) => Math.round(208 - 0.7 * age);

// Joe Friel's cycling zones as % of lactate threshold heart rate (LTHR).
export const FRIEL_BIKE = [
 {zone: '1', low: 0, high: 81}, {zone: '2', low: 81, high: 89}, {zone: '3', low: 90, high: 93}, {zone: '4', low: 94, high: 99},
 {zone: '5a', low: 100, high: 102}, {zone: '5b', low: 103, high: 106}, {zone: '5c', low: 106, high: null},
] as const;

// Garmin's default five zones as % of maximum heart rate.
export const GARMIN_MAX = [
 {zone: '1', low: 50, high: 60}, {zone: '2', low: 60, high: 70}, {zone: '3', low: 70, high: 80},
 {zone: '4', low: 80, high: 90}, {zone: '5', low: 90, high: 100},
] as const;

const pctOf = (base: number, pct: number) => Math.round(base * pct / 100);
// Karvonen (1957): resting HR plus a percentage of heart rate reserve (max − resting).
export const karvonen = (pct: number, maxHr = RIDER.maxHr, restHr = RIDER.restHr) => Math.round(restHr + (maxHr - restHr) * pct / 100);

export const friel = (lthr = RIDER.lthr) => FRIEL_BIKE.map(z => ({
 zone: z.zone,
 low: z.low ? pctOf(lthr, z.low) : null,
 high: z.high ? pctOf(lthr, z.high) : null,
}));
export const garmin = (maxHr = RIDER.maxHr) => GARMIN_MAX.map(z => ({zone: z.zone, low: pctOf(maxHr, z.low), high: pctOf(maxHr, z.high)}));

// "Zone 2" for the same rider under four common setups, in bpm.
export function zoneTwoComparison() {
 const f = friel()[1], g = garmin()[1], formula = garmin(ageMax220(RIDER.age))[1];
 return [
  {method: 'Friel, from a 30-min test LTHR', low: f.low!, high: f.high!},
  {method: 'Heart rate reserve 60–70% (Karvonen)', low: karvonen(60), high: karvonen(70)},
  {method: '60–70% of measured max', low: g.low, high: g.high},
  {method: '60–70% of 220 − age', low: formula.low, high: formula.high},
 ];
}

// An endurance ride written with heart-rate targets: Friel zone 2 for this rider.
export function enduranceInBpm(): CanonicalStructure {
 const z2 = friel()[1];
 const step = (kind: CanonicalStep['kind'], minutes: number, low: number, high: number, label: string, instruction = ''): CanonicalStep =>
  ({kind, label, instruction, duration: {type: 'time', seconds: minutes * 60}, target: {type: 'hr_bpm', low, high}, cadence: null, ramp: false});
 return {version: 1, steps: [
  step('warmup', 15, 0, z2.low!, 'Warmup', 'Let heart rate rise gradually.'),
  step('work', 90, z2.low!, z2.high!, 'Endurance', 'Steady pressure; expect heart rate to creep up late in the ride.'),
  step('cooldown', 10, 0, z2.low!, 'Cooldown'),
 ]};
}

// Calculator helpers: the same three systems for any rider's numbers.
// Friel's names for his cycling zones (TrainingPeaks quick guide).
export const FRIEL_NAMES: Record<string, string> = {
 '1': 'Recovery', '2': 'Aerobic', '3': 'Tempo', '4': 'Sub-threshold', '5a': 'Super-threshold', '5b': 'Aerobic capacity', '5c': 'Anaerobic capacity',
};
// Plain descriptions for the five 50–100% bands (max HR or heart rate reserve).
export const FIVE_ZONE_NAMES = ['Very easy', 'Easy', 'Moderate', 'Hard', 'Maximum'];
export const reserve = (maxHr: number, restHr: number) => GARMIN_MAX.map(z => ({zone: z.zone, low: karvonen(z.low, maxHr, restHr), high: karvonen(z.high, maxHr, restHr)}));
