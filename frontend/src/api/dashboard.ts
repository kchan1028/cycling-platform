import {apiFetch, API_BASE} from './index';

export function getDashboard() {
 return apiFetch(API_BASE + '/dashboard/').then(r => r.json());
}

export function getActivities() {
 return apiFetch(API_BASE + '/activities/').then(r => r.json());
}

// Imports a recorded ride (.FIT activity file). 201 = imported, 200 = already on file.
export function uploadFitActivity(file: File): Promise<{status: 'imported' | 'duplicate'; activity: {name: string; started_at: string}}> {
 const body = new FormData();
 body.append('file', file);
 return apiFetch(API_BASE + '/fit/upload/', {method: 'POST', body}).then(r => r.json());
}
