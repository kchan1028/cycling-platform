import type {CanonicalStructure} from '../types/types';
import {apiFetch, API_BASE} from './index';

export function getCoachedAthletes() {
 return apiFetch(API_BASE + '/coach/athletes/').then(r => r.json());
}

export function addCoachedAthlete(username: string) {
 return apiFetch(API_BASE + '/coach/athletes/', {
  method: 'POST',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify({username}),
 }).then(r => r.json());
}

export function removeCoachedAthlete(athleteId: number) {
 return apiFetch(API_BASE + '/coach/athletes/' + athleteId + '/', {method: 'DELETE'});
}

export function getCoachedAthleteWorkouts(athleteId: number) {
 return apiFetch(API_BASE + '/coach/athletes/' + athleteId + '/workouts/').then(r => r.json());
}

export function assignTrainingPlan(athleteId: number, groupKey: string, weekStart?: string) {
 return apiFetch(API_BASE + '/coach/athletes/' + athleteId + '/assign-plan/', {
  method: 'POST',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify({group_key: groupKey, ...(weekStart ? {week_start: weekStart} : {})}),
 }).then(r => r.json());
}

export function getCoachTemplates() {
 return apiFetch(API_BASE + '/coach/templates/').then(r => r.json());
}

export interface NewTemplateItem {
 day_offset: number;
 title: string;
 workout_type: string;
 duration_minutes: number;
 target_intensity: number;
 notes?: string;
 structure?: CanonicalStructure | null;
}

export function createCoachTemplate(name: string, description: string, items: NewTemplateItem[]) {
 return apiFetch(API_BASE + '/coach/templates/', {
  method: 'POST',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify({name, description, items}),
 }).then(r => r.json());
}

export function deleteCoachTemplate(groupId: number) {
 return apiFetch(API_BASE + '/coach/templates/' + groupId + '/', {method: 'DELETE'});
}

export function publishDraftPlan(athleteId: number) {
 return apiFetch(API_BASE + '/coach/athletes/' + athleteId + '/publish-drafts/', {method: 'POST'}).then(r => r.json());
}

export function deleteDraftWorkout(athleteId: number, workoutId: number) {
 return apiFetch(API_BASE + '/coach/athletes/' + athleteId + '/workouts/' + workoutId + '/', {method: 'DELETE'});
}

// Coach side: invitations athletes haven't accepted yet (name only).
export function getCoachInvitations(): Promise<{id: number; athlete_id: number; name: string}[]> {
 return apiFetch(API_BASE + '/coach/invitations/').then(r => r.json());
}

// Athlete side: coach invitations and current coaches.
export interface CoachLink {id: number; coach_name: string; coach_username: string}
export function getMyCoaches(): Promise<{invitations: CoachLink[]; coaches: CoachLink[]}> {
 return apiFetch(API_BASE + '/my-coaches/').then(r => r.json());
}
export function acceptCoachInvitation(linkId: number) {
 return apiFetch(API_BASE + '/my-coaches/' + linkId + '/', {method: 'POST'}).then(r => r.json());
}
// Declines a pending invitation or removes an existing coach.
export function removeCoachLink(linkId: number) {
 return apiFetch(API_BASE + '/my-coaches/' + linkId + '/', {method: 'DELETE'});
}
