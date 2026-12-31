// @covers backend/training/services/coach_email.py
// @covers backend/training/services/message_email.py
// @covers backend/training/management/commands/send_coach_email.py
// @covers backend/training/management/commands/purge_inactive_accounts.py
import {expect, test} from '@playwright/test';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const backendDir = path.resolve(process.cwd(), 'backend');
const SENT_AT = '2026-12-20T20:00:00+00:00';
const WARNED_AT = '2027-01-21T20:00:00+00:00';
const DIGEST = 'Your daily coaching digest | SurgeIQ Lab';
const UPDATES = 'Your daily coaching updates | SurgeIQ Lab';
const WARNING_SUBJECT = 'Your SurgeIQ Lab account will be deleted in 30 days';
const WARNING_BODY = 'You haven’t signed in to SurgeIQ Lab for nearly two years. To limit how long we keep personal data, the account and its training data will be deleted in 30 days. Sign in before then to keep it.';

type Mail = {to: string[]; subject: string; body: string};
type Account = {email: string; notice: string | null} | null;

let dbDir = '';
let python = '';
let env: NodeJS.ProcessEnv = {};

function djangoPython(): string {
 const requirements = readFileSync(path.join(backendDir, 'requirements.txt'));
 const venv = path.join(process.cwd(), 'node_modules', '.cache', `e2e-venv-${createHash('sha256').update(requirements).digest('hex').slice(0, 12)}`);
 const interpreter = path.join(venv, 'bin', 'python');
 if (existsSync(interpreter)) return interpreter;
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
 return interpreter;
}

function runManage(args: string[]) {
 const result = spawnSync(python, ['manage.py', ...args], {cwd: backendDir, env, encoding: 'utf8'});
 if (result.status !== 0) throw new Error(`manage.py ${args.join(' ')} failed\n${result.stdout}\n${result.stderr}`);
 return result.stdout;
}

function runJob<T>(source: string): T {
 const script = path.join(dbDir, `job-${Date.now()}-${Math.random().toString(16).slice(2)}.py`);
 writeFileSync(script, source);
 const out = runManage(['shell', '-c', `exec(open(${JSON.stringify(script)}).read())`]);
 const line = out.split('\n').filter(part => part.startsWith('RESULT_JSON ')).pop();
 if (!line) throw new Error(`No result from the job run\n${out}`);
 return JSON.parse(line.slice('RESULT_JSON '.length)) as T;
}

const preamble = `
import json
from datetime import datetime, timedelta, timezone as utc_clock
from io import StringIO
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.core import mail
from django.core.mail import send_mail as deliver
from django.core.management import CommandError, call_command

from training.models import Athlete, CoachAthlete, CoachNote, Workout

User = get_user_model()
NOW = datetime(2026, 12, 20, 20, 0, tzinfo=utc_clock.utc)
DIGEST = ${JSON.stringify(DIGEST)}
UPDATES = ${JSON.stringify(UPDATES)}
WARNING_SUBJECT = ${JSON.stringify(WARNING_SUBJECT)}

class Killed(BaseException):
    pass

def clear_mail():
    if not hasattr(mail, 'outbox'):
        mail.outbox = []
    else:
        del mail.outbox[:]

def reset():
    Athlete.objects.all().delete()
    User.objects.all().delete()
    clear_mail()

def person(name, **fields):
    user = User.objects.create_user(name, email=f'{name}@example.test')
    return Athlete.objects.create(user=user, name=name, timezone='UTC', email_verified_at=NOW, **fields)

def missed_workout(name):
    coach = person(name, role='coach')
    rider = Athlete.objects.create(name=name + ' rider', timezone='UTC')
    CoachAthlete.objects.create(coach=coach, athlete=rider, status='active')
    Workout.objects.create(
        athlete=rider, name='VO2', workout_type='Intervals',
        scheduled_date=(NOW - timedelta(days=1)).date(), duration_minutes=60, target_intensity=0.95)
    return coach

def pending_message(name):
    rider = person(name, message_daily_email=True)
    coach = Athlete.objects.create(name=name + ' coach', role='coach', timezone='UTC')
    link = CoachAthlete.objects.create(coach=coach, athlete=rider, status='active')
    note = CoachNote.objects.create(link=link, from_coach=True, body='Well ridden', client_id=uuid4())
    CoachNote.objects.filter(pk=note.pk).update(created_at=NOW - timedelta(days=1))
    return rider

def mailbox():
    return [{'to': message.to, 'subject': message.subject, 'body': message.body} for message in mail.outbox]

def run_coaching():
    out, err = StringIO(), StringIO()
    error = None
    with patch('training.management.commands.send_coach_email.timezone.now', return_value=NOW):
        try:
            call_command('send_coach_email', '--execute', stdout=out, stderr=err)
        except CommandError as exc:
            error = str(exc)
    return error

def stamp(email, field):
    value = getattr(Athlete.objects.get(user__email=email), field)
    return value.isoformat() if value else None
`;

