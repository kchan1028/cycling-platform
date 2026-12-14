import type {PlanPreferences, SeasonPlan, TrainingWeekResponse} from '../types/types';
import {apiFetch, API_BASE} from './index';

const json = (body: unknown): RequestInit => ({method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});

export function getTrainingWeek(start?: string): Promise<TrainingWeekResponse> {
 return apiFetch(API_BASE + '/training-week/' + (start ? `?start=${start}` : '')).then(r => r.json());
}

// Builds the week from the Strava data already stored for this account.
// raceDate ('' clears it) is saved as the profile's target race date; ftp
// (null goes back to Strava's) as the rider's own FTP.
export function generateTrainingWeek(start: string, preferences?: PlanPreferences, raceDate?: string,
 ftp?: number | null): Promise<TrainingWeekResponse> {
 return apiFetch(API_BASE + '/training-week/generate/', json({
  start, ...(preferences ? {preferences} : {}), ...(raceDate !== undefined ? {race_date: raceDate} : {}),
  ...(ftp !== undefined ? {ftp} : {}),
 })).then(r => r.json());
}

export type SessionAction = 'move' | 'duration' | 'intensity' | 'reps' | 'replace' | 'rest' | 'delete';

// The backend rebuilds the structured workout, so exports follow the edit.
export function adjustSession(id: number, action: SessionAction, value?: string | number): Promise<TrainingWeekResponse> {
 return apiFetch(`${API_BASE}/training-week/sessions/${id}/`, json({action, value})).then(r => r.json());
}

// A ready-made swap for a planned session that keeps its purpose, with the week's planned load before and after.
export interface SessionSwap {kind: 'shorter' | 'easier' | 'moved'; action: SessionAction; value: string | number; title: string;
 minutes: number; detail: string; week_load_before: number; week_load_after: number;
 // What the swap was worked out from; applying it sends this back, so a changed session refuses it.
 revision: string}

export function getSessionSwaps(id: number): Promise<SessionSwap[]> {
 return apiFetch(`${API_BASE}/training-week/sessions/${id}/swaps/`).then(r => r.json()).then((reply: {swaps?: SessionSwap[]}) => {
  if (!reply || !Array.isArray(reply.swaps)) throw new Error('The server sent an unexpected reply.');
  return reply.swaps;
 });
}

// Applies a swap as previewed; the server works the swaps out again and refuses (409) one that no longer fits.
export function applySessionSwap(id: number, swap: SessionSwap): Promise<TrainingWeekResponse> {
 return apiFetch(`${API_BASE}/training-week/sessions/${id}/swaps/`, json({revision: swap.revision})).then(r => r.json());
}

// Applies the chosen suggested changes; the server recomputes them first and
// skips any that no longer apply.
export function applySuggestions(start: string, keys: string[]): Promise<TrainingWeekResponse & {applied: string[]; skipped: string[]}> {
 return apiFetch(API_BASE + '/training-week/suggestions/apply/', json({start, keys})).then(r => r.json());
}

// Saves the rider's This Week FTP (as from an FTP test) without rebuilding the week.
export function setPlanFtp(start: string, ftp: number): Promise<TrainingWeekResponse> {
 return apiFetch(API_BASE + '/training-week/ftp/', json({start, ftp})).then(r => r.json());
}

// A coached athlete sends the FTP this week's ridden test points to to their coach for approval.
export function proposePlanFtp(start: string): Promise<TrainingWeekResponse> {
 return apiFetch(API_BASE + '/training-week/ftp/propose/', json({start})).then(r => r.json());
}

// Takes the FTP the rider's rides point to (sent to their coach when they have one). `revision` is the
// suggestion the rider saw; the server refuses it if the suggestion has changed since.
export function acceptFtpSuggestion(start: string, revision: string): Promise<TrainingWeekResponse> {
 return apiFetch(API_BASE + '/training-week/ftp/suggestion/', json({start, revision})).then(r => r.json());
}

// Every week from this one to the goal race: block, target, planned time and load, races, camps and tests.
export function getSeasonPlan(): Promise<SeasonPlan> {
 return apiFetch(API_BASE + '/season-plan/').then(r => r.json());
}
