// @covers frontend/src/public/pages/guides/OverUnderIntervals.tsx
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const frontendDir = path.resolve(process.cwd(), 'frontend');
const GUIDE = '/guides/over-under-intervals/';

let devServer: ChildProcess | undefined;
let baseURL = '';

function freePort(): Promise<number> {
 return new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
   const address = server.address();
   if (!address || typeof address === 'string') {
    server.close();
    reject(new Error('Could not reserve a port for the dev server'));
    return;
   }
   const {port} = address;
   server.close(error => error ? reject(error) : resolve(port));
  });
 });
}

async function startVite(): Promise<void> {
 const port = await freePort();
 const url = `http://127.0.0.1:${port}`;
 let log = '';
 const child = spawn(process.execPath, [
  path.join(frontendDir, 'node_modules/vite/bin/vite.js'),
  '--host', '127.0.0.1',
  '--port', String(port),
  '--strictPort',
 ], {
  cwd: frontendDir,
  stdio: ['ignore', 'pipe', 'pipe'],
  env: {...process.env, BROWSER: 'none'},
 });
 child.stdout?.on('data', chunk => { log += chunk; });
 child.stderr?.on('data', chunk => { log += chunk; });
 try {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
   if (child.exitCode != null) throw new Error(`Vite exited early\n${log}`);
   try {
    const response = await fetch(url);
    if (response.ok) {
     devServer = child;
     baseURL = url;
     return;
    }
   } catch {
    // The server is not accepting connections yet.
   }
   await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error(`Vite did not start\n${log}`);
 } catch (error) {
  child.kill('SIGTERM');
  throw error;
 }
}

async function openPublic(page: Page, pathName: string) {
 await page.route('http://localhost:8000/**', route => route.fulfill({
  status: 401, contentType: 'application/json', body: '{}',
 }));
 await page.goto(baseURL + pathName);
}

test.beforeAll(startVite);

test.afterAll(() => {
 devServer?.kill('SIGTERM');
});

test('the over-under guide raises the share of time above FTP before widening the targets @smoke', async ({page}) => {
 await openPublic(page, GUIDE);

 await expect(page).toHaveTitle('Over-Under Intervals: How Hard and Why Cyclists Do Them | SurgeIQ Lab');
 await expect(page.getByRole('heading', {level: 1})).toHaveCount(1);

 const steps = page.locator('#progress ~ ol').getByRole('listitem');
 await expect(steps).toHaveCount(4);
 await expect(steps.nth(0)).toHaveText('Start short: 3 × 8 minutes (two rounds of 2 min under / 2 min over) with 5 minutes easy between.');
 await expect(steps.nth(1)).toHaveText('Lengthen the blocks: move to 3 × 12, then 2 × 16 or 3 × 16.');
 await expect(steps.nth(2)).toHaveText(
  'Give the overs a bigger share: go from 2 min under / 2 min over to 1 min under / 2 min over. That raises the share of time above FTP from half to two-thirds without raising any target.',
 );
 await expect(steps.nth(3)).toHaveText('Then, if you need it, widen the gap to 90% and 110%.');

 await expect(page.locator('body')).not.toContainText('3 min under / 1 min over');
 await expect(page.locator('body')).not.toContainText('Lengthen the overs');
});
