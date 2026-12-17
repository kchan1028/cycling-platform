import {apiFetch, API_BASE} from './index';
import type {SessionAction} from './trainingWeek';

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

// What happened when the changes were saved: Garmin per edited session, queued removals, and Wahoo copies to resend.
export interface SavedChanges {
 saved: number;
 garmin_sync: Record<string, string>;
 garmin_removal: string;
 wahoo_removal: string;
 wahoo_resend: number;
}

// Saves the previewed changes together; refused (409) when the plan changed since the preview.
export function savePlanChanges(changes: PlanEdit[], planToken: string): Promise<SavedChanges> {
 return apiFetch(API_BASE + '/plan-preview/save/', {
  method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({changes, plan_token: planToken}),
 }).then(r => r.json());
}
