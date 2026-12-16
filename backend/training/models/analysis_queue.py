"""Strava rides waiting for their best efforts and climbs (services/analysis_queue.py)."""
from django.db import models
from django.utils import timezone


class QueuedStravaRide(models.Model):
    """A Strava ride the webhook reported, waiting for `analyse_new_rides` to find its best efforts and climbs.
    Keyed by Strava's activity id, as the ride may not be imported yet when the event arrives. Deleted once the
    ride is analysed, after repeated failures (the backfill then finds it), when Strava reports it deleted, and
    with the rider's Strava data or training data consent."""
    athlete = models.ForeignKey('Athlete', on_delete=models.CASCADE, related_name='queued_strava_rides')
    strava_id = models.BigIntegerField()
    attempts = models.PositiveSmallIntegerField(default=0)   # failed tries so far
    # When a run may take it next: after a failure's backoff, or once a run's claim on it lapses.
    next_attempt_at = models.DateTimeField(default=timezone.now)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['athlete', 'strava_id'], name='one_queued_strava_ride')]
        indexes = [models.Index(fields=['next_attempt_at'], name='queued_ride_due_idx')]
