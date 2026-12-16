import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pageMeta} from '../../public/site';
import {jsonLd} from '../../public/seo';
import {HOT_WEEK, benchmark, ef2, mixedAverages} from '../../public/efficiencyFactor';
import {escapeHtml, renderer} from '../renderRoutes';

const PATH = '/guides/efficiency-factor/';
const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('the Efficiency Factor guide is an indexable article with search-length metadata', () => {
 const meta = pageMeta(PATH);
 assert.equal(meta.kind, 'article');
 assert.equal(meta.sitemap, true);
 assert.ok(meta.title.length <= 60, `title is ${meta.title.length} characters`);
 assert.ok(meta.description.length <= 160, `description is ${meta.description.length} characters`);
 assert.equal(meta.faq?.length, 3);
});

test('the worked examples match the guide', () => {
 assert.equal(ef2(180, 135), '1.33');
 assert.equal(ef2(180, 130), '1.38');
 assert.equal(ef2(190, 135), '1.41');
 assert.deepEqual(mixedAverages(), {tempo: 1.47, easy: 1.25, mixed: 1.36});
});

test('the benchmark ride rises from 1.33 to 1.40 with one low week on the hot day', () => {
 const weeks = benchmark();
 assert.equal(weeks[0].ef, 1.33);
 assert.equal(weeks.at(-1)!.ef, 1.4);
 const hot = weeks[HOT_WEEK - 1];
 assert.equal(hot.ef, 1.3);
 assert.ok(weeks.every(w => w === hot || w.ef > hot.ef), 'the hot day is the lowest week');
 weeks.filter(w => w !== hot).slice(1).forEach((w, i, rest) => {
  const before = i ? rest[i - 1] : weeks[0];
  assert.ok(w.ef >= before.ef, `week ${w.week} falls without heat`);
 });
});

test('the guide pre-renders with one h1, answers first and its FAQ matches FAQPage markup', async () => {
 const render = await renderer();
 const meta = pageMeta(PATH);
 const page = render(PATH);
 assert.equal((page.match(/<h1[ >]/g) || []).length, 1);
 const body = text(page);
 assert.ok(body.includes('Efficiency Factor (EF) is your normalized power divided by your average heart rate'));
 for (const s of ['= 1.33 W per beat', '= 1.38', '= 1.41', 'drops to 1.36', 'Chart data', 'last 28 days', 'weighted average power Strava calculates']) {
  assert.ok(body.includes(s), `page doesn't show "${s}"`);
 }
 const faq = jsonLd(meta).find(block => (block as {'@type': string})['@type'] === 'FAQPage') as {mainEntity: unknown[]};
 assert.equal(faq.mainEntity.length, meta.faq!.length);
 for (const {q, a} of meta.faq!) {
  assert.ok(page.includes(escapeHtml(q)), `doesn't show "${q}"`);
  assert.ok(page.includes(escapeHtml(a)), `doesn't show the answer to "${q}"`);
 }
});

test('no promised gains, dated wording or account call to action, and a health caution', async () => {
 const render = await renderer();
 const page = text(render(PATH));
 assert.ok(!/guarantee|you will (gain|get faster)|unlock|next level|seamless/i.test(page), 'promise or filler');
 assert.ok(!/\b(currently|this year|recently|the latest)\b/i.test(page), 'dated wording');
 assert.ok(!/sign up now|create (a|your) free account/i.test(page), 'account call to action');
 assert.ok(/see a doctor/.test(page), 'missing health caution');
});

test('the guide is listed on /guides/ and linked from related guides', async () => {
 const render = await renderer();
 for (const path of ['/guides/', '/guides/aerobic-decoupling/', '/guides/normalized-power/', '/guides/heart-rate-zones/']) {
  assert.ok(render(path).split('<footer')[0].includes(`href="${PATH}"`), `${path} doesn't link to the Efficiency Factor guide`);
 }
});
