from datetime import datetime, timedelta, timezone as dt_timezone
from io import StringIO
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase
from django.utils import timezone

from training.management.commands.backfill_best_efforts import LOCK_KEY
from training.models import Activity, Athlete
from training.services.best_efforts import DENIED, UNAVAILABLE
from training.services.effort_backfill import ZONES_DENIED, ZONES_REFRESHED
from training.services.strava import StravaStreamError

STREAMS = {'time': {'data': [0, 5, 10, 15, 20]}, 'watts': {'data': [100, 200, 300, 400, 500]}}
NOW = timezone.now()


def run(**options):
    out = StringIO()
    call_command('backfill_best_efforts', email='rider@example.com', stdout=out, **options)
    return out.getvalue()


@patch('training.management.commands.backfill_best_efforts.time.sleep')
@patch('training.services.effort_backfill.get_activity_streams', return_value=STREAMS)
class BackfillBestEffortsTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('backfill-rider', email='rider@example.com')
        self.athlete = Athlete.objects.create(user=user, name='Rider', health_data_consent_at=NOW,
                                              strava_refresh_token='refresh')

    def ride(self, days_ago, strava_id, **fields):
        fields.setdefault('climbs_checked', True)   # the climb scan has its own tests (test_climbs)
        return Activity.objects.create(athlete=self.athlete, started_at=NOW - timedelta(days=days_ago),
                                       duration_seconds=3600, source='strava', strava_id=strava_id, **fields)

    def test_analyses_unanalysed_strava_rides_newest_first_and_resumes(self, streams, sleep):
        old, new = self.ride(900, 1), self.ride(10, 2)
        self.ride(5, 3, best_efforts={'power': {}})              # already analysed
        legacy = self.ride(600, 4, power_bests={'5s': 300})      # legacy power bests only: no cadence
        self.ride(7, 5, sport_type='Run')                        # not a ride
        Activity.objects.create(athlete=self.athlete, started_at=NOW, duration_seconds=60, source='fit')
        output = run(limit=1)
        self.assertEqual([call.args[1] for call in streams.call_args_list], [2])
        new.refresh_from_db()
        self.assertGreater(new.best_efforts['power']['5']['value'], 0)
        self.assertIn('Done: 1 analysed. 2 left to analyse and 1 rides left to refresh.', output)
        run()
        # Then the recent ride analysed before zone records (3) is refreshed once; fresh analyses aren't.
        self.assertEqual([call.args[1] for call in streams.call_args_list], [2, 4, 1, 3])
        for ride in (old, legacy):
            ride.refresh_from_db()
            self.assertIn('power', ride.best_efforts)
        self.assertEqual(legacy.power_bests, {'5s': 300})
        self.assertIn('nothing to analyse', run())

    def test_marks_rides_strava_no_longer_serves_or_refuses_and_skips_failures(self, streams, sleep):
        gone, refused, failed, empty = self.ride(1, 11), self.ride(2, 12), self.ride(3, 13), self.ride(4, 14)
        streams.side_effect = [
            StravaStreamError('gone', 422, unavailable=True),
            StravaStreamError('no access', 422, denied=True),
            StravaStreamError('network', 502),
            {'time': {'data': [5, 3]}, 'watts': {'data': [100, 200]}},   # timestamps unusable: nothing to measure
        ]
        output = run()
        for ride in (gone, refused, failed, empty):
            ride.refresh_from_db()
        self.assertEqual((gone.best_efforts, refused.best_efforts, failed.best_efforts, empty.best_efforts),
                         (UNAVAILABLE, DENIED, None, {ZONES_REFRESHED: True}))
        self.assertIn('Done: 1 no data, 1 unavailable, 1 denied, 1 failed. 1 left to analyse and 0 rides left to refresh.', output)
        # Even a single failure says how to move past it.
        self.assertIn(f'with --before {failed.started_at:%Y-%m-%d}', output)

    def test_stops_on_a_rate_limit_and_after_repeated_failures(self, streams, sleep):
        first, second = self.ride(1, 21), self.ride(2, 22)
        streams.side_effect = StravaStreamError('Strava is limiting requests.', 429)
        output = run()
        self.assertEqual(streams.call_count, 1)
        self.assertIn('Stopped early: Strava is limiting requests.', output)
        self.assertIsNone(Activity.objects.get(pk=first.pk).best_efforts)

        for strava_id in range(30, 37):
            self.ride(10 + strava_id, strava_id)
        streams.reset_mock()
        streams.side_effect = StravaStreamError('network', 502)
        output = run()
        self.assertEqual(streams.call_count, 5)
        # Newest first: rides 21 and 22, then 30, 31 and 32 (40 to 42 days ago).
        fifth = Activity.objects.get(strava_id=32)
        self.assertIn('Strava failed on 5 rides in a row.', output)
        self.assertIn(f'with --before {fifth.started_at:%Y-%m-%d}', output)

        # --before moves past the failing rides, which stay queued for a later run.
        streams.reset_mock()
        streams.side_effect = None
        streams.return_value = STREAMS
        run(before=fifth.started_at.date())
        self.assertEqual([call.args[1] for call in streams.call_args_list], [33, 34, 35, 36])
        self.assertIsNone(Activity.objects.get(strava_id=30).best_efforts)

    def test_rides_analysed_elsewhere_meanwhile_do_not_count_as_strava_failures(self, streams, sleep):
        rides = [self.ride(day, 80 + day) for day in range(1, 7)]

        def analysed_on_the_ride_page(athlete, strava_id, **kwargs):
            Activity.objects.filter(strava_id=strava_id).update(best_efforts={'power': {}})
            return STREAMS
        streams.side_effect = analysed_on_the_ride_page
        output = run()
        self.assertEqual(streams.call_count, len(rides))
        self.assertIn('Done: 6 skipped.', output)
        self.assertNotIn('Strava failed', output)

    def test_a_refusal_is_not_saved_when_strava_was_reconnected_meanwhile(self, streams, sleep):
        ride = self.ride(1, 41)

        def reconnect(*args, **kwargs):
            Athlete.objects.filter(pk=self.athlete.pk).update(strava_refresh_token='new-grant')
            raise StravaStreamError('no access', 422, denied=True)
        streams.side_effect = reconnect
        run(limit=1)
        ride.refresh_from_db()
        self.assertIsNone(ride.best_efforts)

    def test_consent_withdrawn_during_a_run_stops_it_before_the_next_fetch(self, streams, sleep):
        self.ride(1, 61), self.ride(2, 62)

        def withdraw(*args, **kwargs):
            Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=None)
            return STREAMS
        streams.side_effect = withdraw
        output = run()
        self.assertEqual(streams.call_count, 1)
        self.assertFalse(Activity.objects.filter(athlete=self.athlete, best_efforts__isnull=False).exists())
        self.assertIn('Stopped early: Training data consent is required', output)

    def test_needs_consent_and_a_strava_connection(self, streams, sleep):
        self.ride(1, 51)
        self.athlete.health_data_consent_at = None
        self.athlete.save(update_fields=['health_data_consent_at'])
        with self.assertRaisesMessage(CommandError, 'training data consent'):
            run()
        self.athlete.health_data_consent_at = NOW
        self.athlete.strava_refresh_token = ''
        self.athlete.save(update_fields=['health_data_consent_at', 'strava_refresh_token'])
        with self.assertRaisesMessage(CommandError, 'Connect Strava first.'):
            run()
        with self.assertRaisesMessage(CommandError, 'No athlete account uses nobody@example.com.'):
            call_command('backfill_best_efforts', email='nobody@example.com', stdout=StringIO())
        self.athlete.strava_refresh_token = 'refresh'
        self.athlete.save(update_fields=['strava_refresh_token'])
        for interval in ('nan', 'inf', '-1', '0', '8.9'):
            with self.assertRaisesMessage(CommandError, '--interval a number of seconds, 9 or more'):
                call_command('backfill_best_efforts', email='rider@example.com', interval=float(interval), stdout=StringIO())
        for limit in (0, 901):
            with self.assertRaisesMessage(CommandError, '--limit must be 1 to 900'):
                run(limit=limit)
        streams.assert_not_called()

    def test_paces_rides_and_runs_one_backfill_at_a_time(self, streams, sleep):
        self.ride(1, 91), self.ride(2, 92)
        run()
        sleep.assert_called_once_with(10)
        cache.add(LOCK_KEY, 'other-run', 60)
        with self.assertRaisesMessage(CommandError, 'Another backfill is running'):
            run()
        self.assertEqual(cache.get(LOCK_KEY), 'other-run')   # the refused run leaves the other run's lock
        cache.delete(LOCK_KEY)
        self.assertIn('nothing to analyse', run())   # the lock is released after a run

    def test_a_malformed_strava_answer_stays_queued(self, streams, sleep):
        ride = self.ride(1, 95)
        for answer in ('upstream error', None, {'message': 'upstream unavailable'}, [{'type': 'watts', 'data': []}]):
            streams.return_value = answer
            self.assertIn('Done: 1 failed.', run())
            ride.refresh_from_db()
            self.assertIsNone(ride.best_efforts)
        # An empty answer is a manual entry with nothing recorded: done, with no data.
        streams.return_value = []
        self.assertIn('Done: 1 no data.', run())

    def test_consent_withdrawn_and_given_again_during_a_fetch_saves_nothing(self, streams, sleep):
        ride = self.ride(1, 71)

        def renew(*args, **kwargs):
            Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=NOW + timedelta(minutes=1))
            return STREAMS
        streams.side_effect = renew
        self.assertIn('Stopped early: Training data consent', run())
        ride.refresh_from_db()
        self.assertIsNone(ride.best_efforts)


