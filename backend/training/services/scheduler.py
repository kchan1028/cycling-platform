"""The schedule of the app's background jobs, and how `run_scheduler` runs them.

JOBS below is the one place the schedule lives (README, "Scheduled jobs"). Times are UTC. A job runs at every slot:
`at` past midnight UTC and then every `every`, so a daily job with at=13:00 runs at 13:00 UTC, and a 5-minute job
runs at :00, :05, :10 and so on. A slot that passed while nothing was running (the scheduler was stopped) is run once
when the scheduler is back; the commands themselves catch up on what they missed and never send a notice twice.

Each run is a JobRun row for one slot. Each slot of a job can be taken by one run, and only one row per job may be
'running', so two scheduler processes never run the same job at once or the same slot twice. Each command runs in
its own process, stopped after TIMEOUT, or as soon as its run can no longer be marked alive (another scheduler may
then take the job over). A job that fails, or whose last slot has gone `GRACE` without a run, is shown on the admin
status page and reported to OWNER_EMAIL once until it next succeeds; an email that can't be sent is tried again on
every pass until it goes.

The scheduler's own heartbeat is its runs: `is_alive` reads it for the public health endpoint, and each pass pings
HEARTBEAT_URL (a dead-man's-switch service) when it is set, so something outside the app notices when the scheduler
stops (README, "Monitoring").
"""
import logging
import subprocess
import sys
import threading
import time
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone as dt_timezone

import requests
from django.conf import settings
from django.core.cache import cache
from django.core.mail import send_mail
from django.db import IntegrityError, connection, transaction
from django.db.models import Q
from django.utils import timezone

from training.models import JobRun
from training.services import message_push

logger = logging.getLogger(__name__)

MINUTE, HOUR, DAY = timedelta(minutes=1), timedelta(hours=1), timedelta(days=1)
# How long after its slot a job may go without starting before it counts as missed.
GRACE = timedelta(minutes=15)
# A running job's process marks it alive every HEARTBEAT; a run with no mark for STALE_AFTER was cut off (the process
# was killed mid-run), counts as failed and frees its job.
HEARTBEAT = timedelta(minutes=1)
STALE_AFTER = timedelta(minutes=5)
# A run that can't mark itself alive for this long stops its command, before another scheduler may take the job over.
GIVE_UP_AFTER = STALE_AFTER - 2 * HEARTBEAT
# Longest a job may run. A hung command is stopped, so it can't hold up the jobs after it.
TIMEOUT = timedelta(minutes=20)
KEEP_RUNS_FOR = timedelta(days=30)
OUTPUT_LIMIT = 4000
# The scheduler counts as alive when its newest run started, ended or marked itself alive this recently: a job that
# is always on (analyse_new_rides) starts every 5 minutes, and a running job marks itself every HEARTBEAT.
ALIVE_WITHIN = timedelta(minutes=10)
# HEARTBEAT_URL is pinged at most this often, and a ping that takes longer than PING_TIMEOUT is given up.
PING_EVERY = timedelta(minutes=1)
PING_TIMEOUT = 5
EPOCH = datetime(2000, 1, 1, tzinfo=dt_timezone.utc)


