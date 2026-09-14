import {apiFetch, API_BASE} from './index';

export function getPerformanceTrends() {
 return apiFetch(API_BASE + '/performance/trends/').then(r => r.json());
}
