import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pageMeta} from '../../public/site';
import {jsonLd} from '../../public/seo';
import {RETURN_PLANS, VO2MAX_MEASURED, afterBreak, breakDays, heartRateAfterBreak, returnFitness} from '../../public/timeOff';
import {escapeHtml, renderer} from '../renderRoutes';

const PATH = '/guides/time-off-cycling/';
const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('the time-off guide is an indexable article with search-length metadata', () => {
 const meta = pageMeta(PATH);
 assert.equal(meta.kind, 'article');
 assert.equal(meta.sitemap, true);
 assert.ok(meta.title.length <= 60, `title is ${meta.title.length} characters`);
 assert.ok(meta.description.length <= 155, `description is ${meta.description.length} characters`);
 assert.equal(meta.faq?.length, 3);
});

test('a break in the model loses fitness far faster than the measured VO2max', () => {
 assert.deepEqual([1, 2, 4, 8].map(w => afterBreak(w).fitness.toFixed(0)), ['42', '36', '25', '13']);
 assert.deepEqual([1, 2, 3, 4, 8].map(w => afterBreak(w).sharePct.toFixed(0)), ['84', '71', '60', '51', '26']);
 assert.equal(afterBreak(2).form.toFixed(0), '30');
 assert.equal(breakDays(8).length, 56);
 for (const {weeks, pct} of VO2MAX_MEASURED.filter(p => p.weeks > 0)) assert.ok(afterBreak(weeks).sharePct < pct);
});

test('the return builds steadily to the usual load, and the fitness number lags it', () => {
 for (const {shares} of RETURN_PLANS) {
  assert.ok(shares.every((s, i) => i === 0 || s >= shares[i - 1]));
  assert.equal(shares[shares.length - 1], 100);
 }
 const fitness = returnFitness(2, 6);
 assert.equal(fitness.length, 6);
 assert.equal(fitness[0].toFixed(0), '34');
 assert.equal(fitness[5].toFixed(0), '42');
 assert.equal(heartRateAfterBreak(), 144);
});

test('the guide pre-renders with one h1, answers first and its FAQ matches FAQPage markup', async () => {
 const render = await renderer();
 const meta = pageMeta(PATH);
 const page = render(PATH);
 assert.equal((page.match(/<h1[ >]/g) || []).length, 1);
 const body = text(page);
 for (const s of ['Less than your fitness chart suggests', 'has lost about 40%', 'form is about +30', 'from 36 to 34, and is still only about 42 after six weeks',
  '11% higher means 144 bpm', 'part of SurgeIQ Lab']) {
  assert.ok(body.includes(s), `page doesn't show "${s}"`);
 }
 const faq = jsonLd(meta).find(block => (block as {'@type': string})['@type'] === 'FAQPage') as {mainEntity: {name: string; acceptedAnswer: {text: string}}[]};
 assert.deepEqual(faq.mainEntity.map(e => ({q: e.name, a: e.acceptedAnswer.text})), meta.faq);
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
 for (const path of ['/guides/', '/guides/training-load-fitness-fatigue/', '/guides/recovery-in-training-plans/', '/guides/season-periodization/', '/guides/rpe-cycling/']) {
  const main = render(path).split('<footer')[0];
  assert.ok(main.includes(`href="${PATH}"`), `${path} doesn't link to the time-off guide`);
  assert.ok(!new RegExp(`[\\w.,;:]<a [^>]*href="${PATH}"`).test(main), `${path} is missing a space before the link`);
 }
});
