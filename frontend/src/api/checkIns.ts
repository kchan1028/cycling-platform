import type {WeightUnit} from '../types/types';
import {apiFetch, API_BASE} from './index';

export type CheckInStatus = 'well' | 'sick' | 'injured';

export interface CheckIn {
 date: string;
 resting_hr: number | null;
 hrv_ms: number | null;
 sleep_hours: number | null;
 soreness: number | null;
 weight_kg: number | null;
 status: CheckInStatus;
 note: string;
 updated_at: string;
}

// expected_updated_at: the version the form loaded (null when the day had no check-in).
// for_today: refuse the save unless the date is still the rider's today (a save from Today's card).
export type CheckInInput = Omit<CheckIn, 'date' | 'updated_at'> & {expected_updated_at: string | null; for_today?: boolean};

export function getCheckIns(days = 7): Promise<{today: string; weight_unit: WeightUnit; check_ins: CheckIn[]}> {
 return apiFetch(`${API_BASE}/check-ins/?days=${days}`).then(r => r.json());
}

export function saveCheckIn(day: string, input: CheckInInput): Promise<CheckIn> {
 return apiFetch(`${API_BASE}/check-ins/${day}/`, {
  method: 'PUT',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify(input),
 }).then(r => r.json());
}
