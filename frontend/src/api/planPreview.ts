import {apiFetch, API_BASE} from './index';
import {adjustSession, type SessionAction} from './trainingWeek';

export type PlanEditAction = 'move' | 'skip' | 'shorten';

// One change the rider is trying: move to `date`, skip, or shorten with one of the session's `shorten` options.
export interface PlanEdit {workout_id: number; action: PlanEditAction; date?: string; option?: string}

export interface ShortenOption {key: string; minutes: number; load: number | null}

export interface PreviewSession {
 id: number; date: string; name: string; workout_type: string; minutes: number;
 load: number | null;   // null: no load estimate
 generated: boolean;
 shorten: ShortenOption[];
}

// Which existing edit saves the change: the weekly plan's session edit, the calendar's workout edit, or removal.
export type PlanEditApply =
 | {kind: 'session'; action: SessionAction; value: string | number}
 | {kind: 'workout'; fields: {scheduled_date?: string; duration_minutes?: number}}
 | {kind: 'remove'};

export interface PreviewChange {
 workout_id: number; action: PlanEditAction; name: string; date: string; minutes: number; load: number | null;
 new_date?: string; new_minutes?: number; new_load?: number | null;
 devices: {garmin: boolean; wahoo: boolean};
 apply: PlanEditApply;
 conflict: {reason: 'blocked' | 'too_long'; limit_minutes?: number; day_minutes?: number} | null;
}

export interface LoadState {fitness: number; fatigue: number; form: number}

export interface PreviewWeek {
 start: string; end: string; planned_load: number;
 fitness: number | null; fatigue: number | null; form: number | null;
 ramp: number | null; steep: boolean;
}

export interface Projection {planned_load: number; start: LoadState | null; end: LoadState | null; weeks: PreviewWeek[]}

export interface PlanPreview {
 start: string; end: string;
 history: boolean;   // false: no recorded rides to project fitness from
 sessions: PreviewSession[];
 changes: PreviewChange[];
 saved: Projection;
 proposed: Projection;
 plan_token: string;
}

export function previewPlanChanges(changes: PlanEdit[], signal?: AbortSignal): Promise<PlanPreview> {
 return apiFetch(API_BASE + '/plan-preview/', {
  method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({changes}), signal,
 }).then(r => r.json());
}

// What happened on the bike computers when one change was saved.
export interface AppliedChange {garmin_sync?: string; wahoo_sync?: string}

// Saves one previewed change through the edit it names.
export async function applyPlanChange(change: PreviewChange): Promise<AppliedChange> {
 const url = `${API_BASE}/workouts/${change.workout_id}/`;
 const {apply} = change;
 if (apply.kind === 'remove') return apiFetch(url, {method: 'DELETE'}).then(r => r.json());
 if (apply.kind === 'workout') {
  return apiFetch(url, {method: 'PATCH', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(apply.fields)})
   .then(r => r.json());
 }
 await adjustSession(change.workout_id, apply.action, apply.value);   // syncs Garmin itself
 return {};
}
