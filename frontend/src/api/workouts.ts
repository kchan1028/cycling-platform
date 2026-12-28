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

export type SavedWorkout = Pick<Workout, 'id' | 'name' | 'workout_type' | 'duration_minutes' | 'target_intensity' | 'notes' | 'from_plan' | 'consent_stamp'> & {
 structure: NonNullable<Workout['structure']> | null;
};

export function getSavedWorkouts(): Promise<SavedWorkout[]> {
 return apiFetch(API_BASE + '/workout-library/').then(response => response.json());
}

export function saveLibraryDraft(draft: Omit<SavedWorkout, 'id'>): Promise<SavedWorkout> {
 return apiFetch(API_BASE + '/workout-library/', {
  method: 'POST',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify(draft),
 }).then(response => response.json());
}

export function saveWorkoutToLibrary(workoutId: number): Promise<SavedWorkout> {
 return apiFetch(`${API_BASE}/workouts/${workoutId}/save-to-library/`, {method: 'POST'}).then(response => response.json());
}

export type WorkoutImportResult = {
 imported: SavedWorkout[];
 skipped: {file: string; reason: string}[];
};

export function importSavedWorkouts(files: FileList): Promise<WorkoutImportResult> {
 const body = new FormData();
 for (const file of Array.from(files)) body.append('files', file);
 return apiFetch(API_BASE + '/saved-workouts/import/', {method: 'POST', body}).then(response => response.json());
}

export type CalendarImportResult = {
 imported_count: number;
 first_date: string | null;
 skipped: {row: number; reason: string}[];
};

export function importCalendar(file: File): Promise<CalendarImportResult> {
 const body = new FormData();
 body.append('file', file);
 return apiFetch(API_BASE + '/calendar/import/', {method: 'POST', body}).then(response => response.json());
}
