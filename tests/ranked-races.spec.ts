// @covers frontend/src/components/EventForm.tsx
// @covers frontend/src/components/EventDetailModal.tsx
// @covers frontend/src/components/RacePacing.tsx
// @covers frontend/src/api/racePacing.ts
// @covers frontend/src/sections/TrainingCalendar.tsx
// @covers frontend/src/utils/eventDates.ts
// @covers frontend/src/pages/Calendar.tsx
// @covers frontend/src/pages/Today.tsx
// @covers frontend/src/pages/DiscoverEvents.tsx
// @covers frontend/src/pages/AdminAnnouncements.tsx
// @covers frontend/src/pages/CoachAthleteCalendar.tsx
// @covers frontend/src/api/events.ts
// @covers frontend/src/types/types.ts
// @covers frontend/src/styles.css
import {expect, test, type Page} from '@playwright/test';
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import {emptyPowerProfile} from './support/emptyPowerProfile';

// Noon in Los Angeles on Wednesday 9 Dec 2026, so the calendar week is Mon 7 – Sun 13.
const FIXED_NOW = '2026-12-09T20:00:00.000Z';
const RANGE = '2026-12-08 \u2013 2026-12-10';
test.use({timezoneId: 'America/Los_Angeles', locale: 'en-US'});

const frontendDir = path.resolve(process.cwd(), 'frontend');
const signedInUser = {email: 'rider@example.com', username: 'rider', email_verified: true};

type RacePriority = '' | 'A' | 'B' | 'C';
type CalendarEvent = {
 id: number;
 title: string;
 description: string;
 event_type: 'race' | 'run' | 'club' | 'other';
 event_date: string;
 end_date: string | null;
 priority: RacePriority;
 location: string;
 link: string;
 visibility: 'personal' | 'assigned' | 'announcement';
 athlete: number | null;
 created_by: number;
 created_by_name: string;
 created_at: string;
 participant_count: number;
 participant_names: string[];
 joined: boolean;
};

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

function event(partial: Partial<CalendarEvent> & Pick<CalendarEvent, 'id' | 'title' | 'event_date'>): CalendarEvent {
 return {
  description: '',
  event_type: 'race',
  end_date: null,
  priority: '',
  race_type: '',
  location: '',
  link: '',
  visibility: 'personal',
  athlete: 7,
  created_by: 7,
  created_by_name: 'Demo Athlete',
  created_at: '2026-12-01T00:00:00Z',
  participant_count: 0,
  participant_names: [],
  joined: false,
  ...partial,
 };
}

// Same rules the API applies: only a race on a rider's calendar keeps a rank,
// a last day equal to the first is stored as one day, and a span is capped at 23 days.
function applyEvent(existing: CalendarEvent | null, body: Record<string, unknown>, ranked: boolean, id: number): {event?: CalendarEvent; error?: string} {
 const next = event({
  ...(existing ?? {}),
  id,
  title: String(body.title ?? existing?.title ?? ''),
  description: String(body.description ?? existing?.description ?? ''),
  event_type: (body.event_type ?? existing?.event_type ?? 'other') as CalendarEvent['event_type'],
  event_date: String(body.event_date ?? existing?.event_date ?? ''),
  end_date: body.end_date === undefined ? (existing?.end_date ?? null) : (body.end_date ? String(body.end_date) : null),
  priority: (body.priority === undefined ? (existing?.priority ?? '') : String(body.priority || '')) as RacePriority,
  race_type: (body.race_type === undefined ? (existing?.race_type ?? '') : String(body.race_type || '')) as CalendarEvent['race_type'],
  location: String(body.location ?? existing?.location ?? ''),
  link: String(body.link ?? existing?.link ?? ''),
  visibility: existing?.visibility ?? 'personal',
  athlete: existing?.athlete ?? 7,
  created_by: existing?.created_by ?? 7,
 });
 if (next.event_type !== 'race' || !ranked) next.priority = '';
 if (next.event_type !== 'race') next.race_type = '';
 if (next.end_date === next.event_date) next.end_date = null;
 if (next.end_date) {
  const toTime = (value: string) => Date.UTC(+value.slice(0, 4), +value.slice(5, 7) - 1, +value.slice(8, 10));
  const days = Math.round((toTime(next.end_date) - toTime(next.event_date)) / 86_400_000);
  if (days < 0) return {error: 'The last day must be on or after the first day.'};
  if (days >= 23) return {error: 'An event can last at most 23 days.'};
 }
 return {event: next};
}

function day(page: Page, name: string) {
 return page.getByRole('region', {name});
}

// Events are switched off in source. Turn that flag on in the module the page
// loads, the same way other specs enable a disabled feature, so these screens render.
async function enableEvents(page: Page) {
 await page.route('**/src/features.ts*', async route => {
  const response = await route.fetch();
  const headers = response.headers();
  delete headers['content-length'];
  delete headers['content-encoding'];
  await route.fulfill({
   status: response.status(),
   headers,
   body: (await response.text()).replaceAll('EVENTS_ENABLED = false', 'EVENTS_ENABLED = true'),
  });
 });
}

