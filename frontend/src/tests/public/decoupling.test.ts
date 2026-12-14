import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pageMeta} from '../../public/site';
import {jsonLd} from '../../public/seo';
import {FIRST_HALF_HR, SECOND_HALF_HR, STEADY_W, WARMUP_MIN, decouplingPercent, exampleRide, round1, wattsPerBeat} from '../../public/decoupling';
import {escapeHtml, renderer} from '../renderRoutes';

const PATH = '/guides/aerobic-decoupling/';
const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const mean = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) / xs.length * 1e6) / 1e6;

test('the decoupling guide is an indexable article with search-length metadata', () => {
 const meta = pageMeta(PATH);
 assert.equal(meta.kind, 'article');
 assert.equal(meta.sitemap, true);
 assert.ok(meta.title.length <= 60, `title is ${meta.title.length} characters`);
 assert.ok(meta.description.length <= 160, `description is ${meta.description.length} characters`);
 assert.equal(meta.faq?.length, 3);
});

test('the worked example matches the guide', () => {
 assert.equal(wattsPerBeat(200, 130).toFixed(2), '1.54');
 assert.equal(wattsPerBeat(200, 137).toFixed(2), '1.46');
 assert.equal(round1(decouplingPercent(200, 130, 200, 137)), 5.1);
 assert.equal(round1(decouplingPercent(200, 130, 200, 134)), 3.0);
 // Equal power: the result is 1 − HR1 ÷ HR2.
 assert.equal(round1(decouplingPercent(200, 130, 200, 137)), round1((1 - 130 / 137) * 100));
 // Lower power in the second half still counts through the ratio.
 assert.equal(round1(decouplingPercent(200, 130, 190, 130)), 5);
});

test('the chart ride averages the worked example in each hour after the warm-up', () => {
 const steady = exampleRide().filter(p => !p.warmup);
 assert.equal(exampleRide().length - steady.length, WARMUP_MIN);
 assert.ok(steady.every(p => p.watts === STEADY_W));
 assert.equal(mean(steady.slice(0, 60).map(p => p.hr)), FIRST_HALF_HR);
 assert.equal(mean(steady.slice(60).map(p => p.hr)), SECOND_HALF_HR);
 assert.equal(Math.round(steady[0].hr), 127);
 assert.equal(Math.round(steady.at(-1)!.hr), 140);
});

test('the guide pre-renders with one h1, answers first and its FAQ matches FAQPage markup', async () => {
 const render = await renderer();
 const meta = pageMeta(PATH);
 const page = render(PATH);
 assert.equal((page.match(/<h1[ >]/g) || []).length, 1);
 const body = text(page);
 assert.ok(body.includes('Aerobic decoupling is how much your power per heartbeat falls from the first half of a long, steady ride to the second.'));
 for (const s of ['1.54 W per beat', '1.46 W per beat', '= 5.1%', 'decoupling would be 3.0%', 'Under 5%', 'Over 10%']) {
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
 for (const path of ['/guides/', '/guides/cycling-durability/', '/guides/heart-rate-zones/', '/guides/endurance-threshold-vo2/']) {
  assert.ok(render(path).split('<footer')[0].includes(`href="${PATH}"`), `${path} doesn't link to the decoupling guide`);
 }
});
