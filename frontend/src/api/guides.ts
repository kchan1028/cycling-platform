import {apiFetch, API_BASE} from './index';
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
