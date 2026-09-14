import {apiFetch, API_BASE} from './index';

export function getWorkouts() {
 return apiFetch(API_BASE + '/workouts/').then(r => r.json());
}
