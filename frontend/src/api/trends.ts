import {apiFetch, API_BASE} from './index';

export interface ComparisonPeriod {
 label: string;
 start: string;
 end: string;
}

export type PeriodSelection = {year: number; month: number};

export type CyclingRideType = 'all' | 'indoor' | 'outdoor';

export type CyclingSensor = 'heart_rate' | 'power' | 'cadence' | 'efficiency_factor';
export type SensorInterval = 'day' | 'week' | 'month';
export type PowerSource = 'measured' | 'estimated' | 'unknown';

export interface SensorAverage {
 average: number | null;
 rides: number;
}

export interface SensorTrend extends SensorAverage {
 buckets: SensorAverage[];
}

export type EffortMetric = 'power' | 'cadence' | 'distance';

export interface BestEffort {
 value: number;
 offset_seconds: number | null;
 ride_id?: number;
 ride_name: string;
 ride_date: string;
}

export interface PeriodEfforts {
 records: Record<EffortMetric, Record<string, BestEffort>>;
 analyzed: number;
 power_rides?: number;
 pending: number;
 denied?: number;
 next_ride_ids: number[];
}

export interface CyclingPeriodStats {
 sensors?: Partial<Record<CyclingSensor, SensorTrend>>;
 power_by_source?: Record<PowerSource, SensorAverage>;
 efforts?: PeriodEfforts;
 days: number;
 ride_count: number;
 total_distance_km: number;
 total_duration_hours: number;
 total_training_load: number;
 elevation_m: number | null;
 rides_with_power: number;
 rides_with_paired_power_hr?: number;
 best_5_min_watts: number | null;
 best_20_min_watts: number | null;
}

export interface CyclingComparison {
 sensor_interval?: SensorInterval;
 first: CyclingPeriodStats;
 second: CyclingPeriodStats;
}

export function getCyclingComparison(first: Pick<ComparisonPeriod, 'start' | 'end'>, second: Pick<ComparisonPeriod, 'start' | 'end'>, rideType: CyclingRideType, signal: AbortSignal): Promise<CyclingComparison> {
 const query = new URLSearchParams({
  first_start: first.start, first_end: first.end,
  second_start: second.start, second_end: second.end,
  ride_type: rideType,
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
 });
 return apiFetch(API_BASE + '/performance/trends/compare/?' + query, {signal}).then(response => response.json());
}

export function getCyclingExtremes(scale: 'month' | 'year', rideType: CyclingRideType, signal: AbortSignal): Promise<{periods: {first: PeriodSelection; second: PeriodSelection} | null}> {
 const query = new URLSearchParams({scale, ride_type: rideType, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone});
 return apiFetch(API_BASE + '/performance/trends/extremes/?' + query, {signal}).then(response => response.json());
}


export function analyzeStravaEfforts(rideId: number, signal: AbortSignal): Promise<{has_efforts: boolean; unavailable: boolean; denied: boolean}> {
 return apiFetch(API_BASE + `/activities/${rideId}/best-efforts/`, {method: 'POST', signal}).then(response => response.json());
}

export type IntensityLevel = 'easy' | 'moderate' | 'hard';
export interface IntensityWeek {
 week_start: string;
 ridden: Record<IntensityLevel | 'unknown', number>;
 planned: Record<IntensityLevel, number>;
}
// Hours ridden and planned each week by intensity, oldest week first, ending with this week.
export function getWeeklyIntensity(signal?: AbortSignal): Promise<{today: string; weeks: IntensityWeek[]}> {
 return apiFetch(`${API_BASE}/performance/weekly-intensity/`, {signal}).then(response => response.json());
}

