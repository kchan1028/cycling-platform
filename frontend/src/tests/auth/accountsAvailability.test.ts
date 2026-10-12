import {test} from 'node:test';
import assert from 'node:assert/strict';
import {isLocalhost} from '../../features';
import {headTags, jsonLd} from '../../public/seo';
import {PAGES, pageMeta} from '../../public/site';
import {escapeHtml, renderer} from '../renderRoutes';

const LOCAL = ['localhost', '127.0.0.1'];
const DEPLOYED = [
 'surgeiqlab.com', 'www.surgeiqlab.com', 'dev.surgeiqlab.com', 'staging.surgeiqlab.com',
 'cycling-ai-git-feature.vercel.app', 'localhost.example.com', '127.0.0.1.nip.io', '0.0.0.0', '192.168.1.20',
];
const AUTH_ROUTES = ['/login', '/signup', '/register', '/today', '/calendar', '/profile', '/not-a-page'];
const AUTH_CTAS = ['href="/today"', 'Log in', 'Create an account', 'Create a coach account', 'Save it to a training plan', 'Start planning your training'];
const COMING_SOON = 'Account features coming soon';
const FREE_TODAY = 'Free today. More features coming soon.';

test('only localhost and 127.0.0.1 count as local', () => {
 for (const host of LOCAL) assert.equal(isLocalhost(host), true, host);
 for (const host of DEPLOYED) assert.equal(isLocalhost(host), false, host);
 assert.equal(isLocalhost(''), false);
});

test('without a browser window (pre-render) accounts are treated as deployed', () => {
 assert.equal(isLocalhost(), false);
});

test('localhost shows sign-in and sign-up entry points', async () => {
 for (const host of LOCAL) {
  const render = await renderer(host);
  const home = render('/');
  for (const cta of ['href="/today"', 'Log in', 'Create an account', 'Start planning your training']) assert.ok(home.includes(cta), `${host} home missing ${cta}`);
  assert.ok(render('/athletes/').includes('Create an account'), host);
  assert.ok(render('/coaches/').includes('Create a coach account'), host);
  assert.ok(render('/tools/workout-builder/').includes('Save it to a training plan'), host);
  assert.ok(!home.includes(COMING_SOON), host);
 }
});

test('localhost auth routes reach the account gate', async () => {
 const render = await renderer('localhost');
 for (const path of ['/login', '/today']) assert.ok(render(path).includes('Loading your account'), path);
});

test('deployed hosts hide every auth CTA and keep public tools working', async () => {
 for (const host of [...DEPLOYED, undefined]) {
  const render = await renderer(host);
  for (const path of ['/', '/accounts/', '/athletes/', '/coaches/', '/tools/', '/tools/workout-builder/', '/tools/power-zones/', '/guides/', '/about/']) {
   const markup = render(path);
   for (const cta of AUTH_CTAS) assert.ok(!markup.includes(cta), `${host ?? 'pre-render'} ${path} shows ${cta}`);
  }
  for (const path of ['/', '/athletes/', '/coaches/']) assert.ok(render(path).includes(COMING_SOON), `${host ?? 'pre-render'} ${path} missing coming-soon note`);
  assert.ok(render('/').includes('Build a workout'));
  assert.ok(render('/tools/workout-builder/').includes('Download FIT workout'));
 }
});

test('deployed hosts never render the sign-in form for auth or app routes', async () => {
 for (const host of [...DEPLOYED, undefined]) {
  const render = await renderer(host);
  for (const path of AUTH_ROUTES) {
   const markup = render(path);
   assert.equal(markup, '', `${host ?? 'pre-render'} ${path} rendered ${markup.slice(0, 80)}`);
  }
 }
});

test('every public page carries the free-today note, linking to the accounts page', async () => {
 for (const host of ['localhost', 'surgeiqlab.com', undefined]) {
  const render = await renderer(host);
  for (const {path} of PAGES) {
   const markup = render(path);
   assert.ok(markup.includes(FREE_TODAY), `${host ?? 'pre-render'} ${path} missing free-today note`);
   assert.equal(markup.includes('href="/accounts/">See what'), path !== '/accounts/', path);
  }
 }
});

test('the accounts page is indexable, pre-rendered and its FAQ markup mirrors the page', async () => {
 const meta = pageMeta('/accounts/');
 assert.equal(meta.sitemap, true);
 assert.ok(!meta.noindex);
 const tags = headTags(meta);
 const attr = (key: string, value: string) => tags.find(t => t.attrs[key] === value)?.attrs;
 assert.equal(attr('name', 'robots')?.content, 'index, follow');
 assert.ok(attr('rel', 'canonical')?.href.endsWith('/accounts/'));
 assert.equal(attr('property', 'og:description')?.content, meta.description);
 assert.ok(meta.description.length <= 160, 'meta description too long for search snippets');

 const faq = jsonLd(meta).find((block: any) => block['@type'] === 'FAQPage') as any;
 assert.ok(faq, 'missing FAQPage structured data');
 assert.deepEqual(faq.mainEntity.map((q: any) => [q.name, q.acceptedAnswer.text]), meta.faq!.map(({q, a}) => [q, a]));

 const html = (await renderer())('/accounts/');
 assert.equal((html.match(/<h1[ >]/g) || []).length, 1);
 for (const {q, a} of meta.faq!) {
  assert.ok(html.includes(`<h3>${escapeHtml(q)}</h3>`), `FAQ question not rendered: ${q}`);
  assert.ok(html.includes(escapeHtml(a)), `FAQ answer not rendered: ${q}`);
 }
 for (const text of ['Coming very soon', 'Bookmark this site and check back soon.', 'Explore free tools']) {
  assert.ok(html.includes(escapeHtml(text)), `missing ${text}`);
 }
 for (const link of ['href="/tools/power-zones/"', 'href="/tools/workout-builder/"']) assert.ok(html.includes(link), `missing ${link}`);
 for (const path of ['/about/', '/privacy/']) assert.ok(!jsonLd(pageMeta(path)).some((block: any) => block['@type'] === 'FAQPage'), path);
});
