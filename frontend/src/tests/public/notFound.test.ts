import {test} from 'node:test';
import assert from 'node:assert/strict';
import {headHtml} from '../../public/seo';
import {NOT_FOUND, PAGES} from '../../public/site';
import {renderer} from '../renderRoutes';

test('the 404 page is kept out of search and claims no address', () => {
 const head = headHtml(NOT_FOUND);
 assert.ok(head.includes('<title>Page not found | SurgeIQ Lab</title>'));
 assert.ok(head.includes('content="noindex, follow"'));
 assert.ok(!head.includes('canonical'));
 assert.ok(!head.includes('og:url'));
 assert.ok(!PAGES.includes(NOT_FOUND));
});

test('an unknown address shows the 404 page with links onward, and real pages still render', async () => {
 const render = await renderer('getsurgeiq.com');
 const markup = render('/guides/no-such-guide/');
 assert.equal((markup.match(/<h1[ >]/g) || []).length, 1);
 assert.ok(markup.includes('<h1>Page not found</h1>'));
 for (const path of ['/', '/tools/', '/guides/']) assert.ok(markup.includes(`href="${path}"><strong>`), path);
 assert.ok(!render('/guides/').includes('Page not found'));
});
