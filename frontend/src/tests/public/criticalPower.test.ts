import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pageMeta} from '../../public/site';
import {CP, critSurges, shareRecovered, timeToEmpty, wBalance} from '../../public/criticalPower';

test('the critical power guide is an indexable article with search-length metadata', () => {
 const meta = pageMeta('/guides/critical-power-w-prime/');
 assert.equal(meta.kind, 'article');
 assert.equal(meta.sitemap, true);
 assert.ok(meta.title.length <= 60, `title is ${meta.title.length} characters`);
 assert.ok(meta.description.length <= 160, `description is ${meta.description.length} characters`);
});

test('W′ balance stays full below CP and drains at the rate power exceeds it', () => {
 assert.deepEqual(wBalance([200, 200, 200]), [20_000, 20_000, 20_000]);
 const balance = wBalance([...Array(60).fill(150), ...Array(10).fill(CP + 100)]);
 assert.ok(Math.abs(balance[balance.length - 1] - 19_000) < 10, `balance is ${balance[balance.length - 1]}`);
});

test('worked numbers match the copy', () => {
 assert.deepEqual([275, 300, 350, 400].map(w => Math.floor(timeToEmpty(w))), [800, 400, 200, 133]);
 assert.equal(Math.round(shareRecovered(212.5, 40) * 100), 6);
 assert.equal(Math.round(shareRecovered(118.75, 180) * 100), 32);
 const session = critSurges();
 const kj = (j: number) => Math.round(j / 1000);
 assert.equal(session.minutes, 53);
 assert.equal(kj(session.surgeCost), 2);
 assert.equal(session.sets.length, 2);
 assert.deepEqual(session.sets.map(s => [kj(s.before), kj(s.low)]), [[20, 7], [15, 6]]);
 assert.equal(kj(session.spentAboveCp), 40);
});
