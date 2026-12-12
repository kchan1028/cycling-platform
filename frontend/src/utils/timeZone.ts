// The browser's IANA time zone, e.g. "America/Los_Angeles".
export const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

// Every zone the browser knows, for the Profile picker; falls back to just the browser's own.
export function timeZoneOptions(current: string): string[] {
 const all: string[] = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
 return Array.from(new Set([current, browserTimeZone(), ...all].filter(Boolean))).sort();
}
