import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pageMeta} from '../../public/site';
import {EXAMPLE_FTP, FTP_TESTS, ftpFrom, rampTest} from '../../public/ftpTest';

test('the FTP test guide is an indexable article with search-length metadata', () => {
 const meta = pageMeta('/guides/ftp-test/');
 assert.equal(meta.kind, 'article');
 assert.equal(meta.sitemap, true);
 assert.ok(meta.published);
 assert.ok(meta.title.length <= 60, `title is ${meta.title.length} characters`);
 assert.ok(meta.description.length <= 160, `description is ${meta.description.length} characters`);
 assert.ok(meta.faq && meta.faq.length > 0);
});

test('every worked example converts to the example FTP', () => {
 for (const t of FTP_TESTS) assert.equal(ftpFrom(t.tested, t.factor), EXAMPLE_FTP, t.name);
});

test('the ramp profile’s best rolling minute matches the worked example', () => {
 // Expand the work steps to per-second watts, then take the best 60 s window.
 const perSecond: number[] = [];
 for (const s of rampTest().steps) {
  if (s.kind === 'repeat' || s.kind !== 'work' || s.duration.type !== 'time' || s.target.type !== 'power_ftp') continue;
  for (let i = 0; i < s.duration.seconds; i++) perSecond.push(EXAMPLE_FTP * s.target.low / 100);
 }
 let best = 0;
 for (let i = 0; i + 60 <= perSecond.length; i++) best = Math.max(best, perSecond.slice(i, i + 60).reduce((a, b) => a + b, 0) / 60);
 assert.equal(Math.round(best), FTP_TESTS.find(t => t.key === 'ramp')!.tested);
});
