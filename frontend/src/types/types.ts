import type {RideClimbEffort} from '../api/climbs';
import type {WorkoutCompliance} from '../utils/workoutCompliance';
import type {AvailabilityConflict, DateException} from '../api/availability';
import type {RaceType, RaceTypeSuggestion} from '../utils/raceTypes';
export interface CategoryEstimate {
 category: string | null;
 watts_per_kg: number | null;
 reason: string;
 bands: {category: string; min_watts_per_kg: number}[];
}
export type DistanceUnit = 'km' | 'mi';
export type WeightUnit = 'kg' | 'lb';

// Guides setup steps worked out on the server.
export type SetupStepKey = 'goal' | 'notifications' | 'power_profile';

// The heart-rate zones in use and whose they are; 'max' is inclusive, null for the open last zone.
export interface RiderHeartRateZones {
 source: 'rider' | 'strava' | null;
 threshold_hr: number | null;
 zones: {zone: string; min: number; max: number | null}[];
 confirmed: boolean;
}
export interface Athlete {
 consent_stamp?: string | null;   // sent back with a new FTP, weight or threshold, so a page from before a withdrawal can't restore them
 heart_rate_zones?: RiderHeartRateZones;
 distance_unit?: DistanceUnit;
 id?: number;
 name: string;
 role?: 'athlete' | 'coach' | 'admin';
 ftp: number;
 weight_kg?: number;
 weight_unit?: WeightUnit;
 weekly_hours: number;
 primary_goal: string;
 gender?: string;
 a_race_date?: string | null;
 home_location?: string;
 timezone?: string;          // IANA zone; '' means not set (treated as UTC)
 guides_read?: string[];     // Guides opened on Learn, kept on the account
 setup_done?: SetupStepKey[];  // Setup steps that stay ticked once done (backend services/setup_steps.py)
 // Coach views only: the name, plus the invite date (and #id if needed) when two athletes share a name.
 label?: string;
 performance_data_confirmed?: boolean;
 // Coaches: the daily email about athletes who need attention (on by default).
 category_estimate?: CategoryEstimate;
}
export interface Workout {
 id: number;
 compliance?: WorkoutCompliance | null;   // how closely the ride followed the plan, or null
 athlete?: number;
 name: string;
 workout_type: string;
 scheduled_date: string;
 duration_minutes: number;
 target_intensity: number;
 status: string;
 notes: string;
 // Set by the weekly planner on its sessions; limiter says why one trains the rider's limiter, limiter_how
 // how it was chosen, and limiter_confirmed whether the owner has confirmed that rule.
 plan?: {limiter?: string; limiter_how?: string; limiter_confirmed?: boolean} | null;
 is_draft?: boolean;
 content_version?: string;   // send back with an edit of the notes or steps; needed once the rider has ever withdrawn consent
 figures_removed?: boolean;   // a withdrawal of consent took the plan's figures out of it
 consent_stamp?: string | null;   // sent back with a plan's copy, so one from before a withdrawal is refused
 from_plan?: boolean;   // copied from a session or pacing plan the app wrote
 completed_activity?: number | null;
 structure?: CanonicalStructure | null;
 // Per provider: a copy was sent, an edit hasn't reached it ('out_of_date'), or never sent (null).
 device_status?: Partial<Record<'garmin' | 'wahoo', 'sent' | 'out_of_date' | null>>;
 fueling?: Fueling | null;
}
// Canonical structured workout (backend: training.services.workout_structure).
// The step chart and every device export read this same shape.
export type CanonicalTarget =
 | {type: 'none'}
 // low === 0 means "below high" (e.g. <60% FTP)
 | {type: 'power_ftp' | 'power_watts' | 'hr_bpm' | 'hr_max_pct'; low: number; high: number}
 | {type: 'power_zone' | 'hr_zone'; zone: number};
