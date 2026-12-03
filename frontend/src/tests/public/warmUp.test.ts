import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pageMeta} from '../../public/site';
import {jsonLd} from '../../public/seo';
import {secondsAboveThreshold, warmupMinutes, wPrimeCost, wPrimeShare} from '../../public/warmUp';
import {escapeHtml, renderer} from '../renderRoutes';

const PATH = '/guides/cycling-warm-up/';
const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('the warm-up guide is an indexable article with search-length metadata', () => {
 const meta = pageMeta('/guides/cycling-warm-up/');
 assert.equal(meta.kind, 'article');
 assert.equal(meta.sitemap, true);
 assert.ok(meta.title.length <= 60, `title is ${meta.title.length} characters`);
 assert.ok(meta.description.length <= 160, `description is ${meta.description.length} characters`);
 assert.equal(meta.faq?.length, 3);
});

test('the example race warm-up matches the caption: 21 minutes, 30 seconds above threshold', () => {
 assert.equal(warmupMinutes(), 21);
 assert.equal(secondsAboveThreshold(), 30);
});

test('openers cost little W′ and a 3-minute block above CP costs a lot', () => {
 const openers = wPrimeCost(375, 15) * 2;
 assert.equal(openers, 3750);
 assert.ok(wPrimeShare(openers) < 0.2);
 assert.equal(wPrimeCost(300, 180), 9000);
 assert.equal(Math.round(wPrimeShare(9000) * 100), 45);
 assert.equal(wPrimeCost(250, 120), 0);
});

test('the guide pre-renders with one h1, answers first and its FAQ matches FAQPage markup', async () => {
 const render = await renderer();
 const meta = pageMeta(PATH);
 const page = render(PATH);
 assert.equal((page.match(/<h1[ >]/g) || []).length, 1);
 assert.ok(text(page).includes('For most interval sessions and races, 10 to 20 minutes is enough.'));
 assert.ok(text(page).includes('1,390 W against 1,303 W'));
 assert.ok(text(page).includes('about 3.75 kJ'));
 for (const watts of ['125–163 W', '188–213 W', '238–250 W', '300–375 W']) assert.ok(text(page).includes(watts), `chart doesn't show ${watts}`);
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
 assert.ok(!/guarantee|you will (gain|get faster)|unlock|next level|seamless|crush your goals/i.test(page), 'promise or filler');
 assert.ok(!/\b(currently|this year|recently|the latest)\b/i.test(page), 'dated wording');
 assert.ok(/check with a doctor/.test(page), 'missing health caution');
});

test('the guide is listed on /guides/ and linked from related guides', async () => {
 const render = await renderer();
 for (const path of ['/guides/', '/guides/structured-training/', '/guides/read-a-structured-workout/', '/guides/ftp-test/', '/guides/structured-workouts-outdoors/']) {
  assert.ok(render(path).split('<footer')[0].includes(`href="${PATH}"`), `${path} doesn't link to the warm-up guide`);
 }
});
