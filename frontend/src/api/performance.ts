import {apiFetch, API_BASE} from './index';
import type {CyclingRideType} from './trends';
import type {RaceType} from '../utils/raceTypes';
import type {Performance, WeightUnit} from '../types/types';
import type {CoachExplanation} from './goals';

export function getPerformance(rideType: CyclingRideType = 'all', signal?: AbortSignal): Promise<Performance> {
 const query = rideType === 'all' ? '' : `?ride_type=${rideType}`;
 return apiFetch(API_BASE + '/performance/' + query, {signal}).then(r => r.json());
}

export interface PowerProfileEffort {
 seconds: number; duration: string; tests: string; watts: number; w_kg: number | null; weight_kg: number | null;
 ride_id: number; ride: string; date: string;
}

export type PowerProfileType = 'sprinter' | 'time_trial' | 'all_rounder';

// One 90-day block of the profile. Relative values are each duration against the rider's own
// average (100); a block with too few measured efforts says why instead.
export interface PowerProfilePeriod {
 start: string; end: string; rides: number; rides_with_power: number; efforts: PowerProfileEffort[];
 judged: boolean; reason?: 'few_rides' | 'no_20_min' | 'few_durations';
 relative?: Record<string, number>; strengths?: number[]; limiters?: number[]; type?: PowerProfileType; type_label?: string;
}

export interface LimiterRule {
 sessions: {seconds: number; duration: string; session: string}[]; weeks: string[]; confirmed: boolean;
}

export interface PowerProfileData {
 durations: {seconds: number; duration: string; tests: string}[];
 even_shape: {seconds: number; ratio: number}[];
 margin_pct: number; min_rides: number; window_days: number; min_durations?: number;
 // Whether the owner has confirmed the profile's values; until then they are a working estimate.
 rule_confirmed?: boolean;
 periods: PowerProfilePeriod[];
 // Which session trains each limiter and in which weeks plans lean toward it.
 limiter_rule?: LimiterRule;
 // Whether weekly generation leans the hard session toward the limiter (on unless turned off).
 train_limiter?: boolean;
 // A coach's note on what the limiter sessions are for.
 limiter_note?: CoachExplanation | null;
}

// The rider's own power profile, or, with athleteId, a coached athlete's (read-only).
export function getPowerProfile({rideType = 'all', athleteId, signal}: {
 rideType?: CyclingRideType; athleteId?: number; signal?: AbortSignal;
} = {}): Promise<PowerProfileData> {
 const query = rideType === 'all' ? '' : `?ride_type=${rideType}`;
 const path = athleteId === undefined ? '/performance/power-profile/' : `/coach/athletes/${athleteId}/power-profile/`;
 return apiFetch(API_BASE + path + query, {signal}).then(r => r.json());
}

// Turns leaning weekly plans toward the limiter on or off, for the rider or (with athleteId) their coach.
export function setTrainLimiter(on: boolean, athleteId?: number): Promise<{train_limiter: boolean}> {
 const path = athleteId === undefined ? '/performance/power-profile/' : `/coach/athletes/${athleteId}/power-profile/`;
 return apiFetch(API_BASE + path, {method: 'PATCH', headers: {'Content-Type': 'application/json'},
  body: JSON.stringify({train_limiter: on})}).then(r => r.json());
}

// One ride's hard efforts, their fade from the first to the fifth, and its longest stretch at threshold.
// Null where the ride had no critical power (hard efforts, fade) or no FTP or critical power (threshold),
// fewer than five hard efforts (fade), or no stretch of the minimum length (tte_seconds).
export interface RepeatabilityRide {
 id: number; name: string; date: string;
 hard_efforts: number | null; effort_watts: number[]; fade_pct: number | null; cp_watts: number | null;
 tte_seconds: number | null; threshold_watts: number | null; threshold_basis: 'ftp' | 'cp' | null;
}

export interface RepeatabilityRules {
 w_prime_drop_pct: number; cp_share_pct: number; min_seconds: number; gap_seconds: number; fade_effort: number;
 tte_share_pct: number; tte_dip_seconds: number; tte_min_minutes: number; days: number; recent_days: number;
 confirmed: boolean;
}

