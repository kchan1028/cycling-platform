import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pageMeta} from '../../public/site';
import {TABLE_KEYS, normalizedPower, powerSeries, workoutPower} from '../../public/normalizedPower';
import {EXAMPLES} from '../../public/training-data';

test('the normalized power guide is an indexable article with search-length metadata', () => {
 const meta = pageMeta('/guides/normalized-power/');
 assert.equal(meta.kind, 'article');
 assert.equal(meta.sitemap, true);
 assert.ok(meta.title.length <= 60, `title is ${meta.title.length} characters`);
 assert.ok(meta.description.length <= 160, `description is ${meta.description.length} characters`);
});

test('normalized power equals average power on a steady ride and exceeds it on a varied one', () => {
 assert.equal(normalizedPower(Array(600).fill(200)), 200);
 const surges = Array.from({length: 600}, (_, i) => (Math.floor(i / 60) % 2 ? 100 : 300));
 assert.ok(normalizedPower(surges) > 200);
});

test('every example in the table is fully timed with %FTP targets', () => {
 for (const key of TABLE_KEYS) assert.ok(powerSeries(EXAMPLES[key].structure), key);
});

test('worked numbers match the copy', () => {
 const row = (key: typeof TABLE_KEYS[number]) => {
  const r = workoutPower(key);
  return [Math.round(r.minutes), Math.round(r.avg), Math.round(r.np), r.variability.toFixed(2)];
 };
 assert.deepEqual(row('endurance'), [90, 157, 158, '1.01']);
 assert.deepEqual(row('threshold'), [70, 185, 204, '1.10']);
 assert.deepEqual(row('critSurges'), [53, 186, 214, '1.15']);
 assert.deepEqual(row('vo2'), [55, 179, 213, '1.19']);
 const vo2 = workoutPower('vo2');
 assert.equal(vo2.intensity.toFixed(2), '0.85');
 assert.equal(Math.round(vo2.load), 66);
 assert.equal(vo2.builderLoad, 54);
 assert.equal(workoutPower('endurance').intensity.toFixed(2), '0.63');
});
