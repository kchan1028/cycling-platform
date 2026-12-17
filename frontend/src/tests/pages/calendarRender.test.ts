import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
import vm from 'node:vm';

test('the calendar tab renders inside App without undefined handlers', async () => {
 const result = await build({
  stdin: {
   contents: `
    import React from 'react';
    import {renderToStaticMarkup} from 'react-dom/server';
    import {StaticRouter} from 'react-router-dom/server';
    import App from './src/App.tsx';
    export const markup = renderToStaticMarkup(
     React.createElement(StaticRouter, {location: '/calendar'}, React.createElement(App)),
    );
   `,
   // The frontend root (this file lives in src/tests/pages/).
   resolveDir: new URL('../../../', import.meta.url).pathname,
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'cjs',
  define: {'import.meta.env': '{}'},
  // AdminRules imports docs/analysis-rules.md?raw; text gives the same string.
  loader: {'.css': 'empty', '.md': 'text'},
 });
 const module = {exports: {} as {markup: string}};
 vm.runInNewContext(result.outputFiles[0].text, {
  module, exports: module.exports, require: createRequire(import.meta.url),
  process, console, TextEncoder, TextDecoder, setTimeout, clearTimeout, URL, URLSearchParams,
 });
 for (const label of ['Training Calendar', 'Month', 'Week', 'Day', 'Today', 'Add workout']) {
  assert.ok(module.exports.markup.includes(label), 'Missing calendar content: ' + label);
 }
});
