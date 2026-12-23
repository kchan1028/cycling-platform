// @covers frontend/src/public/pages/guides/TimeOffCycling.tsx
// @covers frontend/src/public/timeOff.ts
// @covers frontend/src/public/site.ts
// @covers frontend/src/public/routes.tsx
// @covers frontend/src/public/pages/Hubs.tsx
// @covers frontend/src/public/pages/guides/Recovery.tsx
// @covers frontend/src/public/pages/guides/RpeCycling.tsx
// @covers frontend/src/public/pages/guides/SeasonPeriodization.tsx
// @covers frontend/src/public/pages/guides/TrainingLoad.tsx
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const frontendDir = path.resolve(process.cwd(), 'frontend');
const GUIDE = '/guides/time-off-cycling/';
const TITLE = 'How Much Cycling Fitness Do You Lose in a Break?';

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

test('the time-off guide shows measured losses beside the fitness model and a return plan @smoke', async ({page}) => {
 await openPublic(page, GUIDE);

 await expect(page).toHaveTitle(`${TITLE} | SurgeIQ Lab`);
 await expect(page.locator('meta[name="description"]')).toHaveAttribute(
  'content',
  'VO2max fell about 7% after three weeks off in one study, far less than a fitness chart suggests. What fades first, what lasts and how to return.',
 );
 await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/guides\/time-off-cycling\/$/);
 await expect(page.locator('meta[property="article:published_time"]')).toHaveAttribute('content', '2026-12-23');
 await expect(page.getByRole('heading', {level: 1})).toHaveCount(1);
 await expect(page.getByRole('heading', {level: 1})).toHaveText(TITLE);
 await expect(page.getByRole('navigation', {name: 'Breadcrumb'}).locator('[aria-current="page"]')).toHaveText('Time off the bike');
 await expect(page.locator('.lede')).toContainText('Less than your fitness chart suggests');
 await expect(page.locator('.lede')).toContainText('about 6 to 7% lower after two to four weeks');
 await expect(page.locator('.lede')).toContainText('about 16% lower after eight');
 await expect(page.getByText('Published').locator('time')).toHaveAttribute('datetime', '2026-12-23');

 const measured = page.getByRole('table').filter({has: page.getByRole('columnheader', {name: 'What was measured'})});
 await expect(measured.getByRole('row', {name: '2 to 4 weeks'})).toContainText('Blood volume down 9%, VO2max down 6%, heart rate 11% higher');
 await expect(measured.getByRole('row', {name: '3 weeks'})).toContainText('VO2max down 7%');
 await expect(measured.getByRole('row', {name: '8 weeks'})).toContainText('VO2max down 16%, then level');
 await expect(measured.getByRole('row', {name: '12 weeks'})).toContainText('about 17% higher than in people who had never trained');

 const fitness = page.getByRole('table').filter({has: page.getByRole('columnheader', {name: 'Share left'})});
 const fitnessRows: [string, string, string][] = [
  ['1 week', '42', '84%'],
  ['2 weeks', '36', '71%'],
  ['4 weeks', '25', '51%'],
  ['8 weeks', '13', '26%'],
 ];
 for (const [label, number, share] of fitnessRows) {
  const row = fitness.getByRole('row', {name: label});
  await expect(row.getByRole('cell').nth(1)).toHaveText(number);
  await expect(row.getByRole('cell').nth(2)).toHaveText(share);
 }
 await expect(page.getByText('has lost about 40%')).toBeVisible();
 await expect(page.getByRole('img', {name: /falls to 26% of its starting value while VO2max measured in a study falls to 84%/})).toBeVisible();
 await expect(page.getByText('the fitness number has lost about three quarters. Measured VO2max had lost 16%.')).toBeVisible();
 await expect(page.getByText('form is about +30')).toBeVisible();

 const back = page.getByRole('table').filter({has: page.getByRole('columnheader', {name: 'After 2 weeks off'})});
 const returnRows: [string, string, string][] = [
  ['1', '50%', '40%'],
  ['2', '75%', '55%'],
  ['3', '100%', '70%'],
  ['4', '100%', '85%'],
  ['5', '100%', '100%'],
 ];
 for (const [week, twoOff, fourOff] of returnRows) {
  const row = back.getByRole('row', {name: new RegExp(`^${week}\\s`)});
  await expect(row.getByRole('cell').nth(1)).toHaveText(twoOff);
  await expect(row.getByRole('cell').nth(2)).toHaveText(fourOff);
 }
 await expect(page.getByRole('img', {name: /after 2 weeks off 50, 75, 100, 100, 100%; after 4 weeks off 40, 55, 70, 85, 100%/})).toBeVisible();
 await expect(page.getByText('After two weeks off, usual load by week three. After four, by week five.')).toBeVisible();
 await expect(page.getByText('11% higher means 144 bpm')).toBeVisible();
 await expect(page.getByText('used to sit at 130')).toBeVisible();
 await expect(page.getByText('from 36 to 34, and is still only about 42 after six weeks')).toBeVisible();
 await expect(page.getByText('about 70% after two weeks off, or half after four')).toBeVisible();
 await expect(page.getByText('see a doctor')).toBeVisible();

 const article = page.locator('article');
 await expect(article.getByRole('link', {name: '42-day average of your training load'})).toHaveAttribute('href', '/guides/training-load-fitness-fatigue/');
 await expect(article.getByRole('link', {name: 'RPE', exact: true})).toHaveAttribute('href', '/guides/rpe-cycling/');
 await expect(article.getByRole('link', {name: 'FTP test'})).toHaveAttribute('href', '/guides/ftp-test/');
 await expect(article.getByRole('link', {name: 'training load planner', exact: true})).toHaveAttribute('href', '/tools/training-load-planner/');
 await expect(article.getByRole('link', {name: 'accounts'})).toHaveAttribute('href', '/accounts/');

 const questions = [
  ['Will I lose fitness if I take a week off cycling?', 'Probably very little. The best-known studies of trained people take their first measurements after 12 days or more'],
  ['How long does it take to get fitness back?', 'reach your usual load by the third week after two weeks off, and by the fifth week after a month off'],
  ['Should I take an off-season break?', 'A few weeks of short, easy, unstructured rides with an occasional hard effort'],
 ];
 for (const [question, answer] of questions) {
  const heading = page.getByRole('heading', {level: 3, name: question});
  await expect(heading).toBeVisible();
  await expect(heading.locator('xpath=following-sibling::p[1]')).toContainText(answer);
 }
 await expect.poll(async () => page.locator('script[type="application/ld+json"]').evaluateAll(nodes => {
  const faq = nodes.map(node => JSON.parse(node.textContent || '{}')).find(block => block['@type'] === 'FAQPage');
  return faq ? faq.mainEntity.map((item: {name: string; acceptedAnswer: {text: string}}) => `${item.name} ${item.acceptedAnswer.text}`).join('\n') : '';
 })).toContain('Will I lose fitness if I take a week off cycling?');

 await expect(page.getByRole('heading', {level: 2, name: 'How this guide was written'})).toBeVisible();
 await expect(page.getByText('steady daily load of 50')).toBeVisible();
 const sources = page.getByRole('region', {name: 'Sources'});
 await expect(sources.locator('a')).toHaveCount(8);
 await expect(sources.locator('a[href="https://doi.org/10.1152/jappl.1984.57.6.1857"]')).toBeVisible();
 await expect(sources.locator('a[href="https://doi.org/10.1152/jappl.1986.60.1.95"]')).toBeVisible();

 const aside = page.getByRole('complementary', {name: 'On this page'});
 await aside.getByRole('link', {name: 'How to come back'}).click();
 await expect(page.locator('#return')).toBeInViewport();
 await expect(aside.getByRole('link', {name: 'Plan your return'})).toHaveAttribute('href', '/tools/training-load-planner/');
 const next = page.getByRole('region', {name: 'Where to go next'});
 await expect(next.getByRole('link', {name: /Training load, fitness and fatigue/})).toHaveAttribute('href', '/guides/training-load-fitness-fatigue/');
 await expect(next.getByRole('link', {name: /RPE/})).toHaveAttribute('href', '/guides/rpe-cycling/');
 await expect(next.getByRole('link', {name: /Training load planner/})).toHaveAttribute('href', '/tools/training-load-planner/');

 const body = await page.locator('main').innerText();
 expect(body).not.toMatch(/guarantee|you will (gain|get faster)|sign up now|create (a|your) free account/i);
});

