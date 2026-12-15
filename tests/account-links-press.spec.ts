// @covers frontend/src/public/components.tsx
// @covers frontend/src/styles.css
import {expect, test, type Locator, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const frontendDir = path.resolve(process.cwd(), 'frontend');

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

test.beforeAll(startVite);
test.afterAll(() => { devServer?.kill('SIGTERM'); });

async function stubSignedOut(page: Page) {
 await page.route('http://localhost:8000/**', async route => {
  if (!route.request().url().includes('/auth/session/')) {
   await route.fulfill({status: 404, contentType: 'application/json', body: '{}'});
   return;
  }
  await route.fulfill({
   status: 200,
   contentType: 'application/json',
   body: JSON.stringify({user: null}),
  });
 });
 await page.addInitScript(() => {
  const w = window as unknown as {__events: {name: string; params: {from?: string; to?: string}}[]};
  w.__events = [];
  (window as unknown as {gtag: (kind: string, name: string, params: {from?: string; to?: string}) => void}).gtag = (kind, name, params) => {
   if (kind === 'event') w.__events.push({name, params});
  };
 });
}

function header(page: Page) {
 return page.locator('header.site-header');
}

function productFooter(page: Page) {
 return page.getByRole('contentinfo').getByRole('navigation', {name: 'Product'});
}

async function pressStyle(locator: Locator) {
 return locator.evaluate(el => {
  const style = getComputedStyle(el);
  return {
   opacity: Number(style.opacity),
   duration: style.transitionDuration,
   property: style.transitionProperty,
   touch: style.touchAction,
  };
 });
}

// Press with the pointer, then release away from the control so the click
// does not follow the link. :active applies only while the button is down.
async function whilePressed<T>(page: Page, locator: Locator, read: () => Promise<T>): Promise<T> {
 await locator.scrollIntoViewIfNeeded();
 const box = await locator.boundingBox();
 if (!box) throw new Error('Control has no box to press');
 await page.evaluate(() => {
  if (document.getElementById('press-sink')) return;
  const sink = document.createElement('div');
  sink.id = 'press-sink';
  sink.style.cssText = 'position:fixed;right:0;bottom:0;width:8px;height:8px;z-index:10000';
  document.body.appendChild(sink);
 });
 await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
 await page.mouse.down();
 try {
  return await read();
 } finally {
  const sink = await page.locator('#press-sink').boundingBox();
  if (sink) await page.mouse.move(sink.x + 4, sink.y + 4);
  await page.mouse.up();
 }
}

test('account and footer login links open sign-in without reloading @smoke', async ({page}) => {
 await stubSignedOut(page);
 await page.goto(baseURL + '/');
 await expect(header(page)).toHaveAttribute('data-session', 'signed-out');

 const plan = page.getByRole('link', {name: 'Start planning your training'});
 await expect(plan).toHaveAttribute('href', '/today');
 await expect(plan).toHaveAttribute('data-track', 'training_plan_cta');

 await page.goto(baseURL + '/tools/');
 await expect(header(page)).toHaveAttribute('data-session', 'signed-out');
 const headerLogin = header(page).getByRole('link', {name: 'Log in'});
 await expect(headerLogin).toHaveAttribute('href', '/today');
 await expect(headerLogin).toHaveAttribute('data-track', 'tool_to_signup');
 const footerLogin = productFooter(page).getByRole('link', {name: 'Log in'});
 await expect(footerLogin).toHaveAttribute('href', '/today');
 const external = page.getByRole('contentinfo').getByRole('link', {name: 'Berkeley Omnium', exact: true});
 await expect(external).toHaveAttribute('href', 'https://berkeleyomnium.com');
 await expect(external).toHaveAttribute('rel', /noopener/);

 await page.evaluate(() => { (window as unknown as {__stayed: boolean}).__stayed = true; });
 await headerLogin.click();
 await expect(page).toHaveURL(/\/today$/);
 await expect(page.getByRole('heading', {name: 'Welcome back.'})).toBeVisible();
 expect(await page.evaluate(() => (window as unknown as {__stayed?: boolean}).__stayed)).toBe(true);
 expect(await page.evaluate(() => (window as unknown as {__events: unknown[]}).__events)).toEqual([
  {name: 'tool_to_signup', params: {from: '/tools/', to: '/today'}},
 ]);

 await page.goBack();
 await expect(page).toHaveURL(/\/tools\/$/);
 await expect(header(page)).toHaveAttribute('data-session', 'signed-out');
 await page.evaluate(() => { (window as unknown as {__stayed: boolean}).__stayed = true; });
 await productFooter(page).getByRole('link', {name: 'Log in'}).click();
 await expect(page).toHaveURL(/\/today$/);
 await expect(page.getByRole('heading', {name: 'Welcome back.'})).toBeVisible();
 expect(await page.evaluate(() => (window as unknown as {__stayed?: boolean}).__stayed)).toBe(true);
});

test('a press dims links and buttons immediately, and skips disabled ones', async ({page}) => {
 await stubSignedOut(page);
 await page.goto(baseURL + '/tools/');
 await expect(header(page)).toHaveAttribute('data-session', 'signed-out');

 const privacy = page.getByRole('contentinfo').getByRole('link', {name: 'Privacy', exact: true});
 const resting = await pressStyle(privacy);
 expect(resting.opacity).toBeCloseTo(1, 2);
 expect(resting.duration).toBe('0.12s');
 expect(resting.property).toBe('opacity');
 expect(resting.touch).toBe('manipulation');
 const pressed = await whilePressed(page, privacy, () => pressStyle(privacy));
 expect(pressed.opacity).toBeCloseTo(0.65, 2);
 expect(pressed.duration).toBe('0s');
 await expect.poll(async () => (await pressStyle(privacy)).opacity).toBeCloseTo(1, 2);
 expect((await pressStyle(privacy)).duration).toBe('0.12s');
 await expect(page).toHaveURL(/\/tools\/$/);

 await page.emulateMedia({reducedMotion: 'reduce'});
 expect((await pressStyle(privacy)).duration).toBe('0s');
 const reducedPress = await whilePressed(page, privacy, () => pressStyle(privacy));
 expect(reducedPress.opacity).toBeCloseTo(0.65, 2);
 await page.emulateMedia({reducedMotion: 'no-preference'});
 expect((await pressStyle(privacy)).duration).toBe('0.12s');

 await page.goto(baseURL + '/today');
 await expect(page.getByRole('heading', {name: 'Welcome back.'})).toBeVisible();
 const submit = page.getByRole('button', {name: 'Log in'});
 await expect(submit).toBeDisabled();
 expect((await pressStyle(submit)).opacity).toBeCloseTo(0.55, 2);
 const disabledPress = await whilePressed(page, submit, () => pressStyle(submit));
 expect(disabledPress.opacity).toBeCloseTo(0.55, 2);

 const forgot = page.getByRole('button', {name: 'Forgot your password?'});
 expect((await pressStyle(forgot)).duration).toBe('0.12s');
 expect((await pressStyle(forgot)).touch).toBe('manipulation');
 await forgot.evaluate(el => el.setAttribute('aria-disabled', 'true'));
 const held = await whilePressed(page, forgot, () => pressStyle(forgot));
 expect(held.opacity).toBeCloseTo(1, 2);
 expect(held.duration).toBe('0.12s');
 await forgot.evaluate(el => el.removeAttribute('aria-disabled'));
 const forgotPress = await whilePressed(page, forgot, () => pressStyle(forgot));
 expect(forgotPress.opacity).toBeCloseTo(0.65, 2);
 expect(forgotPress.duration).toBe('0s');

 await page.evaluate(() => {
  const bar = document.createElement('div');
  bar.id = 'press-fixtures';
  bar.style.cssText = 'position:fixed;top:8px;left:8px;z-index:9999;display:flex;gap:8px;background:#0c1017';
  const submitInput = document.createElement('input');
  submitInput.type = 'submit';
  submitInput.id = 'press-submit';
  submitInput.value = 'Save changes';
  const buttonInput = document.createElement('input');
  buttonInput.type = 'button';
  buttonInput.id = 'press-input-button';
  buttonInput.value = 'Input button';
  const role = document.createElement('span');
  role.id = 'press-role';
  role.setAttribute('role', 'button');
  role.textContent = 'Role button';
  role.style.padding = '8px';
  bar.append(submitInput, buttonInput, role);
  document.body.appendChild(bar);
 });
 for (const id of ['press-submit', 'press-input-button', 'press-role']) {
  const control = page.locator('#' + id);
  expect((await pressStyle(control)).touch).toBe('manipulation');
  expect((await pressStyle(control)).duration).toBe('0.12s');
  const active = await whilePressed(page, control, () => pressStyle(control));
  expect(active.opacity).toBeCloseTo(0.65, 2);
  expect(active.duration).toBe('0s');
 }

 await page.emulateMedia({reducedMotion: 'reduce'});
 expect((await pressStyle(forgot)).duration).toBe('0s');
 expect((await pressStyle(page.locator('#press-submit'))).duration).toBe('0s');
 const stillDims = await whilePressed(page, forgot, () => pressStyle(forgot));
 expect(stillDims.opacity).toBeCloseTo(0.65, 2);
});