async function stubApi(page: Page, options: {
 role: 'athlete' | 'coach' | 'admin';
 calls: Recorded[];
 events?: CalendarEvent[];
 announcements?: CalendarEvent[];
 discover?: CalendarEvent[];
 coachEvents?: CalendarEvent[];
}) {
 const events = [...(options.events ?? [])];
 const announcements = [...(options.announcements ?? [])];
 const discover = options.discover ?? [];
 const coachEvents = [...(options.coachEvents ?? [])];
 let nextId = 100;
 const athlete = {
  id: 7, name: 'Demo Athlete', ftp: 250, weekly_hours: 8, primary_goal: 'Criterium',
  role: options.role, timezone: 'America/Los_Angeles', distance_unit: 'km',
 };
 const dashboard = {
  athlete,
  state: {readiness: 76, acute_load: 78, chronic_load: 68, form: -10},
  recommendation: {workout: {name: 'Aerobic Endurance', workout_type: 'Endurance', duration_minutes: 75, target_intensity: 0.68, notes: ''}, reasons: []},
  upcoming: [],
  announcements,
 };

 await page.route('http://localhost:8000/**', async route => {
  const request = route.request();
  const url = new URL(request.url());
  const method = request.method();
  const body = method === 'GET' || method === 'HEAD' || method === 'DELETE' ? null : request.postDataJSON() as Record<string, unknown>;
  const json = (payload: unknown, status = 200) => route.fulfill({status, contentType: 'application/json', body: JSON.stringify(payload)});
  const record = () => options.calls.push({method, path: url.pathname, body});

  if (url.pathname.endsWith('/auth/session/')) {
   await json({user: signedInUser, csrf_token: 'test'});
   return;
  }
  if (url.pathname.endsWith('/dashboard/')) {
   await json(dashboard);
   return;
  }
  if (url.pathname.includes('/events/discover')) {
   await json(discover);
   return;
  }
  if (url.pathname.includes('/admin/announcements')) {
   const announcementId = url.pathname.match(/\/admin\/announcements\/(\d+)\/$/);
   if (announcementId && method === 'PATCH') {
    record();
    const current = announcements.find(item => item.id === Number(announcementId[1]));
    const saved = applyEvent(current ?? null, body ?? {}, false, Number(announcementId[1]));
    if (saved.error || !saved.event) {
     await json({detail: saved.error}, 400);
     return;
    }
    saved.event.visibility = 'announcement';
    saved.event.athlete = null;
    const index = announcements.findIndex(item => item.id === saved.event!.id);
    if (index >= 0) announcements[index] = saved.event;
    await json(saved.event);
    return;
   }
   if (method === 'POST') {
    record();
    const saved = applyEvent(null, body ?? {}, false, nextId++);
    if (saved.error || !saved.event) {
     await json({detail: saved.error}, 400);
     return;
    }
    saved.event.visibility = 'announcement';
    saved.event.athlete = null;
    announcements.unshift(saved.event);
    await json(saved.event, 201);
    return;
   }
   await json(announcements);
   return;
  }
  if (url.pathname.includes('/coach/athletes/') && url.pathname.endsWith('/events/')) {
   record();
   const saved = applyEvent(null, body ?? {}, true, nextId++);
   if (saved.error || !saved.event) {
    await json({detail: saved.error}, 400);
    return;
   }
   saved.event.visibility = 'assigned';
   saved.event.athlete = 9;
   coachEvents.push(saved.event);
   await json(saved.event, 201);
   return;
  }
  if (url.pathname.includes('/coach/athletes/') && url.pathname.endsWith('/workouts/')) {
   await json({athlete: {id: 9, name: 'Pat Rider', label: 'Pat Rider'}, workouts: [], events: coachEvents});
   return;
  }
  if (url.pathname.includes('/coach/templates') || url.pathname.includes('/rides/')) {
   await json([]);
   return;
  }
  if (method === 'GET' && /^\/api\/events\/\d+\/course\/$/.test(url.pathname)) {
   await json(null);
   return;
  }
  const detail = url.pathname.match(/\/events\/(\d+)\/$/);
  if (detail && method === 'PATCH') {
   record();
   const current = events.find(item => item.id === Number(detail[1]));
   const saved = applyEvent(current ?? null, body ?? {}, current?.visibility !== 'announcement', Number(detail[1]));
   if (saved.error || !saved.event) {
    await json({detail: saved.error}, 400);
    return;
   }
   const index = events.findIndex(item => item.id === saved.event!.id);
   if (index >= 0) events[index] = saved.event;
   await json(saved.event);
   return;
  }
  if (detail && method === 'DELETE') {
   record();
   const index = events.findIndex(item => item.id === Number(detail[1]));
   if (index >= 0) events.splice(index, 1);
   await route.fulfill({status: 204, body: ''});
   return;
  }
  if (url.pathname.endsWith('/course/')) {   // no course uploaded for these races
   await json(null);
   return;
  }
  if (url.pathname.endsWith('/events/') && method === 'POST') {
   record();
   const saved = applyEvent(null, body ?? {}, true, nextId++);
   if (saved.error || !saved.event) {
    await json({detail: saved.error}, 400);
    return;
   }
   events.push(saved.event);
   await json(saved.event, 201);
   return;
  }
  if (url.pathname.endsWith('/events/') || url.pathname.endsWith('/activities/') || url.pathname.endsWith('/workouts/') || url.pathname.includes('/training-plans/') || url.pathname.includes('/workout-templates/')) {
   await json(url.pathname.endsWith('/events/') ? events : []);
   return;
  }
  if (url.pathname.includes('/strava/status/')) {
   await json({connected: false});
   return;
  }
  if (url.pathname.includes('/power-profile/')) {
   await json(emptyPowerProfile);
   return;
  }
  await json({});
 });
}

