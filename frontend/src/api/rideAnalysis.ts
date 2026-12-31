import type {CanonicalStep, RepeatSessions, Ride, RideFeedbackNote, RideFueling, RideHighlight} from '../types/types';
import {apiFetch, API_BASE} from './index';
import {download} from './deviceExport';
import type {RideDataStatus} from '../utils/rideDataStatus';
import type {RaceType, RaceTypeSuggestion} from '../utils/raceTypes';

// Where a ride's samples come from: Strava's streams, the FIT file the rider kept with the ride ('saved'),
// or a FIT file they chose just now.
export type RecordingInput = 'strava' | 'saved' | File;

// Adds the recording to a request: Strava by name, a chosen file as the file. A kept file needs nothing,
// as the server reads it when no file is sent.
function appendRecording(body: FormData, source: RecordingInput) {
 if (source === 'strava') body.append('source', source);
 else if (source !== 'saved') body.append('file', source);
}

export type SavedRecording = {filename: string; sha256: string; size_bytes: number; created_at: string};

// Keeps the FIT file privately with the ride, so analysis reopens from it later. It must be a recording of this ride.
export function keepRideRecording(rideId: string, file: File): Promise<{saved_recording: SavedRecording}> {
 const body = new FormData();
 body.append('file', file);
 return apiFetch(`${API_BASE}/activities/${encodeURIComponent(rideId)}/recording/`, {method: 'PUT', body}).then(r => r.json());
}

export function removeRideRecording(rideId: string): Promise<{saved_recording: null}> {
 return apiFetch(`${API_BASE}/activities/${encodeURIComponent(rideId)}/recording/`, {method: 'DELETE'}).then(r => r.json());
}

export function downloadRideRecording(rideId: string, filename: string) {
 return download(`${API_BASE}/activities/${encodeURIComponent(rideId)}/recording/`, filename);
}

export type SensorExclusion = {id: string; sensor: IntervalSensor; start: number; end: number | null};
export type SensorCorrection = {
 recording_key: string;
 recording_token: string;
 revision: number;
 exclusions: SensorExclusion[];
 averages?: Record<IntervalSensor, {average: number | null; recorded_seconds: number}> | null;
};
export type SensorCorrectionStatus = Omit<SensorCorrection, 'recording_token' | 'averages'> & {needs_refresh: boolean};

async function readSensorCorrections(response: Response): Promise<SensorCorrectionStatus[]> {
 const result = await response.json();
 if (!Array.isArray(result) || result.some(state => !state ||
   typeof state.recording_key !== 'string' || !Number.isInteger(state.revision) ||
   typeof state.needs_refresh !== 'boolean' || !Array.isArray(state.exclusions))) {
  throw new Error('Couldn’t read sensor exclusions.');
 }
 return result;
}

export async function getSensorCorrections(rideId: string, signal: AbortSignal): Promise<SensorCorrectionStatus[]> {
 const response = await apiFetch(`${API_BASE}/activities/${rideId}/sensor-corrections/`, {signal});
 return readSensorCorrections(response);
}

export async function excludeSensor(rideId: string, correction: Omit<SensorExclusion, 'id'> & Pick<SensorCorrection, 'recording_key' | 'recording_token'>): Promise<SensorCorrectionStatus[]> {
 const response = await apiFetch(`${API_BASE}/activities/${rideId}/sensor-corrections/`, {
  method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(correction),
 });
 return readSensorCorrections(response);
}

export async function restoreSensor(rideId: string, id: string): Promise<SensorCorrectionStatus[]> {
 const response = await apiFetch(`${API_BASE}/activities/${rideId}/sensor-corrections/${id}/`, {method: 'DELETE'});
 return readSensorCorrections(response);
}

export type IntervalSensor = 'power' | 'heart_rate' | 'cadence';
export type TargetBand = {low: number; high: number | null; ramp?: boolean};
export type RecordedAverage = {average: number; samples: number};
export type IntervalTargetTime =
 | {status: 'missing_settings' | 'no_usable_time'}
 | {status: 'recorded' | 'low_coverage'; below_seconds: number; within_seconds: number; above_seconds: number};
