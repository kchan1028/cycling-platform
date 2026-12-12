import {apiFetch, API_BASE} from '../api';

// The browser's IANA time zone, e.g. "America/Los_Angeles".
export const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

// Every zone Profile can save: exactly the server's list, which it validates against.
export function timeZoneOptions(): Promise<string[]> {
 return apiFetch(`${API_BASE}/account/timezones/`).then(r => r.json());
}

// Stores a zone (the browser's by default) if the rider has none yet. The server
// only fills an empty zone, so a choice made in Profile always wins; it's safe to
// call any number of times, so nothing is cached and each signed-in rider gets
// their own answer. Resolves to the stored zone and today's date (YYYY-MM-DD) as
// the API counts it; empty strings if it couldn't be read.
export function ensureTimeZone(zone = browserTimeZone()): Promise<{timezone: string; today: string}> {
 return apiFetch(`${API_BASE}/account/timezone/default/`, {
  method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({timezone: zone}),
 }).then(r => r.json())
  .then(data => ({timezone: String(data.timezone || ''), today: String(data.today || '')}), () => ({timezone: '', today: ''}));
}