test('structured training lists the time-off guide and opens it @smoke', async ({page}) => {
 await openPublic(page, '/guides/');
 const group = page.getByRole('region', {name: 'Structured training'});
 await expect(group).toContainText('coming back after time off');
 const hrefs = await group.locator('a').evaluateAll(links => links.map(link => link.getAttribute('href')));
 const index = hrefs.indexOf(GUIDE);
 expect(index).toBeGreaterThan(0);
 expect(hrefs[index - 1]).toBe('/guides/recovery-in-training-plans/');
 expect(hrefs[index + 1]).toBe('/guides/carbs-per-hour-cycling/');
 await group.getByRole('link', {name: /How Much Cycling Fitness Do You Lose/}).click();
 await expect(page).toHaveURL(new RegExp(`${GUIDE}$`));
 await expect(page.getByRole('heading', {level: 1})).toHaveText(TITLE);
});

test('recovery, RPE, season and training load link into the time-off guide', async ({page}) => {
 const inbound: [string, string][] = [
  ['/guides/recovery-in-training-plans/', 'coming back from time off'],
  ['/guides/rpe-cycling/', 'coming back from time off'],
  ['/guides/season-periodization/', 'how much fitness you lose'],
  ['/guides/training-load-fitness-fatigue/', 'time off the bike'],
 ];
 for (const [pathName, name] of inbound) {
  await openPublic(page, pathName);
  const link = page.locator('main').getByRole('link', {name, exact: true});
  await expect(link).toHaveAttribute('href', GUIDE);
  if (pathName === '/guides/training-load-fitness-fatigue/') {
   const around = await link.evaluate(node => node.parentElement?.textContent ?? '');
   expect(around).toContain('; time off the bike');
  }
  await link.click();
  await expect(page).toHaveURL(new RegExp(`${GUIDE}$`));
  await expect(page.getByRole('heading', {level: 1})).toHaveText(TITLE);
 }
});

test('the time-off guide stays inside a phone width and the questions stay reachable', async ({page}) => {
 await page.setViewportSize({width: 390, height: 844});
 await openPublic(page, GUIDE);
 await expect(page.getByRole('heading', {level: 1})).toBeVisible();
 const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
 expect(overflow).toBeLessThanOrEqual(1);
 const share = page.locator('.table-scroll').nth(1).getByRole('columnheader', {name: 'Share left'});
 await share.evaluate(node => node.scrollIntoView({block: 'nearest', inline: 'nearest'}));
 await expect(share).toBeInViewport();
 await page.locator('#faq').evaluate(node => node.scrollIntoView({block: 'nearest'}));
 await expect(page.getByRole('heading', {level: 2, name: 'Questions'})).toBeInViewport();
 const overflowAfterScroll = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
 expect(overflowAfterScroll).toBeLessThanOrEqual(1);
});
