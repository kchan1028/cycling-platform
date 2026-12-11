import type {WorkoutDeviceInfo} from '../types/types';
import {apiFetch, API_BASE} from './index';

export function getWorkoutDevice(workoutId: number): Promise<WorkoutDeviceInfo> {
 return apiFetch(API_BASE + '/workouts/' + workoutId + '/device/').then(r => r.json());
}

// Downloads a file to this computer. It never sends anything to Garmin/Wahoo.
async function download(url: string, fallbackName: string) {
 const response = await apiFetch(url);
 const disposition = response.headers.get('Content-Disposition') || '';
 const name = /filename="([^"]+)"/.exec(disposition)?.[1] || fallbackName;
 const blobUrl = URL.createObjectURL(await response.blob());
 const a = document.createElement('a');
 a.href = blobUrl;
 a.download = name;
 document.body.appendChild(a);
 a.click();
 a.remove();
 URL.revokeObjectURL(blobUrl);
 return {exported: Number(response.headers.get('X-Exported-Count') || 1), skipped: Number(response.headers.get('X-Skipped-Count') || 0)};
}

export function downloadWorkoutFile(workoutId: number, format: string) {
 return download(`${API_BASE}/export-workout/${workoutId}/?file=${format}`, `workout.${format}`);
}

export function downloadWorkoutsFitZip(start: string, end: string) {
 return download(`${API_BASE}/workouts/export-fit/?start=${start}&end=${end}`, 'workouts.zip');
}

export function downloadTrainingPlanFitZip(groupId: number) {
 return download(`${API_BASE}/training-plans/${groupId}/export-fit/`, 'training_plan.zip');
}

// Garmin Connect (Training API): these do send data to Garmin, unlike the downloads above.
export function getGarminStatus(): Promise<{configured: boolean; connected: boolean; pending_removals: number}> {
 return apiFetch(API_BASE + '/garmin/status/').then(r => r.json());
}

export function connectGarmin(returnTo: string): Promise<{auth_url: string}> {
 return apiFetch(`${API_BASE}/garmin/connect/?return_to=${encodeURIComponent(returnTo)}`).then(r => r.json());
}

export function disconnectGarmin() {
 return apiFetch(API_BASE + '/garmin/disconnect/', {method: 'POST'}).then(r => r.json());
}

export function sendWorkoutToGarmin(workoutId: number): Promise<{status: 'sent'; scheduled_date: string}> {
 return apiFetch(`${API_BASE}/workouts/${workoutId}/garmin/`, {method: 'POST'}).then(r => r.json());
}
