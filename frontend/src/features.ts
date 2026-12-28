// Temporarily disabled features. Flip to true to re-enable their routes, nav
// links, and in-page UI. Backend models, APIs, and data are left untouched.
export const EVENTS_ENABLED = false;
export const CHALLENGES_ENABLED = false;
export const AI_COACH_ENABLED = false;

// Connecting to Strava and importing from it. Off in a deployed build unless it is built with VITE_STRAVA_ENABLED=true
// (accounts launch without Strava: docs/production-launch.md), and on in local development unless that is 'false'.
// Rides already imported stay readable, and a connected rider can always disconnect.
export const stravaEnabled = (env?: {VITE_STRAVA_ENABLED?: string; DEV?: boolean}) =>
 env?.VITE_STRAVA_ENABLED ? env.VITE_STRAVA_ENABLED === 'true' : env?.DEV !== false;
export const STRAVA_ENABLED = stravaEnabled((import.meta as any).env);

// Whether the public pages and policies describe Garmin and Wahoo connections as working. The signed-in app doesn't
// follow this: it shows each one once the backend has that provider's keys. Build with VITE_DEVICE_SYNC_ENABLED=true
// only when both do.
export const DEVICE_SYNC_ENABLED = (import.meta as any).env?.VITE_DEVICE_SYNC_ENABLED === 'true';

// Accounts (sign-in, sign-up, the request-an-invite form and the signed-in
// app) are offered wherever the site has an API to reach: any build with
// VITE_API_BASE_URL set, and this machine, where the local backend answers.
// A deployed build without it, like the build-time pre-render of one, is the
// public site only. Who may sign up is the backend's call: on a deployed
// backend only invited emails can (ACCOUNTS_INVITE_ONLY).
export const isLocalhost = (hostname = typeof window === 'undefined' ? '' : window.location.hostname) =>
 hostname === 'localhost' || hostname === '127.0.0.1';
export const apiAvailable = () => Boolean((import.meta as any).env?.VITE_API_BASE_URL) || isLocalhost();
export const accountsEnabled = apiAvailable;
