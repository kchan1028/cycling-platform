import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pageMeta} from '../../public/site';
import {friel, garmin, reserve} from '../../public/hrZones';

test('the heart rate zone calculator is an indexable tool with search-length metadata', () => {
 const meta = pageMeta('/tools/heart-rate-zones/');
 assert.equal(meta.kind, 'tool');
 assert.equal(meta.sitemap, true);
 assert.ok(meta.title.length <= 60, `title is ${meta.title.length} characters`);
 assert.ok(meta.description.length <= 160, `description is ${meta.description.length} characters`);
});

test('the three methods give the expected zone 2 for one rider', () => {
 assert.deepEqual([friel(168)[1].low, friel(168)[1].high], [136, 150]);
 assert.deepEqual([garmin(185)[1].low, garmin(185)[1].high], [111, 130]);
 // Karvonen: 50 + (185 − 50) × 60% = 131, × 70% = 144.5 → 145
 assert.deepEqual([reserve(185, 50)[1].low, reserve(185, 50)[1].high], [131, 145]);
});
