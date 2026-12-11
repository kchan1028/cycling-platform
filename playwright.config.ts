import {defineConfig, devices} from '@playwright/test';

// Specs in tests/ start their own Vite dev server from frontend/ (see each
// spec's beforeAll), so no webServer block is needed here.
export default defineConfig({
 testDir: 'tests',
 fullyParallel: false,
 forbidOnly: !!process.env.CI,
 retries: 0,
 reporter: process.env.CI ? [['github'], ['list']] : 'list',
 projects: [{name: 'chromium', use: {...devices['Desktop Chrome']}}],
});