export interface CanonicalStep {
 kind: 'warmup' | 'work' | 'recovery' | 'rest' | 'cooldown';
 label: string;
 instruction?: string;
 duration: {type: 'time'; seconds: number} | {type: 'distance'; meters: number} | {type: 'open'};
 target: CanonicalTarget;
 cadence: {low: number; high: number} | null;
 ramp: boolean;
}
export interface CanonicalRepeat {kind: 'repeat'; count: number; steps: CanonicalStep[]}
export interface CanonicalStructure {version: 1; steps: (CanonicalStep | CanonicalRepeat)[]}
export interface CanonicalWorkout extends CanonicalStructure {
 name: string;
 description: string;
 sport: 'cycling';
 scheduled_date: string | null;
 estimated_duration_seconds: number | null;
}
export interface ExportIssue {code: string; message: string; severity: 'blocking' | 'warning' | 'info'}
export interface DevicePlatform {
 key: string;
 label: string;
 kind: 'download' | 'sync';
 help: string;
 ready: boolean;
 issues: ExportIssue[];
 connected?: boolean; // sync platforms only
 sent?: boolean;      // garmin: this workout is already on the rider's Garmin calendar
 out_of_date?: boolean; // garmin: the last sync failed, so the copy there may not match
 scheduled_date?: string; // garmin: the date it's scheduled for (YYYY-MM-DD)
}
export interface WorkoutDeviceInfo {
 status: 'ready' | 'needs_details' | 'not_applicable';
 source: 'structure' | 'plan_steps' | 'notes' | null;
 issues: ExportIssue[];
 workout: CanonicalWorkout | null;
 platforms: DevicePlatform[];
 trainer_files: {key: string; label: string; ready: boolean; issues: ExportIssue[]}[];
 unavailable: {key: string; label: string; help: string; out_of_date?: boolean}[]; // out_of_date: an old copy is still there
 ftp: number | null; // only when the athlete has confirmed it
}
export interface CalendarEvent {
 id: number;
 title: string;
 description: string;
 event_type: 'race' | 'run' | 'club' | 'other';
 event_date: string;
 end_date: string | null;
 priority: '' | 'A' | 'B' | 'C';
 race_type: RaceType | '';
 location: string;
 link: string;
 visibility: 'personal' | 'assigned' | 'announcement';
 athlete: number | null;
 created_by: number;
 created_by_name: string;
 created_at: string;
 participant_count: number;
 participant_names: string[];
 joined: boolean;
}
export interface RideHighlight {
 metric: 'power' | 'cadence';
 seconds: number;
 value: number;
 previous_value: number;
 kind: 'best' | 'tied' | 'near';
 scope: 'all_time' | 'recent';
 start_seconds: number | null;
 // Earlier Strava rides not yet analysed. While one could hold a better effort, a lifetime best is
 // `partial`: proven over only the rides from `since` (YYYY-MM-DD, the rider's day after the latest of them).
 unanalysed_rides?: number;
 partial?: boolean;
 since?: string;
}

export interface RideComparisonMetric {
 metric: 'effort' | 'duration' | 'climbing';
 value: number;
 usual: number;
 rides: number;
 rides_below: number;
 rides_above: number;
}
// How a ride ranks among the rider's indoor or outdoor rides from the year before it.
export interface RideComparison {kind: 'indoor' | 'outdoor'; window_days: number; metrics: RideComparisonMetric[]}

export interface RideFueling {
 target: Fueling | null;
 carbs_g: number | null;   // null: not logged; 0: logged as none
 per_hour: number | null;
 // Estimated from the ride's measured power (null without it); intensity is null without an FTP for the day.
 burned?: {grams: number; per_hour: number; intensity: number | null; weight_kg: number | null; g_per_kg: number | null} | null;
}

export interface RepeatRide {
 duration_seconds: number;
 id: number;
 name: string;
 started_at: string;
 avg_power: number | null;
 avg_power_source?: 'measured' | 'estimated' | 'unknown';
 avg_hr: number | null;
 rpe?: number | null;
}

export interface RepeatGroup {
 name: string;
 count: number;
 recent: RepeatRide[];
}

export interface RepeatSessions {
 workout: RepeatGroup | null;
 route: RepeatGroup | null;
 route_options: string[];
}

