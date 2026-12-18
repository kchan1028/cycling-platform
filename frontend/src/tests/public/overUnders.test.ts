import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pageMeta} from '../../public/site';
import {jsonLd} from '../../public/seo';
import {estimateLoad} from '../../public/training-data';
import {blockLoads, normalizedExtraPct, overUnderSession, sessionMinutes, watts} from '../../public/overUnders';
import {escapeHtml, renderer} from '../renderRoutes';

const PATH = '/guides/over-under-intervals/';
const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('the over-under guide is an indexable article with search-length metadata', () => {
 const meta = pageMeta(PATH);
 assert.equal(meta.kind, 'article');
 assert.equal(meta.sitemap, true);
 assert.ok(meta.title.length <= 60, `title is ${meta.title.length} characters`);
 assert.ok(meta.description.length <= 160, `description is ${meta.description.length} characters`);
 assert.equal(meta.faq?.length, 3);
});

test('the worked targets, session and numbers match the guide', () => {
 assert.deepEqual([90, 95, 105, 110].map(p => watts(p)), [216, 228, 252, 264]);
 assert.deepEqual([90, 95, 105, 110].map(p => watts(p, 200)), [180, 190, 210, 220]);
 assert.deepEqual([90, 95, 105, 110].map(p => watts(p, 280)), [252, 266, 294, 308]);
 assert.equal(sessionMinutes(), 76);
 assert.deepEqual(blockLoads(), {overUnder: 60, steady: 60});
 assert.equal(normalizedExtraPct(), 0.4);
 const work = overUnderSession().steps[1];
 assert.ok(work.kind === 'repeat' && work.count === 3 && work.steps.length === 7, 'one repeat block of six steps and a recovery, ×3');
 // The six work steps average FTP.
 const block = estimateLoad({version: 1, steps: work.kind === 'repeat' ? work.steps.slice(0, 6) : []})!;
 assert.equal(Math.round(block.intensity! * 100), 100);
});

test('the guide pre-renders with one h1, answers first and its FAQ matches FAQPage markup', async () => {
 const render = await renderer();
 const meta = pageMeta(PATH);
 const page = render(PATH);
 assert.equal((page.match(/<h1[ >]/g) || []).length, 1);
 const body = text(page);
 assert.ok(body.includes('An over-under interval alternates short blocks just below and just above your FTP'));
 for (const s of ['takes about 76 minutes', 'unders are 228 W and the overs 252 W', '308 W', 'about 60, the same as', 'about 0.4% higher',
  'No study has tested over-unders', 'part of SurgeIQ Lab']) {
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
 for (const path of ['/guides/', '/guides/read-a-structured-workout/', '/guides/sweet-spot-training/', '/guides/endurance-threshold-vo2/']) {
  assert.ok(render(path).split('<footer')[0].includes(`href="${PATH}"`), `${path} doesn't link to the over-under guide`);
 }
});
