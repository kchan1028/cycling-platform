import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pageMeta} from '../../public/site';
import {jsonLd} from '../../public/seo';
import {CP_W, CURVE, W_PRIME_J, change, cpModelWatts, point, wattsPerKg} from '../../public/powerCurve';
import {escapeHtml, renderer} from '../renderRoutes';

const PATH = '/guides/power-curve/';
const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('the power curve guide is an indexable article with search-length metadata', () => {
 const meta = pageMeta(PATH);
 assert.equal(meta.kind, 'article');
 assert.equal(meta.sitemap, true);
 assert.ok(meta.title.length <= 60, `title is ${meta.title.length} characters`);
 assert.ok(meta.description.length <= 160, `description is ${meta.description.length} characters`);
 assert.equal(meta.faq?.length, 3);
});

test('both illustrative curves fall as duration rises, and the 3 to 20-minute bests follow the CP model', () => {
 for (const key of ['last', 'previous'] as const) {
  CURVE.slice(1).forEach((p, i) => assert.ok(p[key] < CURVE[i][key], `${key} curve rises at ${p.label}`));
 }
 assert.deepEqual([180, 300, 600, 1200].map(s => point(s).last), [345, 305, 275, 260]);
 assert.equal(cpModelWatts(300), CP_W + W_PRIME_J / 300);
});

test('the worked numbers match the guide', () => {
 assert.equal(change(300), 15);
 assert.equal(change(1200), 12);
 assert.equal(change(60), -50);
 assert.equal(change(7200), -5);
 assert.equal(wattsPerKg(260, 70), 3.7);
 assert.equal(wattsPerKg(260, 60), 4.3);
});

test('the guide pre-renders with one h1, answers first and its FAQ matches FAQPage markup', async () => {
 const render = await renderer();
 const meta = pageMeta(PATH);
 const page = render(PATH);
 assert.equal((page.match(/<h1[ >]/g) || []).length, 1);
 const body = text(page);
 assert.ok(body.includes('A power curve plots the best average power you held for every duration in a chosen period'));
 for (const s of ['1,000 W', '+15 W', '+12 W', '−50 W', '3.7 W/kg', '4.3 W/kg', 'Chart data', 'new best over 180 days']) {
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
 for (const path of ['/guides/', '/guides/critical-power-w-prime/', '/guides/watts-per-kilogram/', '/guides/cycling-durability/']) {
  assert.ok(render(path).split('<footer')[0].includes(`href="${PATH}"`), `${path} doesn't link to the power curve guide`);
 }
});
