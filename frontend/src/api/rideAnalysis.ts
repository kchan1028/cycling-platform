import type {CanonicalStep} from '../types/types';
import {apiFetch, API_BASE} from './index';

export type RecordedAverage = {average: number; samples: number};
export type RideInterval = {
 step: CanonicalStep;
 start_seconds: number;
 actual: Record<'power' | 'heart_rate' | 'cadence', RecordedAverage | null>;
};

export async function analyzeRide(rideId: number, workoutId: number, source: 'strava' | File): Promise<RideInterval[]> {
 const body = new FormData();
 if (source === 'strava') body.append('source', source);
 else body.append('file', source);
 const response = await apiFetch(`${API_BASE}/activities/${rideId}/interval-analysis/`, {method: 'POST', body});
 const result: {workout_id: number; intervals: RideInterval[]} = await response.json();
 if (result.workout_id !== workoutId) throw new Error('The workout match changed. Reopen the ride and try again.');
 return result.intervals;
}
