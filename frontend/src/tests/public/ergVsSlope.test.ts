import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pageMeta} from '../../public/site';
import {torque} from '../../public/cadence';

test('the ERG vs slope mode guide is an indexable article with search-length metadata', () => {
 const meta = pageMeta('/guides/erg-vs-slope-mode/');
 assert.equal(meta.kind, 'article');
 assert.equal(meta.sitemap, true);
 assert.ok(meta.title.length <= 60, `title is ${meta.title.length} characters`);
 assert.ok(meta.description.length <= 160, `description is ${meta.description.length} characters`);
});

test('worked numbers in the copy', () => {
 assert.equal(Math.round(torque(225, 90)), 24);
 assert.equal(Math.round(torque(225, 60)), 36);
 assert.equal(Math.round(250 * 0.91), 228);   // sweet spot midpoint of 88–94%
 assert.equal(Math.round(240 * 0.9), 216);    // .ZWO step in an app set to 240 W
});
