// @covers frontend/src/public/pages/NotFound.tsx
// @covers frontend/src/routes/RootRoutes.tsx
// @covers frontend/src/public/seo.ts
// @covers frontend/src/public/site.ts
// @covers frontend/src/entry-server.tsx
// @covers frontend/scripts/prerender.mjs
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import {createReadStream, existsSync, statSync} from 'node:fs';
import {createServer, type Server} from 'node:http';
import net from 'node:net';
import path from 'node:path';

const frontendDir = path.resolve(process.cwd(), 'frontend');
const MISSING = '/guides/no-such-guide/';
const DESCRIPTION = 'There\u2019s no page at this address.';
const LEDE = DESCRIPTION + ' The link may be out of date, or the address may have a typo.';
const GA_ID = 'G-TEST4040';

let accountsOn: ChildProcess | undefined;
let accountsOnURL = '';
let accountsOff: ChildProcess | undefined;
let accountsOffURL = '';

function freePort(): Promise<number> {
 return new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
   const address = server.address();
   if (!address || typeof address === 'string') {
    server.close();
    reject(new Error('Could not reserve a port for the dev server'));
    return;
   }
   const {port} = address;
   server.close(error => error ? reject(error) : resolve(port));
  });
 });
}

// `pageHost` can differ from the address Vite binds. accounts-off.localhost
// resolves to loopback in the browser, and it is not a host where accounts are
// offered. Readiness is probed on the bound address.
async function startVite(listenHost: string, pageHost = listenHost): Promise<{child: ChildProcess; url: string}> {
 const port = await freePort();
 const url = `http://${pageHost}:${port}`;
 const probeURL = `http://${listenHost}:${port}`;
 let log = '';
 const child = spawn(process.execPath, [
  path.join(frontendDir, 'node_modules/vite/bin/vite.js'),
  '--host', listenHost,
  '--port', String(port),
  '--strictPort',
 ], {
  cwd: frontendDir,
  stdio: ['ignore', 'pipe', 'pipe'],
  // A configured API would turn accounts on for every host, and send requests past the mock below.
  env: {...process.env, BROWSER: 'none', VITE_API_BASE_URL: ''},
 });
 child.stdout?.on('data', chunk => { log += chunk; });
 child.stderr?.on('data', chunk => { log += chunk; });
 try {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
   if (child.exitCode != null) throw new Error(`Vite exited early\n${log}`);
   try {
    const response = await fetch(probeURL);
    if (response.ok) return {child, url};
   } catch {
    // The server is not accepting connections yet.
   }
   await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error(`Vite did not start\n${log}`);
 } catch (error) {
  child.kill('SIGTERM');
  throw error;
 }
}

test.beforeAll(async () => {
 const on = await startVite('127.0.0.1');
 accountsOn = on.child;
 accountsOnURL = on.url;
 const off = await startVite('127.0.0.1', 'accounts-off.localhost');
 accountsOff = off.child;
 accountsOffURL = off.url;
});

test.afterAll(() => {
 accountsOn?.kill('SIGTERM');
 accountsOff?.kill('SIGTERM');
});

function onward(page: Page) {
 return page.getByRole('region', {name: 'Try one of these instead'});
}

async function expectNotFound(page: Page) {
 await expect(page.getByRole('heading', {level: 1, name: 'Page not found'})).toBeVisible();
 await expect(page.getByText(LEDE)).toBeVisible();
 await expect(page.locator('input[type="password"]')).toHaveCount(0);
 await expect(page.getByRole('heading', {name: 'Welcome back.'})).toHaveCount(0);
 const steps = onward(page);
 await expect(steps.getByRole('link', {name: 'Home'})).toBeVisible();
 await expect(steps.getByRole('link', {name: 'Free tools'})).toBeVisible();
 await expect(steps.getByRole('link', {name: 'Guides'})).toBeVisible();
 await expect(steps.getByText('See what SurgeIQ Lab does.')).toBeVisible();
 await expect(steps.getByText('Work out your zones, plan a climb or build a workout.')).toBeVisible();
 await expect(steps.getByText('Read about power, pacing and training.')).toBeVisible();
 await expect(page.getByRole('navigation', {name: 'Breadcrumb'})).toHaveCount(0);
}