@patch('training.management.commands.backfill_best_efforts.time.sleep')
@patch('training.services.effort_backfill.get_activity_streams')
class ZoneRefreshTests(TestCase):
    """Recent analysed rides without zone records are fetched once more for them; saved efforts stay."""

    def setUp(self):
        user = get_user_model().objects.create_user('refresh-rider', email='rider@example.com')
        self.athlete = Athlete.objects.create(user=user, name='Rider', health_data_consent_at=NOW, ftp=200,
                                              performance_data_confirmed=True, strava_refresh_token='refresh',
                                              training_zones={'hr_zones': [[100, 139], [140, -1]]})

    def ride(self, days_ago, strava_id, efforts):
        return Activity.objects.create(athlete=self.athlete, started_at=NOW - timedelta(days=days_ago), duration_seconds=3600,
                                       source='strava', strava_id=strava_id, best_efforts=efforts, climbs_checked=True)

    def test_adds_zone_records_to_recent_analysed_rides_and_keeps_their_efforts(self, streams, sleep):
        streams.return_value = {'time': {'data': [0, 2, 4]}, 'watts': {'data': [150, 150, 150]},
                                'heartrate': {'data': [145, 145, 145]}}
        saved = {'power': {'5': {'value': 999, 'offset_seconds': 0}}, 'after_kj': {}}
        recent = self.ride(10, 1, saved)
        # Each with its repeatability and conditions, which the same refresh fills in (tested on their own).
        self.ride(200, 2, {'power': {}, 'repeatability': {}, 'ride_conditions': {}})  # older than 24 weeks
        self.ride(5, 3, UNAVAILABLE)                           # Strava no longer has it
        done = self.ride(6, 4, {'power': {}, 'repeatability': {}, 'ride_conditions': {}, ZONES_REFRESHED: True})
        self.ride(7, 5, {'power': {}, 'repeatability': {}, 'ride_conditions': {},
                         'power_zones': {'ftp': 250.0, 'seconds': [1, 0, 0, 0, 0, 0]}})   # analysed since
        output = run()
        self.assertEqual([call.args[1] for call in streams.call_args_list], [1])
        recent.refresh_from_db()
        self.assertEqual(recent.best_efforts['power'], saved['power'])          # efforts untouched
        self.assertEqual(recent.best_efforts['power_zones'], {'ftp': 200.0, 'seconds': [0, 0, 4.0, 0, 0, 0]})   # 150 W is 75% of 200 W: tempo
        self.assertEqual(recent.best_efforts['heart_rate_zones']['seconds'], [0, 4.0])
        self.assertTrue(recent.best_efforts[ZONES_REFRESHED])
        self.assertIn('1 refreshed', output)
        self.assertIn('0 rides left to refresh', output)
        self.assertIn('nothing to analyse', run())                             # not fetched again
        self.assertEqual(streams.call_count, 1)

    def test_a_ride_with_nothing_to_zone_is_still_marked(self, streams, sleep):
        streams.return_value = {'time': {'data': [0, 2, 4]}, 'cadence': {'data': [90, 90, 90]}}
        ride = self.ride(3, 7, {'cadence': {}})
        self.assertIn('1 no data', run())
        ride.refresh_from_db()
        # No power, so no decoupling or watts at each heart rate to work out: marked, so the ride isn't fetched again for it.
        self.assertEqual(ride.best_efforts, {'cadence': {}, 'decoupling_unavailable': True,
                                             'power_at_heart_rate_unavailable': True, ZONES_REFRESHED: True})

    def test_a_newer_save_or_a_reconnection_during_the_fetch_is_left_alone(self, streams, sleep):
        from training.services.effort_backfill import refresh_zone_records
        newer = {'power': {}, 'power_zones': {'ftp': 200.0, 'seconds': [60.0, 0, 0, 0, 0, 0]}, ZONES_REFRESHED: True}
        ride = self.ride(3, 8, {'power': {}})

        def save_meanwhile(*args, **kwargs):
            Activity.objects.filter(pk=ride.pk).update(best_efforts=newer)
            return {'time': {'data': [0, 2, 4]}, 'watts': {'data': [300, 300, 300]}}
        streams.side_effect = save_meanwhile
        self.assertEqual(refresh_zone_records(ride), 'skipped')
        ride.refresh_from_db()
        self.assertEqual(ride.best_efforts, newer)

        other = self.ride(4, 9, {'power': {}})

        def reconnect_meanwhile(*args, **kwargs):
            Athlete.objects.filter(pk=self.athlete.pk).update(strava_refresh_token='new-grant')
            raise StravaStreamError('no access', 422, denied=True)
        streams.side_effect = reconnect_meanwhile
        self.assertEqual(refresh_zone_records(other), 'skipped')
        other.refresh_from_db()
        self.assertNotIn(ZONES_REFRESHED, other.best_efforts)

    def test_a_refused_refresh_is_tried_again_after_reconnecting_and_before_limits_it(self, streams, sleep):
        from training.services.effort_backfill import rides_lacking_zone_records
        ride = self.ride(3, 10, {'power': {}})
        older = self.ride(20, 11, {'power': {}})
        streams.side_effect = StravaStreamError('no access', 422, denied=True)
        run(before=(NOW - timedelta(days=10)).date())       # only rides before that day
        ride.refresh_from_db()
        older.refresh_from_db()
        self.assertNotIn(ZONES_DENIED, ride.best_efforts)
        self.assertTrue(older.best_efforts[ZONES_DENIED])
        self.assertEqual([r.pk for r in rides_lacking_zone_records(self.athlete, timezone.now())], [ride.pk])


