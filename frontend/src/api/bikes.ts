import {apiFetch, API_BASE} from './index';

export type PartKind = 'chain' | 'cassette' | 'chainring' | 'front_tyre' | 'rear_tyre' | 'brake_pads' | 'other';
export const PART_KINDS: {value: PartKind; label: string}[] = [
 {value: 'chain', label: 'Chain'}, {value: 'cassette', label: 'Cassette'}, {value: 'chainring', label: 'Chainring'},
 {value: 'front_tyre', label: 'Front tyre'}, {value: 'rear_tyre', label: 'Rear tyre'}, {value: 'brake_pads', label: 'Brake pads'},
 {value: 'other', label: 'Other'},
];

// A part's wear from the rides on its bike since it was fitted (to its replacement, or today).
export interface BikePart {
 id: number; kind: PartKind; name: string; installed_on: string; removed_on: string | null;
 limit_km: number | null; limit_hours: number | null; used_km: number; used_hours: number;
 status: 'ok' | 'near' | 'over' | 'no_limit' | 'replaced';
}

export interface Bike {
 id: number; name: string; strava_gear_id: string; is_default: boolean; retired: boolean;
 km: number; hours: number; rides: number; parts: BikePart[]; replaced: BikePart[];
}

export interface StravaGear {gear_id: string; rides: number; linked_bike: number | null}
export interface NewPart {kind: PartKind; name: string; installed_on: string; limit_km: number | null; limit_hours: number | null}

const BASE = `${API_BASE}/bikes/`;
const send = (method: string, body?: unknown): RequestInit => body === undefined ? {method}
 : {method, headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)};

// A reply without a bike list is refused, so the panel never shows bikes made of missing values.
async function asBikes(response: Response): Promise<Bike[]> {
 const reply = await response.json() as {bikes?: Bike[]};
 if (!reply || !Array.isArray(reply.bikes)) throw new Error('The server sent an unexpected reply.');
 return reply.bikes;
}

export interface BikeServiceReminder {
 part_id: number; bike: string; part: string; path: string;
 limits: {metric: 'km' | 'hours'; used: number; limit: number; status: 'near' | 'over'}[];
}

export async function getBikeServiceReminders(): Promise<BikeServiceReminder[]> {
 const response = await apiFetch(`${BASE}service-reminders/`, {background: true});
 const reply = await response.json() as {reminders?: BikeServiceReminder[]};
 if (!reply || !Array.isArray(reply.reminders)) throw new Error('The server sent an unexpected reply.');
 return reply.reminders;
}

export const getBikes = () => apiFetch(BASE).then(asBikes);
export const addBike = (bike: {name: string; strava_gear_id?: string}) => apiFetch(BASE, send('POST', bike)).then(asBikes);
export const updateBike = (id: number, changes: Partial<Pick<Bike, 'name' | 'strava_gear_id' | 'is_default' | 'retired'>>) =>
 apiFetch(`${BASE}${id}/`, send('PATCH', changes)).then(asBikes);
export const removeBike = (id: number) => apiFetch(`${BASE}${id}/`, send('DELETE')).then(asBikes);
export const addPart = (bikeId: number, part: NewPart) => apiFetch(`${BASE}${bikeId}/parts/`, send('POST', part)).then(asBikes);
export const updatePartLimits = (bikeId: number, partId: number, limits: Pick<BikePart, 'limit_km' | 'limit_hours'>) =>
 apiFetch(`${BASE}${bikeId}/parts/${partId}/`, send('PATCH', limits)).then(asBikes);
export const removePart = (bikeId: number, partId: number) => apiFetch(`${BASE}${bikeId}/parts/${partId}/`, send('DELETE')).then(asBikes);
// The part was replaced on `on` (today when not given): a new one with the same limits starts counting.
export const replacePart = (bikeId: number, partId: number, on?: string) =>
 apiFetch(`${BASE}${bikeId}/parts/${partId}/replace/`, send('POST', on ? {on} : {})).then(asBikes);

export function getStravaGear(): Promise<StravaGear[]> {
 return apiFetch(`${BASE}strava-gear/`).then(r => r.json()).then((reply: {gear?: StravaGear[]}) => {
  if (!reply || !Array.isArray(reply.gear)) throw new Error('The server sent an unexpected reply.');
  return reply.gear;
 });
}

// The bike this ride was on; null: by its Strava gear, else the default bike.
export function setRideBike(rideId: number | string, bike: number | null): Promise<{bike: number | null}> {
 return apiFetch(`${API_BASE}/activities/${encodeURIComponent(String(rideId))}/bike/`, send('PUT', {bike})).then(r => r.json());
}
