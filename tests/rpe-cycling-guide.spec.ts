// @covers frontend/src/public/pages/guides/RpeCycling.tsx
// @covers frontend/src/public/rpe.ts
// @covers frontend/src/public/site.ts
// @covers frontend/src/public/routes.tsx
// @covers frontend/src/public/pages/Hubs.tsx
// @covers frontend/src/public/pages/guides/HeartRateZones.tsx
// @covers frontend/src/public/pages/guides/Recovery.tsx
// @covers frontend/src/public/pages/guides/TrainingLoad.tsx
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const frontendDir = path.resolve(process.cwd(), 'frontend');
const GUIDE = '/guides/rpe-cycling/';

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

test('the RPE guide rates each zone, ranks the worked loads, and opens the trend table @smoke', async ({page}) => {
 await openPublic(page, GUIDE);

 await expect(page).toHaveTitle('RPE in Cycling: How to Rate Effort From 1 to 10 | SurgeIQ Lab');
 await expect(page.locator('meta[name="description"]')).toHaveAttribute(
  'content',
  'RPE rates how hard a ride feels from 1 to 10. See what each number means by power zone, how to rate a ride, and what a rising RPE can tell you.',
 );
 await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/guides\/rpe-cycling\/$/);
 await expect(page.locator('meta[property="article:published_time"]')).toHaveAttribute('content', '2026-12-22');
 await expect(page.getByRole('heading', {level: 1})).toHaveCount(1);
 await expect(page.getByRole('heading', {level: 1})).toHaveText('RPE in Cycling: How to Rate Effort From 1 to 10');
 await expect(page.getByRole('navigation', {name: 'Breadcrumb'}).locator('[aria-current="page"]')).toHaveText('RPE');
 await expect(page.locator('.lede')).toContainText('RPE, or rating of perceived exertion, is your own score from 1 to 10');
 await expect(page.getByText('Published').locator('time')).toHaveAttribute('datetime', '2026-12-22');

 const zones = page.getByRole('table').filter({has: page.getByRole('columnheader', {name: 'Talk test'})});
 const zoneRows: [string, string, string, string][] = [
  ['1–2', 'Recovery (Z1)', 'Below 55% of FTP', 'Easy conversation'],
  ['3–4', 'Endurance (Z2)', '55–75%', 'Full sentences'],
  ['5–6', 'Tempo (Z3)', '75–90%', 'Short sentences'],
  ['6–7', 'Sweet spot (upper Z3)', '88–93%', 'A few words at a time'],
  ['7–8', 'Threshold (Z4)', '90–105%', 'A few words'],
  ['8–9', 'VO2max (Z5)', '105–120%', 'No talking'],
  ['9–10', 'Anaerobic, sprint (Z6 and up)', 'Above 120%', 'No talking'],
 ];
 for (const [rpe, session, power, talk] of zoneRows) {
  const row = zones.getByRole('row', {name: session});
  await expect(row).toContainText(rpe);
  await expect(row).toContainText(power);
  await expect(row).toContainText(talk);
 }
 await expect(page.getByRole('img', {name: /endurance 3–4/})).toBeVisible();
 await expect(page.getByText('Endurance riding sits at 3–4 out of 10.')).toBeVisible();

 const loads = page.getByRole('table').filter({has: page.getByRole('columnheader', {name: 'SurgeIQ Lab load'})});
 await expect(loads.getByRole('row', {name: '2 hours at RPE 4'})).toHaveText(/480.*32|32.*480/);
 await expect(loads.getByRole('row', {name: '1.5 hours at RPE 5'})).toHaveText(/450.*38|38.*450/);
 await expect(loads.getByRole('row', {name: '1 hour at RPE 7'})).toHaveText(/420.*49|49.*420/);
 const loadText = await loads.innerText();
 expect(loadText.indexOf('480')).toBeLessThan(loadText.indexOf('450'));
 expect(loadText.indexOf('450')).toBeLessThan(loadText.indexOf('420'));
 expect(loadText.indexOf('32')).toBeLessThan(loadText.indexOf('38'));
 expect(loadText.indexOf('38')).toBeLessThan(loadText.indexOf('49'));

 await expect(page.getByText('rated 4, 4, 5, 4 and 4, an average of 4.2')).toBeVisible();
 await expect(page.getByText('rated 5, 6 and 5, an average of 5.3')).toBeVisible();
 await expect(page.getByRole('img', {name: /averages 4\.2 over 6 weeks, then 5\.3/})).toBeVisible();
 await expect(page.getByText('average RPE rises from 4.2 to 5.3')).toBeVisible();

 await page.locator('summary', {hasText: 'Chart data'}).click();
 const chart = page.getByRole('table').filter({has: page.getByRole('columnheader', {name: 'Period'})});
 await expect(chart).toBeVisible();
 await expect(chart.getByRole('row')).toHaveCount(9);
 await expect(chart.getByRole('row').nth(1)).toContainText('Previous 6 weeks');
 await expect(chart.getByRole('row').nth(1).getByRole('cell').nth(2)).toHaveText('4');
 await expect(chart.getByRole('row').nth(6)).toContainText('Last 3 weeks');
 await expect(chart.getByRole('row').nth(6).getByRole('cell').nth(2)).toHaveText('5');
 await expect(chart.getByRole('row').nth(7).getByRole('cell').nth(2)).toHaveText('6');
 await expect(chart.getByRole('row').nth(8).getByRole('cell').nth(2)).toHaveText('5');

 await expect(page.getByRole('row', {name: /Power normal, heart rate normal, RPE high/})).toContainText('shorten hard intervals');
 await expect(page.getByRole('row', {name: /Power normal, heart rate high, RPE high/})).toContainText('stop if you feel unwell');
 await expect(page.getByRole('row', {name: /Power low, heart rate low, RPE high/})).toContainText('Swap the hard session for an easy one');
 await expect(page.getByRole('row', {name: /Power high, RPE low/})).toContainText('Calibrate, then enjoy it');
 await expect(page.getByText('see a doctor')).toBeVisible();

 const questions = [
  ['What RPE should an easy ride be?', 'About 3 to 4 out of 10 for an endurance ride, and 1 to 2 for a recovery spin.'],
  ['Do I still need RPE if I have a power meter?', 'The same 200 watts can feel like a 4 one week and a 6 the next'],
  ['Is RPE the same as the Borg scale?', 'Borg’s original runs from 6 to 20'],
 ];
 for (const [question, answer] of questions) {
  const heading = page.getByRole('heading', {level: 3, name: question});
  await expect(heading).toBeVisible();
  await expect(heading.locator('xpath=following-sibling::p[1]')).toContainText(answer);
 }
 await expect.poll(async () => page.locator('script[type="application/ld+json"]').evaluateAll(nodes => {
  const faq = nodes.map(node => JSON.parse(node.textContent || '{}')).find(block => block['@type'] === 'FAQPage');
  return faq ? faq.mainEntity.map((item: {name: string; acceptedAnswer: {text: string}}) => `${item.name} ${item.acceptedAnswer.text}`).join('\n') : '';
 })).toContain('What RPE should an easy ride be?');

 const aside = page.getByRole('complementary', {name: 'On this page'});
 await aside.getByRole('link', {name: 'How to rate a ride'}).click();
 await expect(page.locator('#session')).toBeInViewport();
 await expect(aside.getByRole('link', {name: 'Work out your power zones'})).toHaveAttribute('href', '/tools/power-zones/');
 const next = page.getByRole('region', {name: 'Where to go next'});
 await expect(next.getByRole('link', {name: /Heart rate zones/})).toHaveAttribute('href', '/guides/heart-rate-zones/');
 await expect(next.getByRole('link', {name: /Recovery in training plans/})).toHaveAttribute('href', '/guides/recovery-in-training-plans/');
 await expect(next.getByRole('link', {name: /Power zone calculator/})).toHaveAttribute('href', '/tools/power-zones/');
 await expect(page.getByRole('link', {name: /Psychophysical bases of perceived exertion/})).toHaveAttribute('href', 'https://doi.org/10.1249/00005768-198205000-00012');

 const body = await page.locator('main').innerText();
 expect(body).not.toMatch(/guarantee|you will (gain|get faster)|sign up now|create (a|your) free account/i);
});

