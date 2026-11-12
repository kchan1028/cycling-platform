import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pageMeta} from '../../public/site';
import {jsonLd} from '../../public/seo';
import {blockWeeks, gapClosed, sessionLoad, stepResponse} from '../../public/trainingLoad';
import {escapeHtml, renderer} from '../renderRoutes';

const PATH = '/guides/training-load-fitness-fatigue/';
const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('the training load guide is an indexable article with search-length metadata', () => {
 const meta = pageMeta(PATH);
 assert.equal(meta.kind, 'article');
 assert.equal(meta.sitemap, true);
 assert.ok(meta.published);
 assert.ok(meta.title.length <= 60, `title is ${meta.title.length} characters`);
 assert.ok(meta.description.length <= 160, `description is ${meta.description.length} characters`);
});

// The guide's argument depends on these model results.
test('the model still supports the guide’s claims', () => {
 assert.ok(sessionLoad('recovery') < sessionLoad('endurance'), 'recovery should score below endurance');
 const step = stepResponse();
 const wk1 = step[6], wk6 = step[41];
 assert.ok(gapClosed(wk1.fatigue) > .6 && gapClosed(wk1.fitness) < .2, 'fatigue should react within a week, fitness should not');
 assert.ok(gapClosed(wk6.fitness) > .6 && gapClosed(wk6.fitness) < .7, 'fitness should cover about two thirds of the change in six weeks');
 const weeks = blockWeeks();
 for (const w of [3, 7, 11]) assert.ok(weeks[w - 1].form < 0, `form should be negative after hard week ${w}`);
 for (const w of [4, 8, 12]) assert.ok(weeks[w - 1].form > 0, `form should be positive after easy week ${w}`);
 assert.ok(weeks[10].fitness > weeks[0].fitness, 'fitness should rise across the block');
 assert.ok(weeks[3].fitness < weeks[2].fitness, 'fitness should dip a little in an easy week');
});

test('the guide pre-renders with one h1, answers first and its FAQ matches FAQPage markup', async () => {
 const render = await renderer();
 const meta = pageMeta(PATH);
 const page = render(PATH);
 assert.equal((page.match(/<h1[ >]/g) || []).length, 1);
 assert.ok(text(page).includes('Training load scores each ride from its duration and intensity: an hour at FTP scores 100.'));
 assert.ok(page.includes('trainingpeaks.com/learn/articles/what-is-the-performance-management-chart'), 'cites no PMC source');
 const faq = jsonLd(meta).find(block => (block as {'@type': string})['@type'] === 'FAQPage') as {mainEntity: unknown[]};
 assert.equal(faq.mainEntity.length, meta.faq!.length);
 for (const {q, a} of meta.faq!) {
  assert.ok(page.includes(escapeHtml(q)), `doesn't show "${q}"`);
  assert.ok(page.includes(escapeHtml(a)), `doesn't show the answer to "${q}"`);
 }
});

test('no promised gains, dated wording, filler or claims that accounts are live', async () => {
 const render = await renderer();
 const page = text(render(PATH));
 assert.ok(!/you will (gain|get faster)|guaranteed|unlock|next level|seamless|crush your goals/i.test(page), 'promise or filler');
 assert.ok(!/\b(currently|this year|recently|the latest)\b/i.test(page), 'dated wording');
 assert.ok(!/sign up now|create (a|your) free account/i.test(page), 'account call to action');
 assert.ok(/not individual training or medical advice/.test(page), 'missing caution');
});

test('the guide is listed on /guides/ and linked from the home page and the recovery guide', async () => {
 const render = await renderer();
 for (const path of ['/guides/', '/', '/guides/recovery-in-training-plans/']) {
  assert.ok(render(path).split('<footer')[0].includes(`href="${PATH}"`), `${path} doesn't link to the training load guide`);
 }
});