async function open(page: Page, path: string, options: Parameters<typeof stubApi>[1]) {
 await enableEvents(page);
 await stubApi(page, options);
 await page.clock.setFixedTime(FIXED_NOW);
 await page.goto(baseURL + path);
}

const stageRace = event({
 id: 1, title: 'Tour of the Hills', event_date: '2026-12-08', end_date: '2026-12-10', priority: 'A', location: 'Berkeley',
});
const startedSunday = event({
 id: 2, title: 'Giro Start', event_date: '2026-12-06', end_date: '2026-12-07', priority: 'C', location: 'Oakland',
});
const oneDay = event({
 id: 3, title: 'Hill Crit', event_date: '2026-12-11', priority: 'B', location: 'Berkeley',
});
const clubRide = event({
 id: 4, title: 'Shop Ride', event_type: 'club', event_date: '2026-12-09', location: 'The shop',
});

test.beforeAll(async () => {
 await startVite();
});

test.afterAll(() => {
 devServer?.kill('SIGTERM');
});

test('a stage race fills every day it spans, with its rank and which day it is @smoke', async ({page}) => {
 await open(page, '/calendar', {role: 'athlete', calls: [], events: [stageRace, startedSunday, oneDay, clubRide]});
 await expect(page.getByRole('region', {name: 'Training calendar'})).toBeVisible();
 await expect(page.getByRole('button', {name: 'Add Event'})).toBeVisible();

 const monday = day(page, 'Monday, December 7, 2026');
 const tuesday = day(page, 'Tuesday, December 8, 2026');
 const wednesday = day(page, 'Wednesday, December 9, 2026');
 const thursday = day(page, 'Thursday, December 10, 2026');
 const friday = day(page, 'Friday, December 11, 2026');

 await expect(monday.getByRole('button', {name: 'Giro Start'})).toContainText('Day 2 of 2');
 await expect(monday.getByLabel('C race')).toHaveText('C');
 await expect(monday.getByRole('button', {name: 'Tour of the Hills'})).toHaveCount(0);

 const tourTuesday = tuesday.getByRole('button', {name: 'Tour of the Hills'});
 await expect(tourTuesday).toContainText('Day 1 of 3');
 await expect(tourTuesday).toContainText('Berkeley');
 await expect(tourTuesday.getByLabel('A race')).toHaveText('A');
 await expect(tourTuesday.locator('.calendar-event-priority')).toHaveCSS('background-color', 'rgb(255, 112, 112)');
 await expect(wednesday.getByRole('button', {name: 'Tour of the Hills'})).toContainText('Day 2 of 3');
 await expect(thursday.getByRole('button', {name: 'Tour of the Hills'})).toContainText('Day 3 of 3');
 await expect(friday.getByRole('button', {name: 'Tour of the Hills'})).toHaveCount(0);

 const crit = friday.getByRole('button', {name: 'Hill Crit'});
 await expect(crit.getByLabel('B race')).toHaveText('B');
 await expect(crit).not.toContainText('Day');

 const shop = wednesday.getByRole('button', {name: 'Shop Ride'});
 await expect(shop).toContainText('The shop');
 await expect(shop).not.toContainText('Day');
 await expect(shop.locator('.calendar-event-priority')).toHaveCount(0);
});