test.beforeAll(() => {
 test.setTimeout(180_000);
 dbDir = mkdtempSync(path.join(os.tmpdir(), 'jobs-killed-midway-'));
 python = djangoPython();
 env = {
  ...process.env,
  DJANGO_DEBUG: 'true',
  DJANGO_SSL_REDIRECT: 'false',
  DJANGO_ALLOWED_HOSTS: '127.0.0.1,localhost',
  DATABASE_SSL_REQUIRE: 'false',
  DATABASE_URL: `sqlite:///${path.join(dbDir, 'db.sqlite3')}`,
  EMAIL_BACKEND: 'django.core.mail.backends.locmem.EmailBackend',
  FRONTEND_URL: 'https://app.test',
 };
 runManage(['migrate', '--verbosity', '0']);
});

test.afterAll(() => {
 if (dbDir) rmSync(dbDir, {recursive: true, force: true});
});

test('a killed coaching run does not email a coach or a rider twice @smoke', () => {
 test.setTimeout(60_000);
 const result = runJob<{
  after: {digest: Phase; updates: Phase};
  before: {digest: Phase; updates: Phase};
 }>(`${preamble}
reset()

def exercise(moment, channel):
    clear_mail()
    make = missed_workout if channel == 'digest' else pending_message
    people = [make(f'{channel}-{moment}-{who}') for who in ('first', 'second')]
    module = 'coach_email' if channel == 'digest' else 'message_email'
    killed = False
    def fake(*args, **kwargs):
        if moment == 'after':
            deliver(*args, **kwargs)
        raise Killed()
    with patch(f'training.services.{module}.send_mail', fake):
        try:
            run_coaching()
        except Killed:
            killed = True
    interrupted = {'killed': killed, 'mailbox': mailbox()}
    run_coaching()
    run_coaching()
    return {'interrupted': interrupted, 'finished': {'mailbox': mailbox()}}

report = {
    'after': {'digest': exercise('after', 'digest'), 'updates': exercise('after', 'updates')},
    'before': {'digest': exercise('before', 'digest'), 'updates': exercise('before', 'updates')},
}
print('RESULT_JSON ' + json.dumps(report))
`);

 type Phase = {interrupted: {killed: boolean; mailbox: Mail[]}; finished: {mailbox: Mail[]}};
 const digest = (email: string) => ({to: [email], subject: DIGEST, body: expect.stringContaining('Here is what needs your attention today.')});
 const updates = (email: string) => ({to: [email], subject: UPDATES, body: expect.stringContaining('from your coaches')});

 expect(result.after.digest.interrupted.killed).toBe(true);
 expect(result.after.digest.interrupted.mailbox).toEqual([
  digest('digest-after-first@example.test'),
 ]);
 expect(result.after.digest.finished.mailbox).toEqual([
  digest('digest-after-first@example.test'),
  digest('digest-after-second@example.test'),
 ]);

 expect(result.after.updates.interrupted.killed).toBe(true);
 expect(result.after.updates.interrupted.mailbox).toEqual([
  updates('updates-after-first@example.test'),
 ]);
 expect(result.after.updates.finished.mailbox).toEqual([
  updates('updates-after-first@example.test'),
  updates('updates-after-second@example.test'),
 ]);

 expect(result.before.digest.interrupted.killed).toBe(true);
 expect(result.before.digest.interrupted.mailbox).toEqual([]);
 expect(result.before.digest.finished.mailbox).toEqual([
  digest('digest-before-second@example.test'),
 ]);

 expect(result.before.updates.interrupted.killed).toBe(true);
 expect(result.before.updates.interrupted.mailbox).toEqual([]);
 expect(result.before.updates.finished.mailbox).toEqual([
  updates('updates-before-second@example.test'),
 ]);
});

