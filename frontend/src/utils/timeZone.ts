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
// Resolves to the rider's stored zone and today's date (YYYY-MM-DD) as the API
// counts it; empty strings if it couldn't be read.
let inFlight: Promise<{timezone: string; today: string}> | null = null;
export function ensureTimeZone(zone = browserTimeZone()): Promise<{timezone: string; today: string}> {
 inFlight ??= apiFetch(`${API_BASE}/account/timezone/default/`, {
  method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({timezone: zone}),
 }).then(r => r.json())
  .then(data => ({timezone: String(data.timezone || ''), today: String(data.today || '')}), () => ({timezone: '', today: ''}))
  .finally(() => { inFlight = null; });
 return inFlight;
}
