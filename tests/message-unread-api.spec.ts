// @covers backend/training/views/messaging.py
// @covers backend/training/services/messaging.py
// @covers backend/training/models/messaging.py
// @covers backend/training/models/__init__.py
// @covers backend/training/urls.py
// @covers backend/training/migrations/0072_message_read.py
// @covers backend/training/services/message_email.py
// @covers backend/training/views/notifications.py
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash, randomUUID} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync} from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const backendDir = path.resolve(process.cwd(), 'backend');
const PASSWORD = 'Cycle-unread-messages-9';

type Account = {ctx: APIRequestContext; email: string; name: string};
type Read = {status: number; text: string; body: any};
type Thread = {id: number; name: string; unread: number; viewer_is_coach: boolean};

let server: ChildProcess | undefined;
let serverPython = '';
let serverEnv: NodeJS.ProcessEnv = {};
let baseURL = '';
let dbDir = '';
const contexts: APIRequestContext[] = [];

function freePort(): Promise<number> {
 return new Promise((resolve, reject) => {
  const listener = net.createServer();
  listener.once('error', reject);
  listener.listen(0, '127.0.0.1', () => {
   const address = listener.address();
   if (!address || typeof address === 'string') {
    listener.close();
    reject(new Error('Could not reserve a port'));
    return;
   }
   const {port} = address;
   listener.close(error => error ? reject(error) : resolve(port));
  });
 });
}

function djangoPython(): string {
 const requirements = readFileSync(path.join(backendDir, 'requirements.txt'));
 const venv = path.join(process.cwd(), 'node_modules', '.cache', `e2e-venv-${createHash('sha256').update(requirements).digest('hex').slice(0, 12)}`);
 const python = path.join(venv, 'bin', 'python');
 if (existsSync(python)) return python;
 const building = `${venv}-${process.pid}`;
 rmSync(building, {recursive: true, force: true});
 mkdirSync(path.dirname(venv), {recursive: true});
 const created = spawnSync('python3', ['-m', 'venv', building], {encoding: 'utf8'});
 if (created.status !== 0) throw new Error(created.stderr || 'Could not create a Python environment for the API.');
 const pip = spawnSync(path.join(building, 'bin', 'python'), ['-m', 'pip', 'install', '-r', path.join(backendDir, 'requirements.txt')], {encoding: 'utf8'});
 if (pip.status !== 0) throw new Error(pip.stderr || pip.stdout || 'Could not install the API dependencies.');
 try {
  renameSync(building, venv);
 } catch {
  rmSync(building, {recursive: true, force: true});
 }
 return python;
}

function runManage(python: string, args: string[], env: NodeJS.ProcessEnv) {
 const result = spawnSync(python, ['manage.py', ...args], {cwd: backendDir, env, encoding: 'utf8'});
 if (result.status !== 0) throw new Error(`manage.py ${args.join(' ')} failed\n${result.stdout}\n${result.stderr}`);
 return result.stdout;
}

async function read(response: APIResponse): Promise<Read> {
 const text = await response.text();
 let body: any = null;
 if (text) {
  try { body = JSON.parse(text); } catch { body = text; }
 }
 return {status: response.status(), text, body};
}

async function call(ctx: APIRequestContext, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', pathname: string, data?: unknown): Promise<Read> {
 const session = await read(await ctx.get('/api/auth/session/'));
 expect(session.status, session.text).toBe(200);
 const headers = {Origin: baseURL, Referer: `${baseURL}/`, 'X-CSRFToken': session.body.csrf_token};
 return read(await ctx.fetch(pathname, {method, data, headers}));
}

async function register(role: 'coach' | 'athlete', name: string): Promise<Account> {
 const email = `${role}.${name}.${Date.now()}.${contexts.length}@example.com`.toLowerCase().replace(/[^a-z0-9.@]/g, '').replace(/\.{2,}/g, '.');
 const ctx = await request.newContext({baseURL});
 contexts.push(ctx);
 const created = await call(ctx, 'POST', '/api/auth/session/', {
  action: 'register', email, password: PASSWORD, name, role, health_consent: true, birth_year: 1990,
 });
 expect(created.status, created.text).toBe(200);
 return {ctx, email, name};
}

