import {apiFetch, API_BASE} from './index';

export function getStravaStatus() {
 return apiFetch(API_BASE + '/strava/status/').then(r => r.json());
}

export function connectStrava() {
 return apiFetch(API_BASE + '/strava/connect/').then(r => r.json());
}

export function syncStrava() {
 return apiFetch(API_BASE + '/strava/sync/', {method: 'POST'}).then(r => r.json());
}

export function disconnectStrava() {
 return apiFetch(API_BASE + '/strava/disconnect/', {method: 'POST'}).then(r => r.json());
}

// `resume` continues an import already under way; it never starts a new one.
export function importStravaHistoryPage(resume: boolean): Promise<{done: boolean; scanned: number; imported: number}> {
 return apiFetch(API_BASE + '/strava/history/', {
  method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({resume}),
 }).then(response => response.json());
}
