import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pageMeta} from '../../public/site';
import {jsonLd} from '../../public/seo';
import {EFFORTS, TREND, TREND_RIDES, rpeLoad, sessionRpe, trend} from '../../public/rpe';
import {escapeHtml, renderer} from '../renderRoutes';

const PATH = '/guides/rpe-cycling/';
const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const backend = (file: string) => readFileSync(new URL(`../../../../backend/training/services/${file}`, import.meta.url), 'utf8');

test('the RPE guide is an indexable article with search-length metadata', () => {
 const meta = pageMeta(PATH);
 assert.equal(meta.kind, 'article');
 assert.equal(meta.sitemap, true);
 assert.ok(meta.title.length <= 60, `title is ${meta.title.length} characters`);
 assert.ok(meta.description.length <= 155, `description is ${meta.description.length} characters`);
 assert.equal(meta.faq?.length, 3);
});

test('effort ranges match the app’s planned sessions', () => {
 const source = backend('coaching/sessions.py');
 const rpe = (name: string) => EFFORTS.find(e => e.name === name)!.rpe.join('–');
 for (const [key, name] of [['easy', 'Recovery'], ['endurance', 'Endurance'], ['tempo', 'Tempo'], ['sweet_spot', 'Sweet spot'],
  ['threshold', 'Threshold'], ['vo2', 'VO2max']]) {
  assert.ok(source.includes(`'${key}': '${rpe(name)}/10'`), `${name} is ${rpe(name)} here but not in sessions.py`);
 }
 assert.equal(rpe('Anaerobic, sprint'), '9–10');
 assert.ok(source.includes(`'anaerobic': '9/10', 'sprint': '10/10`));
});

test('trend windows match the app’s RPE drift rule, and the example crosses its threshold', () => {
 const rules = backend('analysis_rules.py');
 assert.ok(rules.includes(`RPE_DRIFT_WINDOW_DAYS = ${TREND.recentWeeks * 7}\n`));
 assert.ok(rules.includes(`RPE_DRIFT_BASELINE_DAYS = ${TREND.baselineWeeks * 7}\n`));
 assert.ok(rules.includes('RPE_DRIFT_RISE = 1.0\n'));
 const t = trend();
 assert.equal(t.before.length + t.recent.length, TREND_RIDES.length);
 assert.equal(t.beforeAverage.toFixed(1), '4.2');
 assert.equal(t.recentAverage.toFixed(1), '5.3');
 assert.ok(t.recentAverage - t.beforeAverage >= 1);
});

test('the worked loads rank the rides in opposite orders', () => {
 assert.ok(backend('season_analysis.py').includes('return minutes / 60 * (rpe / 10) ** 2 * 100'));
 assert.deepEqual([rpeLoad(120, 4), rpeLoad(90, 5), rpeLoad(60, 7)], [32, 38, 49]);
 assert.deepEqual([sessionRpe(120, 4), sessionRpe(90, 5), sessionRpe(60, 7)], [480, 450, 420]);
});

test('the guide pre-renders with one h1, answers first and its FAQ matches FAQPage markup', async () => {
 const render = await renderer();
 const meta = pageMeta(PATH);
 const page = render(PATH);
 assert.equal((page.match(/<h1[ >]/g) || []).length, 1);
 const body = text(page);
 for (const s of ['RPE, or rating of perceived exertion, is your own score from 1 to 10', 'Below 55% of FTP', 'rated 4, 4, 5, 4 and 4, an average of 4.2',
  'rated 5, 6 and 5, an average of 5.3', '2 hours at RPE 4', 'Chart data', 'part of SurgeIQ Lab']) {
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
 for (const path of ['/guides/', '/guides/heart-rate-zones/', '/guides/training-load-fitness-fatigue/', '/guides/recovery-in-training-plans/']) {
  assert.ok(render(path).split('<footer')[0].includes(`href="${PATH}"`), `${path} doesn't link to the RPE guide`);
 }
});
