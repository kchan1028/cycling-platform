// @covers backend/training/services/coach_email.py
// @covers backend/training/templates/training/coach_digest.html
// @covers backend/training/management/commands/send_coach_email.py
import {expect, test} from '@playwright/test';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const backendDir = path.resolve(process.cwd(), 'backend');
const FRONTEND_URL = 'https://app.test';
const ATHLETE = 'Rider <A>';
const WORKOUT = 'VO2 <img src=x> & note';
const SECRET = 'secret reply <b>not shown</b>';

type Digest = {
 subject: string;
 to: string[];
 body: string;
 html: string;
 mime: string;
 outbox: number;
 preview_html: string;
 stripped_html: string;
 rider_id: number;
 activity_id: number;
 yesterday: string;
 base: string;
};

let dbDir = '';
let digest: Digest;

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

test.beforeAll(() => {
 test.setTimeout(180_000);
 dbDir = mkdtempSync(path.join(os.tmpdir(), 'coach-digest-format-'));
 const python = djangoPython();
 const env = {
  ...process.env,
  DJANGO_DEBUG: 'true',
  DJANGO_SSL_REDIRECT: 'false',
  DJANGO_ALLOWED_HOSTS: '127.0.0.1,localhost',
  DATABASE_SSL_REQUIRE: 'false',
  DATABASE_URL: `sqlite:///${path.join(dbDir, 'db.sqlite3')}`,
  EMAIL_BACKEND: 'django.core.mail.backends.locmem.EmailBackend',
  FRONTEND_URL,
 };
 runManage(python, ['migrate', '--verbosity', '0'], env);
 const script = path.join(dbDir, 'send_digest.py');
 writeFileSync(script, `
import json
from datetime import datetime, time, timedelta
from django.conf import settings
from django.contrib.auth import get_user_model
from django.core import mail
from django.core.management import call_command
from django.test import override_settings
from django.utils import timezone
from training.models import Activity, Athlete, CoachAthlete, DailyCheckIn, RideFeedback, Workout
from training.services import coach_email
from training.services.challenges import athlete_zone

coach = Athlete.objects.create(
    user=get_user_model().objects.create_user('coach-digest', email='coach@example.test'),
    name='Coach', role='coach', email_verified_at=timezone.now())
rider = Athlete.objects.create(name=${JSON.stringify(ATHLETE)}, health_data_consent_at=timezone.now())
CoachAthlete.objects.create(coach=coach, athlete=rider, status='active')
now = timezone.now()
zone = athlete_zone(rider)
today = now.astimezone(zone).date()
yesterday = today - timedelta(days=1)
for offset in (2, 1, 0):
    DailyCheckIn.objects.create(athlete=rider, date=yesterday - timedelta(days=offset), sleep_hours=5)
Workout.objects.create(
    athlete=rider, name=${JSON.stringify(WORKOUT)}, workout_type='Intervals',
    scheduled_date=yesterday, duration_minutes=75, target_intensity=0.95)
ride = Activity.objects.create(
    athlete=rider, name='Long ride', sport_type='Ride',
    started_at=datetime.combine(yesterday, time(12), tzinfo=zone), duration_seconds=3600)
reply = RideFeedback.objects.create(activity=ride, coach=coach, from_rider=True, body=${JSON.stringify(SECRET)})
reply.created_at = datetime.combine(yesterday, time(15), tzinfo=zone)
reply.save(update_fields=['created_at'])
sections = coach_email.digest(coach, now)
if not sections:
    raise SystemExit('expected a digest before the send')
preview = coach_email.html_body(sections, preview=True)
with override_settings(FRONTEND_URL='https://app.test/'):
    stripped = coach_email.html_body([('Ada', [('One note.', '/coaching/7')])])
call_command('send_coach_email', execute=True)
if len(mail.outbox) != 1:
    raise SystemExit(f'expected one email, got {len(mail.outbox)}')
message = mail.outbox[0]
html, mime = message.alternatives[0]
print('DIGEST_JSON ' + json.dumps({
    'subject': message.subject,
    'to': message.to,
    'body': message.body,
    'html': html,
    'mime': mime,
    'outbox': len(mail.outbox),
    'preview_html': preview,
    'stripped_html': stripped,
    'rider_id': rider.id,
    'activity_id': ride.id,
    'yesterday': yesterday.isoformat(),
    'base': settings.FRONTEND_URL.rstrip('/'),
}))
`);
 const out = runManage(python, ['shell', '-c', `exec(open(${JSON.stringify(script)}).read())`], env);
 const line = out.split('\n').filter(part => part.startsWith('DIGEST_JSON ')).pop();
 if (!line) throw new Error(`Could not read the digest email\n${out}`);
 digest = JSON.parse(line.slice('DIGEST_JSON '.length));
});

