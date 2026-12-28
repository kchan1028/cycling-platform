import type {WorkoutDeviceInfo} from '../types/types';
import {apiFetch, API_BASE} from './index';
import {withOffered, type Provider} from '../components/providers';

export function getWorkoutDevice(workoutId: number): Promise<WorkoutDeviceInfo> {
 return apiFetch(API_BASE + '/workouts/' + workoutId + '/device/').then(r => r.json()).then(info => withOffered(info));
}

// Downloads a file to this computer. It never sends anything to Garmin/Wahoo.
export async function download(url: string, fallbackName: string) {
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

// Fired on window after a Garmin or Wahoo connection is removed in place.
// Connecting goes through an OAuth redirect, so the app reloads anyway.
export const DEVICE_CONNECTION_CHANGED = 'surgeiq:device-connection-changed';

// Direct sync (Garmin Connect, Wahoo): these do send data to the provider, unlike the downloads above.
export function getProviderStatus(provider: Provider): Promise<{configured: boolean; connected: boolean; pending_removals?: number}> {
 return apiFetch(`${API_BASE}/${provider}/status/`).then(r => r.json());
}

export function connectProvider(provider: Provider, returnTo: string): Promise<{auth_url: string}> {
 return apiFetch(`${API_BASE}/${provider}/connect/?return_to=${encodeURIComponent(returnTo)}`).then(r => r.json());
}

export function disconnectProvider(provider: Provider) {
 return apiFetch(`${API_BASE}/${provider}/disconnect/`, {method: 'POST'}).then(r => r.json());
}

export function sendWorkoutToProvider(provider: Provider, workoutId: number): Promise<{status: 'sent'; scheduled_date: string}> {
 return apiFetch(`${API_BASE}/workouts/${workoutId}/${provider}/`, {method: 'POST'}).then(r => r.json());
}

export function importWahooRides(): Promise<{imported: number; duplicates: number}> {
 return apiFetch(`${API_BASE}/wahoo/sync/`, {method:'POST'}).then(response => response.json());
}

// The rider's earlier sessions of a planned workout: the RPE they gave each and their form going in.
export interface SessionHistory {with_form: boolean; sessions: {date: string; ride_id: number; ride: string; rpe: number | null; form: number | null}[]}

export function getWorkoutHistory(workoutId: number): Promise<SessionHistory> {
 return apiFetch(API_BASE + '/workouts/' + workoutId + '/history/').then(r => r.json()).then((reply: SessionHistory) => {
  if (!reply || !Array.isArray(reply.sessions)) throw new Error('The server sent an unexpected reply.');
  return reply;
 });
}
