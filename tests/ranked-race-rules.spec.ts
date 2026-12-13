// @covers backend/training/serializers/events.py
// @covers backend/training/views/events.py
// @covers backend/training/models/__init__.py
// @covers backend/training/migrations/0041_event_priority_end_date.py
import {expect, request, test, type APIRequestContext, type APIResponse} from '@playwright/test';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync} from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const backendDir = path.resolve(process.cwd(), 'backend');
const PASSWORD = 'Cycle-ranked-race-9';
const FIRST = '2027-05-01';
const LAST_OF_23 = '2027-05-23';
const PAST_LIMIT = '2027-05-24';

type Account = {ctx: APIRequestContext; email: string; name: string};
type EventRow = {
 id: number;
 title: string;
 event_type: string;
 event_date: string;
 end_date: string | null;
 priority: string;
 visibility: string;
 location: string;
};
type Read = {status: number; text: string; body: any};

let server: ChildProcess | undefined;
let baseURL = '';
let dbFile = '';
let serverEnv: NodeJS.ProcessEnv = {};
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
}

async function read(response: APIResponse): Promise<Read> {
 const text = await response.text();
 let body: any = null;
 if (text) {
  try { body = JSON.parse(text); } catch { body = text; }
 }
 return {status: response.status(), text, body};
}

async function send(ctx: APIRequestContext, method: 'POST' | 'PATCH' | 'DELETE', pathname: string, data?: unknown): Promise<Read> {
 const session = await read(await ctx.get('/api/auth/session/'));
 expect(session.status, session.text).toBe(200);
 const headers = {Origin: baseURL, Referer: `${baseURL}/`, 'X-CSRFToken': session.body.csrf_token};
 const response = method === 'POST' ? await ctx.post(pathname, {data, headers})
  : method === 'PATCH' ? await ctx.patch(pathname, {data, headers})
  : await ctx.delete(pathname, {headers});
 return read(response);
}

async function register(role: 'coach' | 'athlete', name: string): Promise<Account> {
 const email = `${role}.${name}.${Date.now()}.${contexts.length}@example.com`.toLowerCase().replace(/[^a-z0-9.@]/g, '');
 const ctx = await request.newContext({baseURL});
 contexts.push(ctx);
 const created = await send(ctx, 'POST', '/api/auth/session/', {
  action: 'register', email, password: PASSWORD, name, role, health_consent: true, birth_year: 1990,
 });
 expect(created.status, created.text).toBe(200);
 expect(created.body.user.email).toBe(email);
 return {ctx, email, name};
}

// Registration only offers athlete and coach. Announcements require an admin.
function promoteAdmin(email: string) {
 runManage(djangoPython(), ['shell', '-c', [
  'import os',
  'from django.contrib.auth import get_user_model',
  'athlete = get_user_model().objects.get(email=os.environ["ADMIN_EMAIL"]).athlete',
  'athlete.role = "admin"',
  'athlete.save(update_fields=["role"])',
 ].join('\n')], {...serverEnv, ADMIN_EMAIL: email});
}

async function link(coach: Account, athlete: Account): Promise<number> {
 const invited = await send(coach.ctx, 'POST', '/api/coach/athletes/', {email: athlete.email});
 expect(invited.status, invited.text).toBe(201);
 const mine = await read(await athlete.ctx.get('/api/my-coaches/'));
 expect(mine.status, mine.text).toBe(200);
 const invitation = mine.body.invitations.find((row: {coach_name: string}) => row.coach_name === coach.name);
 expect(invitation, mine.text).toBeTruthy();
 const accepted = await send(athlete.ctx, 'POST', `/api/my-coaches/${invitation.id}/`, {});
 expect(accepted.status, accepted.text).toBe(200);
 return invited.body.athlete_id as number;
}

async function eventsOf(account: Account): Promise<EventRow[]> {
 const response = await read(await account.ctx.get('/api/events/'));
 expect(response.status, response.text).toBe(200);
 expect(Array.isArray(response.body)).toBe(true);
 return response.body;
}

async function create(account: Account, fields: Record<string, unknown>, pathname = '/api/events/'): Promise<Read> {
 return send(account.ctx, 'POST', pathname, {title: 'Tour of the Hills', event_type: 'race', event_date: FIRST, ...fields});
}

