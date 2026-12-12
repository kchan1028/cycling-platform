import {apiFetch, API_BASE} from './index';

export function getDashboard() {
 return apiFetch(API_BASE + '/dashboard/').then(r => r.json());
}

export function getActivities() {
 return apiFetch(API_BASE + '/activities/').then(r => r.json());
}

// Imports a recorded ride (.FIT activity file). 201 = imported, 200 = a ride
// already on file looks like the same one; force imports it anyway.
export function uploadFitActivity(file: File, force = false): Promise<{status: 'imported' | 'duplicate'; reason?: 'same_file' | 'probable'; activity: {name: string; started_at: string}}> {
 const body = new FormData();
 body.append('file', file);
 if (force) body.append('force', 'true');
 return apiFetch(API_BASE + '/fit/upload/', {method: 'POST', body}).then(r => r.json());
}

export function saveTimeZone(athleteId: number, timezone: string) {
 return apiFetch(`${API_BASE}/athletes/${athleteId}/`, {
  method: 'PATCH', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({timezone}),
 });
}