async function head(page: Page) {
 return page.evaluate(() => ({
  title: document.title,
  robots: document.querySelector('meta[name="robots"]')?.getAttribute('content') ?? '',
  description: document.querySelector('meta[name="description"]')?.getAttribute('content') ?? '',
  canonical: document.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? '',
  ogUrl: document.querySelector('meta[property="og:url"]')?.getAttribute('content') ?? '',
  jsonLd: document.querySelectorAll('script[type="application/ld+json"]').length,
 }));
}

test('an unknown address shows Page not found and links onward, never sign-in @smoke', async ({page}) => {
 await page.goto(accountsOffURL + MISSING);
 await expectNotFound(page);
 await expect(page).toHaveTitle('Page not found | SurgeIQ Lab');
 const tags = await head(page);
 expect(tags.robots).toBe('noindex, follow');
 expect(tags.description).toBe(DESCRIPTION);
 expect(tags.canonical).toBe('');
 expect(tags.ogUrl).toBe('');
 expect(tags.jsonLd).toBe(0);

 await onward(page).getByRole('link', {name: 'Home'}).click();
 await expect(page.getByRole('heading', {name: 'Your cycling stats. Free.'})).toBeVisible();
 await expect(page).toHaveURL(accountsOffURL + '/');

 await page.goto(accountsOffURL + MISSING);
 await onward(page).getByRole('link', {name: 'Free tools'}).click();
 await expect(page.getByRole('heading', {level: 1, name: 'Cycling Training Tools'})).toBeVisible();
 await expect(page).toHaveURL(accountsOffURL + '/tools/');
 expect((await head(page)).canonical).toMatch(/\/tools\/$/);

 await page.goto(accountsOffURL + MISSING);
 await onward(page).getByRole('link', {name: 'Guides'}).click();
 await expect(page.getByRole('heading', {level: 1, name: 'Cycling Training Guides'})).toBeVisible();
 await expect(page).toHaveURL(accountsOffURL + '/guides/');

 for (const path of ['/login', '/today', '/signup']) {
  await page.goto(accountsOffURL + path);
  await expectNotFound(page);
  await expect(page).toHaveURL(accountsOffURL + path);
 }
});

test('opening a missing address from a real page drops that page\u2019s canonical URL @smoke', async ({page}) => {
 await page.goto(accountsOffURL + '/guides/');
 await expect(page.getByRole('heading', {level: 1, name: 'Cycling Training Guides'})).toBeVisible();
 await expect.poll(() => head(page)).toMatchObject({
  canonical: expect.stringMatching(/\/guides\/$/),
  ogUrl: expect.stringMatching(/\/guides\/$/),
 });
 await expect.poll(async () => (await head(page)).jsonLd).toBeGreaterThan(0);
 await expect.poll(async () => (await head(page)).description).not.toBe(DESCRIPTION);

 await page.evaluate(path => {
  window.history.pushState(null, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
 }, MISSING);

 await expectNotFound(page);
 await expect(page).toHaveURL(accountsOffURL + MISSING);
 const tags = await head(page);
 expect(tags.title).toBe('Page not found | SurgeIQ Lab');
 expect(tags.robots).toBe('noindex, follow');
 expect(tags.description).toBe(DESCRIPTION);
 expect(tags.canonical).toBe('');
 expect(tags.ogUrl).toBe('');
 expect(tags.jsonLd).toBe(0);
 await expect(page.getByRole('heading', {level: 1, name: 'Cycling Training Guides'})).toHaveCount(0);
});

test('with accounts on, a missing address opens sign-in and a real guide stays itself', async ({page}) => {
 await page.route('http://localhost:8000/**', route => route.fulfill({
  status: 401,
  contentType: 'application/json',
  body: JSON.stringify({detail: 'Authentication credentials were not provided.'}),
 }));

 await page.goto(accountsOnURL + '/login');
 await expect(page.getByRole('heading', {name: 'Welcome back.'})).toBeVisible();
 await expect(page.locator('#password')).toBeVisible();
 await expect(page.getByRole('heading', {name: 'Page not found'})).toHaveCount(0);

 await page.goto(accountsOnURL + MISSING);
 await expect(page.getByRole('heading', {name: 'Welcome back.'})).toBeVisible();
 await expect(page.getByRole('heading', {name: 'Page not found'})).toHaveCount(0);

 await page.goto(accountsOnURL + '/guides/');
 await expect(page.getByRole('heading', {level: 1, name: 'Cycling Training Guides'})).toBeVisible();
 await expect(page.getByRole('heading', {name: 'Page not found'})).toHaveCount(0);
});

function runNode(args: string[], env: NodeJS.ProcessEnv): Promise<void> {
 return new Promise((resolve, reject) => {
  const child = spawn(process.execPath, args, {cwd: frontendDir, env, stdio: ['ignore', 'pipe', 'pipe']});
  let log = '';
  const keep = (chunk: Buffer | string) => {
   log += chunk.toString();
   if (log.length > 8000) log = log.slice(-8000);
  };
  child.stdout?.on('data', keep);
  child.stderr?.on('data', keep);
  child.once('error', reject);
  child.once('exit', code => {
   if (code === 0) resolve();
   else reject(new Error(`node ${args.join(' ')} exited ${code}\n${log}`));
  });
 });
}

// Serves the production build so the test can read the host's error document, not the dev shell.
function startDistServer(root: string): Promise<{url: string; close: () => Promise<void>}> {
 const server: Server = createServer((req, res) => {
  const pathname = decodeURIComponent(new URL(req.url || '/', 'http://127.0.0.1').pathname);
  const relative = pathname.endsWith('/') ? pathname + 'index.html' : pathname;
  const file = path.normalize(path.join(root, relative));
  const rootWithSep = path.normalize(root + path.sep);
  if (!file.startsWith(rootWithSep) && file !== path.normalize(root) || !existsSync(file) || !statSync(file).isFile()) {
   res.writeHead(404).end('missing');
   return;
  }
  const type = file.endsWith('.xml') ? 'application/xml; charset=utf-8' : 'text/html; charset=utf-8';
  res.writeHead(200, {'content-type': type});
  createReadStream(file).pipe(res);
 });
 return new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
   const address = server.address();
   if (!address || typeof address === 'string') {
    reject(new Error('Could not start the built-file server'));
    return;
   }
   resolve({
    url: `http://127.0.0.1:${address.port}`,
    close: () => new Promise(done => server.close(() => done())),
   });
  });
 });
}

