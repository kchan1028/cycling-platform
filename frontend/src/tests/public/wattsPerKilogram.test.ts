import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pageMeta} from '../../public/site';
import {jsonLd} from '../../public/seo';
import {RATINGS, crossover, gapAt, powerSplit, tradeoffs} from '../../public/wkg';
import {escapeHtml, renderer} from '../renderRoutes';

const PATH = '/guides/watts-per-kilogram/';
const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('the W/kg guide is an indexable article with search-length metadata', () => {
 const meta = pageMeta(PATH);
 assert.equal(meta.kind, 'article');
 assert.equal(meta.sitemap, true);
 assert.ok(meta.published);
 assert.ok(meta.title.length <= 60, `title is ${meta.title.length} characters`);
 assert.ok(meta.description.length <= 160, `description is ${meta.description.length} characters`);
});

// The guide's argument depends on these model results; if the climb model changes
// enough to flip them, the prose needs rewriting, not just new numbers.
test('the worked examples still support the guide’s claims', () => {
 assert.ok(gapAt(0) < 0, 'the more powerful rider should be faster on the flat');
 assert.ok(gapAt(7) > 60, 'the higher-W/kg rider should be well ahead at 7%');
 const cross = crossover();
 assert.ok(cross !== null && cross > 2 && cross < 4, `crossover at ${cross}`);
 const [flat, , seven, ten] = powerSplit();
 assert.ok(flat.aero > .8, 'air should dominate on the flat');
 assert.ok(seven.gravity > .8 && ten.gravity > .8, 'gravity should take over 80% at 7% and 10%');
 const t = tradeoffs();
 assert.ok(Math.abs(t.bodyKg - t.bikeKg) < 1, 'body and bike kilograms should cost the same on a climb');
 assert.equal(Math.round(3.5 / t.watts35 * t.bodyKg), 3, '1 kg should be worth about 3 W');
});

test('rating bands match Garmin’s published table', () => {
 const lower = (sex: string) => RATINGS.find(r => r.sex === sex)!.bands.map(b => b.from);
 assert.deepEqual(lower('Men'), [0, 2.23, 2.79, 3.93, 5.05]);
 assert.deepEqual(lower('Women'), [0, 1.90, 2.36, 3.33, 4.30]);
});

test('the guide pre-renders with one h1, answers first and its FAQ matches FAQPage markup', async () => {
 const render = await renderer();
 const meta = pageMeta(PATH);
 const page = render(PATH);
 assert.equal((page.match(/<h1[ >]/g) || []).length, 1);
 assert.ok(text(page).includes('Watts per kilogram (W/kg) is the power you can sustain divided by your body weight'));
 assert.ok(page.includes('https://www8.garmin.com/manuals/'), 'cites no Garmin manual');
 const faq = jsonLd(meta).find(block => (block as {'@type': string})['@type'] === 'FAQPage') as {mainEntity: unknown[]};
 assert.equal(faq.mainEntity.length, meta.faq!.length);
 for (const {q, a} of meta.faq!) {
  assert.ok(page.includes(escapeHtml(q)), `doesn't show "${q}"`);
  assert.ok(page.includes(escapeHtml(a)), `doesn't show the answer to "${q}"`);
 }
});

test('no promised gains, dated wording or marketing filler', async () => {
 const render = await renderer();
 const page = text(render(PATH));
 assert.ok(!/guarantee|you will (gain|get faster)|unlock|next level|seamless|crush your goals/i.test(page), 'promise or filler');
 assert.ok(!/\b(currently|this year|recently|the latest)\b/i.test(page), 'dated wording');
 assert.ok(/doctor or a registered sports dietitian/.test(page), 'missing health caution');
});

test('the guide is listed on /guides/ and linked from the FTP guide and climb calculator', async () => {
 const render = await renderer();
 for (const path of ['/guides/', '/guides/ftp-and-power-zones/', '/tools/climb-calculator/']) {
  assert.ok(render(path).split('<footer')[0].includes(`href="${PATH}"`), `${path} doesn't link to the W/kg guide`);
 }
});