test('adding a race posts its rank and last day, and a span past 23 days is refused @smoke', async ({page}) => {
 const calls: Recorded[] = [];
 await open(page, '/calendar', {role: 'athlete', calls, events: []});
 await expect(page.getByRole('button', {name: 'Add Event'})).toBeVisible();

 await page.getByRole('button', {name: 'Add Event'}).click();
 const dialog = page.getByRole('dialog', {name: 'Add Event'});
 await expect(dialog.getByLabel('Race priority').locator('option')).toHaveText(['Not ranked', 'A race', 'B race', 'C race']);
 await expect(dialog.getByText('A: a season goal. B: a short taper. C: train through it.')).toBeVisible();
 await expect(dialog.getByText('For a stage race or other event over several days.')).toBeVisible();

 await dialog.getByLabel('Event Title').fill('One Day');
 await dialog.getByLabel('Date', {exact: true}).fill('2026-12-11');
 const lastDay = dialog.getByLabel('Last day (optional)');
 await expect(lastDay).toHaveAttribute('min', '2026-12-11');
 await lastDay.fill('2026-12-10');
 await dialog.getByRole('button', {name: 'Add Event'}).click();
 await expect.poll(() => lastDay.evaluate(input => (input as HTMLInputElement).validity.rangeUnderflow)).toBe(true);
 expect(calls).toHaveLength(0);

 await lastDay.fill('2026-12-11');
 await dialog.getByLabel('Race priority').selectOption('B');
 await dialog.getByRole('button', {name: 'Add Event'}).click();
 await expect(page.getByText('Added "One Day" to your calendar.')).toBeVisible();
 expect(calls[0].body).toMatchObject({title: 'One Day', event_type: 'race', event_date: '2026-12-11', end_date: null, priority: 'B'});
 const crit = day(page, 'Friday, December 11, 2026').getByRole('button', {name: 'One Day'});
 await expect(crit.getByLabel('B race')).toHaveText('B');
 await expect(crit).not.toContainText(/Day \d+ of \d+/);

 await page.getByRole('button', {name: 'Add Event'}).click();
 const stage = page.getByRole('dialog', {name: 'Add Event'});
 await stage.getByLabel('Event Title').fill('Tour of the Hills');
 await stage.getByLabel('Date', {exact: true}).fill('2026-12-08');
 await stage.getByLabel('Last day (optional)').fill('2026-12-10');
 await stage.getByLabel('Race priority').selectOption('A');
 await stage.getByLabel('Location (optional)').fill('Berkeley');
 await stage.getByRole('button', {name: 'Add Event'}).click();
 await expect(page.getByText('Added "Tour of the Hills" to your calendar.')).toBeVisible();
 expect(calls[1].body).toMatchObject({event_date: '2026-12-08', end_date: '2026-12-10', priority: 'A', location: 'Berkeley'});
 await expect(day(page, 'Tuesday, December 8, 2026').getByRole('button', {name: 'Tour of the Hills'})).toContainText('Day 1 of 3');
 await expect(day(page, 'Thursday, December 10, 2026').getByRole('button', {name: 'Tour of the Hills'})).toContainText('Day 3 of 3');

 await page.getByRole('button', {name: 'Add Event'}).click();
 const club = page.getByRole('dialog', {name: 'Add Event'});
 await club.getByLabel('Event Type').selectOption('club');
 await expect(club.getByLabel('Race priority')).toHaveCount(0);
 await club.getByLabel('Event Title').fill('Shop Ride');
 await club.getByLabel('Date', {exact: true}).fill('2026-12-12');
 await club.getByRole('button', {name: 'Add Event'}).click();
 await expect(page.getByText('Added "Shop Ride" to your calendar.')).toBeVisible();
 expect(calls[2].body).toMatchObject({event_type: 'club', priority: '', end_date: null});
 await expect(day(page, 'Saturday, December 12, 2026').getByRole('button', {name: 'Shop Ride'}).locator('.calendar-event-priority')).toHaveCount(0);

 await page.getByRole('button', {name: 'Add Event'}).click();
 const tooLong = page.getByRole('dialog', {name: 'Add Event'});
 await tooLong.getByLabel('Event Title').fill('Grand Tour');
 await tooLong.getByLabel('Date', {exact: true}).fill('2026-12-08');
 await tooLong.getByLabel('Last day (optional)').fill('2026-12-31');
 await tooLong.getByRole('button', {name: 'Add Event'}).click();
 await expect(page.getByText('Unable to add event: An event can last at most 23 days.')).toBeVisible();
 await expect(tooLong).toBeVisible();
 expect(calls[3].body).toMatchObject({end_date: '2026-12-31'});
 await expect(page.getByRole('button', {name: 'Grand Tour'})).toHaveCount(0);
});

test('the event detail shows the rank and date range, and editing keeps or drops the rank', async ({page}) => {
 const calls: Recorded[] = [];
 await open(page, '/calendar', {role: 'athlete', calls, events: [stageRace]});
 await page.getByRole('button', {name: 'Tour of the Hills'}).first().click();
 const dialog = page.getByRole('dialog');
 await expect(dialog.locator('.kicker')).toHaveText('Bike Race · A race');
 await expect(dialog.getByText(RANGE)).toBeVisible();
 await expect(dialog.getByRole('button', {name: 'Edit'})).toBeVisible();

 await dialog.getByRole('button', {name: 'Edit'}).click();
 await expect(dialog.getByRole('heading', {name: 'Edit Event'})).toBeVisible();
 await expect(dialog.getByLabel('Race priority')).toHaveValue('A');
 await expect(dialog.getByLabel('Last day (optional)')).toHaveValue('2026-12-10');
 await dialog.getByLabel('Race priority').selectOption('C');
 await dialog.getByRole('button', {name: 'Save Changes'}).click();
 await expect(page.getByText('Updated "Tour of the Hills".')).toBeVisible();
 expect(calls[0].method).toBe('PATCH');
 expect(calls[0].body).toMatchObject({priority: 'C', end_date: '2026-12-10', event_type: 'race'});
 await expect(page.getByLabel('C race')).toHaveCount(3);
 await expect(page.getByLabel('A race')).toHaveCount(0);

 await page.getByRole('button', {name: 'Tour of the Hills'}).first().click();
 const again = page.getByRole('dialog');
 await expect(again.locator('.kicker')).toHaveText('Bike Race · C race');
 await again.getByRole('button', {name: 'Edit'}).click();
 await again.getByLabel('Event Type').selectOption('club');
 await expect(again.getByLabel('Race priority')).toHaveCount(0);
 await again.getByRole('button', {name: 'Save Changes'}).click();
 await expect.poll(() => calls.length).toBe(2);
 expect(calls[1].body).toMatchObject({event_type: 'club', priority: '', end_date: '2026-12-10'});
 await expect(page.getByLabel('C race')).toHaveCount(0);
 await expect(page.getByRole('button', {name: 'Tour of the Hills'}).first()).toContainText('Day 1 of 3');
});

