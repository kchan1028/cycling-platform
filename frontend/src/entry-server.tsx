import React from 'react';
import {renderToString} from 'react-dom/server';
import {Routes} from 'react-router-dom';
import {StaticRouter} from 'react-router-dom/server';
import {publicRoutes} from './public/routes';
import {headHtml} from './public/seo';
import NotFoundPage from './public/pages/NotFound';
import {NOT_FOUND, PAGES, pageMeta} from './public/site';

// Build-time pre-rendering of the public site (see scripts/prerender.mjs):
// real HTML and per-page <head> for crawlers and link previews.
export {PAGES};

export function render(path: string) {
 const html = renderToString(
  <StaticRouter location={path}>
   <Routes>{publicRoutes()}</Routes>
  </StaticRouter>
 );
 return {html, head: headHtml(pageMeta(path))};
}

// dist/404.html, for addresses with no page.
export function renderNotFound() {
 const html = renderToString(<StaticRouter location={NOT_FOUND.path}><NotFoundPage/></StaticRouter>);
 return {html, head: headHtml(NOT_FOUND)};
}