test('a mail error is retried on the next run and a later run that day stays quiet', () => {
 test.setTimeout(60_000);
 const result = runJob<{
  error: string | null;
  mailbox: Mail[];
  cleared: Record<string, string | null>;
  finalError: string | null;
  finalMailbox: Mail[];
  kept: Record<string, string | null>;
 }>(`${preamble}
reset()
first_coach = missed_workout('digest-fail-first')
second_coach = missed_workout('digest-fail-second')
first_rider = pending_message('updates-fail-first')
second_rider = pending_message('updates-fail-second')
fail = {first_coach.user.email, first_rider.user.email}

def flaky(module):
    def fake(*args, **kwargs):
        recipients = kwargs.get('recipient_list', args[3] if len(args) > 3 else [])
        if recipients and recipients[0] in fail:
            raise OSError('mail server down')
        return deliver(*args, **kwargs)
    return patch(f'training.services.{module}.send_mail', fake)

with flaky('coach_email'), flaky('message_email'):
    error = run_coaching()
failed = {
    'coach_sent': stamp(first_coach.user.email, 'coach_email_sent_at'),
    'coach_checked': stamp(first_coach.user.email, 'coach_email_checked_at'),
    'rider_checked': stamp(first_rider.user.email, 'message_email_checked_at'),
    'other_coach_sent': stamp(second_coach.user.email, 'coach_email_sent_at'),
    'other_rider_checked': stamp(second_rider.user.email, 'message_email_checked_at'),
}
sent = mailbox()
retry = run_coaching()
again = run_coaching()
kept = {
    'coach_sent': stamp(first_coach.user.email, 'coach_email_sent_at'),
    'coach_checked': stamp(first_coach.user.email, 'coach_email_checked_at'),
    'rider_checked': stamp(first_rider.user.email, 'message_email_checked_at'),
}
print('RESULT_JSON ' + json.dumps({
    'error': error, 'mailbox': sent, 'cleared': failed,
    'finalError': again or retry, 'finalMailbox': mailbox(), 'kept': kept,
}))
`);

 expect(result.error).toBe('1 coach email(s) failed, 1 athlete message email(s) failed');
 expect(result.mailbox).toEqual([
  {to: ['digest-fail-second@example.test'], subject: DIGEST, body: expect.stringContaining('Here is what needs your attention today.')},
  {to: ['updates-fail-second@example.test'], subject: UPDATES, body: expect.stringContaining('from your coaches')},
 ]);
 expect(result.cleared).toEqual({
  coach_sent: null,
  coach_checked: null,
  rider_checked: null,
  other_coach_sent: SENT_AT,
  other_rider_checked: SENT_AT,
 });
 expect(result.finalError).toBeNull();
 expect(result.finalMailbox).toEqual([
  {to: ['digest-fail-second@example.test'], subject: DIGEST, body: expect.stringContaining('Here is what needs your attention today.')},
  {to: ['updates-fail-second@example.test'], subject: UPDATES, body: expect.stringContaining('from your coaches')},
  {to: ['digest-fail-first@example.test'], subject: DIGEST, body: expect.stringContaining('Here is what needs your attention today.')},
  {to: ['updates-fail-first@example.test'], subject: UPDATES, body: expect.stringContaining('from your coaches')},
 ]);
 expect(result.kept).toEqual({
  coach_sent: SENT_AT,
  coach_checked: SENT_AT,
  rider_checked: SENT_AT,
 });
});

