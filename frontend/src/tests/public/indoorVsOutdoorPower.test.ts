import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pageMeta} from '../../public/site';
import {STUDIES, outdoorGainPct, stillAirDeficitPct, threshold} from '../../public/indoorPower';

test('the indoor vs outdoor power guide is an indexable article with search-length metadata', () => {
 const meta = pageMeta('/guides/indoor-vs-outdoor-power/');
 assert.equal(meta.kind, 'article');
 assert.equal(meta.sitemap, true);
 assert.ok(meta.title.length <= 60, `title is ${meta.title.length} characters`);
 assert.ok(meta.description.length <= 160, `description is ${meta.description.length} characters`);
});

test('worked numbers match the copy and the cited abstracts', () => {
 const by = (k: string) => STUDIES.find(s => s.key === k)!;
 assert.equal(Math.round(outdoorGainPct(by('mieras'))!), 27);
 assert.equal(outdoorGainPct(by('jeffries'))!.toFixed(1), '1.4');
 assert.equal(outdoorGainPct(by('smith'))!.toFixed(1), '3.0');
 assert.equal(outdoorGainPct(by('lipski')), null);
 assert.equal(Math.round(stillAirDeficitPct()), 6);
 assert.deepEqual(threshold(250), [238, 250]);
 assert.deepEqual(threshold(237), [225, 237]);
});
