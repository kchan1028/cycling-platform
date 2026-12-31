// @covers frontend/src/auth/auth.tsx
// @covers frontend/src/api/index.ts
// @covers frontend/src/public/RequestInvite.tsx
// @covers frontend/src/public/publicApi.ts
// @covers frontend/src/public/pages/Accounts.tsx
// @covers frontend/src/pages/AdminInvites.tsx
// @covers frontend/src/api/invites.ts
// @covers frontend/src/public/pages/Trust.tsx
// @covers frontend/src/public/site.ts
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const frontendDir = path.resolve(process.cwd(), 'frontend');
const RECEIVED = 'Thanks, your request is in. If we invite you, we’ll email this address.';

type Recorded = {method: string; path: string; body: Record<string, unknown> | null};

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

test.beforeAll(async () => {
 const port = await freePort();
 const url = `http://127.0.0.1:${port}`;
 let log = '';
 const child = spawn(process.execPath, [
  path.join(frontendDir, 'node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', String(port), '--strictPort',
 ], {cwd: frontendDir, stdio: ['ignore', 'pipe', 'pipe'], env: {...process.env, BROWSER: 'none', VITE_API_BASE_URL: 'http://localhost:8000/api'}});  // only the mocked API
 child.stdout?.on('data', chunk => { log += chunk; });
 child.stderr?.on('data', chunk => { log += chunk; });
 const deadline = Date.now() + 20_000;
 while (Date.now() < deadline) {
  if (child.exitCode != null) throw new Error(`Vite exited early\n${log}`);
  try {
   if ((await fetch(url)).ok) {
    devServer = child;
    baseURL = url;
    return;
   }
  } catch {
   // Not accepting connections yet.
  }
  await new Promise(resolve => setTimeout(resolve, 200));
 }
 child.kill('SIGTERM');
 throw new Error(`Vite did not start\n${log}`);
});

test.afterAll(() => { devServer?.kill('SIGTERM'); });

async function stubApi(page: Page, calls: Recorded[], options: {admin?: boolean} = {}) {
 const invites = [
  {id: 1, email: 'used@example.com', created_at: '2026-12-01T10:00:00Z', emailed_at: null, used_at: '2026-12-02T10:00:00Z', status: 'used'},
 ];
 const requests = [{id: 5, email: 'asker@example.com', note: 'Racing crits next season.', created_at: '2026-12-10T10:00:00Z'}];
 await page.route('http://localhost:8000/**', async route => {
  const request = route.request();
  const url = new URL(request.url());
  const method = request.method();
  const body = ['GET', 'HEAD', 'DELETE'].includes(method) ? null : (request.postDataJSON() as Record<string, unknown> | null);
  const json = (payload: unknown, status = 200) => route.fulfill({status, contentType: 'application/json', body: JSON.stringify(payload)});
  if (method !== 'GET') calls.push({method, path: url.pathname, body});

  if (url.pathname.endsWith('/auth/session/')) {
   if (method === 'POST' && body?.action === 'register') {
    await json({detail: 'Accounts are invite-only for now. Ask for an invite with this email address.', code: 'invite_required'}, 400);
    return;
   }
   const user = options.admin ? {email: 'owner@example.com', username: 'owner@example.com', email_verified: true} : null;
   await json({user, csrf_token: 'test', invite_only: true});
   return;
  }
  if (url.pathname.endsWith('/public/invite-request/')) {
   await json({detail: RECEIVED});
   return;
  }
  if (url.pathname.endsWith('/dashboard/')) {
   await json({
    athlete: {id: 1, name: 'Owner', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium', role: 'admin', timezone: 'UTC', distance_unit: 'km'},
    state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10}, recommendation: null, upcoming: [], announcements: [],
   });
   return;
  }
  if (url.pathname.endsWith('/admin/invites/') && method === 'GET') {
   await json({invite_only: true, invites, requests});
   return;
  }
  if (url.pathname.endsWith('/admin/invites/') && method === 'POST') {
   const waiting = requests.findIndex(item => item.id === body?.request_id);
   const [taken] = requests.splice(waiting, 1);
   const created = {id: 2, email: taken.email, created_at: '2026-12-17T10:00:00Z', emailed_at: null, used_at: null, status: 'unused'};
   invites.unshift(created);
   await json(created, 201);
   return;
  }
  if (url.pathname.endsWith('/admin/invites/2/email/')) {
   invites[0] = {...invites[0], emailed_at: '2026-12-17T11:00:00Z'};
   await json(invites[0]);
   return;
  }
  await route.fulfill({status: 404, contentType: 'application/json', body: '{}'});
 });
}

test('someone without an invite who tries to sign up gets the request form, not an error', async ({page}) => {
 const calls: Recorded[] = [];
 await stubApi(page, calls);
 await page.goto(baseURL + '/signup');
 await expect(page.getByRole('heading', {name: 'Start your next chapter.'})).toBeVisible();
 await expect(page.getByText('Open the link in your invite email to sign up.')).toBeVisible();
 await page.getByLabel('Email address').fill('new.rider@example.com');
 await page.getByLabel('Your name').fill('New Rider');
 await page.getByLabel('Password').fill('Unique-Ride-734!');
 await page.getByLabel('Year of birth').fill('1990');
 await page.getByRole('checkbox', {name: /I agree to SurgeIQ Lab processing/}).check();
 await page.getByRole('button', {name: 'Create account'}).click();

 await expect(page.getByRole('heading', {name: 'Accounts are invite-only for now.'})).toBeVisible();
 await expect(page.getByText('For now we’re inviting riders who live in the United States and are 18 or older.')).toBeVisible();
 await expect(page.getByRole('alert')).toHaveCount(0);
 await expect(page.getByLabel('Email address')).toHaveValue('new.rider@example.com');
 await page.getByLabel('Where you live and what you ride for (optional)').fill('Gravel races in spring.');
 await page.getByRole('button', {name: 'Request an invite'}).click();
 await expect(page.getByRole('status')).toHaveText(RECEIVED);
 expect(calls.find(call => call.path.endsWith('/public/invite-request/'))?.body)
  .toEqual({email: 'new.rider@example.com', note: 'Gravel races in spring.', website: ''});
});

test('the sign-up link from an invite email sends its token with the sign-up', async ({page}) => {
 const calls: Recorded[] = [];
 await stubApi(page, calls);
 await page.goto(baseURL + '/signup?invite=signed-token');
 await expect(page.getByText('Sign up with the email address your invite went to.')).toBeVisible();
 await page.getByLabel('Email address').fill('friend@example.com');
 await page.getByLabel('Your name').fill('Friend');
 await page.getByLabel('Password').fill('Unique-Ride-734!');
 await page.getByLabel('Year of birth').fill('1990');
 await page.getByRole('checkbox', {name: /I agree to SurgeIQ Lab processing/}).check();
 await page.getByRole('button', {name: 'Create account'}).click();
 await expect.poll(() => calls.find(call => call.body?.action === 'register')?.body?.invite_token).toBe('signed-token');
 const registered = calls.find(call => call.body?.action === 'register')?.body;
 expect(registered).toMatchObject({birth_year: 1990, age_confirmed: false});
 expect(registered).not.toHaveProperty('guardian_consent');
});

test('someone turning 18 this year confirms it, and nobody younger can sign up @smoke', async ({page}) => {
 const calls: Recorded[] = [];
 await stubApi(page, calls);
 await page.goto(baseURL + '/signup?invite=signed-token');
 const year = new Date().getFullYear();
 await page.getByLabel('Email address').fill('friend@example.com');
 await page.getByLabel('Your name').fill('Friend');
 await page.getByLabel('Password').fill('Unique-Ride-734!');
 await page.getByRole('checkbox', {name: /I agree to SurgeIQ Lab processing/}).check();
 const confirm = page.getByRole('checkbox', {name: 'I have already turned 18.'});
 const birthYear = page.getByLabel('Year of birth');
 const registered = () => calls.filter(call => call.body?.action === 'register');
 await expect(page.getByText('You must be 18 or older. Only the year is stored.')).toBeVisible();
 await expect(birthYear).toHaveAttribute('max', String(year - 18));
 await expect(page.getByRole('checkbox', {name: /parent or guardian/})).toHaveCount(0);

 await birthYear.fill(String(year - 19));
 await expect(confirm).toHaveCount(0);
 await birthYear.fill(String(year - 17));
 await expect(confirm).toHaveCount(0);
 await page.getByRole('button', {name: 'Create account'}).click();
 expect(await birthYear.evaluate((input: HTMLInputElement) => input.validity.rangeOverflow)).toBe(true);

 await birthYear.fill(String(year - 18));
 await page.getByRole('button', {name: 'Create account'}).click();
 expect(await confirm.evaluate((input: HTMLInputElement) => input.validity.valueMissing)).toBe(true);
 expect(registered()).toHaveLength(0);
 await confirm.check();
 await page.getByRole('button', {name: 'Create account'}).click();
 await expect.poll(() => registered()[0]?.body).toMatchObject({birth_year: year - 18, age_confirmed: true});
});

test('the accounts page takes an invite request', async ({page}) => {
 const calls: Recorded[] = [];
 await stubApi(page, calls);
 await page.goto(baseURL + '/accounts/');
 await expect(page.getByRole('heading', {level: 1})).toHaveText('Free accounts, invite-only for now');
 await expect(page.getByText('For now we’re inviting riders who live in the United States and are 18 or older.')).toBeVisible();
 await expect(page.getByLabel('Website')).not.toBeInViewport();
 await page.getByLabel('Email address').fill('reader@example.com');
 await page.getByRole('button', {name: 'Request an invite'}).click();
 await expect(page.getByRole('status')).toHaveText(RECEIVED);
 expect(calls.filter(call => call.path.endsWith('/public/invite-request/'))).toHaveLength(1);
});

test('the owner invites a rider from the request list and emails the sign-up link', async ({page}) => {
 const calls: Recorded[] = [];
 await stubApi(page, calls, {admin: true});
 await page.goto(baseURL + '/admin/invites');
 await expect(page.getByRole('heading', {name: 'Invites', level: 1})).toBeVisible();
 const requests = page.getByRole('region', {name: /Requests waiting/});
 await expect(requests.getByRole('row', {name: /asker@example.com/})).toContainText('Racing crits next season.');
 await expect(requests).toContainText('One left unanswered is deleted after 90 days.');
 await requests.getByRole('button', {name: 'Invite'}).click();
 await expect(page.getByRole('status')).toHaveText('Invited asker@example.com.');
 await expect(page.getByText('No requests waiting.')).toBeVisible();
 expect(calls.at(-1)).toEqual({method: 'POST', path: '/api/admin/invites/', body: {request_id: 5}});

 const list = page.getByRole('region', {name: /Invite list/});
 await expect(list.getByRole('row', {name: /used@example.com/})).toContainText('Signed up');
 await expect(list.getByRole('row', {name: /used@example.com/}).getByRole('button')).toHaveCount(0);
 const invited = list.getByRole('row', {name: /asker@example.com/});
 await expect(invited).toContainText('Not used yet');
 await invited.getByRole('button', {name: 'Email sign-up link'}).click();
 await expect(page.getByRole('status')).toHaveText('Emailed the sign-up link to asker@example.com.');
 await expect(invited.getByRole('button', {name: 'Email the link again'})).toBeVisible();
});

test('the privacy policy and terms limit accounts to adults and delete old invite requests @smoke', async ({page}) => {
 const calls: Recorded[] = [];
 await stubApi(page, calls);
 await page.goto(baseURL + '/privacy/');
 await expect(page.getByRole('heading', {name: 'People under 18'})).toBeVisible();
 await expect(page.getByRole('heading', {name: 'Children and junior riders'})).toHaveCount(0);
 await expect(page.getByText('your year of birth, so we can keep accounts to people 18 and older. We don’t store your full date of birth.')).toBeVisible();
 await expect(page.getByText('You must be 18 or older to create an account. If you believe someone under 18 has one, contact')).toBeVisible();
 await expect(page.getByText('If we do neither, a daily clean-up deletes it once it’s 90 days old.')).toBeVisible();
 await expect(page.locator('time[datetime="2026-12-31"]')).toHaveText('31 December 2026');

 await page.goto(baseURL + '/terms/');
 await expect(page.getByRole('heading', {name: 'Accounts'})).toBeVisible();
 await expect(page.getByText('You must be 18 or older to create an account, and for now accounts are only for people who live in the United States.')).toBeVisible();
 await expect(page.locator('time[datetime="2026-12-31"]')).toHaveText('31 December 2026');
});