test('a race shows its type on the event and its pacing, and editing sets or drops it @smoke', async ({page}) => {
 const calls: Recorded[] = [];
 await open(page, '/calendar', {role: 'athlete', calls, events: [{...stageRace, race_type: 'road_race'}]});
 await page.getByRole('button', {name: 'Tour of the Hills'}).first().click();
 const dialog = page.getByRole('dialog');
 await expect(dialog.locator('.kicker')).toHaveText('Bike Race · Road race · A race');
 await expect(dialog.getByRole('heading', {name: 'Race pacing · Road race'})).toBeVisible();

 await dialog.getByRole('button', {name: 'Edit'}).click();
 const raceType = dialog.getByLabel('Race type');
 await expect(raceType).toHaveValue('road_race');
 await expect(raceType.locator('option')).toHaveText(
  ['Not set', 'Road race', 'Criterium', 'Time trial', 'Gravel', 'Mountain bike', 'Track', 'Other']);
 await raceType.selectOption('time_trial');
 await dialog.getByRole('button', {name: 'Save Changes'}).click();
 await expect(page.getByText('Updated "Tour of the Hills".')).toBeVisible();
 expect(calls[0].body).toMatchObject({event_type: 'race', race_type: 'time_trial'});

 await page.getByRole('button', {name: 'Tour of the Hills'}).first().click();
 const again = page.getByRole('dialog');
 await expect(again.locator('.kicker')).toHaveText('Bike Race · Time trial · A race');
 await again.getByRole('button', {name: 'Edit'}).click();
 await again.getByLabel('Event Type').selectOption('club');
 await expect(again.getByLabel('Race type')).toHaveCount(0);
 await again.getByRole('button', {name: 'Save Changes'}).click();
 await expect.poll(() => calls.length).toBe(2);
 expect(calls[1].body).toMatchObject({event_type: 'club', race_type: ''});
});

test('today, discover, and announcements show a date range, and an announcement cannot be ranked', async ({page}) => {
 const calls: Recorded[] = [];
 const announced = event({
  id: 8, title: 'Club Stage Race', event_date: '2026-12-08', end_date: '2026-12-10', priority: '',
  location: 'Berkeley', visibility: 'announcement', athlete: null, created_by: 3, created_by_name: 'Admin',
  participant_count: 4,
 });
 const oneNight = event({
  id: 9, title: 'Night Ride', event_date: '2026-12-11', location: 'Oakland', visibility: 'announcement',
  athlete: null, created_by: 3, created_by_name: 'Admin', participant_count: 1,
 });
 await open(page, '/today', {role: 'admin', calls, announcements: [announced, oneNight], discover: [announced, oneNight]});
 await expect(page.getByRole('heading', {name: 'Announcements near you'})).toBeVisible();
 const stageCard = page.getByText('Club Stage Race', {exact: true}).locator('xpath=../..');
 const nightCard = page.getByText('Night Ride', {exact: true}).locator('xpath=../..');
 await expect(stageCard).toContainText(RANGE);
 await expect(nightCard).toContainText('2026-12-11');
 await expect(nightCard).not.toContainText('\u2013');

 await page.getByRole('button', {name: 'Find more events'}).click();
 await expect(page.getByRole('heading', {name: 'Find Events'})).toBeVisible();
 await expect(page.getByRole('button', {name: /Club Stage Race/})).toContainText(RANGE);
 const nightRow = page.getByRole('button', {name: /Night Ride/});
 await expect(nightRow).toContainText('2026-12-11');
 await expect(nightRow).not.toContainText('\u2013');
 await page.getByRole('button', {name: /Club Stage Race/}).click();
 const dialog = page.getByRole('dialog');
 await expect(dialog.locator('.kicker')).toHaveText('Bike Race');
 await expect(dialog.getByText(RANGE)).toBeVisible();
 await page.getByRole('button', {name: 'Close'}).click();

 await page.goto(baseURL + '/admin/announcements');
 await expect(page.getByRole('heading', {name: 'Event Announcements'})).toBeVisible();
 await expect(page.getByRole('button', {name: /Club Stage Race/})).toContainText(`${RANGE} · Targets "Berkeley"`);
 await expect(page.getByRole('button', {name: /Night Ride/})).toContainText('2026-12-11');
 await expect(page.getByRole('button', {name: /Night Ride/})).not.toContainText('\u2013');

 await page.getByRole('button', {name: 'New announcement'}).click();
 const form = page.locator('form');
 await expect(form.getByLabel('Race priority')).toHaveCount(0);
 await expect(form.getByLabel('Last day (optional)')).toBeVisible();
 await form.getByLabel('Event Title').fill('Broadcast Stage Race');
 await form.getByLabel('Date', {exact: true}).fill('2026-12-08');
 await form.getByLabel('Last day (optional)').fill('2026-12-10');
 await form.getByLabel('Target Home Location').fill('Denver, CO');
 await form.getByRole('button', {name: 'Broadcast Announcement'}).click();
 await expect(page.getByText('Sent "Broadcast Stage Race" to every athlete whose home location is "Denver, CO".')).toBeVisible();
 expect(calls[0].path).toBe('/api/admin/announcements/');
 expect(calls[0].body).toMatchObject({event_type: 'race', event_date: '2026-12-08', end_date: '2026-12-10', priority: '', location: 'Denver, CO'});
 await expect(page.getByRole('button', {name: /Broadcast Stage Race/})).toContainText(RANGE);
});