async function link(coach: Account, athlete: Account) {
 const invited = await call(coach.ctx, 'POST', '/api/coach/athletes/', {email: athlete.email});
 expect(invited.status, invited.text).toBe(201);
 const mine = await read(await athlete.ctx.get('/api/my-coaches/'));
 const invitation = mine.body.invitations.find((row: {coach_name: string}) => row.coach_name === coach.name);
 expect(invitation, mine.text).toBeTruthy();
 const accepted = await call(athlete.ctx, 'POST', `/api/my-coaches/${invitation.id}/`, {});
 expect(accepted.status, accepted.text).toBe(200);
}

async function inbox(account: Account): Promise<{threads: Thread[]; announcements_unread: number}> {
 const value = await read(await account.ctx.get('/api/messages/'));
 expect(value.status, value.text).toBe(200);
 return value.body;
}

async function threadWith(account: Account, name: string): Promise<Thread> {
 const thread = (await inbox(account)).threads.find(row => row.name === name);
 expect(thread, `${account.name} has a conversation with ${name}`).toBeTruthy();
 return thread!;
}

async function send(account: Account, threadId: number, body: string): Promise<number> {
 const sent = await call(account.ctx, 'POST', `/api/messages/threads/${threadId}/`, {body, client_id: randomUUID()});
 expect(sent.status, sent.text).toBe(201);
 return sent.body.id;
}

async function announce(coach: Account, body: string): Promise<number> {
 const sent = await call(coach.ctx, 'POST', '/api/messages/announcements/', {body, client_id: randomUUID()});
 expect(sent.status, sent.text).toBe(201);
 return sent.body.id;
}

function markThread(account: Account, threadId: number, data: unknown) {
 return call(account.ctx, 'POST', `/api/messages/threads/${threadId}/read/`, data);
}

function markAnnouncements(account: Account, data: unknown) {
 return call(account.ctx, 'POST', '/api/messages/announcements/read/', data);
}

function statusFor(port: number, host: string): Promise<number> {
 return new Promise(resolve => {
  const req = http.get({host: '127.0.0.1', port, path: '/api/auth/session/', headers: {Host: host}}, res => { res.resume(); resolve(res.statusCode ?? 0); });
  req.on('error', () => resolve(0));
  req.setTimeout(2_000, () => { req.destroy(); resolve(0); });
 });
}

test.beforeAll(async () => {
 test.setTimeout(180_000);
 dbDir = mkdtempSync(path.join(os.tmpdir(), 'message-unread-'));
 const runHost = `${path.basename(dbDir).toLowerCase().replace(/[^a-z0-9-]/g, '')}.localhost`;
 const python = djangoPython();
 serverPython = python;
 const baseEnv = {
  ...process.env,
  DJANGO_DEBUG: 'true',
  DJANGO_SSL_REDIRECT: 'false',
  DJANGO_ALLOWED_HOSTS: `127.0.0.1,localhost,${runHost}`,
  DATABASE_SSL_REQUIRE: 'false',
  DATABASE_URL: `sqlite:///${path.join(dbDir, 'db.sqlite3')}`,
  EMAIL_BACKEND: 'django.core.mail.backends.locmem.EmailBackend',
 };
 serverEnv = baseEnv;
 runManage(python, ['migrate', '--verbosity', '0'], baseEnv);
 runManage(python, ['createcachetable'], baseEnv);
 let log = '';
 for (let attempt = 0; attempt < 3; attempt++) {
  const port = await freePort();
  baseURL = `http://127.0.0.1:${port}`;
  log = '';
  const child = spawn(python, ['manage.py', 'runserver', `127.0.0.1:${port}`, '--noreload'], {
   cwd: backendDir, env: {...baseEnv, FRONTEND_URL: baseURL}, stdio: ['ignore', 'pipe', 'pipe'],
  });
  server = child;
  child.stdout?.on('data', chunk => { log += chunk; });
  child.stderr?.on('data', chunk => { log += chunk; });
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline && child.exitCode == null) {
   if (await statusFor(port, `${runHost}:${port}`) === 200 && child.exitCode == null) return;
   await new Promise(resolve => setTimeout(resolve, 200));
  }
  child.kill('SIGTERM');
  server = undefined;
  if (!/already in use/i.test(log)) break;
 }
 throw new Error(`API server did not start\n${log}`);
});

