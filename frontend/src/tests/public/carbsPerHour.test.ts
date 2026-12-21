import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pageMeta} from '../../public/site';
import {jsonLd} from '../../public/seo';
import {bottleGrams, burned, carbShare, carbTarget} from '../../public/carbsPerHour';
import {escapeHtml, renderer} from '../renderRoutes';

const PATH = '/guides/carbs-per-hour-cycling/';
const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('the carbs-per-hour guide is an indexable article with search-length metadata', () => {
 const meta = pageMeta(PATH);
 assert.equal(meta.kind, 'article');
 assert.equal(meta.sitemap, true);
 assert.ok(meta.title.length <= 60, `title is ${meta.title.length} characters`);
 assert.ok(meta.description.length <= 155, `description is ${meta.description.length} characters`);
 assert.equal(meta.faq?.length, 3);
});

test('targets match the app (backend fueling.carb_target), including its rounding', () => {
 assert.equal(carbTarget(59, 'hard'), null);
 assert.deepEqual(carbTarget(90, 'easy'), {perHour: 30, total: 45});
 assert.deepEqual(carbTarget(120, 'hard'), {perHour: 75, total: 150});
 assert.deepEqual(carbTarget(240, 'moderate'), {perHour: 90, total: 360});
 // Python rounds halves to even: 75 min at 30 g/h is 37.5 g, 7.5 fives, which rounds to 8 → 40 g.
 assert.deepEqual(carbTarget(75, 'easy'), {perHour: 30, total: 40});
 // 90 min moderate is 67.5 g, 13.5 fives → 14 → 70 g.
 assert.deepEqual(carbTarget(90, 'moderate'), {perHour: 45, total: 70});
});

test('the worked burn matches the guide', () => {
 assert.equal(carbShare(0.5), 0.45);
 assert.equal(carbShare(1.2), 0.95);
 const b = burned();
 assert.equal(b.workKj, 1836);
 assert.equal(b.kcal, 1870);
 assert.equal(Math.round(b.intensity * 100), 72);
 assert.ok(b.share > 0.6 && b.share < 0.7, 'about two-thirds');
 assert.equal(b.grams, 305);
 assert.equal(b.perHour, 102);
 assert.equal(bottleGrams(), 30);
});

test('the guide pre-renders with one h1, answers first and its FAQ matches FAQPage markup', async () => {
 const render = await renderer();
 const meta = pageMeta(PATH);
 const page = render(PATH);
 assert.equal((page.match(/<h1[ >]/g) || []).length, 1);
 const body = text(page);
 assert.ok(body.includes('For rides under about an hour, you need little or no carbohydrate'));
 for (const s of ['1.5 hours easy: 30 g an hour, 45 g in all', '2 hours hard: 75 g an hour, 150 g in all', '4 hours moderate: 90 g an hour, 360 g in all',
  '= 1,836 kJ', 'about 1,870 kcal', 'roughly 305 g, or about 102 g an hour', 'you would eat 270 g', 'Chart data', 'part of SurgeIQ Lab']) {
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
 for (const path of ['/guides/', '/guides/aerobic-decoupling/', '/guides/cycling-durability/']) {
  assert.ok(render(path).split('<footer')[0].includes(`href="${PATH}"`), `${path} doesn't link to the carbs-per-hour guide`);
 }
});
