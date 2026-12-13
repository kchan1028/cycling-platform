import {apiFetch, API_BASE} from './index';

// What the account accepts: a guide slug or a public guide path, at most 500 per save.
const GUIDE_KEY = /^([a-z0-9][a-z0-9-]{0,79}|\/guides\/[a-z0-9][a-z0-9-]{0,79}\/)$/;
export const MAX_GUIDE_MARKS = 500;
export const isGuideKey = (key: string) => GUIDE_KEY.test(key);

// Adds guides to the rider's read marks on their account; resolves to every mark.
export function saveGuidesRead(keys: string[]): Promise<string[]> {
 return apiFetch(`${API_BASE}/guides/read/`, {
  method: 'POST',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify({keys}),
 }).then(r => r.json()).then((body: {guides_read?: unknown}) =>
  Array.isArray(body.guides_read) ? body.guides_read.filter((key): key is string => typeof key === 'string') : []);
}
