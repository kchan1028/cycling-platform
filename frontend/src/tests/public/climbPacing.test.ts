import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pageMeta} from '../../public/site';
import {jsonLd} from '../../public/seo';
import {AVERAGE_W, fastStart, mixedClimb} from '../../public/climbPacing';
import {escapeHtml, renderer} from '../renderRoutes';

const PATH = '/guides/pacing-a-climb/';
const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('the climb pacing guide is an indexable article with search-length metadata', () => {
 const meta = pageMeta(PATH);
 assert.equal(meta.kind, 'article');
 assert.equal(meta.sitemap, true);
 assert.ok(meta.published);
 assert.ok(meta.title.length <= 60, `title is ${meta.title.length} characters`);
 assert.ok(meta.description.length <= 160, `description is ${meta.description.length} characters`);
});

// The guide's argument depends on these model results.
test('the model still supports the guide’s claims', () => {
 let previous = 0;
 for (const pct of [5, 10, 15]) {
  const m = mixedClimb(pct);
  assert.ok(Math.abs(m.varied.average - AVERAGE_W) < .5, 'comparisons must use the same average power');
  assert.ok(m.saved > previous, `pushing ${pct}% harder on the steep half should save more time`);
  previous = m.saved;
 }
 const f = fastStart(20);
 assert.ok(Math.abs(f.fast.average - AVERAGE_W) < .5);
 assert.ok(f.lost > 0 && f.lost < 15, 'a fast start should cost a little time in the model, not a lot');
});

test('the guide pre-renders with one h1, answers first and its FAQ matches FAQPage markup', async () => {
 const render = await renderer();
 const meta = pageMeta(PATH);
 const page = render(PATH);
 assert.equal((page.match(/<h1[ >]/g) || []).length, 1);
 assert.ok(text(page).includes('Pace a long climb by power, not speed'));
 const faq = jsonLd(meta).find(block => (block as {'@type': string})['@type'] === 'FAQPage') as {mainEntity: unknown[]};
 assert.equal(faq.mainEntity.length, meta.faq!.length);
 for (const {q, a} of meta.faq!) {
  assert.ok(page.includes(escapeHtml(q)), `doesn't show "${q}"`);
  assert.ok(page.includes(escapeHtml(a)), `doesn't show the answer to "${q}"`);
 }
});

test('no promised gains, dated wording or filler, and a health caution', async () => {
 const render = await renderer();
 const page = text(render(PATH));
 assert.ok(!/you will (gain|get faster)|guaranteed|unlock|next level|seamless|crush your goals/i.test(page), 'promise or filler');
 assert.ok(!/\b(currently|this year|recently|the latest)\b/i.test(page), 'dated wording');
 assert.ok(/check with a doctor/.test(page), 'missing health caution');
});

test('the guide is listed on /guides/ and linked from the climb calculator and W/kg guide', async () => {
 const render = await renderer();
 for (const path of ['/guides/', '/tools/climb-calculator/', '/guides/watts-per-kilogram/']) {
  assert.ok(render(path).split('<footer')[0].includes(`href="${PATH}"`), `${path} doesn't link to the pacing guide`);
 }
});