test('a coach can rank a race on an athlete calendar', async ({page}) => {
 const calls: Recorded[] = [];
 await open(page, '/coaching/9', {role: 'coach', calls});
 await expect(page.getByRole('heading', {name: "Pat Rider's Calendar"})).toBeVisible();
 await page.getByRole('button', {name: 'Add Event'}).click();
 const form = page.locator('form');
 await expect(page.getByText("A race, run, or club meetup for Pat Rider's calendar.")).toBeVisible();
 await form.getByLabel('Event Title').fill('Nationals');
 await form.getByLabel('Date', {exact: true}).fill('2026-12-11');
 await form.getByLabel('Race priority').selectOption('A');
 await form.getByRole('button', {name: 'Add Event'}).click();
 await expect(page.getByText('Added "Nationals" to Pat Rider\'s calendar.')).toBeVisible();
 expect(calls[0].path).toBe('/api/coach/athletes/9/events/');
 expect(calls[0].body).toMatchObject({title: 'Nationals', event_type: 'race', event_date: '2026-12-11', priority: 'A', end_date: null});
 await expect(day(page, 'Friday, December 11, 2026').getByLabel('A race')).toHaveText('A');
});

test('a race of 23 days is kept and counted through its last day @smoke', async ({page}) => {
 const calls: Recorded[] = [];
 await open(page, '/calendar', {role: 'athlete', calls, events: []});
 await page.getByRole('button', {name: 'Add Event'}).click();
 const dialog = page.getByRole('dialog', {name: 'Add Event'});
 await dialog.getByLabel('Event Title').fill('Grand Tour');
 await dialog.getByLabel('Date', {exact: true}).fill('2026-12-08');
 await dialog.getByLabel('Last day (optional)').fill('2026-12-30');
 await expect(dialog.getByLabel('Race priority')).toHaveValue('');
 await dialog.getByRole('button', {name: 'Add Event'}).click();
 await expect(page.getByText('Added "Grand Tour" to your calendar.')).toBeVisible();
 expect(calls[0].body).toMatchObject({title: 'Grand Tour', event_type: 'race', event_date: '2026-12-08', end_date: '2026-12-30', priority: ''});

 const tour = (name: string) => day(page, name).getByRole('button', {name: 'Grand Tour'});
 await expect(tour('Monday, December 7, 2026')).toHaveCount(0);
 await expect(tour('Tuesday, December 8, 2026')).toContainText('Day 1 of 23');
 await expect(tour('Tuesday, December 8, 2026').locator('.calendar-event-priority')).toHaveCount(0);
 await expect(tour('Sunday, December 13, 2026')).toContainText('Day 6 of 23');

 for (let step = 0; step < 3; step += 1) await page.getByRole('button', {name: 'Next week'}).click();
 await expect(page.getByRole('heading', {name: /Dec 28, 2026/})).toBeVisible();
 await expect(tour('Wednesday, December 30, 2026')).toContainText('Day 23 of 23');
 await expect(tour('Thursday, December 31, 2026')).toHaveCount(0);
});

test('editing refuses a start after the last day, and can drop the rank and the span', async ({page}) => {
 const calls: Recorded[] = [];
 await open(page, '/calendar', {role: 'athlete', calls, events: [stageRace]});
 await page.getByRole('button', {name: 'Tour of the Hills'}).first().click();
 const dialog = page.getByRole('dialog');
 await dialog.getByRole('button', {name: 'Edit'}).click();
 await dialog.getByLabel('Date', {exact: true}).fill('2026-12-12');
 const lastDay = dialog.getByLabel('Last day (optional)');
 await expect(lastDay).toHaveAttribute('min', '2026-12-12');
 await dialog.getByRole('button', {name: 'Save Changes'}).click();
 await expect.poll(() => lastDay.evaluate(input => (input as HTMLInputElement).validity.rangeUnderflow)).toBe(true);
 expect(calls).toHaveLength(0);
 await expect(day(page, 'Tuesday, December 8, 2026').getByRole('button', {name: 'Tour of the Hills'})).toContainText('Day 1 of 3');
 await expect(page.getByLabel('A race')).toHaveCount(3);

 await dialog.getByLabel('Date', {exact: true}).fill('2026-12-08');
 await lastDay.fill('');
 await dialog.getByLabel('Race priority').selectOption('');
 await dialog.getByRole('button', {name: 'Save Changes'}).click();
 await expect(page.getByText('Updated "Tour of the Hills".')).toBeVisible();
 expect(calls[0].method).toBe('PATCH');
 expect(calls[0].body).toMatchObject({event_date: '2026-12-08', end_date: null, priority: '', event_type: 'race'});
 const tuesday = day(page, 'Tuesday, December 8, 2026').getByRole('button', {name: 'Tour of the Hills'});
 await expect(tuesday).toHaveCount(1);
 await expect(tuesday).not.toContainText(/Day \d+ of \d+/);
 await expect(tuesday.locator('.calendar-event-priority')).toHaveCount(0);
 await expect(day(page, 'Wednesday, December 9, 2026').getByRole('button', {name: 'Tour of the Hills'})).toHaveCount(0);
 await expect(day(page, 'Thursday, December 10, 2026').getByRole('button', {name: 'Tour of the Hills'})).toHaveCount(0);

 await tuesday.click();
 const detail = page.getByRole('dialog');
 await expect(detail.locator('.kicker')).toHaveText('Bike Race');
 await expect(detail.getByText('2026-12-08', {exact: true})).toBeVisible();
 await expect(detail.getByLabel('Course file (GPX)', {exact: true})).toBeVisible();
 await expect(detail.getByText('\u2013')).toHaveCount(0);
});

