import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PAGES, pageMeta} from '../../public/site';
import {jsonLd} from '../../public/seo';
import {GARMIN_SERIES} from '../../public/pages/guides/garmin/shared';
import {escapeHtml, renderer} from '../renderRoutes';

const GUIDES = GARMIN_SERIES.map(g => g.path);
const MAIN = '/guides/export-workout-to-garmin/';
const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('each Garmin guide is an indexable article with search-length metadata and a unique title', () => {
 for (const path of GUIDES) {
  const meta = pageMeta(path);
  assert.equal(meta.kind, 'article', path);
  assert.equal(meta.sitemap, true, path);
  assert.ok(meta.title.length <= 60, `${path} title is ${meta.title.length} characters`);
  assert.ok(meta.description.length <= 160, `${path} description is ${meta.description.length} characters`);
  assert.ok(meta.published, path);
 }
 const titles = PAGES.map(p => p.title.toLowerCase());
 assert.equal(new Set(titles).size, titles.length, 'two pages share a title');
});

test('every guide pre-renders with one h1, the full series and Garmin sources', async () => {
 const render = await renderer();
 for (const path of GUIDES) {
  const page = render(path);
  assert.equal((page.match(/<h1[ >]/g) || []).length, 1, path);
  for (const other of GUIDES.filter(p => p !== path)) assert.ok(page.includes(`href="${other}"`), `${path} doesn't link to ${other}`);
  assert.ok(page.includes('https://www8.garmin.com/manuals/'), `${path} cites no Garmin manual`);
 }
});

test('visible FAQs match their FAQPage markup', async () => {
 const render = await renderer();
 for (const path of [MAIN, '/guides/garmin-workout-troubleshooting/']) {
  const meta = pageMeta(path);
  const page = render(path);
  const faq = jsonLd(meta).find(block => (block as {'@type': string})['@type'] === 'FAQPage') as {mainEntity: unknown[]};
  assert.equal(faq.mainEntity.length, meta.faq!.length, path);
  for (const {q, a} of meta.faq!) {
   assert.ok(page.includes(escapeHtml(q)), `${path} doesn't show "${q}"`);
   assert.ok(page.includes(escapeHtml(a)), `${path} doesn't show the answer to "${q}"`);
  }
 }
});

test('the guides match the product and Garmin: no direct sync, no workout import into Garmin Connect', async () => {
 const render = await renderer();
 const main = text(render(MAIN));
 assert.ok(main.includes('Garmin Connect can’t import that file'));
 assert.ok(main.includes('Training API'));
 assert.ok(main.includes('Training › Workouts'));
 for (const path of GUIDES) {
  const page = text(render(path));
  assert.ok(!/(select|click|tap|press) sync to garmin/i.test(page), `${path} tells riders to use a sync button that doesn't exist`);
  assert.ok(!/automatically (sync|send)s? (your )?(workouts|training plan|week)/i.test(page.replace(/fill your Garmin calendar automatically/g, '')),
   `${path} claims automatic sync`);
 }
});

test('no marketing filler in the Garmin guides', async () => {
 const render = await renderer();
 const banned = /unlock your potential|next level|maximi[sz]e (your )?performance|peak performance|optimi[sz]e every ride|transform your training|seamless|powerful training platform|whether you’re a beginner|cycling journey|crush your goals/i;
 for (const path of GUIDES) assert.ok(!banned.test(text(render(path))), `${path} has marketing filler`);
});

test('the export guide is linked from the hubs, the workout builder and the FIT guide', async () => {
 const render = await renderer();
 for (const path of ['/guides/', '/cycling/', '/athletes/', '/tools/workout-builder/', '/guides/fit-workout-files/']) {
  assert.ok(render(path).split('<footer')[0].includes(`href="${MAIN}"`), `${path} doesn't link to the export guide`);
 }
 const hub = render('/guides/');
 assert.ok(hub.includes('Getting workouts onto your Garmin'));
 for (const path of GUIDES) assert.ok(hub.includes(`href="${path}"`), `/guides/ doesn't list ${path}`);
});

test('a deployed build without an API shows accounts as invite-only, with no sign-in links', async () => {
 for (const host of ['surgeiqlab.com', undefined]) {
  const render = await renderer(host);
  for (const path of GUIDES) {
   const page = render(path);
   for (const cta of ['href="/today"', 'Log in', 'Create an account']) assert.ok(!page.includes(cta), `${host ?? 'pre-render'} ${path} shows ${cta}`);
   assert.ok(!page.includes('coming soon'), `${host ?? 'pre-render'} ${path} still says coming soon`);
  }
  assert.ok(render(MAIN).includes('Accounts are invite-only for now. <a href="/accounts/">Request an invite</a>'));
 }
});

test('a deployed build with an API links the export guide into the weekly plan', async () => {
 for (const host of ['surgeiqlab.com', undefined]) {
  const page = (await renderer(host, {VITE_API_BASE_URL: 'https://api.surgeiqlab.com/api'}))(MAIN);
  assert.ok(page.includes('href="/today"'), `${host ?? 'pre-render'} missing the plan link`);
  assert.ok(page.includes('Open your weekly plan'));
 }
});
