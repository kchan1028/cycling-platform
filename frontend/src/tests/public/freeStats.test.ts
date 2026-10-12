import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PAGES, pageMeta} from '../../public/site';
import {exampleTrainingBlock, loadModel} from '../../public/training-data';
import {escapeHtml, renderer} from '../renderRoutes';

test('the load model matches the backend: 42/7-day weighted averages, form = fitness − fatigue', () => {
 const [first, second] = loadModel([100, 0], 50);
 assert.equal(first.fitness, 50 + 50 / 42);
 assert.equal(first.fatigue, 50 + 50 / 7);
 assert.equal(second.fitness, first.fitness - first.fitness / 42);
 assert.equal(second.fatigue, first.fatigue - first.fatigue / 7);
 for (const point of [first, second]) assert.equal(point.form, point.fitness - point.fatigue);
});

test('the example block builds fitness, with fatigue in build weeks and freshness in easy weeks', () => {
 const days = exampleTrainingBlock();
 assert.equal(days.length, 84);
 assert.ok(days[83].fitness > days[0].fitness + 10, 'fitness should rise over the block');
 for (let week = 1; week <= 12; week++) {
  const end = days[week * 7 - 1];
  if (week % 4 === 0) assert.ok(end.form > 0, `easy week ${week} should end fresher`);
  else assert.ok(end.form < 0, `build week ${week} should end carrying fatigue`);
 }
 // Every day's load is a real example workout's estimate (or rest), scaled.
 assert.ok(days.every(day => day.load >= 0 && Number.isInteger(day.load)));
});

test('the homepage leads with free stats and pre-renders the demo and the load chart', async () => {
 const home = (await renderer())('/');
 assert.ok(home.includes('<h1>Your cycling stats. Free.</h1>'));
 for (const text of [
  'Understand your ride without another subscription.',
  'No subscription. No complicated setup. Just useful cycling insights.',
  'Other cycling platforms may reserve advanced analytics for paid plans.',
  'See what your numbers mean',
 ]) assert.ok(home.includes(escapeHtml(text)), `homepage missing: ${text}`);
 assert.match(home, /<a[^>]*href="\/tools\/power-zones\/"[^>]*>Get your cycling stats — free<\/a>/);

 // Demo: first scene with the tools' own numbers, paused until the client starts it.
 assert.ok(home.includes('class="demo paused"'));
 assert.ok(home.includes((250 / 72).toFixed(2)));
 assert.ok(home.includes('>Play</button>'));

 // Load chart: an accessible SVG plus the table view with all 12 weeks.
 assert.match(home, /<svg[^>]*role="img"[^>]*aria-label="Example 12-week training block/);
 assert.equal((home.match(/<tr><td>\d+<\/td>/g) || []).length, 12);
});

test('free positioning reaches titles, descriptions and the FAQ without unsupported claims', async () => {
 assert.match(pageMeta('/').title, /^Free Cycling Stats/);
 assert.match(pageMeta('/tools/power-zones/').title, /^Free /);
 assert.match(pageMeta('/tools/workout-builder/').title, /^Free /);
 assert.ok(pageMeta('/').description.includes('without another subscription'));
 assert.ok(pageMeta('/accounts/').faq!.some(item => item.q.includes('subscription')));
 for (const {path, description} of [pageMeta('/'), pageMeta('/tools/power-zones/'), pageMeta('/tools/workout-builder/'), pageMeta('/accounts/')]) {
  assert.ok(description.length <= 160, `${path} description is ${description.length} characters`);
 }

 const render = await renderer();

 // No page claims tools the product doesn't have, or that every competitor charges.
 for (const path of ['/', '/accounts/', '/tools/', '/about/']) {
  const markup = render(path);
  assert.ok(!/pacing (tool|calculator)|race (predictor|calculator)/i.test(markup), `${path} mentions a tool that doesn't exist`);
  assert.ok(!/(every|all) (other )?(cycling )?(platforms|apps|competitors) (charge|require)/i.test(markup), `${path} over-claims about competitors`);
 }
});

test('every public page credits Yippify in the footer', async () => {
 const render = await renderer();
 for (const {path} of PAGES) {
  const footer = render(path).split('<footer')[1] || '';
  assert.ok(footer.includes('Built by <a href="https://yippify.com" rel="noopener">Yippify.com</a>'), path);
 }
});
