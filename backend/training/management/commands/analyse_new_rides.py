from collections import Counter

from django.core.cache import cache
from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from training.management.commands.backfill_best_efforts import LOCK_KEY as BACKFILL_LOCK_KEY
from training.models import QueuedStravaRide
from training.services import analysis_queue

# Each ride costs up to three Strava requests (an import of the rider's recent rides, the efforts' streams and the
# climbs' streams). Run every 5 minutes, the default stays well under Strava's 100 reads per 15 minutes.
DEFAULT_LIMIT = 10
MAX_LIMIT = 30
OUTCOMES = (('analysed', 'analysed'), ('retry', 'to retry'), ('given_up', 'left for the backfill'),
            ('busy', 'being scanned from the ride page'), ('dropped', 'dropped'))


class Command(BaseCommand):
    help = ("Finds the best efforts and climbs of Strava rides the webhook queued, oldest due first, retrying a "
            f"failed ride with a growing wait and leaving it for the backfill after {analysis_queue.MAX_ATTEMPTS} "
            "tries. Dry run unless --execute. Schedule every 5 minutes; runs may overlap, as each ride is claimed. "
            "Waits while backfill_best_efforts runs, as Strava's limits are shared, and stops on a rate limit.")

    def add_arguments(self, parser):
        parser.add_argument('--execute', action='store_true', help='Actually analyse the rides.')
        parser.add_argument('--limit', type=int, default=DEFAULT_LIMIT, help='Most rides to take in this run.')

    def handle(self, *args, execute=False, limit=DEFAULT_LIMIT, **options):
        if not 1 <= limit <= MAX_LIMIT:
            raise CommandError(f'--limit must be 1 to {MAX_LIMIT}.')
        now = timezone.now()
        due = QueuedStravaRide.objects.filter(next_attempt_at__lte=now).count()
        waiting = QueuedStravaRide.objects.count()
        if not execute:
            self.stdout.write(f'{due} queued Strava rides due of {waiting} waiting (dry run)')
            return
        counts = Counter()
        imported = {}
        started = now
        for _ in range(limit):
            # Marked before the backfill's lock is checked, and the backfill checks this after taking its lock,
            # so the two never both go ahead. Checked before each ride, as a backfill may start mid-run.
            cache.set(analysis_queue.ACTIVE_KEY, 1, analysis_queue.ACTIVE_SECONDS)
            if cache.get(BACKFILL_LOCK_KEY):
                counts['backfill'] += 1
                break
            # Only rides queued before the run began: one queued later may postdate this run's import of its
            # rider's rides, so the next run takes it.
            job = analysis_queue.claim(now, queued_before=started)
            if job is None:
                break
            try:
                counts[analysis_queue.analyse_queued(job, imported, now)] += 1
            except analysis_queue.RateLimited:
                analysis_queue.release(job, now + analysis_queue.LEASE)
                counts['rate_limited'] += 1
                break
            now = timezone.now()
        cache.delete(analysis_queue.ACTIVE_KEY)
        summary = ', '.join(f'{counts[key]} {label}' for key, label in OUTCOMES if counts[key])
        self.stdout.write(f'Done: {summary or "nothing due"}. {QueuedStravaRide.objects.count()} rides still queued.')
        if counts['backfill']:
            self.stdout.write('A backfill is running and shares Strava\'s limits; the rest wait for a later run.')
        if counts['rate_limited']:
            self.stdout.write('Stopped early: Strava is limiting requests. The next run continues.')