export interface Ride extends RepeatRide {
 source: string;
 share?: {can_share: boolean; reason: string};   // the rider's own ride page: whether it can have a public link
 bike?: number | null;   // the bike the rider chose for this ride; null: by Strava gear, else the default bike
 duplicate_of?: number | null;   // the record this ride counts as, when the rider confirmed a duplicate
 // The original FIT file the rider kept with the ride (their own ride page only), or null.
 // On a coach's view: whether the athlete kept the ride's FIT file, so its timeline opens.
 has_recording?: boolean;
 saved_recording?: {filename: string; sha256: string; size_bytes: number; created_at: string} | null;
 import_context?: {
  device_name?: string;
  manufacturer?: string;
  product_id?: number;
  lap_starts?: number[];
  manual?: boolean;
  edited?: boolean;
  fitness_app_id?: number;
 };
 distance_km: number;
 normalized_power: number | null;
 avg_cadence: number | null;
 training_load: number;
 sport_type?: string;
 is_indoor?: boolean | null;
 is_race?: boolean;
 // On a race: the kind of race ('' not set), and on the rider's own ride page what the app suggests when unset.
 race_type?: RaceType | '';
 race_type_suggestion?: RaceTypeSuggestion | null;
 description?: string;
 elevation_m?: number | null;
 strava_id?: number | null;
 coach_feedback?: RideFeedbackNote[];
 // Coaches the athlete has now: only their threads take a reply.
 reply_coach_ids?: number[];
 // The rider’s comment for their coach.
 rider_comment?: string;
 // Carbohydrate logged on the ride beside its planned target; null for a ride too short to fuel.
 fueling?: RideFueling | null;
 highlights?: RideHighlight[];
 comparison?: RideComparison | null;
 repeat_sessions?: RepeatSessions;
 climb_efforts?: RideClimbEffort[];
 // The ride waits for a climb scan the page can start (the rider's own view only).
 climbs_pending?: boolean;
}
// One message in a ride's coach-athlete conversation: a coach's note, or the
// athlete's reply (from_rider). coach_id names the coach's thread.
export interface RideFeedbackNote {id: number; coach_id?: number; coach_name: string; from_rider?: boolean; author_name?: string;
 body: string; created_at: string; updated_at: string}