export type RideInterval = {
 step: CanonicalStep;
 start_seconds: number;
 actual: Record<IntervalSensor, RecordedAverage | null>;
 recorded_seconds?: Record<IntervalSensor, number>;
 target_bands?: Partial<Record<IntervalSensor, TargetBand>>;
 target_time?: Partial<Record<IntervalSensor, IntervalTargetTime>>;
 recording_end?: 'before_step' | 'during_step';
};

export async function analyzeRide(rideId: number, workoutId: number, source: RecordingInput): Promise<RideInterval[]> {
 const body = new FormData();
 appendRecording(body, source);
 const response = await apiFetch(`${API_BASE}/activities/${rideId}/interval-analysis/`, {method: 'POST', body});
 const result: {workout_id: number; intervals: RideInterval[]} = await response.json();
 if (result.workout_id !== workoutId) throw new Error('The workout match changed. Reopen the ride and try again.');
 return result.intervals;
}


export type TimelineMetric = 'power' | 'heart_rate' | 'cadence' | 'speed' | 'elevation';
export type TimelineBucket = {average: number; low: number; high: number};
export type RideRoutePoint = [latitude: number, longitude: number];

export type EffortMetric = 'power' | 'cadence' | 'speed';
// Keyed by duration in seconds. Speed is in metres per second.
export type RideEfforts = Partial<Record<EffortMetric, Record<string, {value: number; start_seconds: number}>>>;
export interface RideZoneSummary {
 zones: {zone: string; min: number; max: number | null; seconds: number; color?: string}[];
 recorded_seconds: number;
 outside_seconds: number;
 basis: string | null;
 bpm_seconds?: Record<string, number>;
 // Power only: the rider's usual share of time per zone over their rides in the `days` before this one.
 past?: PastZoneShares | null;
}
// this_ride_pct is this ride's share from its saved zone seconds, worked out like the past rides' shares.
export interface PastZoneShares {days: number; rides: number; zones: {zone: string; pct: number; this_ride_pct: number | null}[]}

export interface RideDistanceTrace {
 end_metres: number;
 bucket_metres: number;
 coverage: boolean[];
 series: Partial<Record<TimelineMetric, (TimelineBucket | null)[]>>;
}

export type SuggestedRideInterval = {start: number; end: number; kind: 'work' | 'recovery'; average_w: number};

type RacePacingReviewSection = {
 start_m: number; end_m: number; grade_pct: number; target_w: number; time_s: number;
 time_recorded_s: number | null; power_recorded_w: number | null; power_recorded_s: number;
 route_coverage_pct: number; timeline_start_s: number | null; timeline_end_s: number | null;
};

export type RacePacingReviewData =
 | {status: 'no_saved_plan'}
 | {status: 'matched' | 'no_course_route' | 'no_gps' | 'no_match'; off_course: boolean;
    sections: RacePacingReviewSection[]};

