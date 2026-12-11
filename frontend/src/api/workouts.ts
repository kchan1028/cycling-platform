import type {Workout} from '../types/types';
import {apiFetch, API_BASE} from './index';

export function getWorkouts() {
 return apiFetch(API_BASE + '/workouts/').then(r => r.json());
}

export function setRideWorkoutMatch(rideId: number, workoutId: number | null): Promise<Workout[]> {
 return apiFetch(`${API_BASE}/activities/${rideId}/workout-match/`, {
  method: 'PUT',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify({workout_id: workoutId}),
 }).then(response => response.json());
}
