import {defineConfig, searchForWorkspaceRoot} from 'vite';

// The admin rule page (src/pages/AdminRules.tsx) imports docs/analysis-rules.md, which is outside frontend/, so the
// dev server must be allowed to serve it. Everything else stays on Vite's defaults.
export default defineConfig({
 server: {fs: {allow: [searchForWorkspaceRoot(process.cwd()), '../docs/analysis-rules.md']}},
});
