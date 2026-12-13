import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pageMeta} from '../../public/site';
import {jsonLd} from '../../public/seo';
import {formatDuration, kjPerKg, minutesToReach, retainedPercent} from '../../public/durability';
import {escapeHtml, renderer} from '../renderRoutes';

const PATH = '/guides/cycling-durability/';
const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('the durability guide is an indexable article with search-length metadata', () => {
 const meta = pageMeta(PATH);
 assert.equal(meta.kind, 'article');
 assert.equal(meta.sitemap, true);
 assert.ok(meta.title.length <= 60, `title is ${meta.title.length} characters`);
 assert.ok(meta.description.length <= 160, `description is ${meta.description.length} characters`);
 assert.equal(meta.faq?.length, 3);
});

test('time to reach each work level, kJ per kg and retention match the guide', () => {
 assert.equal(Math.round(minutesToReach(1000, 200)), 83);
 assert.equal(formatDuration(minutesToReach(1000, 150)), '1 h 51 min');
 assert.equal(formatDuration(minutesToReach(2000, 180)), '3 h 5 min');
 assert.equal(formatDuration(minutesToReach(3000, 220)), '3 h 47 min');
 assert.equal(formatDuration(minutesToReach(2000, 220)), '2 h 32 min');
 assert.equal(Math.round(kjPerKg(1000, 75)), 13);
 assert.equal(kjPerKg(3000, 75), 40);
 assert.equal(retainedPercent(232, 250), 93);
});

test('the FAQ figures match the arithmetic', () => {
 const answers = pageMeta(PATH).faq!.map(item => item.a).join(' ');
 const critKj = (250 * 3600) / 1000;   // an hour at 250 W
 assert.ok(answers.includes(`one-hour criterium at an average of 250 W is about ${critKj} kJ`), `crit work isn't ${critKj} kJ`);
 assert.ok(answers.includes(`about ${Math.round(kjPerKg(3000, 55))} kJ/kg for a 55 kg climber`));
 assert.ok(answers.includes(`but ${Math.round(kjPerKg(3000, 85))} kJ/kg for an 85 kg rider`));
});

test('the guide pre-renders with one h1, answers first and its FAQ matches FAQPage markup', async () => {
 const render = await renderer();
 const meta = pageMeta(PATH);
 const page = render(PATH);
 assert.equal((page.match(/<h1[ >]/g) || []).length, 1);
 assert.ok(text(page).includes('Durability is how much of your fresh power you keep after hours of riding.'));
 for (const cell of ['1 h 51 min', '4 h 38 min', '3 h 47 min']) assert.ok(text(page).includes(cell), `table doesn't show ${cell}`);
 assert.ok(text(page).includes('you kept 93% of it, a drop of 7%'));
 assert.ok(text(page).includes('386 W to 375 W'));
 const faq = jsonLd(meta).find(block => (block as {'@type': string})['@type'] === 'FAQPage') as {mainEntity: unknown[]};
 assert.equal(faq.mainEntity.length, meta.faq!.length);
 for (const {q, a} of meta.faq!) {
  assert.ok(page.includes(escapeHtml(q)), `doesn't show "${q}"`);
  assert.ok(page.includes(escapeHtml(a)), `doesn't show the answer to "${q}"`);
 }
});

test('no promised gains, dated wording, filler or claims that accounts are live, and a health caution', async () => {
 const render = await renderer();
 const page = text(render(PATH));
 assert.ok(!/guarantee|you will (gain|get faster)|unlock|next level|seamless|crush your goals/i.test(page), 'promise or filler');
 assert.ok(!/\b(currently|this year|recently|the latest)\b/i.test(page), 'dated wording');
 assert.ok(!/sign up now|create (a|your) free account/i.test(page), 'account call to action');
 assert.ok(/check with a doctor/.test(page), 'missing health caution');
});

test('the guide is listed on /guides/ and linked from related guides', async () => {
 const render = await renderer();
 for (const path of ['/guides/', '/guides/critical-power-w-prime/', '/guides/road-race-vs-criterium/']) {
  assert.ok(render(path).split('<footer')[0].includes(`href="${PATH}"`), `${path} doesn't link to the durability guide`);
 }
});

test('the critical power guide no longer says the app can’t calculate CP or W′', async () => {
 const render = await renderer();
 assert.ok(!/doesn’t calculate critical power/.test(text(render('/guides/critical-power-w-prime/'))));
});
