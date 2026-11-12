import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pageMeta} from '../../public/site';
import {jsonLd} from '../../public/seo';
import {SWEET_SPOT, loadPerHour, sessionComparison, watts} from '../../public/sweetSpot';
import {escapeHtml, renderer} from '../renderRoutes';

const PATH = '/guides/sweet-spot-training/';
const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('the sweet spot guide is an indexable article with search-length metadata', () => {
 const meta = pageMeta(PATH);
 assert.equal(meta.kind, 'article');
 assert.equal(meta.sitemap, true);
 assert.ok(meta.published);
 assert.ok(meta.title.length <= 60, `title is ${meta.title.length} characters`);
 assert.ok(meta.description.length <= 160, `description is ${meta.description.length} characters`);
});

test('definitions and worked numbers match the sources and the load formula', () => {
 assert.deepEqual([SWEET_SPOT.originator.low, SWEET_SPOT.originator.high], [84, 97]);
 assert.deepEqual([SWEET_SPOT.narrow.low, SWEET_SPOT.narrow.high], [88, 94]);
 assert.deepEqual([watts(88), watts(94), watts(84), watts(97)], [220, 235, 210, 243]);
 assert.deepEqual([loadPerHour(65), loadPerHour(91), loadPerHour(100)], [42, 83, 100]);
});

// The guide's argument: the sweet spot session out-scores both comparison sessions.
test('the session comparison still supports the guide’s claims', () => {
 const [endurance, sweet, threshold] = sessionComparison();
 assert.ok(sweet.load > endurance.load && sweet.minutes < endurance.minutes, 'sweet spot should score more than endurance in less time');
 assert.ok(sweet.load > threshold.load, 'sweet spot 3 × 15 should score more than threshold 3 × 10');
 assert.equal(sweet.hardMinutes, 45);
});

test('the guide pre-renders with one h1, answers first and its FAQ matches FAQPage markup', async () => {
 const render = await renderer();
 const meta = pageMeta(PATH);
 const page = render(PATH);
 assert.equal((page.match(/<h1[ >]/g) || []).length, 1);
 assert.ok(text(page).includes('Sweet spot training is steady riding just below your FTP'));
 assert.ok(page.includes('fascatcoaching.com'), 'cites no originator source');
 const faq = jsonLd(meta).find(block => (block as {'@type': string})['@type'] === 'FAQPage') as {mainEntity: unknown[]};
 assert.equal(faq.mainEntity.length, meta.faq!.length);
 for (const {q, a} of meta.faq!) {
  assert.ok(page.includes(escapeHtml(q)), `doesn't show "${q}"`);
  assert.ok(page.includes(escapeHtml(a)), `doesn't show the answer to "${q}"`);
 }
});

test('no promised gains, dated wording or marketing filler, and a health caution', async () => {
 const render = await renderer();
 const page = text(render(PATH));
 assert.ok(!/you will (gain|get faster)|guaranteed|unlock|next level|seamless|crush your goals|most efficient way/i.test(page), 'promise or filler');
 assert.ok(!/\b(currently|this year|recently|the latest)\b/i.test(page), 'dated wording');
 assert.ok(/check with a doctor/.test(page), 'missing health caution');
});

test('the guide is listed on /guides/ and linked from the workout types guide', async () => {
 const render = await renderer();
 for (const path of ['/guides/', '/guides/endurance-threshold-vo2/']) {
  assert.ok(render(path).split('<footer')[0].includes(`href="${PATH}"`), `${path} doesn't link to the sweet spot guide`);
 }
});
