import {scrubEvent} from './utils/errorScrub';

// Reports errors in the signed-in app to the owner's error service (Sentry) when VITE_SENTRY_DSN is set at build
// time (README, "Monitoring"). The SDK is its own chunk, loaded only here, so the public pages never download it,
// and a build without the DSN leaves it out.
let started = false;

export function startErrorReporting(): void {
 const dsn = import.meta.env.VITE_SENTRY_DSN;
 if (!dsn || started) return;
 started = true;
 void import('@sentry/browser').then(({init}) => init({
  dsn,
  environment: import.meta.env.VITE_SENTRY_ENVIRONMENT || undefined,
  sendDefaultPii: false,
  maxBreadcrumbs: 0,
  beforeSend: event => scrubEvent(event) as typeof event,
 })).catch(() => {
  started = false;   // e.g. the chunk failed to load offline: the app tries again the next time it opens
 });
}
