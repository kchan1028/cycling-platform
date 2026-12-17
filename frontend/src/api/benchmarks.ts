import {apiFetch, API_BASE} from './index';

export type BenchmarkKind = 'climb' | 'route' | 'interval';

// A climb (key: its id; name empty, described by its distance, gain and grade), a route name the rider gave
// repeat rides, or a saved interval name. latest is the date of the newest attempt.
export interface BenchmarkOption {
 kind: BenchmarkKind; key: string; name: string; attempts: number; latest: string;
 distance_m?: number; gain_m?: number; avg_grade?: number;
}

// One attempt. A null value was not recorded; the flags say why or what changes the comparison.
export interface BenchmarkAttempt {
 id: string; ride_id: number; ride_name: string; date: string; seconds: number;
 avg_power: number | null; watts_per_kg: number | null; avg_hr: number | null; efficiency_factor: number | null;
 indoor: boolean; partial: boolean; estimated_power: boolean; no_weight: boolean;
 // A climb effort saved before heart rate was read: waiting for its ride's next scan, or its ride can't be read again.
 hr_unread: 'pending' | 'unavailable' | null;
}

export interface BenchmarkProgress {
 benchmark: Omit<BenchmarkOption, 'attempts' | 'latest'> & {ef_power: 'normalized' | 'average'; weight_confirmed: boolean};
 attempts: BenchmarkAttempt[];   // oldest first
 best_id: string | null;
 latest_id: string;
}

export const getBenchmarks = (signal?: AbortSignal): Promise<{benchmarks: BenchmarkOption[]}> =>
 apiFetch(`${API_BASE}/benchmarks/`, {signal}).then(response => response.json());

export const getBenchmarkProgress = (kind: BenchmarkKind, key: string, signal?: AbortSignal): Promise<BenchmarkProgress> =>
 apiFetch(`${API_BASE}/benchmarks/${kind}/?key=${encodeURIComponent(key)}`, {signal}).then(response => response.json());