export interface RideTimelineData {
 // Matches the drag test's `analysis` when that was worked out from this one; null when this one wasn't saved.
 drag_analysis?: string | null;
 drag_waiting?: boolean;   // usable passes were found, but the ride is still queued for analysis, so they aren't saved yet
 suggested_intervals?: SuggestedRideInterval[];
 race_pacing_review?: RacePacingReviewData | null;
 distance?: RideDistanceTrace | null;
 sensor_correction?: SensorCorrection;
 route?: RideRoutePoint[][];
 elapsed_seconds: number;
 bucket_seconds: number;
 series: Partial<Record<TimelineMetric, (TimelineBucket | null)[]>>;
 intervals: RideInterval[];
 interval_note: string | null;
 workout_start_seconds?: number;
 // How the start was chosen: the rider's ('manual'), matched to the recorded power ('found', with how well it
 // matched, 0-1), 'not_found' (tried, nothing clear: the ride start) or 'ride_start' (no matching tried).
 workout_start_source?: 'manual' | 'found' | 'not_found' | 'ride_start';
 workout_start_found?: {start_seconds: number; confidence: number} | null;
 lap_starts?: number[];
 lap_ranges?: {start: number; end: number}[];
 workout_name: string | null;
 best_efforts: RideEfforts;
 highlights?: RideHighlight[];
 time_in_zones?: {power: RideZoneSummary; heart_rate: RideZoneSummary};
 aerobic_decoupling?: {percent: number; start_seconds: number; duration_seconds: number; first_hr: number; second_hr: number} | null;
 w_prime_balance?: {capacity_kj: number; cp_watts: number; minimum_kj: number; buckets: (number | null)[];
  // The rider's modeled rides in the `days` before this one: how many this ride went deeper than.
  past?: {days: number; rides: number; low_pct?: number; deeper_than: number; shallower_than?: number; lowest_pct: number | null} | null} | null;
 w_prime_balance_reason?: 'no_cp_fit' | 'no_power' | 'never_above_cp' | null;
}

// A coach reads a coached athlete's ride through the coach endpoints.
const rideUrl = (rideId: string, athleteId?: string) => athleteId
 ? `${API_BASE}/coach/athletes/${encodeURIComponent(athleteId)}/rides/${encodeURIComponent(rideId)}/`
 : `${API_BASE}/activities/${encodeURIComponent(rideId)}/`;

export function getRide(rideId: string, signal: AbortSignal, athleteId?: string): Promise<Ride> {
 return apiFetch(rideUrl(rideId, athleteId), {signal}).then(response => response.json());
}

export function getRideTimeline(rideId: string, source: RecordingInput, signal: AbortSignal, athleteId?: string, workoutStart?: number): Promise<RideTimelineData> {
 const body = new FormData();
 appendRecording(body, source);
 // Named here so a coach never gets Strava's samples in place of a file the athlete has just removed.
 if (source === 'saved') body.append('source', source);
 if (workoutStart !== undefined) body.append('workout_start_seconds', String(workoutStart));
 return apiFetch(`${rideUrl(rideId, athleteId)}timeline/`, {method: 'POST', body, signal})
  .then(response => response.json());
}

export type RecordedInterval = {
 id: number;
 name: string;
 start_seconds: number;
 end_seconds: number;
 source: 'strava' | 'fit';
 needs_refresh?: boolean;
 metrics: Record<IntervalSensor, {average: number | null; recorded_seconds: number}>;
};
type RecordedBounds = {start: number; end: number; recording: RecordingInput};

export async function loadRecordedIntervals(rideId: string, signal: AbortSignal): Promise<RecordedInterval[]> {
 const response = await apiFetch(`${rideUrl(rideId)}recorded-intervals/`, {signal});
 const intervals = await response.json();
 if (!Array.isArray(intervals) || intervals.some(interval =>
  !interval?.metrics?.power || !interval.metrics.heart_rate || !interval.metrics.cadence)) {
  throw new Error('The server returned an unreadable interval list.');
 }
 return intervals;
}

export function saveRecordedInterval(rideId: string, id: number | undefined, name: string,
 bounds?: RecordedBounds): Promise<RecordedInterval> {
 const body = new FormData();
 body.append('name', name);
 if (bounds) {
  body.append('start_seconds', String(bounds.start));
  body.append('end_seconds', String(bounds.end));
  body.append('source', bounds.recording === 'strava' ? 'strava' : 'fit');
  if (bounds.recording instanceof File) body.append('file', bounds.recording);
 }
 const target = `${rideUrl(rideId)}recorded-intervals/${id === undefined ? '' : `${id}/`}`;
 return apiFetch(target, {method: id === undefined ? 'POST' : 'PATCH', body}).then(response => response.json());
}

export async function removeRecordedInterval(rideId: string, id: number) {
 await apiFetch(`${rideUrl(rideId)}recorded-intervals/${id}/`, {method: 'DELETE'});
}

