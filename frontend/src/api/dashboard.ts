import {apiFetch, API_BASE} from './index';

export function getDashboard() {
 return apiFetch(API_BASE + '/dashboard/').then(r => r.json());
}

export function getActivities() {
 return apiFetch(API_BASE + '/activities/').then(r => r.json());
}