export interface Dashboard {
 athlete: Athlete;
 // has_load false: no ride with a training load, so nothing to work the numbers out from, so they aren't shown.
 state: {readiness: number; acute_load: number; chronic_load: number; form: number; has_load?: boolean};
 recommendation: {workout: Pick<Workout, 'name' | 'workout_type' | 'duration_minutes' | 'target_intensity' | 'notes' | 'structure' | 'from_plan' | 'consent_stamp'>; reasons: string[]};
 upcoming: Workout[];
 announcements: CalendarEvent[];
}
export interface ChallengeEvent {
 id: number;
 name: string;
 description: string;
 track: string;
 starts_on: string;
 ends_on: string;
 participant_count: number;
 registered: boolean;
 status: 'active' | 'upcoming' | 'ended';
}
export interface LeaderboardEntry {registration_id: number; name: string; rank: number; xp: number; is_you: boolean}
export interface Progression {
 total_xp: number;
 badges_earned: number;
 rules: string;
 tracks: {id: string; name: string; days: number; xp: number; level: number; next_goal: number | null; progress_percent: number; description: string; workout_type: string; badges: {name: string; days: number}[]}[];
 // Badges for what the rider's rides measured; null without health-data consent.
 improvement?: ImprovementTrack[] | null;
}
export interface ImprovementTrack {
 id: 'all_time_bests' | 'recent_bests' | 'peak_fitness';
 name: string;
 count: number;
 unit: 'ride' | 'fitness';
 next_goal: number | null;
 progress_percent: number;
 description: string;
 badges: {name: string; goal: number}[];
}
export interface PeriodStats {
 start_date: string;
 end_date: string;
 ride_count: number;
 total_distance_km: number;
 total_duration_hours: number;
 total_training_load: number;
 avg_training_load_per_ride: number;
 avg_power: number | null;
 avg_normalized_power: number | null;
 avg_hr: number | null;
 avg_cadence: number | null;
}
export interface PerformanceTrends {
 last_30_days: PeriodStats;
 this_season: PeriodStats;
 last_season: PeriodStats;
}
export type CalendarView = 'month' | 'week' | 'day';
export interface WorkoutTemplate {
 id: number;
 title: string;
 workout_type: string;
 duration_minutes: number;
 target_intensity: number;
 notes: string;
 structure: CanonicalStructure | null;
}
export interface WorkoutTemplateGroupItem extends WorkoutTemplate {
 day_offset: number;
}
export interface WorkoutTemplateGroup {
 id: number;
 key: string;
 name: string;
 description: string;
 created_by?: number | null;
 items: WorkoutTemplateGroupItem[];
}
export interface PowerPoint {
 duration: string;
 seconds: number;
 label: string;
 watts: number;
 w_kg: number | null;
 // The weight W/kg used: the rider's weight on the effort's day.
 weight_kg?: number | null;
 ride: string;
 date: string;
}
export interface Durability {
 rides_analysed: number;
 levels: {kj: number; efforts: {duration: string; seconds: number; watts: number; fresh_watts: number | null; retention_pct: number | null; ride: string; date: string}[]}[];
}
// One period's average and the rides behind it; value is null when no ride in the period has the data.
export interface PeriodValue {value: number | null; rides: number}
// The last `days` against the `days` before (form: today against `days` ago).
export interface PeriodComparison {
 days: number;
 efficiency: {current: PeriodValue; previous: PeriodValue};
 cadence: {current: PeriodValue; previous: PeriodValue};
 form: {current: number; previous: number};
}
// One ride's best 5 or 20-minute power after an amount of work; kj_per_kg uses that day's weight.
export interface DurabilityTrendPoint {
 ride_id: number;
 ride: string;
 date: string;
 seconds: number;
 kj: number;
 kj_per_kg: number | null;
 watts: number;
 // From the last 45 days, rather than the 45 before. Absent from an older backend.
 recent?: boolean;
}
// One month's best effort after `kj` as a share of that month's best fresh power; null when too few rides.
export interface RetentionValue {
 seconds: number;
 rides: number;
 watts: number | null;
 fresh_watts: number | null;
 retention_pct: number | null;
}
export interface DurabilityRetention {
 kj: number;
 min_rides: number;
 confirmed: boolean;
 months: {month: string; durations: RetentionValue[]}[];
}
export interface DurabilityTrend {
 rides: number;
 points: DurabilityTrendPoint[];
}
// Carbohydrate an hour on long rides against late-ride fade (backend: training.services.fueling_fade).
export type FuelingRideReason = 'no_log' | 'no_power' | 'not_analysed';
export type FuelingDecouplingReason = 'no_heart_rate' | 'no_steady_hour' | 'not_worked_out';
export type FuelingRetentionReason = 'under_kj' | 'no_fresh';
export interface FuelingRideRef {id: number; name: string; date: string}
export interface FuelingFadeRide extends FuelingRideRef {
 carbs_per_hour: number;
 decoupling: number | null;
 decoupling_missing: FuelingDecouplingReason | null;
 retention_pct: number | null;
 retention_missing: FuelingRetentionReason | null;
}
export type FuelingPattern<Reason extends string> = {
 rides: number;
 needed_per_side: number;
 left_out: {reason: Reason; count: number; rides: FuelingRideRef[]}[];
} & ({status: 'too_few' | 'too_alike'}
 | {status: 'shown'; split_g_per_hour: number; more: {rides: number; average: number}; less: {rides: number; average: number}});
export interface FuelingFade {
 min_minutes: number;
 months: number;
 kj: number;
 seconds: number;
 considered: number;
 rides: FuelingFadeRide[];
 left_out: {reason: FuelingRideReason; count: number; rides: FuelingRideRef[]}[];
 decoupling: FuelingPattern<FuelingDecouplingReason>;
 retention: FuelingPattern<FuelingRetentionReason>;
 confirmed: boolean;
 how: string;
}
export interface Performance {
 athlete: Athlete;
 w_kg: number | null;
 progression: Progression;
 // Best power per duration over the last power_curve_window_days, from rides with saved best efforts.
 power_curve: PowerPoint[];
 power_curve_window_days: number;
 power_curve_rides: {in_window: number; with_power: number};
 durability: Durability;
 durability_trend?: DurabilityTrend;
 // Absent from an older backend.
 durability_retention?: DurabilityRetention;
 power_zones: {zone: string; min: number; max: number | null; color: string}[];
 peak_performances: {title: string; value: string; sub: string; detail: string; tag: string}[];
 training_load: {ctl: number; atl: number; tsb: number};
 hr_vs_power: {efficiency_factor: number | null; avg_hr: number | null; avg_np: number | null; rides: number};
 cadence: {avg_rpm: number | null; rides: number};
 // Absent from an older backend.
 period_comparison?: PeriodComparison;
 // Absent from an older backend.
 fueling_fade?: FuelingFade;
}

