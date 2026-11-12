// Pre-renders the public site after `vite build` + `vite build --ssr`:
//  - dist/<path>/index.html for every public page (real HTML + per-page <head>)
//  - dist/app.html: the unrendered, noindex shell for signed-in app routes
//    (configure the host's SPA fallback to serve app.html, not index.html)
//  - dist/sitemap.xml and dist/robots.txt from the same page registry
// Requires SITE_URL (e.g. https://example.com) for canonical and sitemap URLs.
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');

if (!process.env.SITE_URL) {
 console.warn('[prerender] SITE_URL is not set; canonical and sitemap URLs will use http://localhost:4173. Set it for production builds.');
 process.env.SITE_URL = 'http://localhost:4173';
}
const site = process.env.SITE_URL.replace(/\/$/, '');

const {render, PAGES} = await import(pathToFileURL(join(root, 'dist-ssr', 'entry-server.js')).href);
const template = readFileSync(join(dist, 'index.html'), 'utf8');
const SEO_BLOCK = /<!--seo-->[\s\S]*?<!--\/seo-->/;

// App shell: never indexed, never pre-rendered.
writeFileSync(join(dist, 'app.html'), template.replace(SEO_BLOCK,
 '<title>SurgeIQ Lab</title>\n    <meta name="robots" content="noindex, nofollow">'));

for (const page of PAGES) {
 const {html, head} = render(page.path);
 // The privacy policy and contact page are the channel for data requests and
 // complaints, so a production build must publish a real address. Set
 // ALLOW_NO_CONTACT_EMAIL=1 only while accounts are off (no personal data held).
 if (page.path === '/contact/' && html.includes('data-contact-missing') && !site.includes('localhost') && process.env.ALLOW_NO_CONTACT_EMAIL !== '1') {
  throw new Error('[prerender] VITE_CONTACT_EMAIL is not set. Set it in frontend/.env before a production build.');
 }
 const out = template.replace(SEO_BLOCK, head).replace('<!--app-->', html);
 const file = page.path === '/' ? join(dist, 'index.html') : join(dist, page.path, 'index.html');
 mkdirSync(dirname(file), {recursive: true});
 writeFileSync(file, out);
}

const urls = PAGES.filter(p => p.sitemap).map(p =>
 `  <url><loc>${site}${p.path}</loc>${p.updated ? `<lastmod>${p.updated}</lastmod>` : ''}</url>`);
writeFileSync(join(dist, 'sitemap.xml'),
 `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`);

// App screens carry noindex themselves; robots.txt only keeps crawlers out of the API.
writeFileSync(join(dist, 'robots.txt'), `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${site}/sitemap.xml\n`);

console.log(`[prerender] ${PAGES.length} public pages, sitemap with ${urls.length} URLs, app.html shell.`);
