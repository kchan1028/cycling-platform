import {apiFetch, API_BASE} from './index';

// Adds guides to the rider's read marks on their account; resolves to every mark.
export function saveGuidesRead(keys: string[]): Promise<string[]> {
 return apiFetch(`${API_BASE}/guides/read/`, {
  method: 'POST',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify({keys}),
 }).then(r => r.json()).then((body: {guides_read?: unknown}) =>
  Array.isArray(body.guides_read) ? body.guides_read.filter((key): key is string => typeof key === 'string') : []);
}
