import {test} from 'node:test';
import assert from 'node:assert/strict';
import {accountsEnabled, isLocalhost} from '../../features';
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
const INVITE_NOTE = 'Accounts are invite-only for now. <a href="/accounts/">Request an invite</a>';
const SITE_NOTE = 'Free to use. Accounts are invite-only for now.';
const API = {VITE_API_BASE_URL: 'https://api.surgeiqlab.com/api'};

test('only localhost and 127.0.0.1 count as local', () => {
 for (const host of LOCAL) assert.equal(isLocalhost(host), true, host);
 for (const host of DEPLOYED) assert.equal(isLocalhost(host), false, host);
 assert.equal(isLocalhost(''), false);
});

test('without a browser window (pre-render) accounts are treated as deployed', () => {
 assert.equal(isLocalhost(), false);
 // No VITE_API_BASE_URL in the unit-test env, so no API to sign in against.
 assert.equal(accountsEnabled(), false);
});

test('localhost shows sign-in and sign-up entry points', async () => {
 for (const host of LOCAL) {
  const render = await renderer(host);
  const home = render('/');
  for (const cta of ['href="/today"', 'Log in', 'Create an account', 'Start planning your training']) assert.ok(home.includes(cta), `${host} home missing ${cta}`);
  assert.ok(render('/athletes/').includes('Create an account'), host);
  assert.ok(render('/coaches/').includes('Create a coach account'), host);
  assert.ok(render('/tools/workout-builder/').includes('Save it to a training plan'), host);
  assert.ok(!home.includes(INVITE_NOTE), host);
  assert.ok(!home.includes('coming soon'), host);
 }
});

test('a deployed build with an API offers sign-in and sign-up on every host, and in its pre-render', async () => {
 for (const host of [...DEPLOYED, undefined]) {
  const render = await renderer(host, API);
  const home = render('/');
  for (const cta of ['href="/today"', 'Log in', 'Start planning your training']) assert.ok(home.includes(cta), `${host ?? 'pre-render'} home missing ${cta}`);
  assert.ok(render('/athletes/').includes('Create an account'), host);
  assert.ok(render('/coaches/').includes('Create a coach account'), host);
  assert.ok(!home.includes(INVITE_NOTE), host);
  assert.ok(render('/accounts/').includes('aria-label="Request an invite"'), `${host ?? 'pre-render'} accounts page has no request form`);
  if (host) assert.ok(render('/today').includes('Loading your account'), host);
 }
});

test('localhost auth routes reach the account gate', async () => {
 const render = await renderer('localhost');
 for (const path of ['/login', '/today']) assert.ok(render(path).includes('Loading your account'), path);
});

test('a deployed build without an API hides every auth CTA and keeps public tools working', async () => {
 for (const host of [...DEPLOYED, undefined]) {
  const render = await renderer(host);
  for (const path of ['/', '/accounts/', '/athletes/', '/coaches/', '/tools/', '/tools/workout-builder/', '/tools/power-zones/', '/guides/', '/about/']) {
   const markup = render(path);
   for (const cta of AUTH_CTAS) assert.ok(!markup.includes(cta), `${host ?? 'pre-render'} ${path} shows ${cta}`);
  }
  for (const path of ['/', '/athletes/', '/coaches/']) assert.ok(render(path).includes(INVITE_NOTE), `${host ?? 'pre-render'} ${path} missing invite note`);
  const accounts = render('/accounts/');
  assert.ok(!accounts.includes('aria-label="Request an invite"'), `${host ?? 'pre-render'} shows a request form with no API to send it to`);
  assert.ok(accounts.includes('href="/contact/">contact us</a> to ask for one'), host);
  assert.ok(render('/').includes('Build a workout'));
  assert.ok(render('/tools/workout-builder/').includes('Download FIT workout'));
 }
});

test('a deployed build without an API shows Page not found, never the sign-in form, for auth and app routes', async () => {
 for (const host of [...DEPLOYED, undefined]) {
  const render = await renderer(host);
  for (const path of AUTH_ROUTES) {
   const markup = render(path);
   assert.ok(markup.includes('<h1>Page not found</h1>'), `${host ?? 'pre-render'} ${path} rendered ${markup.slice(0, 80)}`);
   for (const cta of [...AUTH_CTAS, 'Loading your account', 'type="password"']) assert.ok(!markup.includes(cta), `${host ?? 'pre-render'} ${path} shows ${cta}`);
  }
 }
});

test('every public page carries the invite-only note, linking to the accounts page', async () => {
 for (const host of ['localhost', 'surgeiqlab.com', undefined]) {
  const render = await renderer(host);
  for (const {path} of PAGES) {
   const markup = render(path);
   assert.ok(markup.includes(SITE_NOTE), `${host ?? 'pre-render'} ${path} missing invite-only note`);
   assert.ok(!markup.includes('coming soon'), `${host ?? 'pre-render'} ${path} still says coming soon`);
   assert.equal(markup.includes('data-track="related_resource_selected" href="/accounts/">Request an invite'), path !== '/accounts/', path);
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
 for (const text of ['Free accounts, invite-only for now', 'Request an invite', 'No invite yet?', 'Explore free tools']) {
  assert.ok(html.includes(escapeHtml(text)), `missing ${text}`);
 }
 for (const link of ['href="/tools/power-zones/"', 'href="/tools/workout-builder/"']) assert.ok(html.includes(link), `missing ${link}`);
 for (const path of ['/about/', '/privacy/']) assert.ok(!jsonLd(pageMeta(path)).some((block: any) => block['@type'] === 'FAQPage'), path);
});