export interface RepeatabilityData {
 today: string;
 rides: RepeatabilityRide[];
 left_out: {not_worked_out: number; no_recording?: number; no_cp: number; no_threshold: number};
 rules: RepeatabilityRules;
}

// The rider's own repeatability over the season, or, with athleteId, a coached athlete's.
export function getRepeatability({athleteId, signal}: {athleteId?: number; signal?: AbortSignal} = {}): Promise<RepeatabilityData> {
 const path = athleteId === undefined ? '/performance/repeatability/' : `/coach/athletes/${athleteId}/repeatability/`;
 return apiFetch(API_BASE + path, {signal}).then(r => r.json());
}

// One key session's work-step time below, within and above target (power when the workout targets it, heart rate
// otherwise), from the interval result saved when its ride was analysed.
export interface IntervalExecutionRide {
 id: number; name: string; workout: string; date: string; metric: 'power' | 'heart_rate'; within_pct: number;
 targeted_seconds: number; below_seconds: number; within_seconds: number; above_seconds: number; recent: boolean;
}

export interface IntervalExecutionData {
 today: string;
 rides: IntervalExecutionRide[];
 // The time-weighted share within target over the latest recent_days, and before them; null without rides.
 recent: {rides: number; within_pct: number} | null;
 earlier: {rides: number; within_pct: number} | null;
 left_out: {waiting: number; no_usable_time: number; needs_file?: number};
 rules: {days: number; recent_days: number; coverage_pct: number; own_hard_pct: number; confirmed: boolean};
}

// The rider's time in target on key sessions over the season.
export function getIntervalExecution({signal}: {signal?: AbortSignal} = {}): Promise<IntervalExecutionData> {
 return apiFetch(API_BASE + '/performance/interval-execution/', {signal}).then(r => r.json());
}

export type EnvironmentCondition = 'temperature' | 'altitude';
export type EnvironmentMeasure = 'watts' | 'efficiency';

// One outdoor ride: its average temperature (°C) and altitude (m), its watts in the compared heart-rate band, and its
// Efficiency Factor. watts is null with too little steady time there, efficiency on a ride that wasn't steady.
export interface EnvironmentRide {
 id: number; name: string; date: string; temperature: number | null; altitude: number | null;
 watts: number | null; efficiency: number | null;
}

// Rides at or above split against those below. status says how `more` compares with `less`, or why nothing does.
export type EnvironmentPattern = {status: 'too_few'; rides: number} | {status: 'too_alike'; rides: number}
 | {status: 'one_sided'; rides: number}
 | {status: 'higher' | 'lower' | 'same'; rides: number; split: number; change_pct: number;
    more: {rides: number; average: number}; less: {rides: number; average: number}};

export interface EnvironmentData {
 today: string; considered: number; indoor: number; rides: EnvironmentRide[];
 band: {low: number; high: number} | null;
 patterns: Record<EnvironmentCondition, Record<EnvironmentMeasure, EnvironmentPattern>>;
 left_out: {reason: 'no_power_or_heart_rate' | 'waiting' | 'denied' | 'unavailable' | 'no_conditions' | 'no_steady_time'; count: number}[];
 rules: {days: number; min_minutes: number; per_side: number; temperature_gap: number; altitude_gap: number;
  change_pct: number; confirmed: boolean};
}

// The rider's outdoor rides compared by temperature and by altitude.
export function getEnvironment({signal}: {signal?: AbortSignal} = {}): Promise<EnvironmentData> {
 return apiFetch(API_BASE + '/performance/environment/', {signal}).then(r => r.json());
}

export type RecoveryMeasure = 'resting_hr' | 'hrv_ms' | 'sleep_hours' | 'soreness';
export type RecoveryValues = Record<RecoveryMeasure, number | null>;
export interface CheckInFlag {kind: 'sick' | 'injured' | 'resting_hr' | 'hrv' | 'sleep' | 'soreness'; message: string}