test('a run over several days is not ranked, and an announcement edit cannot add a rank', async ({page}) => {
 const calls: Recorded[] = [];
 await open(page, '/calendar', {role: 'athlete', calls, events: []});
 await page.getByRole('button', {name: 'Add Event'}).click();
 const dialog = page.getByRole('dialog', {name: 'Add Event'});
 await dialog.getByLabel('Event Type').selectOption('run');
 await expect(dialog.getByLabel('Race priority')).toHaveCount(0);
 await dialog.getByLabel('Event Title').fill('Trail Weekend');
 await dialog.getByLabel('Date', {exact: true}).fill('2026-12-08');
 await dialog.getByLabel('Last day (optional)').fill('2026-12-10');
 await dialog.getByRole('button', {name: 'Add Event'}).click();
 await expect(page.getByText('Added "Trail Weekend" to your calendar.')).toBeVisible();
 expect(calls[0].body).toMatchObject({event_type: 'run', event_date: '2026-12-08', end_date: '2026-12-10', priority: ''});
 const trail = day(page, 'Tuesday, December 8, 2026').getByRole('button', {name: 'Trail Weekend'});
 await expect(trail).toContainText('Day 1 of 3');
 await expect(trail.locator('.calendar-event-priority')).toHaveCount(0);
 await expect(day(page, 'Thursday, December 10, 2026').getByRole('button', {name: 'Trail Weekend'})).toContainText('Day 3 of 3');

 const rankedByMistake = event({
  id: 8, title: 'Club Stage Race', event_date: '2026-12-08', end_date: '2026-12-10', priority: 'A',
  location: 'Berkeley', visibility: 'announcement', athlete: null, created_by: 3, created_by_name: 'Admin',
 });
 await open(page, '/admin/announcements', {role: 'admin', calls, announcements: [rankedByMistake]});
 await expect(page.getByRole('heading', {name: 'Event Announcements'})).toBeVisible();
 await page.getByRole('button', {name: /Club Stage Race/}).click();
 const announcement = page.getByRole('dialog');
 await expect(announcement.locator('.kicker')).toHaveText('Bike Race · A race');
 await announcement.getByRole('button', {name: 'Edit'}).click();
 await expect(announcement.getByLabel('Race priority')).toHaveCount(0);
 await expect(announcement.getByLabel('Last day (optional)')).toHaveValue('2026-12-10');
 await announcement.getByLabel('Last day (optional)').fill('2026-12-12');
 await announcement.getByRole('button', {name: 'Save Changes'}).click();
 await expect(page.getByText('Updated "Club Stage Race".')).toBeVisible();
 expect(calls[1].method).toBe('PATCH');
 expect(calls[1].path).toBe('/api/admin/announcements/8/');
 expect(calls[1].body).toMatchObject({event_type: 'race', event_date: '2026-12-08', end_date: '2026-12-12', priority: '', location: 'Berkeley'});
 await expect(announcement.locator('.kicker')).toHaveText('Bike Race');
 await expect(page.getByRole('button', {name: /Club Stage Race/})).toContainText('2026-12-08 \u2013 2026-12-12');
 await announcement.getByRole('button', {name: 'Close'}).click();

 await page.getByRole('button', {name: 'New announcement'}).click();
 const form = page.locator('form');
 await form.getByLabel('Event Title').fill('Too Long');
 await form.getByLabel('Date', {exact: true}).fill('2026-12-08');
 await form.getByLabel('Last day (optional)').fill('2026-12-31');
 await form.getByLabel('Target Home Location').fill('Denver, CO');
 await form.getByRole('button', {name: 'Broadcast Announcement'}).click();
 await expect(page.getByRole('alert')).toHaveText('An event can last at most 23 days.');
 await expect(form).toBeVisible();
 expect(calls[2].path).toBe('/api/admin/announcements/');
 expect(calls[2].body).toMatchObject({end_date: '2026-12-31', priority: ''});
 await expect(page.getByRole('button', {name: /Too Long/})).toHaveCount(0);
});

