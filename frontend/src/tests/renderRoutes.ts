import {build} from 'esbuild';
import {createRequire} from 'node:module';
import vm from 'node:vm';

// The real route table (public pages + the gated app), bundled once and
// rendered in a fresh context per hostname. No hostname = no window, as in
// the build-time pre-render.
const bundle = build({
 stdin: {
  contents: `
   import React from 'react';
   import {renderToStaticMarkup} from 'react-dom/server';
   import {MemoryRouter} from 'react-router-dom';
   import RootRoutes from './src/routes/RootRoutes.tsx';
   export const render = path => renderToStaticMarkup(
    React.createElement(MemoryRouter, {initialEntries: [path]}, React.createElement(RootRoutes)),
   );
  `,
  // The frontend root (this file lives in src/tests/).
  resolveDir: new URL('../../', import.meta.url).pathname,
 },
 bundle: true,
 write: false,
 platform: 'node',
 format: 'cjs',
 // Production React, as in the real pre-render: no dev-only SSR warnings from the router.
 // The Vite env is a global each render context sets, so a test can build with e.g. VITE_API_BASE_URL.
 define: {'import.meta.env': '__VITE_ENV__', 'process.env.NODE_ENV': '"production"'},
 // The admin rule page imports docs/analysis-rules.md?raw; text gives the same string.
 loader: {'.css': 'empty', '.md': 'text'},
 logLevel: 'silent',
}).then(result => result.outputFiles[0].text);

export async function renderer(hostname?: string, env: Record<string, string> = {}) {
 const module = {exports: {} as {render: (path: string) => string}};
 vm.runInNewContext(await bundle, {
  module, exports: module.exports, require: createRequire(import.meta.url),
  __VITE_ENV__: env, process, console, TextEncoder, TextDecoder, setTimeout, clearTimeout, URL, URLSearchParams, structuredClone,
  ...(hostname ? {window: {location: {hostname, origin: 'https://' + hostname}}} : {}),
 });
 return module.exports.render;
}

// renderToStaticMarkup's text escaping, for matching rendered copy.
export const escapeHtml = (text: string) =>
 text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