test.beforeAll(async () => {
 test.setTimeout(180_000);
 const port = await freePort();
 baseURL = `http://127.0.0.1:${port}`;
 dbFile = path.join('/tmp', `ranked-race-rules-${process.pid}.sqlite3`);
 const python = djangoPython();
 serverEnv = {
  ...process.env,
  DJANGO_DEBUG: 'true',
  DJANGO_SSL_REDIRECT: 'false',
  DJANGO_ALLOWED_HOSTS: '127.0.0.1,localhost',
  DATABASE_SSL_REQUIRE: 'false',
  DATABASE_URL: `sqlite:///${dbFile}`,
  FRONTEND_URL: baseURL,
  EMAIL_BACKEND: 'django.core.mail.backends.locmem.EmailBackend',
 };
 runManage(python, ['migrate', '--verbosity', '0'], serverEnv);
 runManage(python, ['createcachetable'], serverEnv);
 let log = '';
 const child = spawn(python, ['manage.py', 'runserver', `127.0.0.1:${port}`, '--noreload'], {
  cwd: backendDir, env: serverEnv, stdio: ['ignore', 'pipe', 'pipe'],
 });
 child.stdout?.on('data', chunk => { log += chunk; });
 child.stderr?.on('data', chunk => { log += chunk; });
 const deadline = Date.now() + 30_000;
 while (Date.now() < deadline) {
  if (child.exitCode != null) throw new Error(`API server exited\n${log}`);
  try {
   const response = await fetch(`${baseURL}/api/auth/session/`);
   if (response.ok) { server = child; return; }
  } catch {
   // Not accepting connections yet.
  }
  await new Promise(resolve => setTimeout(resolve, 200));
 }
 child.kill('SIGTERM');
 throw new Error(`API server did not start\n${log}`);
});

test.afterAll(() => {
 server?.kill('SIGTERM');
 if (dbFile) {
  for (const suffix of ['', '-journal', '-wal', '-shm']) rmSync(dbFile + suffix, {force: true});
 }
});

test.afterEach(async () => {
 await Promise.all(contexts.splice(0).map(ctx => ctx.dispose()));
});

test('a ranked stage race is saved and listed, and a same-day last day is one day @smoke', async () => {
 const rider = await register('athlete', 'Ada');
 const stage = await create(rider, {title: 'Tour of the Hills', priority: 'A', end_date: '2027-05-05', location: 'Berkeley'});
 expect(stage.status, stage.text).toBe(201);
 expect(stage.body).toMatchObject({
  title: 'Tour of the Hills', event_type: 'race', event_date: FIRST, end_date: '2027-05-05', priority: 'A',
  location: 'Berkeley', visibility: 'personal',
 });

 const listed = (await eventsOf(rider)).find(row => row.id === stage.body.id);
 expect(listed).toMatchObject({end_date: '2027-05-05', priority: 'A', event_date: FIRST});

 const sameDay = await create(rider, {title: 'One Day', end_date: FIRST});
 expect(sameDay.status, sameDay.text).toBe(201);
 expect(sameDay.body).toMatchObject({priority: '', end_date: null, event_date: FIRST});

 const oldClient = await send(rider.ctx, 'POST', '/api/events/', {title: 'Crit', event_type: 'race', event_date: '2027-06-01'});
 expect(oldClient.status, oldClient.text).toBe(201);
 expect(oldClient.body).toMatchObject({priority: '', end_date: null, event_date: '2027-06-01'});
});

test('a last day before the start or past 23 days is refused, and only a race keeps a rank', async () => {
 const rider = await register('athlete', 'Bo');
 const before = await create(rider, {end_date: '2027-04-30'});
 expect(before.status, before.text).toBe(400);
 expect(before.body).toEqual({detail: 'The last day must be on or after the first day.'});
 expect(await eventsOf(rider)).toHaveLength(0);

 const grandTour = await create(rider, {title: 'Grand Tour', end_date: LAST_OF_23});
 expect(grandTour.status, grandTour.text).toBe(201);
 expect(grandTour.body.end_date).toBe(LAST_OF_23);

 const tooLong = await create(rider, {title: 'Too Long', end_date: PAST_LIMIT});
 expect(tooLong.status, tooLong.text).toBe(400);
 expect(tooLong.body).toEqual({detail: 'An event can last at most 23 days.'});

 const club = await create(rider, {title: 'Shop Ride', event_type: 'club', priority: 'A', end_date: '2027-05-03'});
 expect(club.status, club.text).toBe(201);
 expect(club.body).toMatchObject({event_type: 'club', priority: '', end_date: '2027-05-03'});

 const unknown = await create(rider, {title: 'Mystery', priority: 'D'});
 expect(unknown.status, unknown.text).toBe(400);

 const titles = (await eventsOf(rider)).map(row => row.title).sort();
 expect(titles).toEqual(['Grand Tour', 'Shop Ride']);
});