@patch('training.management.commands.backfill_best_efforts.time.sleep')
@patch('training.services.effort_backfill.get_activity_streams')
class SeasonZoneBackfillTests(TestCase):
    """Last season's rides that only lack power zones to count towards Efficiency Factor are fetched once for them."""
    TODAY = datetime(2026, 12, 25, 12, tzinfo=dt_timezone.utc)
    # With a repeatability result, so only the zones are missing.
    EFFORTS = {'power': {'5': {'value': 200, 'offset_seconds': 0}}, 'repeatability': {}}

    def setUp(self):
        user = get_user_model().objects.create_user('season-rider', email='rider@example.com')
        self.athlete = Athlete.objects.create(user=user, name='Rider', health_data_consent_at=NOW, ftp=200,
                                              performance_data_confirmed=True, strava_refresh_token='refresh')

    def ride(self, day, strava_id, efforts=None, **fields):
        fields = {'duration_seconds': 3600, 'avg_power': 130, 'normalized_power': 135, 'avg_hr': 135,
                  'avg_power_source': 'measured', **fields}
        return Activity.objects.create(
            athlete=self.athlete, started_at=datetime.fromisoformat(f'{day}T12:00:00+00:00'), source='strava',
            strava_id=strava_id, climbs_checked=True, best_efforts={**self.EFFORTS, **(efforts or {})}, **fields)

    def lacking(self, before=None):
        from training.services.effort_backfill import rides_lacking_season_zones
        return [ride.strava_id for ride in rides_lacking_season_zones(self.athlete, self.TODAY, before)]

    def test_lists_only_rides_that_zones_could_make_count(self, streams, sleep):
        self.ride('2025-08-10', 1)
        self.ride('2025-03-23', 2)
        self.ride('2024-12-05', 3)                              # in the 28 days before last season's first week
        self.ride('2024-11-20', 4)                              # before them
        self.ride('2026-12-01', 5)                              # recent: the zone refresh has it
        self.ride('2025-08-11', 6, normalized_power=160)        # uneven
        self.ride('2025-08-12', 7, avg_power=180, normalized_power=185)   # too hard
        self.ride('2025-08-13', 8, avg_power=90, normalized_power=95)     # too easy
        self.ride('2025-08-14', 9, duration_seconds=1800)       # too short
        self.ride('2025-08-15', 10, avg_hr=None)
        self.ride('2025-08-16', 11, avg_power_source='estimated')
        self.ride('2025-08-17', 12, {'power_zones': {'ftp': 200, 'seconds': [0, 9, 0, 0, 0, 0]}})
        for number, marker in enumerate((ZONES_REFRESHED, ZONES_DENIED, 'corrected_sensors', 'sensor_refresh_pending')):
            self.ride('2025-08-18', 20 + number, {marker: True})
        self.assertEqual(self.lacking(), [1, 2, 3])
        self.assertEqual(self.lacking(datetime(2025, 5, 1, tzinfo=dt_timezone.utc)), [2, 3])
        Athlete.objects.filter(pk=self.athlete.pk).update(performance_data_confirmed=False)
        self.athlete.refresh_from_db()
        self.assertEqual(self.lacking(), [])                    # no FTP to zone against

    def test_the_backfill_fetches_one_once_and_it_then_counts(self, streams, sleep):
        from training.services.aerobic_progress import steady_reason
        streams.return_value = {'time': {'data': [0, 2, 4]}, 'watts': {'data': [130, 130, 130]},
                                'heartrate': {'data': [135, 135, 135]}}
        ride = self.ride('2025-08-10', 1)
        with patch('django.utils.timezone.now', return_value=self.TODAY):
            self.assertIn('1 refreshed', run())
            self.assertIn('nothing to analyse', run())
        self.assertEqual([call.args[1] for call in streams.call_args_list], [1])
        ride.refresh_from_db()
        self.assertEqual(ride.best_efforts['power'], self.EFFORTS['power'])
        self.assertIsNone(steady_reason(ride.duration_seconds, ride.avg_power, ride.normalized_power, ride.avg_hr,
                                        ride.avg_power_source, ride.best_efforts))


