// Numbers for the carbohydrate-per-hour guide. The targets and the carbohydrate-burned estimate mirror the
// app's backend (backend/training/services/fueling.py) so the guide shows what SurgeIQ Lab does.

export type Effort = 'easy' | 'moderate' | 'hard';
export const EFFORTS: Effort[] = ['easy', 'moderate', 'hard'];

/** Grams an hour by duration band (lower bound in minutes) and planned effort; rides under an hour get no target. */
export const TARGETS: {fromMinutes: number; perHour: Record<Effort, number>}[] = [
 {fromMinutes: 60, perHour: {easy: 30, moderate: 45, hard: 60}},
 {fromMinutes: 120, perHour: {easy: 60, moderate: 60, hard: 75}},
 {fromMinutes: 180, perHour: {easy: 75, moderate: 90, hard: 90}},
];

/** Python's round(): halves go to the even neighbour, as the backend rounds. */
const roundHalfEven = (n: number) => {
 const floor = Math.floor(n), diff = n - floor;
 if (Math.abs(diff - 0.5) > 1e-9) return Math.round(n);
 return floor % 2 === 0 ? floor : floor + 1;
};

/** {perHour, total} grams for a planned ride, or null when it needs no fuel (under an hour). */
export function carbTarget(minutes: number, effort: Effort) {
 const band = [...TARGETS].reverse().find(t => minutes >= t.fromMinutes);
 if (!band) return null;
 const perHour = band.perHour[effort];
 return {perHour, total: roundHalfEven(perHour * minutes / 60 / 5) * 5};
}

/** The worked targets on the page. */
export const WORKED_TARGETS: {minutes: number; effort: Effort}[] = [
 {minutes: 90, effort: 'easy'},
 {minutes: 120, effort: 'hard'},
 {minutes: 240, effort: 'moderate'},
];

// Carbohydrate burned, from measured power: work is about a quarter of the energy spent (gross efficiency 23.5%),
// and the share of that energy from carbohydrate rises with normalized power over FTP.
export const GROSS_EFFICIENCY = 0.235;
const KJ_PER_KCAL = 4.184;
const KCAL_PER_GRAM_CARB = 4;
const CARB_SHARE: [number, number][] = [[0.5, 0.45], [0.65, 0.55], [0.75, 0.70], [0.85, 0.85], [1.0, 0.95]];

export function carbShare(intensity: number) {
 if (intensity <= CARB_SHARE[0][0]) return CARB_SHARE[0][1];
 for (let i = 1; i < CARB_SHARE.length; i++) {
  const [low, lowShare] = CARB_SHARE[i - 1], [high, highShare] = CARB_SHARE[i];
  if (intensity <= high) return lowShare + (highShare - lowShare) * (intensity - low) / (high - low);
 }
 return CARB_SHARE[CARB_SHARE.length - 1][1];
}

/** The worked ride: 3 hours at 170 W average and 180 W normalized power, FTP 250 W. */
export const RIDE = {hours: 3, avgPower: 170, normalizedPower: 180, ftp: 250};

export function burned(ride = RIDE) {
 const workKj = ride.avgPower * ride.hours * 3600 / 1000;
 const kcal = workKj / GROSS_EFFICIENCY / KJ_PER_KCAL;
 const intensity = ride.normalizedPower / ride.ftp;
 const share = carbShare(intensity);
 const grams = kcal * share / KCAL_PER_GRAM_CARB;
 return {workKj, kcal: Math.round(kcal / 10) * 10, intensity, share, grams: Math.round(grams / 5) * 5, perHour: Math.round(grams / ride.hours)};
}

/** What the rider eats on the worked ride at the bottom and top of the long-ride range. */
export const EATEN_PER_HOUR = [60, 90];
export const eaten = (perHour: number, hours = RIDE.hours) => perHour * hours;

/** A 500 ml bottle mixed at 6% carbohydrate. */
export const BOTTLE = {ml: 500, percent: 6};
export const bottleGrams = () => BOTTLE.ml * BOTTLE.percent / 100;
