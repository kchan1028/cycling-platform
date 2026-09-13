import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import vm from 'node:vm';

test('the calendar tab renders inside App without undefined handlers', async () => {
 const result = await build({
  stdin: {
   contents: `
    import React from 'react';
    import {renderToStaticMarkup} from 'react-dom/server';
    import App from './src/main.tsx';
    export const markup = renderToStaticMarkup(React.createElement(App));
   `,
   resolveDir: new URL('..', import.meta.url).pathname,
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'cjs',
  define: {'import.meta.env': '{}'},
  loader: {'.css': 'empty'},
  plugins: [{
   name: 'render-calendar-tab',
   setup(builder) {
    builder.onLoad({filter: /\/main\.tsx$/}, async ({path}) => ({
     contents: (await readFile(path, 'utf8'))
      .replace("useState(window.location.hash === '#profile' ? 'profile' : 'today')", "useState('calendar')")
      .replace("createRoot(document.getElementById('root')).render(<AuthGate><App/></AuthGate>);", 'export default App;'),
     loader: 'tsx',
    }));
   },
  }],
 });
 const module = {exports: {} as {markup: string}};
 vm.runInNewContext(result.outputFiles[0].text, {
  module, exports: module.exports, require: createRequire(import.meta.url),
  process, console, TextEncoder, TextDecoder, setTimeout, clearTimeout,
 });
 for (const label of ['Training Calendar', 'Month', 'Week', 'Day', 'Today', 'Add workout']) {
  assert.ok(module.exports.markup.includes(label), 'Missing calendar content: ' + label);
 }
});
