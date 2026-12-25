import math
import time
import uuid
from collections import Counter
from datetime import date, datetime, time as day_start, timezone as dt_timezone

from django.core.cache import cache
from django.core.management.base import BaseCommand, CommandError

from training.models import Athlete
from django.utils import timezone

from training.services.analysis_queue import ACTIVE_KEY as QUEUE_ACTIVE_KEY
from training.services.effort_backfill import (
    CONDITIONS_DAYS, DECOUPLING_DAYS, INTERVAL_RESULT_DAYS, REFRESH_DAYS, BackfillStopped, analyse_ride, refresh_interval_result,
    refresh_zone_records, rides_lacking_climbs, rides_lacking_conditions, rides_lacking_decoupling,
    rides_lacking_interval_results,
    rides_lacking_power_at_heart_rate, rides_lacking_repeatability, rides_lacking_season_zones, rides_lacking_zone_records, scan_climbs,
    unanalysed_rides,
)
from training.services.analysis_rules import HR_POWER_MONTHS, REPEATABILITY_DAYS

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
    help = ("Analyses a rider's older Strava rides that have no saved best efforts, newest first, then "
            f"refreshes the zone records of analysed rides from the last {REFRESH_DAYS} days that lack them, "
            "and of older ones the season comparison could count towards Efficiency Factor, "
            f"works out aerobic decoupling for analysed rides from the last {DECOUPLING_DAYS} days saved without it, "
            f"works out watts at each heart rate for analysed rides from the last {HR_POWER_MONTHS} calendar months saved "
            "without them, "
            f"works out average temperature and altitude, and time at each torque and cadence, for analysed rides from the "
            f"last {CONDITIONS_DAYS} days saved without them, "
            f"works out hard efforts and time to exhaustion for analysed rides from the last {REPEATABILITY_DAYS} days "
            "saved without them, "
            f"works out the interval results of rides from the last {INTERVAL_RESULT_DAYS} days that completed a "
            "structured workout, "
            "then scans outdoor rides for climbs, pacing requests under Strava's rate limits. Safe to stop and run again; it resumes.")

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
            if cache.get(QUEUE_ACTIVE_KEY):   # checked after taking the lock, which analyse_new_rides checks after marking
                raise CommandError('New Strava rides are being analysed and Strava limits are shared; try again in a few minutes.')
            self.backfill(athlete, limit, interval, before)
        finally:
            if cache.get(LOCK_KEY) == token:  # never release a lock another run took after this one's expired
                cache.delete(LOCK_KEY)

    def backfill(self, athlete, limit, interval, before):
        queue = unanalysed_rides(athlete)
        if before:
            queue = queue.filter(started_at__lt=datetime.combine(before, day_start(), dt_timezone.utc))
        waiting = queue.count()
        # Then analysed recent rides without zone records, so the ride page can compare zones with them.
        cutoff = datetime.combine(before, day_start(), dt_timezone.utc) if before else None
        now = timezone.now()
        refresh = rides_lacking_zone_records(athlete, now, cutoff)
        # Then older rides that only need zones to count towards the season comparison's Efficiency Factor. The two
        # lists never overlap: these are older than REFRESH_DAYS.
        refresh += rides_lacking_season_zones(athlete, now, cutoff)
        # Then analysed rides from the last year without their aerobic decoupling (the aerobic progress chart), their
        # watts at each heart rate (the power at the same heart rate chart), their
        # temperature, altitude and pedalling, or their hard efforts and time to exhaustion (Lab's repeatability card). The same refresh saves all of them, so a ride
        # is listed once.
        listed = {ride.pk for ride in refresh}
        for lacking in (rides_lacking_decoupling, rides_lacking_power_at_heart_rate, rides_lacking_conditions,
                        rides_lacking_repeatability):
            for ride in lacking(athlete, timezone.now(), cutoff):
                if ride.pk not in listed:
                    listed.add(ride.pk)
                    refresh.append(ride)
        refresh = [(ride, refresh_zone_records) for ride in refresh]
        # Then analysed rides that completed a structured workout without its interval result. A ride refreshed above
        # gets it from the same fetch, so it's listed once.
        for ride in rides_lacking_interval_results(athlete, timezone.now(), cutoff):
            if ride.pk not in listed:
                listed.add(ride.pk)
                refresh.append((ride, refresh_interval_result))
        # Then outdoor rides not yet scanned for climbs.
        climbs = rides_lacking_climbs(athlete, cutoff)
        climbs_waiting = climbs.count()
        self.stdout.write(f'{waiting} rides to analyse, {len(refresh)} rides to refresh zones, decoupling, repeatability or '
                          'interval results for and '
                          f'{climbs_waiting} rides to scan for climbs; '
                          f'this run does up to {min(limit, waiting + len(refresh) + climbs_waiting)}.')
        work = [(ride, analyse_ride) for ride in queue[:limit]]
        work += refresh[:limit - len(work)]
        # Listed after the first two phases ran, so rides they analyse are scanned in the same run.
        climb_slots = limit - len(work)
        counts = Counter()
        climb_counts = Counter()
        stopped = None
        failures = 0
        oldest_failed = None
        def steps():
            yield from work
            if climb_slots > 0:
                for ride in rides_lacking_climbs(athlete, cutoff)[:climb_slots]:
                    yield ride, scan_climbs

        for index, (ride, step) in enumerate(steps()):
            if index and interval:
                time.sleep(interval)
            try:
                outcome = step(ride)
            except BackfillStopped as exc:
                stopped = str(exc)
                break
            (climb_counts if step is scan_climbs else counts)[outcome] += 1
            if outcome == 'failed':
                oldest_failed = ride.started_at
            failures = failures + 1 if outcome == 'failed' else 0
            if failures >= MAX_FAILURES_IN_A_ROW:
                stopped = f'Strava failed on {failures} rides in a row.'
                break
            done = sum(counts.values()) + sum(climb_counts.values())
            if done % 25 == 0:
                self.stdout.write(f'{done} done, back to {ride.started_at:%Y-%m-%d}.')

        summary = ', '.join(f'{counts[key]} {key.replace("_", " ")}' for key in
                            ('analysed', 'refreshed', 'no_data', 'unavailable', 'denied', 'failed', 'skipped') if counts[key])
        left = unanalysed_rides(athlete).count()
        now = timezone.now()
        refresh_left = len({ride.pk for ride in rides_lacking_zone_records(athlete, now)}
                           | {ride.pk for ride in rides_lacking_season_zones(athlete, now)}
                           | set(rides_lacking_decoupling(athlete, now).values_list('pk', flat=True))
                           | set(rides_lacking_power_at_heart_rate(athlete, now).values_list('pk', flat=True))
                           | set(rides_lacking_conditions(athlete, now).values_list('pk', flat=True))
                           | {ride.pk for ride in rides_lacking_repeatability(athlete, now)}
                           | {ride.pk for ride in rides_lacking_interval_results(athlete, now)})
        climb_summary = ', '.join(f'{climb_counts[key]} {key}' for key in
                                  ('scanned', 'unavailable', 'denied', 'failed', 'skipped') if climb_counts[key])
        self.stdout.write(f'Done: {summary or "nothing to analyse"}. {left} left to analyse and '
                          f'{refresh_left} rides left to refresh.')
        self.stdout.write(f'Climbs: {climb_summary or "no rides scanned"}. '
                          f'{rides_lacking_climbs(athlete).count()} rides left to scan for climbs.')
        if stopped:
            self.stdout.write(f'Stopped early: {stopped} Run the command again later to continue.')
        if oldest_failed:
            self.stdout.write(f'Failed rides stay queued. If Strava keeps failing on them, go on past them '
                              f'with --before {oldest_failed:%Y-%m-%d}.')
