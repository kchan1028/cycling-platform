import {apiFetch, API_BASE} from '../api';

// The browser's IANA time zone, e.g. "America/Los_Angeles".
export const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

// Every zone the browser knows, for the Profile picker; falls back to just the browser's own.
export function timeZoneOptions(current: string): string[] {
 const all: string[] = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
 return Array.from(new Set([current, browserTimeZone(), ...all].filter(Boolean))).sort();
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