test('an inactive account is deleted only after its warning email has been sent @smoke', () => {
 test.setTimeout(60_000);
 const result = runJob<{
  days: Record<string, {error: string | null; accounts: Record<string, Account>; mailbox: Mail[]}>;
  killed: {notice: string | null; mailbox: Mail[]};
  retried: {notice: string | null; mailbox: Mail[]};
  repeated: {notice: string | null; mailbox: Mail[]; present: boolean};
 }>(`${preamble}
reset()

def inactive(name, warned=None, email=None):
    address = f'{name}@example.test' if email is None else email
    user = User.objects.create_user(name, email=address or 'pending@example.test')
    if email == '':
        user.email = ''
        user.save(update_fields=['email'])
    athlete = Athlete.objects.create(
        user=user, name=name, timezone='UTC', retention_notice_sent_at=warned)
    User.objects.filter(pk=user.pk).update(last_login=NOW - timedelta(days=800))
    return athlete

due = inactive('purge-due', NOW - timedelta(days=40))
reached = inactive('purge-reached')
refused = inactive('purge-refused')
no_address = inactive('purge-no-address', None, '')
names = ['purge-due', 'purge-reached', 'purge-refused', 'purge-no-address']

def snapshot():
    accounts = {}
    for name in names:
        user = User.objects.filter(username=name).first()
        if user is None:
            accounts[name] = None
            continue
        notice = user.athlete.retention_notice_sent_at
        accounts[name] = {'email': user.email, 'notice': notice.isoformat() if notice else None}
    return {'accounts': accounts, 'mailbox': mailbox()}

def run_purge(when, flaky=False):
    out, err = StringIO(), StringIO()
    error = None
    active = [patch('training.management.commands.purge_inactive_accounts.timezone.now', return_value=when)]
    if flaky:
        def fail_refused(*args, **kwargs):
            recipients = kwargs.get('recipient_list', args[3] if len(args) > 3 else [])
            if recipients == [refused.user.email]:
                raise OSError('mail server down')
            return deliver(*args, **kwargs)
        active.append(patch('training.management.commands.purge_inactive_accounts.send_mail', fail_refused))
    for item in active:
        item.start()
    try:
        call_command('purge_inactive_accounts', '--execute', stdout=out, stderr=err)
    except CommandError as exc:
        error = str(exc)
    finally:
        for item in reversed(active):
            item.stop()
    return {'error': error, **snapshot()}

days = {}
for day in (0, 31):
    days[str(day)] = run_purge(NOW + timedelta(days=day), True)
for day in (32, 61, 62):
    days[str(day)] = run_purge(NOW + timedelta(days=day))

reset()
killed_rider = inactive('purge-killed')
def killed_send(*args, **kwargs):
    raise Killed()
with patch('training.management.commands.purge_inactive_accounts.timezone.now', return_value=NOW), \\
        patch('training.management.commands.purge_inactive_accounts.send_mail', killed_send):
    try:
        call_command('purge_inactive_accounts', '--execute', stdout=StringIO(), stderr=StringIO())
    except Killed:
        pass
killed_notice = Athlete.objects.get(pk=killed_rider.pk).retention_notice_sent_at
killed = {'notice': killed_notice.isoformat() if killed_notice else None, 'mailbox': mailbox()}
run_purge(NOW)
retried_rider = Athlete.objects.get(pk=killed_rider.pk)
retried = {'notice': retried_rider.retention_notice_sent_at.isoformat() if retried_rider.retention_notice_sent_at else None, 'mailbox': mailbox()}
run_purge(NOW)
still = Athlete.objects.filter(pk=killed_rider.pk).first()
repeated = {
    'present': still is not None,
    'notice': still.retention_notice_sent_at.isoformat() if still and still.retention_notice_sent_at else None,
    'mailbox': mailbox(),
}
print('RESULT_JSON ' + json.dumps({'days': days, 'killed': killed, 'retried': retried, 'repeated': repeated}))
`);

 const warned = (email: string) => ({to: [email], subject: WARNING_SUBJECT, body: WARNING_BODY});
 const kept = (email: string, notice: string | null) => ({email, notice});

 expect(result.days['0'].error).toBe('2 deletion warning(s) could not be sent');
 expect(result.days['0'].accounts).toEqual({
  'purge-due': null,
  'purge-reached': kept('purge-reached@example.test', SENT_AT),
  'purge-refused': kept('purge-refused@example.test', null),
  'purge-no-address': kept('', null),
 });
 expect(result.days['0'].mailbox).toEqual([warned('purge-reached@example.test')]);

 expect(result.days['31'].error).toBe('2 deletion warning(s) could not be sent');
 expect(result.days['31'].accounts).toEqual({
  'purge-due': null,
  'purge-reached': null,
  'purge-refused': kept('purge-refused@example.test', null),
  'purge-no-address': kept('', null),
 });
 expect(result.days['31'].mailbox).toEqual([warned('purge-reached@example.test')]);

 expect(result.days['32'].error).toBe('1 deletion warning(s) could not be sent');
 expect(result.days['32'].accounts['purge-refused']).toEqual(kept('purge-refused@example.test', WARNED_AT));
 expect(result.days['32'].accounts['purge-no-address']).toEqual(kept('', null));
 expect(result.days['32'].mailbox).toEqual([
  warned('purge-reached@example.test'),
  warned('purge-refused@example.test'),
 ]);

 expect(result.days['61'].error).toBe('1 deletion warning(s) could not be sent');
 expect(result.days['61'].accounts['purge-refused']).toEqual(kept('purge-refused@example.test', WARNED_AT));
 expect(result.days['61'].accounts['purge-no-address']).toEqual(kept('', null));
 expect(result.days['61'].mailbox).toEqual(result.days['32'].mailbox);

 expect(result.days['62'].error).toBe('1 deletion warning(s) could not be sent');
 expect(result.days['62'].accounts).toEqual({
  'purge-due': null,
  'purge-reached': null,
  'purge-refused': null,
  'purge-no-address': kept('', null),
 });
 expect(result.days['62'].mailbox).toEqual(result.days['32'].mailbox);

 expect(result.killed).toEqual({notice: null, mailbox: []});
 expect(result.retried).toEqual({
  notice: SENT_AT,
  mailbox: [warned('purge-killed@example.test')],
 });
 expect(result.repeated).toEqual({
  present: true,
  notice: SENT_AT,
  mailbox: [warned('purge-killed@example.test')],
 });
});
