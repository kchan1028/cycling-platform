// Pre-renders the public site after `vite build` + `vite build --ssr`:
//  - dist/<path>/index.html for every public page (real HTML + per-page <head>)
//  - dist/app.html: the unrendered, noindex shell for signed-in app routes
//    (configure the host's SPA fallback to serve app.html, not index.html)
//  - dist/404.html: the noindex "Page not found" page; set it as the host's error document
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

const {render, renderNotFound, PAGES} = await import(pathToFileURL(join(root, 'dist-ssr', 'entry-server.js')).href);
const template = readFileSync(join(dist, 'index.html'), 'utf8');
const SEO_BLOCK = /<!--seo-->[\s\S]*?<!--\/seo-->/;

// Google Analytics 4, public pages only: app.html never gets it, and moving from
// the public site into the app is a full page load, so app routes aren't tracked.
// Consent Mode v2: analytics cookies are denied by default in the EEA, UK and
// Switzerland (GA sends cookieless pings) and for browsers sending Global Privacy
// Control; granted elsewhere. Ad storage stays denied everywhere.
const GA_ID = process.env.VITE_GA_MEASUREMENT_ID || '';
if (GA_ID && !/^G-[A-Z0-9]{4,}$/.test(GA_ID)) throw new Error(`[prerender] VITE_GA_MEASUREMENT_ID looks wrong: ${GA_ID}`);
const CONSENT_REGIONS = ['AT','BE','BG','HR','CY','CZ','DK','EE','FI','FR','DE','GR','HU','IE','IT','LV','LT','LU','MT','NL','PL','PT','RO','SK','SI','ES','SE','IS','LI','NO','GB','CH'];
const GA_TAG = GA_ID ? `
    <script>
      window.dataLayer = window.dataLayer || [];
      function gtag(){dataLayer.push(arguments);}
      var ads = {ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied'};
      gtag('consent', 'default', Object.assign({analytics_storage: 'denied', region: ${JSON.stringify(CONSENT_REGIONS)}}, ads));
      gtag('consent', 'default', Object.assign({analytics_storage: navigator.globalPrivacyControl ? 'denied' : 'granted'}, ads));
      gtag('js', new Date());
      gtag('config', '${GA_ID}');
    </script>
    <script async src="https://www.googletagmanager.com/gtag/js?id=${GA_ID}"></script>` : '';

// App shell: never indexed, never pre-rendered.
writeFileSync(join(dist, 'app.html'), template.replace(SEO_BLOCK,
 '<title>SurgeIQ Lab</title>\n    <meta name="robots" content="noindex, nofollow">'));

// No analytics here: the host can serve this page for app addresses too (a shared ride, an invite link), and
// those addresses must not be sent to Google.
const notFound = renderNotFound();
writeFileSync(join(dist, '404.html'), template.replace(SEO_BLOCK, notFound.head).replace('<!--app-->', notFound.html));

for (const page of PAGES) {
 const {html, head} = render(page.path);
 // The privacy policy and contact page are the channel for data requests and
 // complaints, so a production build must publish a real address. Set
 // ALLOW_NO_CONTACT_EMAIL=1 only while accounts are off (no personal data held).
 if (page.path === '/contact/' && html.includes('data-contact-missing') && !site.includes('localhost') && process.env.ALLOW_NO_CONTACT_EMAIL !== '1') {
  throw new Error('[prerender] VITE_CONTACT_EMAIL is not set. Set it in frontend/.env before a production build.');
 }
 const out = template.replace(SEO_BLOCK, head + GA_TAG).replace('<!--app-->', html);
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

console.log(`[prerender] ${PAGES.length} public pages, sitemap with ${urls.length} URLs, app.html shell, 404.html${GA_ID ? `, Google Analytics ${GA_ID} on public pages` : ', no analytics'}.`);