test.afterAll(() => {
 server?.kill('SIGTERM');
 if (dbDir) rmSync(dbDir, {recursive: true, force: true});
});

test.afterEach(async () => {
 await Promise.all(contexts.splice(0).map(ctx => ctx.dispose()));
});

test('each person counts only the other side’s unread messages, unread threads list first, and reading clears them @smoke', async () => {
 test.setTimeout(60_000);
 const coach = await register('coach', 'Kim');
 const bo = await register('athlete', 'Bo');
 const ann = await register('athlete', 'Ann');
 await link(coach, bo);
 await link(coach, ann);

 const empty = await inbox(coach);
 expect(empty.threads.map(row => [row.name, row.unread])).toEqual([['Bo', 0], ['Ann', 0]]);
 expect(empty.announcements_unread).toBe(0);
 const annThread = (await threadWith(coach, 'Ann')).id;
 const boThread = (await threadWith(coach, 'Bo')).id;
 expect(annThread).toBeGreaterThan(boThread);

 await send(ann, annThread, 'Legs felt heavy today.');
 const second = await send(ann, annThread, 'Should I skip tomorrow?');
 await send(coach, boThread, 'Nice ride.');

 const coachView = await inbox(coach);
 expect(coachView.threads.map(row => [row.name, row.unread])).toEqual([['Ann', 2], ['Bo', 0]]);
 expect((await threadWith(ann, 'Kim')).unread).toBe(0);
 expect((await threadWith(bo, 'Kim')).unread).toBe(1);

 const read = await markThread(coach, annThread, {last_read_id: second});
 expect(read.status, read.text).toBe(204);
 expect((await inbox(coach)).threads.map(row => [row.name, row.unread])).toEqual([['Bo', 0], ['Ann', 0]]);
 expect((await threadWith(bo, 'Kim')).unread).toBe(1);

 const third = await send(ann, annThread, 'Never mind, I rested.');
 expect((await threadWith(coach, 'Ann')).unread).toBe(1);
 const older = await markThread(coach, annThread, {last_read_id: second});
 expect(older.status, older.text).toBe(204);
 expect((await threadWith(coach, 'Ann')).unread).toBe(1);
 expect((await markThread(coach, annThread, {last_read_id: third})).status).toBe(204);
 expect((await threadWith(coach, 'Ann')).unread).toBe(0);
 expect((await markThread(coach, annThread, {last_read_id: second})).status).toBe(204);
 expect((await threadWith(coach, 'Ann')).unread).toBe(0);
});

test('team announcements count as unread for athletes only, with a cursor per reader', async () => {
 test.setTimeout(60_000);
 const coach = await register('coach', 'Riley');
 const ann = await register('athlete', 'Ann');
 const bo = await register('athlete', 'Bo');
 await link(coach, ann);
 await link(coach, bo);

 const first = await announce(coach, 'Club ride moved to 8am.');
 const second = await announce(coach, 'Bring lights on Thursday.');
 expect((await inbox(coach)).announcements_unread).toBe(0);
 expect((await inbox(ann)).announcements_unread).toBe(2);
 expect((await inbox(bo)).announcements_unread).toBe(2);

 expect((await markAnnouncements(ann, {last_read_id: first})).status).toBe(204);
 expect((await inbox(ann)).announcements_unread).toBe(1);
 expect((await markAnnouncements(ann, {last_read_id: second})).status).toBe(204);
 expect((await inbox(ann)).announcements_unread).toBe(0);
 expect((await inbox(bo)).announcements_unread).toBe(2);

 expect((await markAnnouncements(ann, {last_read_id: first})).status).toBe(204);
 expect((await inbox(ann)).announcements_unread).toBe(0);
 await announce(coach, 'Rain plan: trainer session.');
 expect((await inbox(ann)).announcements_unread).toBe(1);
 expect((await inbox(bo)).announcements_unread).toBe(3);
});

