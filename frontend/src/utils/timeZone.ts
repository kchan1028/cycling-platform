import {apiFetch, API_BASE} from '../api';

// The browser's IANA time zone, e.g. "America/Los_Angeles".
export const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

// Every zone Profile can save, from the server (the same list it validates against),
// with the saved and browser zones first in line if they're somehow missing.
export async function timeZoneOptions(current: string): Promise<string[]> {
 const zones: string[] = await apiFetch(`${API_BASE}/account/timezones/`).then(r => r.json());
 return Array.from(new Set([...zones, current, browserTimeZone()].filter(Boolean))).sort();
}

// Once per session: store the browser's zone if the rider has none yet. The
// server only fills an empty zone, so a choice made in Profile always wins.
// Pages whose dates depend on it (Challenges) wait for this first.
let ensured: Promise<void> | null = null;
export function ensureTimeZone(): Promise<void> {
 ensured ??= apiFetch(`${API_BASE}/account/timezone/default/`, {
  method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({timezone: browserTimeZone()}),
 }).then(() => undefined).catch(() => { ensured = null; });
 return ensured;
}
