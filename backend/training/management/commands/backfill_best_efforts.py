import math
import time
import uuid
from collections import Counter
from datetime import date, datetime, time as day_start, timezone as dt_timezone

from django.core.cache import cache
from django.core.management.base import BaseCommand, CommandError

from training.models import Athlete
from training.services.effort_backfill import BackfillStopped, analyse_ride, unanalysed_rides

# Strava's default read limits are 100 requests per 15 minutes and 1,000 a day.
DEFAULT_INTERVAL = 10  # seconds between rides: 90 per 15 minutes
MIN_INTERVAL = 9       # 100 per 15 minutes, Strava's read limit
# One run at a time: Strava's limits are per app, so two runs would share them. The lock
# outlasts the run (each ride's wait plus up to a Strava request) and expires if a run is killed.
LOCK_KEY = 'backfill-best-efforts-running'
SECONDS_PER_REQUEST = 30
DEFAULT_LIMIT = 900
MAX_LIMIT = 900        # a run stays under Strava's 1,000 reads a day
MAX_FAILURES_IN_A_ROW = 5  # Strava failing ride after ride: stop rather than spend the run


class Command(BaseCommand):
    help = ("Analyses a rider's older Strava rides that have no saved best efforts, newest first, "
            "pacing requests under Strava's rate limits. Safe to stop and run again; it resumes.")

    def add_arguments(self, parser):
        parser.add_argument('--email', required=True, help="The athlete's login email.")
        parser.add_argument('--limit', type=int, default=DEFAULT_LIMIT, help='Most rides to analyse in this run.')
        parser.add_argument('--interval', type=float, default=DEFAULT_INTERVAL, help='Seconds to wait between rides.')
        parser.add_argument('--before', type=date.fromisoformat,
                            help='Only rides that started before this day (YYYY-MM-DD, UTC), to move past rides Strava keeps failing on.')

    def handle(self, *args, email, limit, interval, before=None, **options):
        # Emails are unique regardless of case (auth_user_email_ci_unique), so this is one account.
        athlete = Athlete.objects.filter(user__email__iexact=email.strip()).first()
        if not athlete:
            raise CommandError(f'No athlete account uses {email}.')
        if not athlete.has_health_consent:
            raise CommandError('Turn on training data consent in My profile first.')
        if not athlete.strava_refresh_token:
            raise CommandError('Connect Strava first.')
        if not 1 <= limit <= MAX_LIMIT or not math.isfinite(interval) or interval < MIN_INTERVAL:
            raise CommandError(f'--limit must be 1 to {MAX_LIMIT} and --interval a number of seconds, {MIN_INTERVAL} or more.')
        token = uuid.uuid4().hex
        if not cache.add(LOCK_KEY, token, limit * (interval + SECONDS_PER_REQUEST) + 600):
            raise CommandError('Another backfill is running; Strava limits are shared, so wait for it to finish.')
        try:
            self.backfill(athlete, limit, interval, before)
        finally:
            if cache.get(LOCK_KEY) == token:  # never release a lock another run took after this one's expired
                cache.delete(LOCK_KEY)

    def backfill(self, athlete, limit, interval, before):
        queue = unanalysed_rides(athlete)
        if before:
            queue = queue.filter(started_at__lt=datetime.combine(before, day_start(), dt_timezone.utc))
        waiting = queue.count()
        self.stdout.write(f'{waiting} rides to analyse; this run does up to {min(limit, waiting)}.')
        counts = Counter()
        stopped = None
        failures = 0
        oldest_failed = None
        for index, ride in enumerate(list(queue[:limit])):
            if index and interval:
                time.sleep(interval)
            try:
                outcome = analyse_ride(ride)
            except BackfillStopped as exc:
                stopped = str(exc)
                break
            counts[outcome] += 1
            if outcome == 'failed':
                oldest_failed = ride.started_at
            failures = failures + 1 if outcome == 'failed' else 0
            if failures >= MAX_FAILURES_IN_A_ROW:
                stopped = f'Strava failed on {failures} rides in a row.'
                break
            done = sum(counts.values())
            if done % 25 == 0:
                self.stdout.write(f'{done} done, back to {ride.started_at:%Y-%m-%d}.')

        summary = ', '.join(f'{counts[key]} {key.replace("_", " ")}' for key in
                            ('analysed', 'no_data', 'unavailable', 'denied', 'failed', 'skipped') if counts[key])
        self.stdout.write(f'Done: {summary or "nothing to analyse"}. {unanalysed_rides(athlete).count()} left in all.')
        if stopped:
            self.stdout.write(f'Stopped early: {stopped} Run the command again later to continue.')
        if oldest_failed:
            self.stdout.write(f'Failed rides stay queued. If Strava keeps failing on them, go on past them '
                              f'with --before {oldest_failed:%Y-%m-%d}.')
