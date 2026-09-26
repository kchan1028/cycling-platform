// Temporarily disabled features. Flip to true to re-enable their routes, nav
// links, and in-page UI. Backend models, APIs, and data are left untouched.
export const EVENTS_ENABLED = false;
export const CHALLENGES_ENABLED = false;
export const AI_COACH_ENABLED = false;

// Accounts (sign-in, sign-up and the signed-in app) are offered only when the
// app runs on this machine until they launch. Every deployed host — dev,
// staging, preview, production — and the build-time pre-render get the public
// site only. The auth implementation stays in place; widen this to enable it.
export const isLocalhost = (hostname = typeof window === 'undefined' ? '' : window.location.hostname) =>
 hostname === 'localhost' || hostname === '127.0.0.1';
export const accountsEnabled = () => isLocalhost();