test('the built error page is Page not found, omits analytics, and stays out of the sitemap', async ({browser}) => {
 test.setTimeout(240_000);
 const viteBin = path.join(frontendDir, 'node_modules/vite/bin/vite.js');
 const buildEnv = {
  ...process.env,
  BROWSER: 'none',
  VITE_API_BASE_URL: '',
  VITE_GA_MEASUREMENT_ID: GA_ID,
  SITE_URL: 'http://localhost:4173',
  ALLOW_NO_CONTACT_EMAIL: '1',
 };
 await runNode([viteBin, 'build'], buildEnv);
 await runNode([viteBin, 'build', '--ssr', 'src/entry-server.tsx', '--outDir', 'dist-ssr'], buildEnv);
 await runNode([path.join(frontendDir, 'scripts/prerender.mjs')], buildEnv);

 const dist = await startDistServer(path.join(frontendDir, 'dist'));
 const context = await browser.newContext({javaScriptEnabled: false});
 const page = await context.newPage();
 try {
  await page.goto(dist.url + '/404.html');
  await expectNotFound(page);
  await expect(page).toHaveTitle('Page not found | SurgeIQ Lab');
  const tags = await head(page);
  expect(tags.robots).toBe('noindex, follow');
  expect(tags.description).toBe(DESCRIPTION);
  expect(tags.canonical).toBe('');
  expect(tags.ogUrl).toBe('');
  expect(tags.jsonLd).toBe(0);
  const html = await page.content();
  expect(html).not.toContain('googletagmanager');
  expect(html).not.toContain(GA_ID);

  await page.goto(dist.url + '/');
  const home = await page.content();
  expect(home).toContain(GA_ID);
  expect(home).toContain('googletagmanager.com/gtag/js');
  expect(home).not.toContain('<h1>Page not found</h1>');

  const sitemap = await page.request.get(dist.url + '/sitemap.xml');
  expect(sitemap.ok()).toBe(true);
  const xml = await sitemap.text();
  expect(xml).toContain('/guides/');
  expect(xml).not.toContain('404.html');
 } finally {
  await context.close();
  await dist.close();
 }
});
