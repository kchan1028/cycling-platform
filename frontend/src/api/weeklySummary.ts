import {apiFetch, API_BASE} from './index';
import type {GoalMetric} from './goals';

export type KeySessionStatus = 'done' | 'marked_done' | 'missed';

export interface WeeklySummary {
 week_start: string;
 week_end: string;
 planned_minutes: number;
 ridden_minutes: number;
 rides: number;
 planned_load: number;
 done_load: number;
 fitness: {start: number; end: number; change: number} | null;
 key_sessions: {workout_id: number; name: string; date: string; status: KeySessionStatus; ride_id: number | null}[];
 new_bests: {seconds: number; watts: number; previous_watts: number | null; ride_id: number; ride_name: string; ride_date: string}[];
 goal: {metric: GoalMetric; target: number; target_date: string; status: string; current: number | null} | null;
 unanalysed_rides?: number;
 next_key_sessions: {workout_id: number; name: string; date: string; minutes: number}[];
}

export interface WeeklySummarySettings {
 today: boolean;
 email: boolean;
 email_verified: boolean;
 health_consent: boolean;
 latest: WeeklySummary | null;
}

const url = `${API_BASE}/weekly-summary/`;

export async function getWeeklySummary(): Promise<WeeklySummarySettings> {
 return (await apiFetch(url)).json();
}

export async function setWeeklySummary(choice: 'today' | 'email', enabled: boolean): Promise<WeeklySummarySettings> {
 const response = await apiFetch(url, {method: 'PATCH', headers: {'Content-Type': 'application/json'},
  body: JSON.stringify({[choice]: enabled})});
 return response.json();
}
