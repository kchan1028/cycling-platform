import {apiFetch, API_BASE} from './index';

export function getPerformance() {
 return apiFetch(API_BASE + '/performance/').then(r => r.json());
}
