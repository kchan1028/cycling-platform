// Worked examples for the watts-per-kilogram guide, computed from the same
// climb model as the climb calculator so the prose, charts and tool agree.
import {CLIMB_DEFAULTS, ClimbInput, fromPower} from './climb';

export const BIKE_KG = 8;
export const DISTANCE_KM = 8;
export const RIDER_A = {label: 'Rider A', watts: 250, kg: 60};
export const RIDER_B = {label: 'Rider B', watts: 300, kg: 80};

type Rider = {watts: number; kg: number};
const input = (r: Rider, gradientPct: number, bikeKg = BIKE_KG): ClimbInput =>
 ({...CLIMB_DEFAULTS, distanceKm: DISTANCE_KM, gradientPct, riderKg: r.kg, bikeKg});
export const ride = (r: Rider, gradientPct: number, bikeKg = BIKE_KG) => fromPower(input(r, gradientPct, bikeKg), r.watts);

// Rider B's time minus Rider A's, in seconds: negative means B is faster.
export const gapAt = (gradientPct: number) => ride(RIDER_B, gradientPct).seconds - ride(RIDER_A, gradientPct).seconds;

export const GAP_SERIES = Array.from({length: 21}, (_, i) => i / 2).map(g => ({gradient: g, gap: gapAt(g)}));

// Gradient where the two riders take the same time (linear interpolation between samples).
export function crossover() {
 for (let i = 1; i < GAP_SERIES.length; i++) {
  const a = GAP_SERIES[i - 1], b = GAP_SERIES[i];
  if (a.gap <= 0 && b.gap > 0) return a.gradient + (0 - a.gap) / (b.gap - a.gap) * (b.gradient - a.gradient);
 }
 return null;
}

export const SPLIT_GRADIENTS = [0, 4, 7, 10];
export const powerSplit = () => SPLIT_GRADIENTS.map(g => ({gradient: g, ...ride(RIDER_A, g).share}));

// What 1 kg or a few watts buys a 70 kg, 3.5 W/kg rider on an 8 km, 7% climb.
export function tradeoffs() {
 const rider = {watts: 245, kg: 70}, g = 7;
 const base = ride(rider, g).seconds;
 return {
  rider, gradient: g, base,
  bodyKg: base - ride({...rider, kg: rider.kg - 1}, g).seconds,
  bikeKg: base - ride(rider, g, BIKE_KG - 1).seconds,
  watts35: base - ride({...rider, watts: rider.watts + 3.5}, g).seconds,
 };
}

// FTP ratings from Garmin's published table (based on Allen & Coggan). W/kg lower bounds.
export const RATINGS = [
 {sex: 'Men', bands: [{label: 'Untrained', from: 0}, {label: 'Fair', from: 2.23}, {label: 'Good', from: 2.79}, {label: 'Excellent', from: 3.93}, {label: 'Superior', from: 5.05}]},
 {sex: 'Women', bands: [{label: 'Untrained', from: 0}, {label: 'Fair', from: 1.90}, {label: 'Good', from: 2.36}, {label: 'Excellent', from: 3.33}, {label: 'Superior', from: 4.30}]},
];
