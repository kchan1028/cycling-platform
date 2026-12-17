"""The schedule of the app's background jobs, and how `run_scheduler` runs them.

JOBS below is the one place the schedule lives (README, "Scheduled jobs"). Times are UTC. A job runs at every slot:
`at` past midnight UTC and then every `every`, so a daily job with at=13:00 runs at 13:00 UTC, and a 5-minute job
runs at :00, :05, :10 and so on. A slot that passed while nothing was running (the scheduler was stopped) is run once
when the scheduler is back; the commands themselves catch up on what they missed and never send a notice twice.

Each run is a JobRun row. Only one row per job may be 'running', so two scheduler processes never run the same job
at once. A job that fails, or whose last slot has gone `GRACE` without a run, is shown on the admin status page and
reported to OWNER_EMAIL once until it next succeeds.
"""
import io
import logging
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone as dt_timezone

from django.conf import settings
from django.core.mail import send_mail
from django.core.management import call_command
from django.db import IntegrityError, transaction
from django.utils import timezone

from training.models import JobRun
from training.services import message_push

logger = logging.getLogger(__name__)

MINUTE, HOUR, DAY = timedelta(minutes=1), timedelta(hours=1), timedelta(days=1)
# How long after its slot a job may go without starting before it counts as missed.
GRACE = timedelta(minutes=15)
# A run still marked running after this was cut off (the process stopped mid-run) and counts as failed.
STALE_AFTER = timedelta(hours=1)
KEEP_RUNS_FOR = timedelta(days=30)
OUTPUT_LIMIT = 4000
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
    return slot if last.started_at < slot else None


def is_due(name, now):
    last = _last_ran(name)
    return last is None or last.started_at < JOBS[name].slot(now)


def _alert(run):
    """Email the owner about a failed or missed run, once until the job next succeeds."""
    last_success = _last(run.job, outcome=JobRun.SUCCEEDED)
    incident = JobRun.objects.filter(job=run.job, outcome__in=[JobRun.FAILED, JobRun.MISSED])
    if last_success:
        incident = incident.filter(started_at__gte=last_success.started_at)
    if incident.filter(alerted=True).exists():
        return
    if not settings.OWNER_EMAIL:
        logger.warning('Scheduled job %s %s; set OWNER_EMAIL to be emailed.', run.job, run.outcome)
        return
    word = 'failed' if run.outcome == JobRun.FAILED else 'missed a run'
    link = f'{settings.FRONTEND_URL}/admin/jobs'
    try:
        send_mail(f'SurgeIQ Lab: {run.job} {word}',
                  f'The scheduled job {run.job} {word} ({run.started_at:%Y-%m-%d %H:%M} UTC).\n\n{run.error}\n\n'
                  f'You won\'t be emailed about it again until it succeeds. Status: {link}',
                  None, [settings.OWNER_EMAIL])
    except Exception:  # the run is still recorded and shown on the status page
        logger.exception('Could not email the owner about %s', run.job)
        return
    run.alerted = True
    run.save(update_fields=['alerted'])


def _finish(run, outcome, output='', error=''):
    run.outcome, run.finished_at = outcome, timezone.now()
    run.output, run.error = output[-OUTPUT_LIMIT:], error[-OUTPUT_LIMIT:]
    run.save(update_fields=['outcome', 'finished_at', 'output', 'error'])
    if outcome != JobRun.SUCCEEDED:
        _alert(run)


def close_stale_runs(now):
    for run in JobRun.objects.filter(outcome=JobRun.RUNNING, started_at__lt=now - STALE_AFTER):
        _finish(run, JobRun.FAILED, run.output,
                f'Still running after {STALE_AFTER}: the scheduler stopped mid-run or the job hung.')


def record_misses(now):
    for name in JOBS:
        slot = missed_slot(name, now)
        if slot is None or not JOBS[name].is_enabled():
            continue
        if JobRun.objects.filter(job=name, outcome=JobRun.MISSED, started_at__gt=_last_ran(name).started_at).exists():
            continue   # already recorded and reported; the next run ends it
        run = JobRun.objects.create(job=name, started_at=slot, outcome=JobRun.MISSED)
        _finish(run, JobRun.MISSED, error=f'Nothing ran for {name} after {slot:%Y-%m-%d %H:%M} UTC. '
                                          'Its next run catches up.')


def run_job(name):
    """Run one job now and record it. Returns the run, or None when another process is already running it."""
    job = JOBS[name]
    try:
        with transaction.atomic():
            run = JobRun.objects.create(job=name, started_at=timezone.now())
    except IntegrityError:
        return None
    output = io.StringIO()
    try:
        call_command(job.command, *job.args, stdout=output, stderr=output)
    except Exception as error:   # a failed job mustn't stop the others
        _finish(run, JobRun.FAILED, output.getvalue(), f'{error.__class__.__name__}: {error}')
    else:
        _finish(run, JobRun.SUCCEEDED, output.getvalue())
    return run


def prune(now):
    return JobRun.objects.filter(started_at__lt=now - KEEP_RUNS_FOR).exclude(outcome=JobRun.RUNNING).delete()[0]


def tick(now=None):
    """One pass of the scheduler: close cut-off runs, record misses, run every due job (one at a time), prune."""
    now = now or timezone.now()
    close_stale_runs(now)
    record_misses(now)
    ran = []
    for name, job in JOBS.items():
        if job.is_enabled() and is_due(name, now) and run_job(name):
            ran.append(name)
    prune(now)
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
        jobs.append({
            'name': name, 'command': ' '.join((job.command,) + job.args), 'schedule': job.describe(), 'why': job.why,
            'enabled': job.is_enabled(),
            'last_run': brief(_last(name)),
            'last_success': brief(_last(name, outcome=JobRun.SUCCEEDED)),
            'last_failure': brief(_last(name, outcome__in=[JobRun.FAILED, JobRun.MISSED])),
            'running': bool(last and last.outcome == JobRun.RUNNING),
            'never_run': last is None,
            'overdue': job.is_enabled() and missed_slot(name, now) is not None,
            'next_run_at': slot + job.every if last and last.started_at >= slot else slot,
        })
    return {'jobs': jobs, 'owner_email_set': bool(settings.OWNER_EMAIL), 'keep_runs_days': KEEP_RUNS_FOR.days}