@dataclass(frozen=True)
class Job:
    command: str
    args: tuple
    every: timedelta
    at: timedelta = timedelta(0)   # offset of the first slot past midnight UTC
    why: str = ''
    enabled: object = None         # a callable that says whether the job can run here; None means always

    def is_enabled(self):
        return self.enabled is None or bool(self.enabled())

    def slot(self, moment):
        """The latest time this job was due at or before `moment`."""
        return moment - (moment - EPOCH - self.at) % self.every

    def describe(self):
        if self.every == DAY:
            hours, rest = divmod(int(self.at.total_seconds()), 3600)
            return f'Daily at {hours:02d}:{rest // 60:02d} UTC'
        if self.every == HOUR:
            return 'Hourly'
        minutes = int(self.every.total_seconds() // 60)
        return 'Every minute' if minutes == 1 else f'Every {minutes} minutes'


JOBS = {
    'analyse_new_rides': Job('analyse_new_rides', ('--execute',), 5 * MINUTE,
                             why='Strava rides the webhook queued; at most 10 a run, within Strava\'s limits.'),
    'send_message_push': Job('send_message_push', ('--execute',), MINUTE,
                             why='Delivers queued browser alerts from the jobs below and coaching messages.',
                             enabled=message_push.public_key),
    'send_workout_reminders': Job('send_workout_reminders', ('--execute',), HOUR,
                                  why='Morning and evening reminders in each rider\'s time zone.'),
    'send_weekly_summaries': Job('send_weekly_summaries', ('--execute',), HOUR,
                                 why='Sunday 19:00 to 23:59 in each rider\'s time zone.'),
    'send_coach_email': Job('send_coach_email', ('--execute',), DAY, at=13 * HOUR,
                            why='Early morning in the Americas (05:00 PST), after their athletes\' days end.'),
    'send_bike_service_reminders': Job('send_bike_service_reminders', ('--execute',), DAY, at=15 * HOUR),
    'send_goal_notices': Job('send_goal_notices', ('--execute',), DAY, at=15 * HOUR),
    'purge_inactive_accounts': Job('purge_inactive_accounts', ('--execute',), DAY, at=10 * HOUR,
                                   why='Retention (docs/compliance/retention.md).'),
}


def _last(name, **filters):
    return JobRun.objects.filter(job=name, **filters).order_by('-started_at', '-id').first()


def _last_ran(name):
    return _last(name, outcome__in=[JobRun.RUNNING, JobRun.SUCCEEDED, JobRun.FAILED])


def missed_slot(name, now):
    """The slot the job has missed by more than GRACE, or None. A job that has never run has nothing to miss."""
    last = _last_ran(name)
    if last is None:
        return None
    slot = JOBS[name].slot(now - GRACE)
    return slot if last.slot < slot else None


def is_due(name, now):
    last = _last_ran(name)
    return last is None or last.slot < JOBS[name].slot(now)


def _alert(run):
    """Mark the first failed or missed run of an incident (until the job next succeeds) for the owner, and send it."""
    last_success = _last(run.job, outcome=JobRun.SUCCEEDED)
    incident = JobRun.objects.filter(job=run.job, outcome__in=[JobRun.FAILED, JobRun.MISSED])
    if last_success:
        incident = incident.filter(started_at__gte=last_success.started_at)
    if incident.filter(Q(alerted=True) | Q(alert_due=True)).exists():
        return
    # Claimed in the shared cache, so two schedulers noticing the same incident mark one run.
    if not cache.add(f'scheduler-alert-{run.job}-{last_success.pk if last_success else 0}', run.pk,
                     int(KEEP_RUNS_FOR.total_seconds())):
        return
    JobRun.objects.filter(pk=run.pk).update(alert_due=True)
    send_alerts()


def send_alerts():
    """Email the owner each alert not yet sent. One that fails stays due for the next pass."""
    if not settings.OWNER_EMAIL:
        if JobRun.objects.filter(alert_due=True).exists():
            logger.warning('Scheduled jobs failed or missed runs; set OWNER_EMAIL to be emailed.')
        return
    for run in JobRun.objects.filter(alert_due=True).order_by('started_at'):
        if not JobRun.objects.filter(pk=run.pk, alert_due=True).update(alert_due=False):
            continue   # another scheduler took it
        word = 'failed' if run.outcome == JobRun.FAILED else 'missed a run'
        since = ' It has succeeded since.' if JobRun.objects.filter(
            job=run.job, outcome=JobRun.SUCCEEDED, started_at__gt=run.started_at).exists() else ''
        try:
            send_mail(f'SurgeIQ Lab: {run.job} {word}',
                      f'The scheduled job {run.job} {word} ({run.started_at:%Y-%m-%d %H:%M} UTC).{since}\n\n'
                      f'{run.error}\n\nYou won\'t be emailed about it again until it succeeds. '
                      f'Status: {settings.FRONTEND_URL}/admin/jobs',
                      None, [settings.OWNER_EMAIL])
        except Exception:
            JobRun.objects.filter(pk=run.pk).update(alert_due=True)
            logger.exception('Could not email the owner about %s; trying again next pass', run.job)
            return
        JobRun.objects.filter(pk=run.pk).update(alerted=True)


def _finish(run, outcome, output='', error=''):
    """Record how a running (or just-missed) row ended. A run already closed as cut off keeps that outcome, as
    another run may have started since; what this one printed is logged instead."""
    output, error, finished_at = output[-OUTPUT_LIMIT:], error[-OUTPUT_LIMIT:], timezone.now()
    if not JobRun.objects.filter(pk=run.pk, outcome__in=[JobRun.RUNNING, JobRun.MISSED]).update(
            outcome=outcome, finished_at=finished_at, output=output, error=error):
        logger.warning('Run %s of %s ended (%s) after it was closed as cut off: %s %s',
                       run.pk, run.job, outcome, output, error)
        return
    run.outcome, run.finished_at, run.output, run.error = outcome, finished_at, output, error
    if outcome != JobRun.SUCCEEDED:
        _alert(run)


def close_stale_runs(now):
    """Close runs whose process stopped beating: it was killed mid-run, so the job may run again."""
    for run in JobRun.objects.filter(outcome=JobRun.RUNNING, heartbeat_at__lt=now - STALE_AFTER):
        error = f'No sign of life for {STALE_AFTER}: the scheduler was stopped or crashed mid-run.'
        # Only the process whose update lands closes and reports it.
        if JobRun.objects.filter(pk=run.pk, outcome=JobRun.RUNNING, heartbeat_at=run.heartbeat_at).update(
                outcome=JobRun.FAILED, finished_at=now, error=error):
            run.refresh_from_db()
            _alert(run)


def record_miss(name, now):
    """Record (and report) a slot the job missed, before its catch-up run's start would hide it."""
    slot = missed_slot(name, now)
    if slot is None:
        return
    if JobRun.objects.filter(job=name, outcome=JobRun.MISSED, slot__gt=_last_ran(name).slot).exists():
        return   # already recorded and reported; the next run ends it
    try:
        with transaction.atomic():
            run = JobRun.objects.create(job=name, started_at=slot, slot=slot, outcome=JobRun.MISSED)
    except IntegrityError:   # another scheduler recorded it
        return
    _finish(run, JobRun.MISSED, error=f'Nothing ran for {name} after {slot:%Y-%m-%d %H:%M} UTC. '
                                      'Its next run catches up.')


def _spawn(job):
    """Start the job's command in its own process, so it can be stopped."""
    return subprocess.Popen([sys.executable, 'manage.py', job.command, *job.args], cwd=settings.BASE_DIR,
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)


def _beat(run_id, process, stop, reasons):
    """Mark the run alive every HEARTBEAT from its own thread and database connection. Stop the command when the
    run was closed as cut off, or can't be marked for GIVE_UP_AFTER: another scheduler may take the job over."""
    last_beat = time.monotonic()
    while not stop.wait(HEARTBEAT.total_seconds()):
        try:
            alive = JobRun.objects.filter(pk=run_id, outcome=JobRun.RUNNING).update(heartbeat_at=timezone.now())
        except Exception:  # e.g. the database restarting
            logger.exception('Heartbeat for run %s failed', run_id)
            connection.close()
            alive = time.monotonic() - last_beat < GIVE_UP_AFTER.total_seconds()
        else:
            last_beat = time.monotonic()
        if not alive:
            logger.error('Stopping run %s: it can no longer be marked as running', run_id)
            reasons.append('Stopped: the run could no longer be marked as running (closed as cut off, or the '
                           'database was unreachable), so another scheduler may take the job over.')
            process.kill()
            break
    connection.close()


def run_job(name, now):
    """Run the job for its current slot and record it. Returns the run, or None when another process already
    runs this job or has taken this slot."""
    job = JOBS[name]
    try:
        with transaction.atomic():
            run = JobRun.objects.create(job=name, slot=job.slot(now), started_at=timezone.now(),
                                        heartbeat_at=timezone.now())
    except IntegrityError:
        return None
    try:
        process = _spawn(job)
    except Exception as failure:
        _finish(run, JobRun.FAILED, error=f'Could not start: {failure.__class__.__name__}: {failure}')
        return run
    stop, reasons = threading.Event(), []
    beat = threading.Thread(target=_beat, args=(run.pk, process, stop, reasons), daemon=True)
    beat.start()
    try:
        output, _ = process.communicate(timeout=TIMEOUT.total_seconds())
        error = ''
    except subprocess.TimeoutExpired:
        process.kill()
        output, _ = process.communicate()
        error = f'Stopped after {TIMEOUT}: the command hung or ran too long.'
    finally:
        stop.set()
        beat.join()
    output = output or ''
    error = error or ''.join(reasons)
    if not error and process.returncode:
        # A command reports its failure as "CommandError: ..." on its last line.
        lines = [line for line in output.strip().splitlines() if line.strip()]
        error = lines[-1] if lines else f'Exited with code {process.returncode}'
    _finish(run, JobRun.FAILED if error else JobRun.SUCCEEDED, output, error)
    return run


def is_alive(now):
    """Whether the scheduler has shown a sign of life within ALIVE_WITHIN. Runs follow each other in one process, so
    the newest-started run (a missed slot's row is dated back to its slot, so it is left out) holds the latest sign."""
    newest = JobRun.objects.exclude(outcome=JobRun.MISSED).order_by('-started_at', '-id').first()
    if newest is None:
        return False
    latest = max(moment for moment in (newest.started_at, newest.heartbeat_at, newest.finished_at) if moment)
    return latest >= now - ALIVE_WITHIN


_last_ping = None


def ping_heartbeat_url():
    """Tell the outside check the scheduler finished a pass, at most every PING_EVERY. A ping that fails is logged
    and never stops the scheduler; the outside service notices the missing pings."""
    global _last_ping
    if not settings.HEARTBEAT_URL:
        return False
    if _last_ping is not None and time.monotonic() - _last_ping < PING_EVERY.total_seconds():
        return False
    _last_ping = time.monotonic()
    try:
        requests.get(settings.HEARTBEAT_URL, timeout=PING_TIMEOUT).raise_for_status()
    except requests.RequestException as failure:
        logger.warning('Could not ping HEARTBEAT_URL: %s', failure.__class__.__name__)
        return False
    return True


def prune(now):
    return JobRun.objects.filter(started_at__lt=now - KEEP_RUNS_FOR).exclude(outcome=JobRun.RUNNING).delete()[0]


def tick(now=None, stopping=lambda: False):
    """One pass of the scheduler: close cut-off runs, then for each job in turn record a missed slot and run it if
    due (one job at a time, each checked at the time its turn comes), then prune old runs."""
    close_stale_runs(now or timezone.now())
    send_alerts()
    ran = []
    for name, job in JOBS.items():
        if stopping():   # asked to stop: start nothing more; the next scheduler catches up
            break
        if not job.is_enabled():
            continue
        moment = now or timezone.now()
        record_miss(name, moment)
        if is_due(name, moment) and run_job(name, moment):
            ran.append(name)
    prune(now or timezone.now())
    return ran


def status(now):
    """Each job's schedule, last success, last failure and whether it is overdue, for the admin page."""
    def brief(run):
        return run and {'started_at': run.started_at, 'finished_at': run.finished_at, 'outcome': run.outcome,
                        'output': run.output, 'error': run.error}
    jobs = []
    for name, job in JOBS.items():
        last = _last_ran(name)
        slot = job.slot(now)
        # A run with no heartbeat for STALE_AFTER was cut off, even before a scheduler closes it.
        cut_off = bool(last and last.outcome == JobRun.RUNNING and last.heartbeat_at
                       and last.heartbeat_at < now - STALE_AFTER)
        jobs.append({
            'name': name, 'command': ' '.join((job.command,) + job.args), 'schedule': job.describe(), 'why': job.why,
            'enabled': job.is_enabled(),
            'last_run': brief(_last(name)),
            'last_success': brief(_last(name, outcome=JobRun.SUCCEEDED)),
            'last_failure': brief(_last(name, outcome__in=[JobRun.FAILED, JobRun.MISSED])),
            'running': bool(last and last.outcome == JobRun.RUNNING) and not cut_off,
            'cut_off': cut_off,
            'never_run': last is None,
            'overdue': job.is_enabled() and (cut_off or missed_slot(name, now) is not None),
            'next_run_at': slot + job.every if last and last.started_at >= slot else slot,
        })
    return {'jobs': jobs, 'owner_email_set': bool(settings.OWNER_EMAIL), 'keep_runs_days': KEEP_RUNS_FOR.days}
