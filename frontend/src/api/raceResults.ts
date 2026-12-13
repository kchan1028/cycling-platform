import {apiFetch, API_BASE} from './index';

export interface RaceEffort {
 seconds: number;
 watts: number;
 // The rider's best at this duration in the 90 days before the race, and the race effort as a share of it.
 usual_best: number | null;
 percent: number | null;
}

export interface RaceResultData {
 event_id: number;
 athlete_id: number;
 started: boolean;
 can_record: boolean;
 result: {position: number | null; field_size: number | null; note: string};
 // Null before the race starts, or for a coach without the rider's health-data consent.
 review: {rides: {id: number; name: string; date: string; minutes: number; normalized_power: number | null; coach_page: boolean; efforts: RaceEffort[]}[]} | null;
}

export function getRaceResult(eventId: number): Promise<RaceResultData> {
 return apiFetch(`${API_BASE}/events/${eventId}/result/`).then(r => r.json());
}

export function saveRaceResult(eventId: number, input: {position: number | null; field_size: number | null; note: string}): Promise<RaceResultData> {
 return apiFetch(`${API_BASE}/events/${eventId}/result/`, {
  method: 'PUT',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify(input),
 }).then(r => r.json());
}
