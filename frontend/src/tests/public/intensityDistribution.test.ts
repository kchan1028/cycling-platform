import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pageMeta} from '../../public/site';
import {MODELS, POLARIZED_WEEK, PYRAMIDAL_WEEK, minutesByZone} from '../../public/intensityDistribution';

test('the polarized vs pyramidal guide is an indexable article with search-length metadata', () => {
 const meta = pageMeta('/guides/polarized-vs-pyramidal-training/');
 assert.equal(meta.kind, 'article');
 assert.equal(meta.sitemap, true);
 assert.ok(meta.title.length <= 60, `title is ${meta.title.length} characters`);
 assert.ok(meta.description.length <= 160, `description is ${meta.description.length} characters`);
});

test('the example weeks match the copy: 35 hard minutes vs 75 moderate minutes', () => {
 const pol = minutesByZone(POLARIZED_WEEK), pyr = minutesByZone(PYRAMIDAL_WEEK);
 assert.equal(pol.hard, 35);
 assert.equal(pol.moderate, 0);
 assert.equal(pyr.moderate, 75);
 assert.equal(pyr.hard, 0);
 assert.equal(POLARIZED_WEEK.filter(d => d.structure).length, 6);
});

test('each model shape adds up to 100%', () => {
 for (const m of MODELS) assert.equal(m.split.reduce((a, b) => a + b, 0), 100, m.name);
});
