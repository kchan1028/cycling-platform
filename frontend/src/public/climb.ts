// Steady-state climbing power model (Martin et al., 1998, "Validation of a
// mathematical model for road cycling power", J Appl Biomech 14:276–291),
// without wind, acceleration or bearing losses:
//   power at the pedals = (gravity + rolling resistance + air drag) × speed ÷ drivetrain efficiency
// Pure functions, shared by the climb calculator page and its tests.

export interface ClimbInput {
 distanceKm: number;
 gradientPct: number;
 riderKg: number;
 bikeKg: number;
 cda: number;         // drag area, m²
 crr: number;         // rolling resistance coefficient
 airDensity: number;  // kg/m³
 efficiency: number;  // drivetrain, 0–1
}

export const CLIMB_DEFAULTS = {cda: 0.4, crr: 0.005, airDensity: 1.2, efficiency: 0.975};
const G = 9.81;

function forces(input: ClimbInput, speed: number) {
 const mass = input.riderKg + input.bikeKg;
 const angle = Math.atan(input.gradientPct / 100);
 return {
  gravity: mass * G * Math.sin(angle),
  rolling: mass * G * Math.cos(angle) * input.crr,
  aero: 0.5 * input.airDensity * input.cda * speed * speed,
 };
}

// Power (W) needed to hold `speed` (m/s), split by where it goes.
export function powerAt(input: ClimbInput, speed: number) {
 const f = forces(input, speed);
 const split = {gravity: f.gravity * speed, rolling: f.rolling * speed, aero: f.aero * speed};
 return {watts: (split.gravity + split.rolling + split.aero) / input.efficiency, split};
}

// Speed (m/s) a steady `watts` produces; power rises monotonically with speed, so bisect.
export function speedAt(input: ClimbInput, watts: number) {
 let low = 0, high = 40;
 for (let i = 0; i < 60; i++) {
  const mid = (low + high) / 2;
  if (powerAt(input, mid).watts < watts) low = mid; else high = mid;
 }
 return (low + high) / 2;
}

export function climbResult(input: ClimbInput, speed: number) {
 const {watts, split} = powerAt(input, speed);
 const distance = input.distanceKm * 1000;
 const angle = Math.atan(input.gradientPct / 100);
 const total = split.gravity + split.rolling + split.aero;
 return {
  watts,
  speed,
  seconds: distance / speed,
  kmh: speed * 3.6,
  gainM: distance * Math.sin(angle),
  vam: speed * Math.sin(angle) * 3600,
  wkg: watts / input.riderKg,
  // Share of the power that reaches the wheel (drivetrain loss excluded).
  share: {gravity: split.gravity / total, rolling: split.rolling / total, aero: split.aero / total},
 };
}

export const fromPower = (input: ClimbInput, watts: number) => climbResult(input, speedAt(input, watts));
export const fromTime = (input: ClimbInput, seconds: number) => climbResult(input, input.distanceKm * 1000 / seconds);

export function formatClock(seconds: number) {
 const s = Math.round(seconds), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), r = s % 60;
 const mm = h ? String(m).padStart(2, '0') : String(m);
 return `${h ? h + ':' : ''}${mm}:${String(r).padStart(2, '0')}`;
}

// "1:05:30", "65:30", "65" (minutes) → seconds; null if unreadable.
export function parseClock(text: string): number | null {
 const parts = text.trim().split(':').map(p => p.trim());
 if (!parts.length || parts.length > 3 || parts.some(p => !/^\d+(\.\d+)?$/.test(p))) return null;
 const n = parts.map(Number);
 const seconds = n.length === 1 ? n[0] * 60 : n.length === 2 ? n[0] * 60 + n[1] : n[0] * 3600 + n[1] * 60 + n[2];
 return seconds > 0 ? seconds : null;
}