test.afterAll(() => {
 if (dbDir) rmSync(dbDir, {recursive: true, force: true});
});

test('sends one HTML digest with escaped names, labeled links, and a plain-text copy @smoke', async ({page}) => {
 expect(digest.outbox).toBe(1);
 expect(digest.to).toEqual(['coach@example.test']);
 expect(digest.subject).toBe('Your daily coaching digest | SurgeIQ Lab');
 expect(digest.mime).toBe('text/html');
 expect(digest.base).toBe(FRONTEND_URL);

 const calendar = `${FRONTEND_URL}/coaching/${digest.rider_id}`;
 const ride = `${calendar}/rides/${digest.activity_id}`;
 const missed = `Missed ${WORKOUT} (75 min) on ${digest.yesterday}.`;
 expect(digest.body).toContain('Here is what needs your attention today.');
 expect(digest.body).toContain(`${ATHLETE}\n- Under 6 hours' sleep on the last 3 readings. ${FRONTEND_URL}/coaching`);
 expect(digest.body).toContain(`- ${missed} ${calendar}`);
 expect(digest.body).toContain(`- New reply on a ride. ${ride}`);
 expect(digest.body).toContain(`Turn it off in Profile: ${FRONTEND_URL}/profile#notifications`);
 expect(digest.body).not.toContain(SECRET);
 expect(digest.body.startsWith('<')).toBe(false);

 await page.setContent(digest.html);
 await expect(page).toHaveTitle('Daily coaching digest');
 await expect(page.getByRole('heading', {level: 1, name: 'Daily coaching digest'})).toBeVisible();
 await expect(page.getByText('3 items to review')).toBeVisible();
 await expect(page.getByText('Test email with sample data. The links point to the local app.')).toHaveCount(0);
 await expect(page.getByRole('heading', {level: 2, name: ATHLETE})).toBeVisible();
 await expect(page.getByText(missed)).toBeVisible();
 await expect(page.getByText("Under 6 hours' sleep on the last 3 readings.")).toBeVisible();
 await expect(page.getByText('New reply on a ride.')).toBeVisible();
 await expect(page.getByText(SECRET)).toHaveCount(0);
 await expect(page.locator('img')).toHaveCount(0);
 await expect(page.locator('b')).toHaveCount(0);
 await expect(page.getByRole('link', {name: 'Open coaching roster'})).toHaveAttribute('href', `${FRONTEND_URL}/coaching`);
 await expect(page.getByRole('link', {name: 'Open athlete calendar'})).toHaveAttribute('href', calendar);
 await expect(page.getByRole('link', {name: 'Open ride conversation'})).toHaveAttribute('href', ride);
 await expect(page.getByRole('link', {name: 'Manage daily email in Profile'})).toHaveAttribute('href', `${FRONTEND_URL}/profile#notifications`);
 await expect(page.getByText('You receive this email on days with items to review.')).toBeVisible();
});

test('shows the sample-data banner on a preview and strips a trailing slash from links', async ({page}) => {
 await page.setContent(digest.preview_html);
 await expect(page.getByText('Test email with sample data. The links point to the local app.')).toBeVisible();
 await expect(page.getByText('3 items to review')).toBeVisible();
 await expect(page.getByRole('link', {name: 'Open ride conversation'})).toHaveAttribute('href', `${FRONTEND_URL}/coaching/${digest.rider_id}/rides/${digest.activity_id}`);

 await page.setContent(digest.stripped_html);
 await expect(page.getByText('1 item to review')).toBeVisible();
 await expect(page.getByText('1 items to review')).toHaveCount(0);
 await expect(page.getByRole('heading', {level: 2, name: 'Ada'})).toBeVisible();
 await expect(page.getByText('One note.')).toBeVisible();
 await expect(page.getByRole('link', {name: 'Open athlete calendar'})).toHaveAttribute('href', 'https://app.test/coaching/7');
 await expect(page.getByRole('link', {name: 'Manage daily email in Profile'})).toHaveAttribute('href', 'https://app.test/profile#notifications');
 await expect(page.getByText('Test email with sample data. The links point to the local app.')).toHaveCount(0);
});
