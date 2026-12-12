import {apiFetch, API_BASE} from './index';

export type CheckInStatus = 'well' | 'sick' | 'injured';

export interface CheckIn {
 date: string;
 resting_hr: number | null;
 hrv_ms: number | null;
 sleep_hours: number | null;
 soreness: number | null;
 status: CheckInStatus;
 note: string;
}

export type CheckInInput = Omit<CheckIn, 'date'>;

export function getCheckIns(days = 7): Promise<{today: string; check_ins: CheckIn[]}> {
 return apiFetch(`${API_BASE}/check-ins/?days=${days}`).then(r => r.json());
}

export function saveCheckIn(day: string, input: CheckInInput): Promise<CheckIn> {
 return apiFetch(`${API_BASE}/check-ins/${day}/`, {
  method: 'PUT',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify(input),
 }).then(r => r.json());
}
