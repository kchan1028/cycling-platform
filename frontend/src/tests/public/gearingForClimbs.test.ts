import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pageMeta} from '../../public/site';
import {CIRC_MM, climbTable, ratioFor, speedKmh, stepRange} from '../../public/climbGearing';
import {cadenceFor} from '../../public/gear';

test('the gearing for climbs guide is an indexable article with search-length metadata', () => {
 const meta = pageMeta('/guides/gearing-for-climbs/');
 assert.equal(meta.kind, 'article');
 assert.equal(meta.sitemap, true);
 assert.ok(meta.title.length <= 60, `title is ${meta.title.length} characters`);
 assert.ok(meta.description.length <= 160, `description is ${meta.description.length} characters`);
});

test('worked numbers match the copy and the draft', () => {
 assert.equal(Math.round(cadenceFor(speedKmh(3, 8), 34, 28, CIRC_MM)), 71);
 assert.equal(Math.round(cadenceFor(speedKmh(2, 8), 34, 28, CIRC_MM)), 48);
 assert.equal(speedKmh(2, 8).toFixed(1), '7.4');
 assert.equal(ratioFor(speedKmh(2, 8), 70).toFixed(2), '0.83');
 assert.equal(climbTable().length, 6);
 assert.deepEqual(stepRange('11-speed 11–28'), {min: 7, max: 13});
 assert.deepEqual(stepRange('11-speed 11–34'), {min: 8, max: 18});
});