test('a read cursor only accepts a message the reader can see in that conversation', async () => {
 test.setTimeout(60_000);
 const coach = await register('coach', 'Sam');
 const other = await register('coach', 'Lee');
 const ann = await register('athlete', 'Ann');
 const cy = await register('athlete', 'Cy');
 await link(coach, ann);
 await link(coach, cy);
 await link(other, cy);
 const annThread = (await threadWith(coach, 'Ann')).id;
 const cyThread = (await threadWith(coach, 'Cy')).id;
 const fromAnn = await send(ann, annThread, 'Done with intervals.');
 const fromCy = await send(cy, cyThread, 'Feeling good.');
 const ownAnnouncement = await announce(coach, 'Team call Sunday.');
 const elsewhere = await announce(other, 'Only for Lee’s team.');

 for (const data of [{}, {last_read_id: '1'}, {last_read_id: true}, {last_read_id: 0}, {last_read_id: -3}, {last_read_id: 1.5}]) {
  const refused = await markThread(coach, annThread, data);
  expect(refused.status, `${JSON.stringify(data)} → ${refused.text}`).toBe(400);
  expect(refused.text).toContain('Send the newest message id on screen.');
 }
 const wrongThread = await markThread(coach, annThread, {last_read_id: fromCy});
 expect(wrongThread.status, wrongThread.text).toBe(400);
 expect(wrongThread.text).toContain('That message is not in this conversation.');
 expect((await threadWith(coach, 'Ann')).unread).toBe(1);
 expect((await threadWith(coach, 'Cy')).unread).toBe(1);

 const stranger = await markThread(other, annThread, {last_read_id: fromAnn});
 expect(stranger.status, stranger.text).toBe(404);
 expect((await threadWith(coach, 'Ann')).unread).toBe(1);

 const anonymous = await request.newContext({baseURL});
 contexts.push(anonymous);
 const unsigned = await read(await anonymous.post(`/api/messages/threads/${annThread}/read/`, {data: {last_read_id: fromAnn}}));
 expect(unsigned.status).toBe(403);

 const notMine = await markAnnouncements(ann, {last_read_id: elsewhere});
 expect(notMine.status, notMine.text).toBe(400);
 expect(notMine.text).toContain('That announcement is not available.');
 const badAnnouncement = await markAnnouncements(ann, {last_read_id: 'latest'});
 expect(badAnnouncement.status, badAnnouncement.text).toBe(400);
 expect((await inbox(ann)).announcements_unread).toBe(1);
 expect((await inbox(cy)).announcements_unread).toBe(2);

 expect((await markAnnouncements(cy, {last_read_id: elsewhere})).status).toBe(204);
 expect((await inbox(cy)).announcements_unread).toBe(0);
 expect((await markAnnouncements(ann, {last_read_id: ownAnnouncement})).status).toBe(204);
 expect((await inbox(ann)).announcements_unread).toBe(0);
});

test('the daily email links each thread and the announcement list without the message text @smoke', async () => {
 test.setTimeout(60_000);
 const coach = await register('coach', 'Noor');
 const rider = await register('athlete', 'Bo');
 const quiet = await register('athlete', 'Cy');
 await link(coach, rider);
 await link(coach, quiet);
 const thread = (await threadWith(coach, 'Bo')).id;
 const quietThread = (await threadWith(coach, 'Cy')).id;
 const note = await send(coach, thread, 'Private coach note about tomorrow.');
 const extra = await send(coach, thread, 'Second private note.');
 const announcement = await announce(coach, 'Private team note for Saturday.');
 await send(rider, thread, 'Private athlete reply.');
 await send(coach, quietThread, 'Only for the rider who left email off.');
 const enabled = await call(rider.ctx, 'PATCH', '/api/notifications/', {message_email: true});
 expect(enabled.status, enabled.text).toBe(200);

 const sent = runManage(serverPython, ['shell', '-c', [
  'import json, os',
  'from datetime import timedelta',
  'from django.core import mail',
  'from django.utils import timezone',
  'from training.models import Athlete, CoachNote, TeamAnnouncement',
  'from training.services import message_email',
  'now = timezone.now()',
  'rider = Athlete.objects.get(user__email=os.environ["RIDER_EMAIL"])',
  'rider.email_verified_at = now',
  'rider.save(update_fields=["email_verified_at"])',
  'when = now - timedelta(days=1)',
  `CoachNote.objects.filter(pk__in=[${note}, ${extra}]).update(created_at=when)`,
  `TeamAnnouncement.objects.filter(pk=${announcement}).update(created_at=when)`,
  'assert message_email.send(rider, now)',
  'assert len(mail.outbox) == 1 and mail.outbox[0].to == [rider.user.email]',
  'print("MAIL " + json.dumps(mail.outbox[0].body))',
 ].join('\n')], {...serverEnv, FRONTEND_URL: 'https://lab.example', RIDER_EMAIL: rider.email});
 const bodyLine = sent.split('\n').find(line => line.startsWith('MAIL '));
 expect(bodyLine).toBeTruthy();
 const body = JSON.parse(bodyLine!.slice(5)) as string;
 expect(body).toContain('3 coaching updates');
 expect(body).toContain(`- 2 messages: https://lab.example/messages?thread=${thread}`);
 expect(body).toContain('- 1 team announcement: https://lab.example/messages?view=announcements');
 expect(body).toContain('https://lab.example/messages');
 expect(body).toContain('Turn off daily message emails in Profile: https://lab.example/profile#notifications');
 expect(body).not.toContain('Private');
 expect(body).not.toContain(`thread=${quietThread}`);
});