export type ZoneMetric = 'power' | 'heart_rate';
export interface Polarization {index: number; polarized: boolean; low_pct: number; middle_pct: number; high_pct: number}
export interface ZonePeriod {weeks: number; seconds: number[]; pct: number[]; zone3_pct: number | null; polarization: Polarization | null}
export interface ZoneSeries {
 zones: string[];
 rides: number;
 // Rides left out, by reason: no_power, no_ftp, old_ftp, no_heart_rate, no_zones, old_zones, other_zone_count, not_analysed.
 left_out: Record<string, number>;
 // Seconds in each zone, one list per week, in the order of `weeks`.
 weeks: number[][];
 periods: ZonePeriod[];
}
export interface WeeklyZoneTime {
 today: string; rides: number; weeks: string[];
 rule_confirmed: boolean; rule: {polarized_index: number; middle_floor: number; min_hours: number;
  // Zone positions (from 0) in each polarization band.
  bands: Record<ZoneMetric, Record<'low' | 'middle' | 'high', number[]>>};
 power: ZoneSeries; heart_rate: ZoneSeries;
}
// Time in each power and heart-rate zone for each of the last `weeks` (12 to 24) weeks, oldest first.
export function getWeeklyZoneTime(weeks: number, signal?: AbortSignal): Promise<WeeklyZoneTime> {
 return apiFetch(`${API_BASE}/performance/weekly-zone-time/?weeks=${weeks}`, {signal}).then(response => response.json());
}

// Weekly training dose against rolling best power and Efficiency Factor over the last 24 weeks, for the rider or a
// coached athlete (athleteId).
export function getBlockResponse(athleteId: string | undefined, rideType: CyclingRideType, signal?: AbortSignal): Promise<unknown> {
 const path = athleteId ? `/coach/athletes/${encodeURIComponent(athleteId)}/block-response/` : '/performance/block-response/';
 return apiFetch(`${API_BASE}${path}${rideType === 'all' ? '' : `?ride_type=${rideType}`}`, {signal}).then(response => response.json());
}

// This season's weekly fitness, hours, best power and Efficiency Factor beside the same weeks last season, for the
// rider or a coached athlete (athleteId).
export function getSeasonComparison(athleteId: string | undefined, rideType: CyclingRideType, signal?: AbortSignal): Promise<unknown> {
 const path = athleteId ? `/coach/athletes/${encodeURIComponent(athleteId)}/season-comparison/` : '/performance/season-comparison/';
 return apiFetch(`${API_BASE}${path}${rideType === 'all' ? '' : `?ride_type=${rideType}`}`, {signal}).then(response => response.json());
}

// Average watts in each heart-rate band for each of the last 12 months, for the rider or a coached athlete (athleteId).
export function getPowerAtHeartRate(athleteId: string | undefined, rideType: CyclingRideType, signal?: AbortSignal): Promise<unknown> {
 const path = athleteId ? `/coach/athletes/${encodeURIComponent(athleteId)}/power-at-heart-rate/` : '/performance/power-at-heart-rate/';
 return apiFetch(`${API_BASE}${path}${rideType === 'all' ? '' : `?ride_type=${rideType}`}`, {signal}).then(response => response.json());
}

// Pedalling time by torque and cadence: one ride (activityId) or the last `weeks`, for the rider or a coached athlete.
export function getPedalQuadrants({athleteId, activityId, weeks, rideType, signal}: {
 athleteId?: string; activityId?: string; weeks: number; rideType: CyclingRideType; signal?: AbortSignal;
}): Promise<unknown> {
 const path = athleteId ? `/coach/athletes/${encodeURIComponent(athleteId)}/pedalling/` : '/performance/pedalling/';
 const params = new URLSearchParams(activityId ? {activity: activityId} : {weeks: String(weeks)});
 if (!activityId && rideType !== 'all') params.set('ride_type', rideType);
 return apiFetch(`${API_BASE}${path}?${params}`, {signal}).then(response => response.json());
}

export interface MonthlyRecap {
 month: string; start: string; end: string; complete: boolean;
 rides: number; hours: number; distance_km: number; elevation_m: number | null; previous_hours: number;
 biggest_ride: {id: number; name: string; date: string; hours: number; distance_km: number | null} | null;
 new_bests: {seconds: number; watts: number; previous_watts: number | null; ride_id: number; ride_name: string; ride_date: string}[];
 has_earlier_power: boolean;
 unanalyzed_rides: number;
 fitness: {start: number; end: number} | null;
}
// One calendar month (YYYY-MM) in the rider's time zone; without a month, this month so far.
export function getMonthlyRecap(month?: string, signal?: AbortSignal): Promise<MonthlyRecap> {
 return apiFetch(`${API_BASE}/performance/monthly-recap/${month ? `?month=${encodeURIComponent(month)}` : ''}`, {signal})
  .then(response => response.json());
}
