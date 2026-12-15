import {apiFetch, API_BASE} from './index';

// One record of a ride as the duplicate review compares them: where it came from, when, how long and how far.
export interface RideRecord {
 id: number; name: string; source: string; started_at: string; duration_seconds: number;
 distance_km: number | null; avg_power: number | null; training_load: number | null;
}

export interface DuplicateReview {
 probable: {rides: [RideRecord, RideRecord]}[];    // to decide
 confirmed: {kept: RideRecord; duplicate: RideRecord}[];   // counted once, through `kept`
 separate: {rides: [RideRecord, RideRecord]}[];    // marked as different rides
}

const URL = `${API_BASE}/activities/`;
const send = (method: string, body: unknown): RequestInit => ({method, headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});

// A reply without the three lists is refused, so the panel never shows pairs made of missing values.
function asReview(reply: unknown): DuplicateReview {
 const data = reply as DuplicateReview | null;
 if (!data || !Array.isArray(data.probable) || !Array.isArray(data.confirmed) || !Array.isArray(data.separate)) {
  throw new Error('The server sent an unexpected reply.');
 }
 return data;
}

export function getDuplicateReview(): Promise<DuplicateReview> {
 return apiFetch(`${URL}duplicates/`).then(r => r.json()).then(asReview);
}

// `duplicate` is the same ride as `kept`, which represents it: the ride counts once.
export function confirmDuplicate(duplicate: number, kept: number): Promise<DuplicateReview> {
 return apiFetch(`${URL}${duplicate}/duplicate-of/`, send('PUT', {kept})).then(r => r.json()).then(asReview);
}

export function undoDuplicate(duplicate: number): Promise<DuplicateReview> {
 return apiFetch(`${URL}${duplicate}/duplicate-of/`, {method: 'DELETE'}).then(r => r.json()).then(asReview);
}

// separate=false undoes "these are different rides".
export function markSeparate(ride: number, other: number, separate = true): Promise<DuplicateReview> {
 return apiFetch(`${URL}${ride}/separate-from/`, send(separate ? 'PUT' : 'DELETE', {other})).then(r => r.json()).then(asReview);
}
