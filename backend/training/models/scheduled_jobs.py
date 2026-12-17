"""Runs of the scheduled background jobs (services/scheduler.py)."""
from django.db import models
from django.db.models import Q


class JobRun(models.Model):
    """One run of a scheduled job, or a run it missed. While a run is going its row says 'running', and only one
    row per job may say so, which stops two scheduler processes running the same job at once. Deleted after
    `scheduler.KEEP_RUNS_FOR` (30 days) by the scheduler."""
    RUNNING, SUCCEEDED, FAILED, MISSED = 'running', 'succeeded', 'failed', 'missed'
    OUTCOMES = [(RUNNING, 'Running'), (SUCCEEDED, 'Succeeded'), (FAILED, 'Failed'), (MISSED, 'Missed')]

    job = models.CharField(max_length=64)          # the key in scheduler.JOBS
    # A missed run's start is the time it should have started, and its end is when the miss was noticed.
    started_at = models.DateTimeField()
    finished_at = models.DateTimeField(null=True, blank=True)
    outcome = models.CharField(max_length=10, choices=OUTCOMES, default=RUNNING)
    output = models.TextField(blank=True)          # the command's own report (its counts), trimmed
    error = models.TextField(blank=True)           # why it failed or was missed
    alerted = models.BooleanField(default=False)   # the owner was emailed about this run

    class Meta:
        ordering = ['-started_at', '-id']
        indexes = [models.Index(fields=['job', '-started_at'], name='job_run_latest_idx'),
                   models.Index(fields=['started_at'], name='job_run_started_idx')]
        constraints = [models.UniqueConstraint(fields=['job'], condition=Q(outcome='running'),
                                               name='one_running_job_run')]
