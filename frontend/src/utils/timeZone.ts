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
// Resolves to the rider's stored zone ('' if it couldn't be read).
let inFlight: Promise<string> | null = null;
export function ensureTimeZone(): Promise<string> {
 inFlight ??= apiFetch(`${API_BASE}/account/timezone/default/`, {
  method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({timezone: browserTimeZone()}),
 }).then(r => r.json()).then(data => String(data.timezone || ''), () => '').finally(() => { inFlight = null; });
 return inFlight;
}

// Today's date (YYYY-MM-DD) in a time zone; UTC when none is stored, as on the server.
export function todayIn(zone: string): string {
 return new Intl.DateTimeFormat('en-CA', {timeZone: zone || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date());
}