test('an athlete can delete a coach event from the calendar but cannot edit it @smoke', async ({page}) => {
 const calls: Recorded[] = [];
 const own = event({id: 31, title: 'Hill Crit', event_date: '2026-12-12', priority: 'B'});
 const assigned = event({
  id: 32, title: 'Club race', event_date: '2026-12-11', priority: 'A',
  visibility: 'assigned', athlete: 7, created_by: 11, created_by_name: 'Coach Kim',
 });
 const broadcast = event({
  id: 33, title: 'Club Stage Race', event_date: '2026-12-09',
  visibility: 'announcement', athlete: null, created_by: 3, created_by_name: 'Admin',
 });
 await open(page, '/calendar', {role: 'athlete', calls, events: [own, assigned, broadcast]});

 await day(page, 'Saturday, December 12, 2026').getByRole('button', {name: 'Hill Crit'}).click();
 const ownDialog = page.getByRole('dialog');
 await expect(ownDialog.getByRole('button', {name: 'Delete'})).toBeVisible();
 await expect(ownDialog.getByRole('button', {name: 'Edit'})).toBeVisible();
 await ownDialog.getByRole('button', {name: 'Close'}).click();

 await day(page, 'Wednesday, December 9, 2026').getByRole('button', {name: 'Club Stage Race'}).click();
 const announcement = page.getByRole('dialog');
 await expect(announcement.getByText('Sent as an announcement')).toBeVisible();
 await expect(announcement.getByRole('button', {name: 'Delete'})).toHaveCount(0);
 await expect(announcement.getByRole('button', {name: 'Edit'})).toHaveCount(0);
 await announcement.getByRole('button', {name: 'Close'}).click();

 await day(page, 'Friday, December 11, 2026').getByRole('button', {name: 'Club race'}).click();
 const dialog = page.getByRole('dialog');
 await expect(dialog.getByText('Added by Coach Kim')).toBeVisible();
 await expect(dialog.getByRole('button', {name: 'Delete'})).toBeVisible();
 await expect(dialog.getByRole('button', {name: 'Edit'})).toHaveCount(0);
 await dialog.getByRole('button', {name: 'Delete'}).click();
 await expect.poll(() => calls).toEqual([{method: 'DELETE', path: '/api/events/32/', body: null}]);
 await expect(page.getByRole('dialog')).toHaveCount(0);
 await expect(page.getByRole('button', {name: 'Club race'})).toHaveCount(0);
 await expect(page.getByRole('button', {name: 'Hill Crit'})).toBeVisible();
});

test('a saved pacing plan says when the course can be compared with the ride @smoke', async ({page}) => {
 const race = event({id: 41, title: 'Hill Crit', event_date: '2026-12-12', priority: 'B'});
 await open(page, '/calendar', {role: 'athlete', calls: [], events: [race]});
 const course = {
  name: 'Hill Crit', distance_m: 12000, climbing_m: 180, profile: [[0, 10], [12000, 40]],
  cda: 0.32, crr: 0.004, bike_kg: 8, uploaded_at: '2026-12-01T00:00:00Z', has_review_route: false,
 };
 const pacing = {
  status: 'paced', time_s: 1800, average_w: 220, base_w: 200, lowest_w_prime_kj: 8, reserve_kj: 5,
  workout_id: null, can_add_workout: true,
  inputs: {cp_w: 280, w_prime_kj: 20, rider_kg: 70, bike_kg: 8, cda: 0.32, crr: 0.004},
  sections: [{start_m: 0, end_m: 12000, grade_pct: 2.1, target_w: 220, speed_kmh: 32, time_s: 1800, w_prime_kj: 8}],
 };
 const fulfill = (body: unknown) => (route: {fulfill: (options: {json: unknown}) => Promise<void>}) => route.fulfill({json: body});
 await page.route(/\/api\/events\/41\/course\/$/, fulfill(course));
 await page.route(/\/api\/events\/41\/course\/pacing\/$/, fulfill(pacing));

 const openRace = () => day(page, 'Saturday, December 12, 2026').getByRole('button', {name: 'Hill Crit'}).click();
 await openRace();
 const dialog = page.getByRole('dialog');
 const reupload = 'Re-upload the GPX before race day to compare your ride with the saved course.';
 const afterRace = 'After the race, match your recorded ride to this workout to review pacing by course section.';
 await expect(dialog.getByText('Hill Crit: 12.0 km, 180 m of climbing.', {exact: false})).toBeVisible();
 await expect(dialog.getByText(reupload, {exact: true})).toBeVisible();
 await expect(dialog.getByText(afterRace, {exact: true})).toHaveCount(0);
 await dialog.getByRole('button', {name: 'Close'}).click();

 course.has_review_route = true;
 await openRace();
 await expect(dialog.getByText(afterRace, {exact: true})).toBeVisible();
 await expect(dialog.getByText(reupload, {exact: true})).toHaveCount(0);
 await dialog.getByRole('button', {name: 'Close'}).click();

 pacing.can_add_workout = false;
 await openRace();
 await expect(dialog.getByText('Hill Crit: 12.0 km, 180 m of climbing.', {exact: false})).toBeVisible();
 await expect(dialog.getByRole('button', {name: 'Add to my calendar'})).toHaveCount(0);
 await expect(dialog.getByText(reupload, {exact: true})).toHaveCount(0);
 await expect(dialog.getByText(afterRace, {exact: true})).toHaveCount(0);
});
