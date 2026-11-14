// Gearing maths for the gear calculator. Pure geometry: no rider model.

// Example cog spacings. Riders should check their own cassette's cog list.
export const CASSETTES = [
 {label: '11-speed 11–28', cogs: [11, 12, 13, 14, 15, 17, 19, 21, 23, 25, 28]},
 {label: '11-speed 11–30', cogs: [11, 12, 13, 14, 15, 17, 19, 21, 24, 27, 30]},
 {label: '11-speed 11–32', cogs: [11, 12, 13, 14, 16, 18, 20, 22, 25, 28, 32]},
 {label: '11-speed 11–34', cogs: [11, 13, 15, 17, 19, 21, 23, 25, 27, 30, 34]},
 {label: '12-speed 10–33', cogs: [10, 11, 12, 13, 14, 15, 17, 19, 21, 24, 28, 33]},
 {label: '12-speed 10–36', cogs: [10, 11, 12, 13, 15, 17, 19, 21, 24, 28, 32, 36]},
];
export const CHAINRINGS = [[53, 39], [52, 36], [50, 34], [48, 35], [46, 33], [42]];
// ISO bead seat diameters (mm).
export const RIMS = [
 {label: '700c / 29"', bsd: 622},
 {label: '650b / 27.5"', bsd: 584},
 {label: '26"', bsd: 559},
];

export const wheelDiameterMm = (bsd: number, tireMm: number) => bsd + 2 * tireMm;
// Approximate rolling circumference: a loaded tyre rolls slightly smaller than this.
export const circumferenceMm = (bsd: number, tireMm: number) => Math.PI * wheelDiameterMm(bsd, tireMm);

export const ratio = (ring: number, cog: number) => ring / cog;
// Metres travelled per crank revolution.
export const development = (ring: number, cog: number, circMm: number) => ratio(ring, cog) * circMm / 1000;
export const gearInches = (ring: number, cog: number, diameterMm: number) => ratio(ring, cog) * diameterMm / 25.4;
export const speedKmh = (ring: number, cog: number, circMm: number, rpm: number) => development(ring, cog, circMm) * rpm * 60 / 1000;
export const cadenceFor = (kmh: number, ring: number, cog: number, circMm: number) => kmh * 1000 / 60 / development(ring, cog, circMm);
export const KMH_PER_MPH = 1.609344;

// Parse "50, 34" or "11-12-13" into sorted, de-duplicated tooth counts.
export function parseTeeth(text: string, low: number, high: number): number[] | null {
 const parts = text.split(/[^0-9]+/).filter(Boolean).map(Number);
 if (!parts.length || parts.some(n => !Number.isInteger(n) || n < low || n > high)) return null;
 return [...new Set(parts)];
}
// Size of the shift between neighbouring cogs: how much bigger the larger cog is (11 → 12 is 9%).
export const stepPct = (smaller: number, larger: number) => (larger / smaller - 1) * 100;
