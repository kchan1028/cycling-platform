// Worked examples for the gearing-for-climbs guide, computed from the site's
// climb model (climb.ts) and gearing geometry (gear.ts).
import {CLIMB_DEFAULTS, fromPower} from './climb';
import {CASSETTES, cadenceFor, circumferenceMm, stepPct} from './gear';

export const RIDER = {riderKg: 75, bikeKg: 9, tireMm: 28, bsd: 622};
export const CIRC_MM = circumferenceMm(RIDER.bsd, RIDER.tireMm);
export const LEVELS = [3, 2] as const;          // W/kg
export const GRADIENTS = [6, 8, 10] as const;   // %
export const GEARS = [[34, 28], [34, 32], [34, 34]] as const;

export const speedKmh = (wkg: number, gradientPct: number) =>
 fromPower({...CLIMB_DEFAULTS, distanceKm: 5, gradientPct, riderKg: RIDER.riderKg, bikeKg: RIDER.bikeKg}, wkg * RIDER.riderKg).speed * 3.6;

export function climbTable() {
 return LEVELS.flatMap(wkg => GRADIENTS.map(gradient => {
  const kmh = speedKmh(wkg, gradient);
  return {wkg, watts: wkg * RIDER.riderKg, gradient, kmh, cadences: GEARS.map(([ring, cog]) => cadenceFor(kmh, ring, cog, CIRC_MM))};
 }));
}

// Gear ratio (chainring ÷ cog) that gives `rpm` at `kmh`.
export const ratioFor = (kmh: number, rpm: number) => (kmh * 1000 / 60) / (rpm * CIRC_MM / 1000);

// Smallest and largest step between neighbouring cogs on an example cassette.
export function stepRange(label: string) {
 const cogs = CASSETTES.find(c => c.label === label)!.cogs;
 const steps = cogs.slice(1).map((cog, i) => stepPct(cogs[i], cog));
 return {min: Math.round(Math.min(...steps)), max: Math.round(Math.max(...steps))};
}