test('structured training lists the RPE guide and opens it @smoke', async ({page}) => {
 await openPublic(page, '/guides/');
 const group = page.getByRole('region', {name: 'Structured training'});
 await expect(group).toContainText('rating effort by feel (RPE)');
 const hrefs = await group.locator('a').evaluateAll(links => links.map(link => link.getAttribute('href')));
 const index = hrefs.indexOf(GUIDE);
 expect(index).toBeGreaterThan(0);
 expect(hrefs[index - 1]).toBe('/guides/heart-rate-zones/');
 expect(hrefs[index + 1]).toBe('/guides/watts-per-kilogram/');
 await group.getByRole('link', {name: /RPE in Cycling/}).click();
 await expect(page).toHaveURL(new RegExp(`${GUIDE}$`));
 await expect(page.getByRole('heading', {level: 1})).toHaveText('RPE in Cycling: How to Rate Effort From 1 to 10');
});

test('heart rate, recovery and training load link into the RPE guide', async ({page}) => {
 const inbound: [string, string][] = [
  ['/guides/heart-rate-zones/', 'perceived effort (RPE)'],
  ['/guides/recovery-in-training-plans/', 'rating them by RPE'],
  ['/guides/training-load-fitness-fatigue/', 'Rating each ride from 1 to 10'],
 ];
 for (const [pathName, name] of inbound) {
  await openPublic(page, pathName);
  const link = page.locator('main').getByRole('link', {name, exact: true});
  await expect(link).toHaveAttribute('href', GUIDE);
  await link.click();
  await expect(page).toHaveURL(new RegExp(`${GUIDE}$`));
  await expect(page.getByRole('heading', {level: 1})).toHaveText('RPE in Cycling: How to Rate Effort From 1 to 10');
 }
});

test('the RPE guide stays inside a phone width and the questions stay reachable', async ({page}) => {
 await page.setViewportSize({width: 390, height: 844});
 await openPublic(page, GUIDE);
 await expect(page.getByRole('heading', {level: 1})).toBeVisible();
 const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
 expect(overflow).toBeLessThanOrEqual(1);
 const talk = page.locator('.table-scroll').first().getByRole('columnheader', {name: 'Talk test'});
 await talk.evaluate(node => node.scrollIntoView({block: 'nearest', inline: 'nearest'}));
 await expect(talk).toBeInViewport();
 await page.locator('#faq').evaluate(node => node.scrollIntoView({block: 'nearest'}));
 await expect(page.getByRole('heading', {level: 2, name: 'Questions'})).toBeInViewport();
 const overflowAfterScroll = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
 expect(overflowAfterScroll).toBeLessThanOrEqual(1);
});