// ---- Weekly plan (backend: training.services.coaching) ----
export type Provenance = 'strava' | 'calculated' | 'coach';
export interface SourcedValue {label: string; value: string | number; source: Provenance; detail: string}
export interface LoadCheck {label: string; planned: string; recent: string; change: string; status: 'ok' | 'watch' | 'spike'; note: string}
export interface SessionGuidance {summary?: string; primary?: string; power?: string; hr?: string; rpe?: string; talk?: string; camp?: string}
export interface StrengthExercise {name: string; sets: number; reps: string; rest: string}
/** Carbohydrate to take on a ride, in grams. */
export interface Fueling {
 per_hour: number;
 total: number;
}

export interface PlanSession {
 id: number;
 date: string;
 title: string;
 workout_type: string;
 session_type: string | null;
 duration_minutes: number;
 hard: boolean;
 source: 'generated' | 'manual';   // manual: scheduled by the rider in Calendar
 purpose: string;
 why: string;
 // Why the session trains the rider's power-profile limiter; '' when it wasn't chosen for it.
 limiter?: string;
 // How that session was chosen, with the rider's numbers, and whether the owner has confirmed the rule.
 limiter_how?: string;
 limiter_confirmed?: boolean;
 guidance: SessionGuidance;
 params: Record<string, unknown>;
 edited: boolean;
 original: {title: string; why: string} | null;
 structure: CanonicalStructure | null;
 exportable: boolean;
 exercises: StrengthExercise[] | null;
 status: 'planned' | 'completed' | 'missed' | 'rest';
 fueling?: Fueling | null;
 compliance?: WorkoutCompliance | null;
 completed: {name: string; minutes: number; difference_minutes: number; avg_hr: number | null; avg_watts: number | null; distance_km: number; strava_id: number | null} | null;
 // Set when the rider since marked its date as no riding, or as fewer hours than the session takes.
 conflict?: Pick<AvailabilityConflict, 'exception_id' | 'reason' | 'limit_minutes'> | null;
}
export interface TrainingWeek {
 id: number;
 week_start: string;
 week_end: string;
 objective: string;
 reviewed: boolean;
 generated_at: string;
 analysis: {
  objective_label: string;
  objective_reason: string;
  review_note?: string;
  ftp_status: 'current' | 'possibly_stale' | 'estimated' | 'missing';
  target_mode: 'power' | 'hr' | 'rpe';
  assessments: Record<string, SourcedValue>;
  snapshot: {last_8_weeks: SourcedValue[]; last_7_days: SourcedValue[]};
  observations: SourcedValue[];
  data_gaps: string[];
  kept_scheduled?: {date: string; title: string; minutes: number; hard: boolean}[];
  schedule_changed?: boolean;   // own workouts changed since this week was generated
  availability_changed?: boolean;   // date exceptions in this week changed since it was generated
  season?: {block: 'base' | 'build' | 'peak' | 'taper'; label: string; weeks_to_race: number; purpose: string; applied: boolean} | null;
 };
 coach_notes: {objective: string; hardest: string[]; recovery: string; watch: string[]; change_triggers: string[]};
 load_checks: LoadCheck[];
 totals: {ride_minutes: number; ride_days: number; hard_sessions: number; long_ride: {date: string; minutes: number} | null;
  strength_sessions: number; strength_minutes: number; completed: number};
 days: {date: string; weekday: string; sessions: PlanSession[]; availability?: DateException | null}[];
}
export type PlanFocus = 'auto' | 'easy' | 'maintain' | 'build';
// A rider's riding when there are no recent rides to plan from.
export interface StartingPoint {longest_minutes: number; rides_per_week: number; ride_minutes: number}
export interface PlanPreferences {rest_days: number[]; ride_days: number[]; strength_per_week: number; focus?: PlanFocus; hours?: number | null; long_day?: number | null; starting_point?: StartingPoint | null; ftp_test?: boolean;
 // Per weekday, Monday first: the most hours that day (null: no limit), and whether it's a hard, easy or either day.
 day_hours?: (number | null)[]; day_kinds?: DayKind[]}