test('loading a conversation does not mark it read, and an open invitation has no announcement count', async () => {
 test.setTimeout(60_000);
 const coach = await register('coach', 'Jo');
 const rider = await register('athlete', 'Bo');
 const invited = await register('athlete', 'Cy');
 await link(coach, rider);
 const pending = await call(coach.ctx, 'POST', '/api/coach/athletes/', {email: invited.email});
 expect(pending.status, pending.text).toBe(201);
 const thread = (await threadWith(coach, 'Bo')).id;
 const note = await send(coach, thread, 'Bring lights.');
 const announcement = await announce(coach, 'Saturday start is 8am.');

 const messages = await read(await rider.ctx.get(`/api/messages/threads/${thread}/`));
 expect(messages.status, messages.text).toBe(200);
 const listed = await read(await rider.ctx.get('/api/messages/announcements/'));
 expect(listed.status, listed.text).toBe(200);
 expect((await threadWith(rider, 'Jo')).unread).toBe(1);
 expect((await inbox(rider)).announcements_unread).toBe(1);

 const invitedInbox = await inbox(invited);
 expect(invitedInbox.threads).toEqual([]);
 expect(invitedInbox.announcements_unread).toBe(0);
 const invitedList = await read(await invited.ctx.get('/api/messages/announcements/'));
 expect(invitedList.status, invitedList.text).toBe(200);
 expect(invitedList.body.items).toEqual([]);
 expect((await markAnnouncements(invited, {last_read_id: announcement})).status).toBe(400);
 expect((await markThread(invited, thread, {last_read_id: note})).status).toBe(404);
 expect((await threadWith(rider, 'Jo')).unread).toBe(1);
});

test('one coaching update is named in the singular and links only that conversation', async () => {
 test.setTimeout(60_000);
 const coach = await register('coach', 'Ada');
 const rider = await register('athlete', 'Bo');
 await link(coach, rider);
 const thread = (await threadWith(coach, 'Bo')).id;
 const note = await send(coach, thread, 'Private plan for Monday.');
 expect((await call(rider.ctx, 'PATCH', '/api/notifications/', {message_email: true})).status).toBe(200);
 const sent = runManage(serverPython, ['shell', '-c', [
  'import json, os',
  'from datetime import timedelta',
  'from django.core import mail',
  'from django.utils import timezone',
  'from training.models import Athlete, CoachNote',
  'from training.services import message_email',
  'now = timezone.now()',
  'rider = Athlete.objects.get(user__email=os.environ["RIDER_EMAIL"])',
  'rider.email_verified_at = now',
  'rider.save(update_fields=["email_verified_at"])',
  'when = now - timedelta(days=1)',
  `CoachNote.objects.filter(pk=${note}).update(created_at=when)`,
  'assert message_email.send(rider, now)',
  'print("MAIL " + json.dumps(mail.outbox[-1].body))',
 ].join('\n')], {...serverEnv, FRONTEND_URL: 'https://lab.example', RIDER_EMAIL: rider.email});
 const bodyLine = sent.split('\n').find(line => line.startsWith('MAIL '));
 expect(bodyLine).toBeTruthy();
 const body = JSON.parse(bodyLine!.slice(5)) as string;
 expect(body).toContain('one coaching update');
 expect(body).toContain(`- 1 message: https://lab.example/messages?thread=${thread}`);
 expect(body).not.toContain('announcement');
 expect(body).not.toContain('Private');
});
