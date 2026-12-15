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

export const getClimbs = (signal?: AbortSignal): Promise<{climbs: Climb[]}> =>
 apiFetch(`${API_BASE}/climbs/`, {signal}).then(response => response.json());

// Efforts newest first.
export const getClimb = (id: number, signal?: AbortSignal): Promise<{climb: Climb; efforts: ClimbEffort[]}> =>
 apiFetch(`${API_BASE}/climbs/${id}/`, {signal}).then(response => response.json());
