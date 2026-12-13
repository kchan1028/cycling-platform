import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {GUIDE_KEYS} from '../../pages/learn/guideContent';

// The account accepts only the guides in backend/training/guide_catalog.json; a guide
// added to Learn without it there would never save to the account.
test('the account accepts exactly the guides Learn can mark', () => {
 const path = fileURLToPath(new URL('../../../../backend/training/guide_catalog.json', import.meta.url));
 const catalog = JSON.parse(readFileSync(path, 'utf8')) as {in_app: string[]; library: string[]};
 assert.deepEqual(new Set([...catalog.in_app, ...catalog.library]), new Set(GUIDE_KEYS));
});