test('editing keeps the rank until the event stops being a race or the span breaks', async () => {
 const rider = await register('athlete', 'Cam');
 const created = await create(rider, {priority: 'B'});
 expect(created.status, created.text).toBe(201);
 const url = `/api/events/${created.body.id}/`;

 const renamed = await send(rider.ctx, 'PATCH', url, {title: 'Renamed'});
 expect(renamed.status, renamed.text).toBe(200);
 expect(renamed.body).toMatchObject({title: 'Renamed', priority: 'B', end_date: null, event_date: FIRST});

 const spanned = await send(rider.ctx, 'PATCH', url, {priority: 'C', end_date: '2027-05-03'});
 expect(spanned.status, spanned.text).toBe(200);
 expect(spanned.body).toMatchObject({priority: 'C', end_date: '2027-05-03', event_date: FIRST});

 const movedPast = await send(rider.ctx, 'PATCH', url, {event_date: '2027-05-10'});
 expect(movedPast.status, movedPast.text).toBe(400);
 expect(movedPast.body).toEqual({detail: 'The last day must be on or after the first day.'});
 const unchanged = (await eventsOf(rider)).find(row => row.id === created.body.id);
 expect(unchanged).toMatchObject({title: 'Renamed', event_date: FIRST, end_date: '2027-05-03', priority: 'C'});

 const cleared = await send(rider.ctx, 'PATCH', url, {event_type: 'other'});
 expect(cleared.status, cleared.text).toBe(200);
 expect(cleared.body).toMatchObject({event_type: 'other', priority: '', end_date: '2027-05-03'});

 const oneDay = await create(rider, {title: 'Hill Crit', priority: 'A', end_date: '2027-05-02'});
 const collapsed = await send(rider.ctx, 'PATCH', `/api/events/${oneDay.body.id}/`, {end_date: '2027-05-02', event_date: '2027-05-02'});
 expect(collapsed.status, collapsed.text).toBe(200);
 expect(collapsed.body).toMatchObject({event_date: '2027-05-02', end_date: null, priority: 'A'});
});

test('a coach can rank a race on an athlete calendar, and an announcement cannot be ranked', async () => {
 const coach = await register('coach', 'Coach Kim');
 const rider = await register('athlete', 'Pat');
 const athleteId = await link(coach, rider);

 const assigned = await create(coach, {
  title: 'Nationals', priority: 'A', end_date: '2027-06-22', event_date: '2027-06-20',
 }, `/api/coach/athletes/${athleteId}/events/`);
 expect(assigned.status, assigned.text).toBe(201);
 expect(assigned.body).toMatchObject({
  title: 'Nationals', priority: 'A', event_date: '2027-06-20', end_date: '2027-06-22', visibility: 'assigned',
 });
 expect((await eventsOf(rider)).find(row => row.id === assigned.body.id)).toMatchObject({priority: 'A', end_date: '2027-06-22'});

 const coachCalendar = await read(await coach.ctx.get(`/api/coach/athletes/${athleteId}/workouts/`));
 expect(coachCalendar.status, coachCalendar.text).toBe(200);
 expect(coachCalendar.body.events.find((row: EventRow) => row.id === assigned.body.id)).toMatchObject({priority: 'A', end_date: '2027-06-22'});

 const refused = await create(coach, {
  title: 'Too Long', end_date: '2027-07-14', event_date: '2027-06-20',
 }, `/api/coach/athletes/${athleteId}/events/`);
 expect(refused.status, refused.text).toBe(400);
 expect(refused.body).toEqual({detail: 'An event can last at most 23 days.'});
 expect((await eventsOf(rider)).map(row => row.title)).toEqual(['Nationals']);

 const reranked = await send(coach.ctx, 'PATCH', `/api/events/${assigned.body.id}/`, {priority: 'B'});
 expect(reranked.status, reranked.text).toBe(200);
 expect(reranked.body.priority).toBe('B');
 expect((await eventsOf(rider)).find(row => row.id === assigned.body.id)?.priority).toBe('B');

 const admin = await register('athlete', 'Admin');
 promoteAdmin(admin.email);
 const broadcast = await create(admin, {
  title: 'Club Stage Race', priority: 'A', event_date: '2027-07-01', end_date: '2027-07-03', location: 'Berkeley',
 }, '/api/admin/announcements/');
 expect(broadcast.status, broadcast.text).toBe(201);
 expect(broadcast.body).toMatchObject({
  title: 'Club Stage Race', priority: '', event_date: '2027-07-01', end_date: '2027-07-03',
  visibility: 'announcement', location: 'Berkeley',
 });

 const edited = await send(admin.ctx, 'PATCH', `/api/admin/announcements/${broadcast.body.id}/`, {
  priority: 'A', end_date: '2027-07-05',
 });
 expect(edited.status, edited.text).toBe(200);
 expect(edited.body).toMatchObject({priority: '', end_date: '2027-07-05', event_type: 'race'});

 const throughEvent = await send(admin.ctx, 'PATCH', `/api/events/${broadcast.body.id}/`, {priority: 'C'});
 expect(throughEvent.status, throughEvent.text).toBe(200);
 expect(throughEvent.body).toMatchObject({priority: '', end_date: '2027-07-05'});

 const announcementTooLong = await create(admin, {
  title: 'Too Long', end_date: PAST_LIMIT, location: 'Denver, CO',
 }, '/api/admin/announcements/');
 expect(announcementTooLong.status, announcementTooLong.text).toBe(400);
 expect(announcementTooLong.body).toEqual({detail: 'An event can last at most 23 days.'});

 const listed = await read(await admin.ctx.get('/api/admin/announcements/'));
 expect(listed.status, listed.text).toBe(200);
 expect(listed.body.map((row: EventRow) => row.title)).toEqual(['Club Stage Race']);
 expect(listed.body[0]).toMatchObject({priority: '', end_date: '2027-07-05'});

 const discover = await read(await rider.ctx.get('/api/events/discover/'));
 expect(discover.status, discover.text).toBe(200);
 expect(discover.body.find((row: EventRow) => row.id === broadcast.body.id)).toMatchObject({
  priority: '', end_date: '2027-07-05', event_date: '2027-07-01',
 });
});