@patch('training.management.commands.backfill_best_efforts.time.sleep')
@patch('training.services.effort_backfill.get_activity_streams')
class DecouplingBackfillTests(TestCase):
    """Rides from the last year analysed before decoupling was saved are fetched once more for it (and any missing
    zone records); their efforts stay."""

    def setUp(self):
        user = get_user_model().objects.create_user('decoupling-rider', email='rider@example.com')
        self.athlete = Athlete.objects.create(user=user, name='Rider', health_data_consent_at=NOW, ftp=250,
                                              performance_data_confirmed=True, strava_refresh_token='refresh')

    def ride(self, days_ago, strava_id, efforts, **fields):
        fields = {'duration_seconds': 4200, 'avg_hr': 140, 'avg_power': 200, 'normalized_power': 205, **fields}
        # The 90-day zone refresh has its own tests above, the repeatability refresh in test_repeatability
        # watts at each heart rate in test_power_at_heart_rate and conditions in test_ride_conditions.
        efforts = {'repeatability': {}, 'power_at_heart_rate': {}, 'ride_conditions': {}, **efforts, ZONES_REFRESHED: True}
        return Activity.objects.create(athlete=self.athlete, started_at=NOW - timedelta(days=days_ago), source='strava',
                                       strava_id=strava_id, best_efforts=efforts, climbs_checked=True, **fields)

    def test_works_out_decoupling_once_for_older_steady_candidates(self, streams, sleep):
        from training.services.effort_backfill import rides_lacking_decoupling
        seconds = list(range(0, 4201))
        streams.return_value = {'time': {'data': seconds}, 'watts': {'data': [200] * len(seconds)},
                                'heartrate': {'data': [140 if t < 2400 else 150 for t in seconds]}}
        saved = {'power': {'5': {'value': 999, 'offset_seconds': 0}}}
        old = self.ride(200, 1, saved)
        self.ride(400, 2, {'power': {}})                                          # older than a year
        self.ride(30, 3, {'power': {}}, duration_seconds=1800)                    # too short to be a steady ride
        self.ride(31, 4, {'power': {}}, avg_hr=None)                              # no heart rate
        self.ride(32, 5, {'power': {}, 'aerobic_decoupling': None})               # already worked out
        self.ride(33, 6, {'power': {}, 'corrected_sensors': ['power']})           # from its corrected analysis instead
        self.ride(34, 7, {'cadence': {}})                                         # no power
        self.ride(35, 8, {'power': {}}, avg_power_source='estimated')
        self.assertEqual([ride.pk for ride in rides_lacking_decoupling(self.athlete, timezone.now())], [old.pk])
        output = run()
        self.assertEqual([call.args[1] for call in streams.call_args_list], [1])
        old.refresh_from_db()
        self.assertEqual(old.best_efforts['power'], saved['power'])               # efforts untouched
        self.assertEqual(old.best_efforts['aerobic_decoupling']['percent'], 6.7)
        self.assertEqual(old.best_efforts['power_zones']['ftp'], 250)             # its missing zone record too
        self.assertIn('1 refreshed', output)
        self.assertIn('0 rides left to refresh', output)
        run()
        self.assertEqual(streams.call_count, 1)                                   # not fetched again

    def test_a_ride_strava_no_longer_serves_is_marked_unavailable_not_as_having_no_steady_hour(self, streams, sleep):
        streams.side_effect = StravaStreamError('gone', 422, unavailable=True)
        ride = self.ride(100, 9, {'power': {}})
        self.assertIn('1 unavailable', run())
        ride.refresh_from_db()
        self.assertNotIn('aerobic_decoupling', ride.best_efforts)
        self.assertTrue(ride.best_efforts['decoupling_unavailable'])
        run()
        self.assertEqual(streams.call_count, 1)                                   # not fetched again

    def test_the_zone_refresh_never_replaces_a_saved_decoupling(self, streams, sleep):
        from training.services.effort_backfill import refresh_zone_records
        streams.return_value = {'time': {'data': [0, 2, 4]}, 'watts': {'data': [150, 150, 150]},
                                'heartrate': {'data': [140, 140, 140]}}
        saved = {'percent': 3.1, 'start_seconds': 600, 'duration_seconds': 3600, 'first_hr': 140, 'second_hr': 144}
        ride = self.ride(10, 10, {'power': {}, 'aerobic_decoupling': saved})
        refresh_zone_records(ride)
        ride.refresh_from_db()
        self.assertEqual(ride.best_efforts['aerobic_decoupling'], saved)

