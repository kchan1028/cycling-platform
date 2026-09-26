import {apiFetch, API_BASE} from './index';
import type {NewTemplateItem} from './coach';

// An athlete's own multi-day training plan templates: the built-in catalog
// plus any plan they've authored themselves, distinct from a coach's own
// /coach/templates/ (which a coach assigns onto a coached athlete's
// calendar rather than their own).
export function getMyTrainingPlans() {
 return apiFetch(API_BASE + '/training-plans/').then(r => r.json());
}

export function createTrainingPlan(name: string, description: string, items: NewTemplateItem[]) {
 return apiFetch(API_BASE + '/training-plans/', {
  method: 'POST',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify({name, description, items}),
 }).then(r => r.json());
}

export function deleteTrainingPlan(groupId: number) {
 return apiFetch(API_BASE + '/training-plans/' + groupId + '/', {method: 'DELETE'});
}
