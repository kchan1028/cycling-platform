import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pageMeta} from '../../public/site';
import {jsonLd} from '../../public/seo';
import {RIDER, ageMax220, ageMaxTanaka, enduranceInBpm, friel, garmin, karvonen, zoneTwoComparison} from '../../public/hrZones';
import {escapeHtml, renderer} from '../renderRoutes';

const PATH = '/guides/heart-rate-zones/';
const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('the heart rate zones guide is an indexable article with search-length metadata', () => {
 const meta = pageMeta(PATH);
 assert.equal(meta.kind, 'article');
 assert.equal(meta.sitemap, true);
 assert.ok(meta.published);
 assert.ok(meta.title.length <= 60, `title is ${meta.title.length} characters`);
 assert.ok(meta.description.length <= 160, `description is ${meta.description.length} characters`);
});

test('zone maths follows the published formulas', () => {
 assert.equal(ageMax220(50), 170);
 assert.equal(ageMaxTanaka(50), 173);
 assert.equal(karvonen(60, 185, 50), 131);
 const f = friel(168);
 assert.deepEqual(f.map(z => [z.low, z.high]), [[null, 136], [136, 150], [151, 156], [158, 166], [168, 171], [173, 178], [178, null]]);
 assert.deepEqual(garmin(185).map(z => [z.low, z.high]), [[93, 111], [111, 130], [130, 148], [148, 167], [167, 185]]);
});

// The guide's argument: formulas underestimate this rider, and the systems disagree.
test('the worked example still supports the guide’s claims', () => {
 assert.ok(ageMax220(RIDER.age) < RIDER.maxHr && ageMaxTanaka(RIDER.age) < RIDER.maxHr);
 const [lthr, , maxPct, formula] = zoneTwoComparison();
 assert.ok(maxPct.high < lthr.low, 'max-based zone 2 should sit below the LTHR-based one');
 assert.ok(formula.high < maxPct.high, 'the age-formula zone 2 should be lowest');
 const work = enduranceInBpm().steps[1];
 assert.ok('target' in work && work.target.type === 'hr_bpm');
});

test('the guide pre-renders with one h1, answers first and its FAQ matches FAQPage markup', async () => {
 const render = await renderer();
 const meta = pageMeta(PATH);
 const page = render(PATH);
 assert.equal((page.match(/<h1[ >]/g) || []).length, 1);
 assert.ok(text(page).includes('Heart rate zones are bands of beats per minute set as percentages of one anchor number'));
 assert.ok(page.includes('trainingpeaks.com/learn/articles/joe-friel'), 'cites no Friel source');
 const faq = jsonLd(meta).find(block => (block as {'@type': string})['@type'] === 'FAQPage') as {mainEntity: unknown[]};
 assert.equal(faq.mainEntity.length, meta.faq!.length);
 for (const {q, a} of meta.faq!) {
  assert.ok(page.includes(escapeHtml(q)), `doesn't show "${q}"`);
  assert.ok(page.includes(escapeHtml(a)), `doesn't show the answer to "${q}"`);
 }
});

test('no promised gains, dated wording or marketing filler, and a medical caution', async () => {
 const render = await renderer();
 const page = text(render(PATH));
 assert.ok(!/guarantee|you will (gain|get faster)|unlock|next level|seamless|crush your goals|fat[- ]burning zone/i.test(page), 'promise or filler');
 assert.ok(!/\b(currently|this year|recently|the latest)\b/i.test(page), 'dated wording');
 assert.ok(/ask a doctor/.test(page), 'missing medical caution');
});

test('the guide is listed on /guides/ and linked from the cycling hub and the Garmin targets guide', async () => {
 const render = await renderer();
 for (const path of ['/guides/', '/cycling/', '/guides/garmin-workout-targets/']) {
  assert.ok(render(path).split('<footer')[0].includes(`href="${PATH}"`), `${path} doesn't link to the heart rate zones guide`);
 }
});
