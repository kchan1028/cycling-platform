import {apiFetch, API_BASE} from './index';
import type {Workout} from '../types/types';

export type BlockMode = 'move' | 'copy';

export interface BlockRequest {mode: BlockMode; start: string; end: string; new_start: string}

export interface BlockSession {id: number; date: string; name: string; workout_type: string; duration_minutes: number; is_draft: boolean}

export interface BlockPlacement extends BlockSession {
 new_date: string;
 existing: BlockSession[];
 conflict: {reason: 'blocked' | 'too_long'; limit_minutes?: number; day_minutes?: number} | null;
}

export interface BlockPreview extends BlockRequest {
 shift_days: number;
 placements: BlockPlacement[];
 skipped: (BlockSession & {reason: 'completed' | 'ride_linked'})[];
 preview_token: string;
}

export interface BlockResult {
 mode: BlockMode;
 workouts: Workout[];
 skipped: BlockPreview['skipped'];
 garmin_sync: Record<string, string>;
 wahoo_resend: number;
}

// The rider's own calendar, or a coached athlete's for their active coach.
function base(athleteId?: number) {
 return athleteId ? `${API_BASE}/coach/athletes/${athleteId}/workout-blocks/` : `${API_BASE}/workout-blocks/`;
}

function post<T>(url: string, body: object): Promise<T> {
 return apiFetch(url, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)})
  .then(r => r.json());
}

export function previewWorkoutBlock(request: BlockRequest, athleteId?: number): Promise<BlockPreview> {
 return post(base(athleteId) + 'preview/', request);
}

export function applyWorkoutBlock(preview: BlockPreview, athleteId?: number): Promise<BlockResult> {
 const {mode, start, end, new_start, preview_token} = preview;
 return post(base(athleteId), {mode, start, end, new_start, preview_token});
}
