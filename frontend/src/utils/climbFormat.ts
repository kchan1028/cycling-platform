import type {DistanceUnit} from '../types/types';
import {formatDistance} from './distance';
import {elapsedTime} from './rideFormat';

// "2.4 km · 180 m · 7.5%": a climb's length, gain and average grade in the rider's units.
export function climbFacts(climb: {distance_m: number; gain_m: number; avg_grade: number}, unit: DistanceUnit) {
 const gain = unit === 'mi' ? `${Math.round(climb.gain_m * 3.28084).toLocaleString()} ft` : `${Math.round(climb.gain_m).toLocaleString()} m`;
 return `${formatDistance(climb.distance_m / 1000, unit)} · ${gain} · ${climb.avg_grade}%`;
}

// "250 W · 3.9 W/kg · 1,050 m/h VAM", leaving out what wasn't measured.
export function effortFacts(effort: {avg_power: number | null; watts_per_kg: number | null; vam: number}) {
 return [effort.avg_power != null && `${Math.round(effort.avg_power)} W`,
  effort.watts_per_kg != null && `${effort.watts_per_kg} W/kg`,
  `${Math.round(effort.vam).toLocaleString()} m/h VAM`].filter(Boolean).join(' · ');
}

// "0:32 faster, 12 W more than the time before"
export function changeText(change: {seconds: number; avg_power: number | null}) {
 const time = change.seconds === 0 ? 'Same time' : `${elapsedTime(Math.abs(change.seconds))} ${change.seconds < 0 ? 'faster' : 'slower'}`;
 const power = change.avg_power == null || change.avg_power === 0 ? '' : `, ${Math.abs(change.avg_power)} W ${change.avg_power > 0 ? 'more' : 'less'}`;
 return `${time}${power} than the time before`;
}
