// What the signed-in app sends with an error report (README, "Monitoring"): the error's type, the stack trace, and
// the page's path with token-like parts taken out. Error messages, request headers, users, breadcrumbs (earlier
// clicks, requests and console lines) and extra data are dropped, so no
// ride data, message, health check-in or Strava, Wahoo or Garmin token leaves the browser. Mirrors the backend's
// core/error_reporting.py.

// The SDK's event, loosely typed: only the fields below are read.
export type ErrorReport = Record<string, any>;

const FILTERED = '[Filtered]';
const KEPT_FIELDS = new Set(['event_id', 'timestamp', 'level', 'platform', 'logger', 'transaction', 'release',
 'environment', 'dist', 'sdk', 'exception', 'fingerprint', 'tags', 'contexts', 'type']);
const KEPT_CONTEXTS = new Set(['runtime', 'os', 'trace', 'device', 'browser', 'app']);
// Stack frame fields kept: where the code is, never what it held or its source lines.
const KEPT_FRAME_FIELDS = new Set(['function', 'module', 'lineno', 'colno', 'in_app', 'filename', 'abs_path', 'platform']);

const URL_QUERY = /(\b[a-z][a-z0-9+.-]*:\/\/[^\s?#'"<>]*)[?#][^\s'"<>]*/gi;
const BEARER = /\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const SECRET_PAIR = /\b([a-z_]*(?:token|secret|password|passwd|key|signature|session|csrf|cookie)[a-z_]*)(["']?\s*[=:]\s*["']?)[^\s"'&,;}]+/gi;
// Share links and calendar feeds carry their secret in the path, whatever its characters.
const SECRET_PATH = /(\/(?:s|shared|calendar)\/)[^/\s?#'"<>]+/g;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// Long random-looking strings (tokens, share slugs): letters and digits together, 24 characters or more.
const LONG_TOKEN = /\b(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{24,}\b/g;

export function redact(text: unknown): unknown {
 if (typeof text !== 'string') return text;
 return text
  .replace(URL_QUERY, `$1?${FILTERED}`)
  .replace(SECRET_PATH, `$1${FILTERED}`)
  .replace(BEARER, `$1 ${FILTERED}`)
  .replace(SECRET_PAIR, `$1$2${FILTERED}`)
  .replace(EMAIL, FILTERED)
  .replace(LONG_TOKEN, FILTERED);
}

// The page's address without its query, hash, or any token-like part of the path.
export function pagePath(url: string): string {
 try {
  const {origin, pathname} = new URL(url);
  return origin + String(redact(pathname));
 } catch {
  return FILTERED;
 }
}

// Sentry's beforeSend: a copy of the event cut down to KEPT_FIELDS, with messages redacted.
export function scrubEvent(event: ErrorReport): ErrorReport {
 const clean: ErrorReport = Object.fromEntries(Object.entries(event).filter(([key]) => KEPT_FIELDS.has(key)));
 if (event.request?.url) clean.request = {url: pagePath(event.request.url)};
 for (const value of clean.exception?.values ?? []) {
  // The message itself can quote anything the code had in hand (a check-in note, a response body), so only the
  // error's type and where it was thrown are sent.
  delete value.value;
  // A frame's file is the page's URL for inline code, with whatever query it had, so kept fields are redacted.
  if (value.stacktrace?.frames) {
   value.stacktrace.frames = value.stacktrace.frames.map((frame: ErrorReport) => Object.fromEntries(
    Object.entries(frame).filter(([key]) => KEPT_FRAME_FIELDS.has(key)).map(([key, field]) => [key, redact(field)])));
  }
 }
 if (clean.transaction) clean.transaction = redact(clean.transaction);
 if (clean.contexts) {
  clean.contexts = Object.fromEntries(Object.entries(clean.contexts).filter(([key]) => KEPT_CONTEXTS.has(key)));
 }
 if (clean.tags) clean.tags = Object.fromEntries(Object.entries(clean.tags).map(([key, value]) => [key, redact(value)]));
 return clean;
}