export function saveComparisonRoute(rideId: number, label: string): Promise<RepeatSessions> {
 return apiFetch(`${rideUrl(String(rideId))}comparison-route/`, {
  method: 'PUT',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify({route_label: label}),
 }).then(response => response.json());
}

// The rider's own rating of a session; both empty clears it.
export function saveSessionFeel(rideId: string, rpe: number | null, comment: string): Promise<{rpe: number | null; rider_comment: string}> {
 return apiFetch(`${API_BASE}/activities/${rideId}/feel/`, {
  method: 'PUT',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify({rpe, comment}),
 }).then(response => response.json());
}

// Grams of carbohydrate the rider took on a ride; null clears the record, 0 means none.
// Resolves to null when a cleared ride no longer takes a log (under an hour, no planned target).
export function saveRideCarbs(rideId: string, carbsG: number | null): Promise<RideFueling | null> {
 return apiFetch(`${API_BASE}/activities/${rideId}/carbs/`, {
  method: 'PUT',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify({carbs_g: carbsG}),
 }).then(response => response.json());
}

// The rider says whether a ride that didn't come from Strava was a race. Unmarking it clears the race type.
export function saveRideIsRace(rideId: string, isRace: boolean): Promise<{
 is_race: boolean; race_type: RaceType | ''; race_type_suggestion: RaceTypeSuggestion | null;
}> {
 return apiFetch(`${API_BASE}/activities/${rideId}/race/`, {
  method: 'PUT',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify({is_race: isRace}),
 }).then(response => response.json());
}

// The rider sets the kind of race a ride marked as a race was, or clears it with ''.
export function saveRideRaceType(rideId: string, raceType: RaceType | ''): Promise<{
 race_type: RaceType | ''; race_type_suggestion: RaceTypeSuggestion | null;
}> {
 return apiFetch(`${API_BASE}/activities/${rideId}/race-type/`, {
  method: 'PUT',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify({race_type: raceType}),
 }).then(response => response.json());
}

// The athlete replies in one coach's thread on a ride.
export function replyToCoach(rideId: string, coachId: number, body: string): Promise<RideFeedbackNote> {
 return apiFetch(`${API_BASE}/activities/${rideId}/replies/`, {
  method: 'POST',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify({coach_id: coachId, body}),
 }).then(response => response.json());
}

export function deleteReply(rideId: string, replyId: number): Promise<void> {
 return apiFetch(`${API_BASE}/activities/${rideId}/replies/${replyId}/`, {method: 'DELETE'}).then(() => undefined);
}

// An earlier Strava ride whose timeline can be laid over this one.
export interface PastRide {id: number; name: string; date: string; duration_seconds: number; is_indoor: boolean | null; has_strava?: boolean}

// Only well-formed entries are offered: a malformed reply leaves the picker empty instead of
// breaking the ride page (a bad date would throw when formatted).
export function getPastRides(rideId: string, signal: AbortSignal, sameRoute = false): Promise<PastRide[]> {
 return apiFetch(`${API_BASE}/activities/${rideId}/past-rides/${sameRoute ? '?same_route=1' : ''}`, {signal}).then(response => response.json())
  .then((rides: unknown) => Array.isArray(rides) ? rides.filter((ride): ride is PastRide =>
   typeof ride?.id === 'number' && typeof ride.name === 'string' && typeof ride.duration_seconds === 'number'
   && typeof ride.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(ride.date)) : []);
}

// Each of the rider's cycling rides by id: waiting for analysis, can be retried, needs its FIT file, or which
// recording streams are missing; and how many Strava rides are queued but not imported yet.
export function getRideDataStatus(signal?: AbortSignal): Promise<{rides: Record<string, RideDataStatus>; waiting_to_import: number}> {
 return apiFetch(`${API_BASE}/activities/data-status/`, {signal}).then(response => response.json());
}
