import {DEFAULT_DESCRIPTION, fullTitle, NOT_FOUND, OG_IMAGE, PageMeta, SITE_NAME, siteUrl} from './site';

// Head tags + JSON-LD for a public page. Rendered to strings by the
// pre-renderer and applied to document.head by the client, so both agree.
// Structured data only states facts the page itself shows: no ratings,
// reviews, user counts, prices or author credentials. FAQ markup comes from
// the same data the page renders, so it can't drift from the visible text.

export interface HeadTag {tag: 'meta' | 'link'; attrs: Record<string, string>}

export function headTags(meta: PageMeta): HeadTag[] {
 const url = siteUrl() + meta.path;
 const image = siteUrl() + OG_IMAGE;
 const title = fullTitle(meta);
 const tags: HeadTag[] = [
  {tag: 'meta', attrs: {name: 'description', content: meta.description}},
  {tag: 'meta', attrs: {name: 'robots', content: meta.noindex ? 'noindex, follow' : 'index, follow'}},
  {tag: 'link', attrs: {rel: 'canonical', href: url}},
  {tag: 'meta', attrs: {property: 'og:site_name', content: SITE_NAME}},
  {tag: 'meta', attrs: {property: 'og:type', content: meta.kind === 'article' ? 'article' : 'website'}},
  {tag: 'meta', attrs: {property: 'og:title', content: title}},
  {tag: 'meta', attrs: {property: 'og:description', content: meta.description}},
  {tag: 'meta', attrs: {property: 'og:url', content: url}},
  {tag: 'meta', attrs: {property: 'og:image', content: image}},
  {tag: 'meta', attrs: {property: 'og:image:width', content: '1200'}},
  {tag: 'meta', attrs: {property: 'og:image:height', content: '630'}},
  {tag: 'meta', attrs: {property: 'og:image:alt', content: 'SurgeIQ Lab — Train with structure. Understand your progress.'}},
  {tag: 'meta', attrs: {name: 'twitter:card', content: 'summary_large_image'}},
  {tag: 'meta', attrs: {name: 'twitter:title', content: title}},
  {tag: 'meta', attrs: {name: 'twitter:description', content: meta.description}},
  {tag: 'meta', attrs: {name: 'twitter:image', content: image}},
 ];
 if (meta.kind === 'article' && meta.published) {
  tags.push({tag: 'meta', attrs: {property: 'article:published_time', content: meta.published}});
  if (meta.updated) tags.push({tag: 'meta', attrs: {property: 'article:modified_time', content: meta.updated}});
 }
 // The 404 page answers for any address, so it claims none.
 if (meta === NOT_FOUND) return tags.filter(({attrs}) => attrs.rel !== 'canonical' && attrs.property !== 'og:url');
 return tags;
}

const organization = () => ({'@type': 'Organization', name: SITE_NAME, url: siteUrl() + '/', logo: siteUrl() + '/apple-touch-icon.png'});

export function breadcrumbLd(meta: PageMeta) {
 const items = [{label: SITE_NAME, path: '/'}, ...meta.crumbs];
 return {
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: items.map((item, index) => ({
   '@type': 'ListItem', position: index + 1, name: item.label, item: siteUrl() + item.path,
  })),
 };
}

export function jsonLd(meta: PageMeta): object[] {
 const url = siteUrl() + meta.path;
 const blocks: object[] = [];
 if (meta.path === '/') {
  blocks.push({'@context': 'https://schema.org', '@type': 'WebSite', name: SITE_NAME, url: siteUrl() + '/', description: DEFAULT_DESCRIPTION});
  blocks.push({
   '@context': 'https://schema.org', '@type': 'WebApplication', name: SITE_NAME, url: siteUrl() + '/',
   applicationCategory: 'SportsApplication', operatingSystem: 'Web browser',
   description: 'Structured cycling workouts, multi-week training plans for athletes and coaches, and FIT workout file export for bike computers.',
  });
 }
 if (meta.kind === 'article') {
  blocks.push({
   '@context': 'https://schema.org', '@type': 'Article', headline: meta.title, description: meta.description,
   mainEntityOfPage: url, url, image: siteUrl() + OG_IMAGE,
   datePublished: meta.published, dateModified: meta.updated || meta.published,
   author: organization(), publisher: organization(),
  });
 }
 if (meta.kind === 'tool') {
  blocks.push({
   '@context': 'https://schema.org', '@type': 'WebApplication', name: meta.title, url, description: meta.description,
   applicationCategory: 'SportsApplication', operatingSystem: 'Web browser', isPartOf: {'@type': 'WebSite', name: SITE_NAME, url: siteUrl() + '/'},
  });
 }
 if (meta.faq?.length) {
  blocks.push({
   '@context': 'https://schema.org', '@type': 'FAQPage',
   mainEntity: meta.faq.map(({q, a}) => ({'@type': 'Question', name: q, acceptedAnswer: {'@type': 'Answer', text: a}})),
  });
 }
 if (meta.crumbs.length) blocks.push(breadcrumbLd(meta));
 return blocks;
}

const escapeAttr = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

// Pre-renderer: the full <head> fragment for a page.
export function headHtml(meta: PageMeta): string {
 const tags = headTags(meta).map(({tag, attrs}) =>
  `<${tag} ${Object.entries(attrs).map(([k, v]) => `${k}="${escapeAttr(v)}"`).join(' ')}>`);
 const scripts = jsonLd(meta).map(block =>
  `<script type="application/ld+json">${JSON.stringify(block).replace(/</g, '\\u003c')}</script>`);
 return [`<title>${escapeAttr(fullTitle(meta))}</title>`, ...tags, ...scripts].join('\n    ');
}

// Client: apply the same tags when navigating between public pages.
export function applyHead(meta: PageMeta) {
 document.title = fullTitle(meta);
 // Canonical and og:url go first: the 404 page has neither, so it must not keep the last page's.
 document.head.querySelectorAll('[data-seo], link[rel="canonical"], meta[property="og:url"]').forEach(node => node.remove());
 for (const {tag, attrs} of headTags(meta)) {
  const key = attrs.name ? `meta[name="${attrs.name}"]` : attrs.property ? `meta[property="${attrs.property}"]` : `link[rel="${attrs.rel}"]`;
  document.head.querySelectorAll(key).forEach(node => node.remove());
  const element = document.createElement(tag);
  Object.entries(attrs).forEach(([k, v]) => element.setAttribute(k, v));
  element.setAttribute('data-seo', '');
  document.head.appendChild(element);
 }
 document.head.querySelectorAll('script[type="application/ld+json"]').forEach(node => node.remove());
 for (const block of jsonLd(meta)) {
  const script = document.createElement('script');
  script.type = 'application/ld+json';
  script.text = JSON.stringify(block);
  document.head.appendChild(script);
 }
}

// App (authenticated) screens are never search landing pages.
export function applyAppHead() {
 document.title = SITE_NAME;
 document.head.querySelectorAll('[data-seo], link[rel="canonical"], script[type="application/ld+json"]').forEach(node => node.remove());
 let robots = document.head.querySelector('meta[name="robots"]');
 if (!robots) {
  robots = document.createElement('meta');
  robots.setAttribute('name', 'robots');
  document.head.appendChild(robots);
 }
 robots.setAttribute('content', 'noindex, nofollow');
}