export type DayKind = 'either' | 'hard' | 'easy';
export interface WeekSuggestion {key: string; workout_id: number; action: string; value: string; title: string; change: string; reason: string; coach_review?: boolean; ride_id?: number | null}
// This week's training load (TSS) and fitness change; null without training data consent.
export interface WeekLoad {planned: number; done: number; ramp: number | null; steep: boolean; steep_limit: number; fitness_start: number | null; fitness_end: number | null; projected: boolean}
// One best effort behind an FTP suggestion, and the ride it came from.
export interface FtpEffort {seconds: number; watts: number; ride_id: number; ride: string; date: string; indoor: boolean | null}
// The FTP the rider's critical power, fitted to their best efforts in the last 90 days, points to.
// revision identifies exactly what was shown; accepting sends it back.
export interface FtpIntervalEvidence {ride_id: number; ride: string; date: string; within_seconds: number; targeted_seconds: number}
export interface FtpSuggestion {watts: number; current_ftp: number | null; efforts: FtpEffort[]; interval_evidence?: FtpIntervalEvidence[]; revision: string}
// An FTP change sent to the athlete's coach: from a ridden test (with its details), typed in, or a
// suggestion from their rides (with its efforts). watts null asks to go back to the Strava or profile FTP.
export interface FtpProposal {id: string; watts: number | null; source: 'test' | 'entered' | 'suggestion'; twenty_minute?: number; date?: string;
 ride?: string; efforts?: FtpEffort[]; interval_evidence?: FtpIntervalEvidence[]; sent_at: string}

export interface TrainingWeekResponse {load?: WeekLoad | null; week_start: string; week: TrainingWeek | null; scheduled: PlanSession[]; suggestions: WeekSuggestion[]; has_activities: boolean; preferences: Partial<PlanPreferences>; race_date?: string | null; consent_stamp?: string | null; ftp?: number | null; strava_ftp?: number | null; profile_ftp?: number | null; ftp_in_use?: {watts: number; source: 'this_week' | 'profile' | 'strava'} | null; needs_starting_point?: boolean;
 // A ridden FTP test this week and the FTP it points to (left out when already in use).
 ftp_from_test?: {watts: number; twenty_minute: number; date: string; ride: string} | null;
 // A coached athlete sends a test's FTP to their coach; it waits here until the coach answers.
 has_coach?: boolean;
 ftp_proposal?: FtpProposal | null;
 // Shown when the rider's 90-day CP fit differs enough from the FTP in use (never beside a pending proposal).
 ftp_suggestion?: FtpSuggestion | null;
 // The next A race on the calendar; when set, it replaces the Profile race date as the season goal.
 goal_race?: {title: string; date: string; plan_date: string} | null}

// Every week from this one to the goal race (GET /season-plan/).
export interface SeasonWeek {
 week_start: string; block: {key: string; label: string} | null; target_minutes: number | null; target_estimated: boolean;
 planned_minutes: number; planned_load: number | null; ftp_tests: number; coach_target: number | null;
 races: {title: string; priority: string; date: string}[]; camps: {title: string; kind: string}[];
}
export interface SeasonPlan {race: {title: string; date: string} | null; weeks: SeasonWeek[]; truncated: boolean}

export type LoadStatus = 'loading' | 'ready' | 'error';
// Why the dashboard on screen may be wrong: the last refresh failed, or it was counted before the rider's time zone
// could be saved. Both can be true.
export interface DashboardWarning {stale: boolean; zone: boolean}
