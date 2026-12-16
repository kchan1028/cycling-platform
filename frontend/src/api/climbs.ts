import {apiFetch, API_BASE} from './index';

// One ride's time up a climb; start_seconds and end_seconds place it on that ride's timeline.
export interface ClimbEffort {
 id: number; ride_id: number; ride_name: string; date: string; seconds: number;
 avg_power: number | null; watts_per_kg: number | null; vam: number;
 start_seconds: number; end_seconds: number;
}

// A climb with its fastest and latest effort, and the latest against the one before (null with one effort).
export interface Climb {
 id: number; distance_m: number; gain_m: number; avg_grade: number; efforts: number;
 best: ClimbEffort; latest: ClimbEffort;
 change: {seconds: number; avg_power: number | null} | null;
}

// A ride's effort on a climb, as the ride page lists it.
export interface RideClimbEffort {
 climb_id: number; distance_m: number; gain_m: number; avg_grade: number; seconds: number;
 avg_power: number | null; watts_per_kg: number | null; vam: number; start_seconds: number; end_seconds: number;
}

// A coach reads a coached athlete's climbs (read-only); athlete_name is set only then.
const climbsUrl = (athleteId?: string) => athleteId
 ? `${API_BASE}/coach/athletes/${encodeURIComponent(athleteId)}/climbs/` : `${API_BASE}/climbs/`;

export const getClimbs = (signal?: AbortSignal, athleteId?: string): Promise<{climbs: Climb[]; athlete_name?: string}> =>
 apiFetch(climbsUrl(athleteId), {signal}).then(response => response.json());

// Efforts newest first.
export const getClimb = (id: number, signal?: AbortSignal, athleteId?: string):
 Promise<{climb: Climb; efforts: ClimbEffort[]; athlete_name?: string}> =>
 apiFetch(`${climbsUrl(athleteId)}${id}/`, {signal}).then(response => response.json());

// Scans the rider's own ride for climbs if it hasn't been yet; runs in the background of the ride page.
export const scanRideClimbs = (rideId: string, signal?: AbortSignal): Promise<{climb_efforts: RideClimbEffort[]; climbs_pending: boolean}> =>
 apiFetch(`${API_BASE}/activities/${encodeURIComponent(rideId)}/climbs/`, {method: 'POST', signal, background: true})
  .then(response => response.json());
