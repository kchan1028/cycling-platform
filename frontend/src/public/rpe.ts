// Numbers for the RPE guide. The effort ranges and talk test mirror the app's planned sessions
// (backend/training/services/coaching/sessions.py), the load formula mirrors season_analysis.rpe_load, and the
// trend windows mirror analysis_rules.py, so the guide shows what SurgeIQ Lab does.
import {POWER_ZONES} from './training-data';

const zonePower = (zone: string) => {
 const z = POWER_ZONES.find(p => p.zone === zone)!;
 return z.low === 0 ? `Below ${z.high}% of FTP` : `${z.low}–${z.high}%`;
};

export interface Effort {name: string; zone: string; rpe: [number, number]; power: string; talk: string; color: string}

export const EFFORTS: Effort[] = [
 {name: 'Recovery', zone: 'Z1', rpe: [1, 2], power: zonePower('Z1'), talk: 'Easy conversation', color: '#a3adbd'},
 {name: 'Endurance', zone: 'Z2', rpe: [3, 4], power: zonePower('Z2'), talk: 'Full sentences', color: '#8ecbff'},
 {name: 'Tempo', zone: 'Z3', rpe: [5, 6], power: zonePower('Z3'), talk: 'Short sentences', color: '#9cff78'},
 {name: 'Sweet spot', zone: 'upper Z3', rpe: [6, 7], power: '88–93%', talk: 'A few words at a time', color: '#ffe08a'},
 {name: 'Threshold', zone: 'Z4', rpe: [7, 8], power: zonePower('Z4'), talk: 'A few words', color: '#ffb84d'},
 {name: 'VO2max', zone: 'Z5', rpe: [8, 9], power: zonePower('Z5'), talk: 'No talking', color: '#ff7070'},
 {name: 'Anaerobic, sprint', zone: 'Z6 and up', rpe: [9, 10], power: 'Above 120%', talk: 'No talking', color: '#d170ff'},
];

/** SurgeIQ Lab's load for a ride rated by feel, on the same scale as load from power. */
export const rpeLoad = (minutes: number, rpe: number) => Math.round(minutes / 60 * (rpe / 10) ** 2 * 100);
/** Session RPE load as Foster and colleagues calculate it. */
export const sessionRpe = (minutes: number, rpe: number) => minutes * rpe;

export const WORKED_RIDES = [{minutes: 120, rpe: 4}, {minutes: 90, rpe: 5}, {minutes: 60, rpe: 7}];

/** Made-up steady rides at one Intensity Factor: `week` counts from the start of the nine weeks. */
export const TREND = {intensityFactor: 0.7, baselineWeeks: 6, recentWeeks: 3};
export const TREND_RIDES = [
 {week: 0.5, rpe: 4}, {week: 1.7, rpe: 4}, {week: 2.9, rpe: 5}, {week: 4.1, rpe: 4}, {week: 5.3, rpe: 4},
 {week: 6.5, rpe: 5}, {week: 7.5, rpe: 6}, {week: 8.5, rpe: 5},
];

const average = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;

/** Ratings and averages for the earlier weeks and the recent ones. */
export function trend() {
 const before = TREND_RIDES.filter(r => r.week < TREND.baselineWeeks).map(r => r.rpe);
 const recent = TREND_RIDES.filter(r => r.week >= TREND.baselineWeeks).map(r => r.rpe);
 return {before, recent, beforeAverage: average(before), recentAverage: average(recent)};
}