// One day of the recovery chart. Readings and status are null on a day without a check-in (a gap, not zero);
// usual is the rider's usual level that day (null until there are enough earlier check-ins) and flag_line the
// value past which a run of readings raises the measure's flag. flags: the check-in flags raised that day.
// load and form are null before the rider's first ride.
export interface RecoveryDay extends RecoveryValues {
 date: string; checked_in: boolean; status: 'well' | 'sick' | 'injured' | null;
 usual: RecoveryValues; flag_line: RecoveryValues; flags: CheckInFlag[];
 load: number | null; form: number | null;
 // Logged on the check-in; w_per_kg uses the confirmed FTP in force that day (null without one).
 weight_kg: number | null; w_per_kg: number | null;
}

// Seven days counted back from today. work_kj: energy spent on rides with measured power, 0 without rides, null when
// no ride had measured power or before the rider's first ride.
export interface RecoveryWeek {date: string; end: string; work_kj: number | null; rides: number; without_power: number}

export interface RecoveryRules {
 sustained: number; recent_days: number; baseline_days: [number, number]; baseline_min: number;
 resting_hr_rise: number; hrv_drop_pct: number; short_sleep_hours: number; high_soreness: number; illness_days: number;
}

export interface RecoveryData {
 today: string; days: RecoveryDay[]; weeks: RecoveryWeek[]; weight_unit: WeightUnit; check_ins: number; current_flags: CheckInFlag[]; rules: RecoveryRules;
}

// The rider's own last 12 weeks of check-ins, load and form, or, with athleteId, a coached athlete's.
export function getRecovery({athleteId, signal}: {athleteId?: number; signal?: AbortSignal} = {}): Promise<RecoveryData> {
 const path = athleteId === undefined ? '/performance/recovery/' : `/coach/athletes/${athleteId}/recovery/`;
 return apiFetch(API_BASE + path, {signal}).then(r => r.json());
}

// One axis of the rider profile: W/kg for 5 s to 20 min ('5', '60', '300', '1200'), or durability as the % of
// fresh 20-minute power kept after the work. value is null with a reason when the axis has nothing to show.
export interface RiderProfileAxis {
 axis: string; label: string; tests: string; value: number | null;
 reason: 'no_effort' | 'no_weight' | null;
 watts?: number; weight_kg?: number | null; fresh_watts?: number; ride_id?: number; ride?: string; date?: string;
}

export interface RiderProfileSeries {
 key: 'recent' | 'previous' | 'all_time' | 'races'; label: string; rides: number; rides_with_power: number;
 start?: string; end?: string; axes: RiderProfileAxis[];
}

export interface RiderProfileData {
 series: RiderProfileSeries[];
 // The weakest axis over the last 90 days by the power profile's limiter rule; axis null when none stands out.
 weakest: {judged: true; axis: string | null; label?: string; tests?: string; relative?: number}
  | {judged: false; reason: NonNullable<PowerProfilePeriod['reason']>; rides_with_power: number};
 // The races series' filters, and how many races of ride_type have no race type (only 'all' includes them).
 race_type: RaceType | 'all'; ride_type: CyclingRideType; untyped_races: number; durability_kj: number; window_days: number; min_rides: number; margin_pct: number;
 rule_confirmed: boolean; weight_confirmed: boolean;
}

// The rider's five-axis profile against earlier periods and their races, or (with athleteId) a coached athlete's.
export function getRiderProfile({raceType = 'all', rideType = 'all', athleteId, signal}: {
 raceType?: RaceType | 'all'; rideType?: CyclingRideType; athleteId?: number; signal?: AbortSignal;
} = {}): Promise<RiderProfileData> {
 const params = new URLSearchParams();
 if (raceType !== 'all') params.set('race_type', raceType);
 if (rideType !== 'all') params.set('ride_type', rideType);
 const query = params.toString() ? `?${params}` : '';
 const path = athleteId === undefined ? '/performance/rider-profile/' : `/coach/athletes/${athleteId}/rider-profile/`;
 return apiFetch(API_BASE + path + query, {signal}).then(r => r.json());
}
