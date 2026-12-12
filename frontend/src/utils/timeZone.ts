import {apiFetch, API_BASE} from '../api';

// The browser's IANA time zone, e.g. "America/Los_Angeles".
export const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

// Every zone Profile can save: exactly the server's list, which it validates against.
export function timeZoneOptions(): Promise<string[]> {
 return apiFetch(`${API_BASE}/account/timezones/`).then(r => r.json());
}

// Stores the browser's zone if the rider has none yet. The server only fills an
// empty zone, so a choice made in Profile always wins. Only a request already in
// flight is shared (never a finished one), so another rider signing in on the
// same page gets their own. Pages whose dates depend on it (Challenges) wait for this.
let inFlight: Promise<void> | null = null;
export function ensureTimeZone(): Promise<void> {
 inFlight ??= apiFetch(`${API_BASE}/account/timezone/default/`, {
  method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({timezone: browserTimeZone()}),
 }).then(() => undefined, () => undefined).finally(() => { inFlight = null; });
 return inFlight;
}