test('an athlete can remove a coach event but not rewrite it, and a former coach cannot @smoke', async () => {
 const coach = await register('coach', 'Coach Kim');
 const rider = await register('athlete', 'Pat');
 const athleteId = await link(coach, rider);
 const assigned = await create(coach, {
  title: 'Club race', priority: 'A', event_date: '2027-05-01',
 }, `/api/coach/athletes/${athleteId}/events/`);
 expect(assigned.status, assigned.text).toBe(201);
 const url = `/api/events/${assigned.body.id}/`;

 const renamed = await send(rider.ctx, 'PATCH', url, {title: 'Renamed'});
 expect(renamed.status, renamed.text).toBe(403);
 expect(renamed.body).toEqual({detail: 'Your coach added this event. You can remove it, but not edit it.'});
 const invalid = await send(rider.ctx, 'PATCH', url, {event_date: 'not a date'});
 expect(invalid.status, invalid.text).toBe(403);
 expect(invalid.body).toEqual({detail: 'Your coach added this event. You can remove it, but not edit it.'});
 expect((await eventsOf(rider)).find(row => row.id === assigned.body.id)).toMatchObject({title: 'Club race', priority: 'A'});

 const dropped = await send(coach.ctx, 'DELETE', `/api/coach/athletes/${athleteId}/`);
 expect(dropped.status, dropped.text).toBe(204);
 const formerEdit = await send(coach.ctx, 'PATCH', url, {priority: 'C'});
 expect(formerEdit.status, formerEdit.text).toBe(404);
 expect(formerEdit.body).toEqual({detail: 'Event not found, or you did not create it.'});
 const formerDelete = await send(coach.ctx, 'DELETE', url);
 expect(formerDelete.status, formerDelete.text).toBe(404);
 expect((await eventsOf(rider)).find(row => row.id === assigned.body.id)).toMatchObject({title: 'Club race', priority: 'A'});

 const other = await register('athlete', 'Other');
 expect((await send(other.ctx, 'PATCH', url, {title: 'Mine'})).status).toBe(404);
 expect((await send(other.ctx, 'DELETE', url)).status).toBe(404);
 expect((await eventsOf(rider)).find(row => row.id === assigned.body.id)?.title).toBe('Club race');

 const removed = await send(rider.ctx, 'DELETE', url);
 expect(removed.status, removed.text).toBe(204);
 expect(await eventsOf(rider)).toEqual([]);
});
