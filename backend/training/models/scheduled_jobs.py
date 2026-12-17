"""Runs of the scheduled background jobs (services/scheduler.py)."""
from django.db import models
from django.db.models import Q


class JobRun(models.Model):
    """One run of a scheduled job for one slot, or a slot it missed. Each slot has at most one run and one missed
    row, and only one row per job may say 'running', so two scheduler processes never run the same job at once or
    the same slot twice. A running row whose heartbeat stops for 5 minutes was cut off and is closed as failed. Deleted after
    `scheduler.KEEP_RUNS_FOR` (30 days) by the scheduler."""
    RUNNING, SUCCEEDED, FAILED, MISSED = 'running', 'succeeded', 'failed', 'missed'
    OUTCOMES = [(RUNNING, 'Running'), (SUCCEEDED, 'Succeeded'), (FAILED, 'Failed'), (MISSED, 'Missed')]

    job = models.CharField(max_length=64)          # the key in scheduler.JOBS
    # A missed run's start is the time it should have started, and its end is when the miss was noticed.
    started_at = models.DateTimeField()
    slot = models.DateTimeField()                  # the scheduled time this run is for (scheduler.Job.slot)
    heartbeat_at = models.DateTimeField(null=True, blank=True)   # last sign of life while running
    finished_at = models.DateTimeField(null=True, blank=True)
    outcome = models.CharField(max_length=10, choices=OUTCOMES, default=RUNNING)
    output = models.TextField(blank=True)          # the command's own report (its counts), trimmed
    error = models.TextField(blank=True)           # why it failed or was missed
    alerted = models.BooleanField(default=False)   # the owner was emailed about this run
    alert_due = models.BooleanField(default=False)  # the owner is to be emailed; stays set until an email goes

    class Meta:
        ordering = ['-started_at', '-id']
        indexes = [models.Index(fields=['job', '-started_at'], name='job_run_latest_idx'),
                   models.Index(fields=['started_at'], name='job_run_started_idx')]
        constraints = [models.UniqueConstraint(fields=['job'], condition=Q(outcome='running'),
                                               name='one_running_job_run'),
                       models.UniqueConstraint(fields=['job', 'slot'], condition=~Q(outcome='missed'),
                                               name='one_job_run_per_slot'),
                       models.UniqueConstraint(fields=['job', 'slot'], condition=Q(outcome='missed'),
                                               name='one_missed_job_run_per_slot')]
