import {API_BASE, apiFetch} from './index';

export type DragProblem = 'short' | 'slow' | 'uneven' | 'gaps' | 'lengths' | 'bends' | 'long_stop' | 'no_altitude' | 'hilly' | 'windy' | 'impossible';

export interface DragPair {
 start_seconds: number; end_seconds: number; setup: string | null;
 // m², and the wind along the road in m/s: positive against the rider on the way out.
 cda: number | null; wind_ms: number | null; problem: DragProblem | null;
}
export interface DragPosition {name: string; pairs: number; cda: number; low: number; high: number}
export interface DragComparison {lower: string; higher: string; cda: number; pct: number; status: 'lower' | 'unclear' | 'too_few'}
export interface DragInputs {rider_kg: number | null; bike_kg: number; crr: number}
export interface DragResult {
 saved: boolean; analysis?: string; inputs: DragInputs; pairs: DragPair[]; positions: DragPosition[]; comparisons: DragComparison[];
 rule_confirmed: boolean;
 rule: {min_pass_metres: number; min_speed_kmh: number; max_wind_ms: number; min_pairs: number; change_pct: number};
}
export interface DragTestSummary {
 ride: number; name: string; started_at: string; positions: DragPosition[]; comparisons: DragComparison[];
}
export interface DragTests {tests: DragTestSummary[]; rule_confirmed: boolean}
// What changed: anything left out keeps its saved value. `shown`, the bike details on the
// page, is sent only when nothing was saved for the ride, so an old page can't bring back details removed in another one.
export interface DragEntry {bike_kg?: number; crr?: number; shown?: {bike_kg: number; crr: number}; setups: {start_seconds: number; end_seconds: number; name: string}[]}

const path = (rideId: string) => `${API_BASE}/activities/${rideId}/drag-test/`;

export const getDragTest = (rideId: string, signal?: AbortSignal): Promise<DragResult> =>
 apiFetch(path(rideId), {signal}).then(response => response.json());

export const saveDragTest = (rideId: string, entry: DragEntry): Promise<DragResult> =>
 apiFetch(path(rideId), {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(entry)})
  .then(response => response.json());

export const removeDragTest = (rideId: string): Promise<DragResult> =>
 apiFetch(path(rideId), {method: 'DELETE'}).then(response => response.json());

export const getDragTests = (signal?: AbortSignal): Promise<DragTests> =>
 apiFetch(`${API_BASE}/performance/drag-tests/`, {signal}).then(response => response.json());
