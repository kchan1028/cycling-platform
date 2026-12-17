import {apiFetch, API_BASE} from './index';
import type {SetupStepKey} from '../types/types';
import {GUIDE_KEYS} from '../pages/learn/guideContent';

// The account accepts only these (backend/training/guide_catalog.json).
export const MAX_GUIDE_MARKS = GUIDE_KEYS.size;
export const isGuideKey = (key: string) => GUIDE_KEYS.has(key);

// Adds guides to the rider's read marks on their account; resolves to every mark.
export function saveGuidesRead(keys: string[]): Promise<string[]> {
 return apiFetch(`${API_BASE}/guides/read/`, {
  method: 'POST',
  keepalive: true,   // opening a public guide can leave the app; the save still completes
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify({keys}),
 }).then(r => r.json()).then((body: {guides_read?: unknown}) =>
  Array.isArray(body.guides_read) ? body.guides_read.filter((key): key is string => typeof key === 'string') : []);
}

// Sent when the rider saves a goal or a notification setting, so the setup steps check again.
export const SETUP_CHANGED = 'surgeiq:setup-changed';
export const announceSetupChanged = () => window.dispatchEvent(new Event(SETUP_CHANGED));

// Why the power profile can't be judged yet (backend services/setup_steps.py).
export interface PowerProfileGap {
 reason: 'few_rides' | 'no_20_min' | 'few_durations';
 rides_with_power: number; min_rides: number; window_days: number;
}
export interface SetupStatus {done: SetupStepKey[]; power_profile: PowerProfileGap | null}

export const getSetupStatus = (): Promise<SetupStatus> =>
 apiFetch(`${API_BASE}/guides/setup/`).then(r => r.json()).then((body: SetupStatus) => {
  if (!body || !Array.isArray(body.done)) throw new Error('The server sent an unexpected reply.');
  return body;
 });
