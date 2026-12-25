"""Interval results are worked out when a ride is analysed (the analysis queue, the backfill, a manual workout match),
from the same streams and with the same comparison as the ride page, and Lab charts them over the season."""
from datetime import timedelta
from io import StringIO
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.management import call_command
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete, QueuedStravaRide, Workout
from training.services import analysis_queue, interval_results
from training.services.effort_backfill import ZONES_DENIED, analyse_ride, rides_lacking_interval_results
from training.services.strava import StravaStreamError
from training.tests.test_interval_analysis import step

NOW = timezone.now()
SECONDS = list(range(0, 300))
# Two minutes easy, then three at 250 W: 20 seconds of it under the 240-260 W target. The recording ends a second
# before the workout, so 299 seconds are compared.
STREAMS = {'time': {'data': SECONDS},
           'watts': {'data': [120 if second < 120 else (230 if second < 140 else 250) for second in SECONDS]},
           'heartrate': {'data': [140] * len(SECONDS)}, 'moving': {'data': [True] * len(SECONDS)}}
STRUCTURE = {'version': 1, 'steps': [step('warmup', 120, type='power_watts', low=100, high=140),
                                     step('work', 180, type='power_watts', low=240, high=260)]}


def backfill():
    out = StringIO()
    call_command('backfill_best_efforts', email='rider@example.com', stdout=out)
    return out.getvalue()


@patch('training.management.commands.backfill_best_efforts.time.sleep')
@patch('training.services.effort_backfill.get_activity_streams', return_value=STREAMS)
class IntervalResultsAtAnalysisTests(TestCase):
    def setUp(self):
        cache.clear()
        user = get_user_model().objects.create_user('interval-rider', email='rider@example.com')
        self.client.force_login(user)
        self.athlete = Athlete.objects.create(user=user, name='Rider', health_data_consent_at=NOW, ftp=250,
                                              performance_data_confirmed=True, strava_refresh_token='refresh',
                                              strava_athlete_id=77)

    def ride(self, strava_id, days_ago=2, **fields):
        fields.setdefault('climbs_checked', True)   # climb scans have their own tests
        return Activity.objects.create(athlete=self.athlete, started_at=NOW - timedelta(days=days_ago), duration_seconds=300,
                                       source='strava', strava_id=strava_id, avg_power_source='measured', **fields)

    def workout(self, ride, **fields):
        fields.setdefault('structure', STRUCTURE)
        return Workout.objects.create(athlete=self.athlete, completed_activity=ride, scheduled_date=ride.started_at.date(),
                                      name='Threshold', workout_type='Threshold', duration_minutes=5, target_intensity=.95,
                                      status='completed', **fields)

    def test_analysis_saves_the_result_from_its_own_fetch_as_the_ride_page_would(self, streams, sleep):
        ride = self.ride(1)
        workout = self.workout(ride)
        self.assertEqual(analyse_ride(ride), 'analysed')
        self.assertEqual(streams.call_count, 1)
        workout.refresh_from_db()
        saved = workout.interval_result
        self.assertEqual((saved['within_seconds'], saved['targeted_seconds'], saved['metric']), (279, 299, 'power'))
        self.assertEqual(interval_results.held_work_target(workout)[1]['below_seconds'], 20)
        # The ride page's own analysis of the same recording saves the same result.
        Workout.objects.filter(pk=workout.pk).update(interval_result=None)
        with patch('training.services.interval_analysis.get_activity_streams', return_value=STREAMS):
            response = self.client.post(f'/api/activities/{ride.pk}/timeline/', {'source': 'strava'})
        self.assertEqual(response.status_code, 200, response.content)
        workout.refresh_from_db()
        ignore = ('started_at',)
        self.assertEqual({k: v for k, v in workout.interval_result.items() if k not in ignore},
                         {k: v for k, v in saved.items() if k not in ignore})

    def test_backfill_fills_older_matched_rides_once_and_keeps_the_riders_start(self, streams, sleep):
        older = self.ride(2, days_ago=30, best_efforts={'power': {}, 'zones_refreshed': True, 'aerobic_decoupling': None,
                                                         'repeatability': {'cp_watts': 300}, 'ride_conditions': {}})
        workout = self.workout(older)
        unstructured = self.ride(3, days_ago=31, best_efforts=dict(older.best_efforts))
        self.workout(unstructured, structure=None)
        self.ride(4, days_ago=400, best_efforts=dict(older.best_efforts))   # outside the season
        self.assertEqual([ride.pk for ride in rides_lacking_interval_results(self.athlete, timezone.now())], [older.pk])
        output = backfill()
        self.assertIn('1 refreshed', output)
        self.assertEqual([call.args[1] for call in streams.call_args_list], [2])
        workout.refresh_from_db()
        self.assertTrue(interval_results.up_to_date(workout))
        self.assertIn('nothing to analyse', backfill())
        self.assertEqual(streams.call_count, 1)

        # A start the rider set on the ride page is never replaced while the result is up to date...
        Workout.objects.filter(pk=workout.pk).update(interval_result={**workout.interval_result, 'start_seconds': 5,
                                                                      'start_source': 'manual'})
        backfill()
        self.assertEqual(streams.call_count, 1)
        # ...and is kept when its inputs change (here the workout's targets), as is one saved before starts were
        # labelled, which only the ride page saved.
        workout.refresh_from_db()
        legacy = {key: value for key, value in workout.interval_result.items() if key != 'start_source'}
        Workout.objects.filter(pk=workout.pk).update(interval_result=legacy)
        changed = {'version': 1, 'steps': [STRUCTURE['steps'][0], step('work', 180, type='power_watts', low=230, high=270)]}
        Workout.objects.filter(pk=workout.pk).update(structure=changed)
        workout.refresh_from_db()
        self.assertFalse(interval_results.up_to_date(workout))
        backfill()
        self.assertEqual(streams.call_count, 2)
        workout.refresh_from_db()
        self.assertEqual((workout.interval_result['start_seconds'], workout.interval_result['start_source']), (5, 'manual'))
        self.assertTrue(interval_results.up_to_date(workout))

    def test_a_ride_strava_no_longer_has_or_refused_is_not_fetched_again(self, streams, sleep):
        gone = self.ride(5, best_efforts={'power': {}, 'zones_refreshed': True, 'aerobic_decoupling': None,
                                          'repeatability': {'cp_watts': 300}, 'ride_conditions': {}})
        gone_workout = self.workout(gone)
        refused = self.ride(6, days_ago=3, best_efforts=dict(gone.best_efforts))
        self.workout(refused)

        def answer(athlete, strava_id, **kwargs):
            if strava_id == 5:
                raise StravaStreamError('gone', 404, unavailable=True)
            raise StravaStreamError('no access', 422, denied=True)
        streams.side_effect = answer
        output = backfill()
        self.assertIn('1 no data', output)
        self.assertIn('1 denied', output)
        gone_workout.refresh_from_db()
        self.assertNotIn('targeted_seconds', gone_workout.interval_result)
        self.assertTrue(interval_results.up_to_date(gone_workout))
        refused.refresh_from_db()
        self.assertTrue(refused.best_efforts[ZONES_DENIED])
        backfill()
        self.assertEqual(streams.call_count, 2)

    def test_a_manual_match_queues_the_ride_and_the_queue_works_it_out(self, streams, sleep):
        ride = self.ride(7, best_efforts={'power': {}, 'zones_refreshed': True})
        workout = Workout.objects.create(athlete=self.athlete, scheduled_date=ride.started_at.date(), name='Threshold',
                                         workout_type='Threshold', duration_minutes=5, structure=STRUCTURE)
        with self.captureOnCommitCallbacks(execute=True):
            response = self.client.put(f'/api/activities/{ride.pk}/workout-match/', {'workout_id': workout.pk},
                                       content_type='application/json')
        self.assertEqual(response.status_code, 200, response.content)
        job = QueuedStravaRide.objects.get(strava_id=7)
        self.assertEqual(analysis_queue.analyse_queued(analysis_queue.claim(timezone.now()), {}, timezone.now()), 'analysed')
        self.assertFalse(QueuedStravaRide.objects.filter(pk=job.pk).exists())
        self.assertEqual(streams.call_count, 1)
        workout.refresh_from_db()
        self.assertEqual(workout.interval_result['within_seconds'], 279)


class IntervalExecutionSeasonTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('season-rider')
        self.client.force_login(user)
        self.athlete = Athlete.objects.create(user=user, name='Rider', health_data_consent_at=NOW)
        self.url = '/api/performance/interval-execution/'

    def key_session(self, days_ago, within, name='Threshold', intensity=.95, structure=STRUCTURE, **ride_fields):
        ride_fields = {'source': 'strava', 'strava_id': days_ago, 'avg_power_source': 'measured', **ride_fields}
        ride = Activity.objects.create(athlete=self.athlete, name=f'{name} ride', started_at=NOW - timedelta(days=days_ago),
                                       duration_seconds=3600, source_file_sha256=f'{days_ago:064d}', **ride_fields)
        workout = Workout.objects.create(athlete=self.athlete, completed_activity=ride, scheduled_date=ride.started_at.date(),
                                         name=name, workout_type='Threshold', duration_minutes=60,
                                         target_intensity=intensity, structure=structure)
        if within == 'no time':
            interval_results.save(workout, ride, [], 'strava', 0, NOW, NOW)
        elif within is not None:
            intervals = [{'step': {'kind': 'work', 'duration': {'seconds': 600}}, 'target_bands': {'power': {}},
                          'target_time': {'power': {'below_seconds': 600 - within, 'within_seconds': within,
                                                    'above_seconds': 0}}}]
            interval_results.save(workout, ride, intervals, 'strava', 0, NOW, NOW)
        return ride

    def test_the_season_trend_of_time_in_target_on_key_sessions(self):
        earlier = self.key_session(100, 300)
        recent = self.key_session(10, 540)
        self.key_session(12, 600, name='Endurance', intensity=.6)     # not a key session
        self.key_session(14, None)                                     # waiting for analysis
        self.key_session(16, 'no time')                                # analysed, nothing against a target
        self.key_session(18, None, structure=None)                     # no timed steps to compare
        self.key_session(20, None, source='fit', strava_id=None)       # a FIT ride whose file wasn't kept
        self.key_session(500, 600)                                     # before the season
        data = self.client.get(self.url).json()
        self.assertEqual([(ride['id'], ride['within_pct']) for ride in data['rides']], [(earlier.pk, 50), (recent.pk, 90)])
        self.assertEqual(data['rides'][1]['workout'], 'Threshold')
        self.assertEqual(data['recent'], {'rides': 1, 'within_pct': 90})
        self.assertEqual(data['earlier'], {'rides': 1, 'within_pct': 50})
        self.assertEqual(data['left_out'], {'waiting': 1, 'no_usable_time': 1, 'needs_file': 1})
        self.assertEqual((data['rules']['days'], data['rules']['recent_days'], data['rules']['confirmed']), (365, 42, False))

    def test_needs_training_data_consent(self):
        Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=None)
        self.assertEqual(self.client.get(self.url).status_code, 403)


class KeptStartTests(TestCase):
    """A start saved on the ride page survives a refresh with nothing to read, and a recording that now ends before it
    doesn't stop a corrected-sensor refresh."""

    def setUp(self):
        user = get_user_model().objects.create_user('start-rider')
        self.athlete = Athlete.objects.create(user=user, name='Rider', health_data_consent_at=NOW, ftp=250,
                                              performance_data_confirmed=True)
        self.ride = Activity.objects.create(athlete=self.athlete, started_at=NOW - timedelta(days=2), duration_seconds=300,
                                            source='strava', strava_id=90, avg_power_source='measured')
        self.workout = Workout.objects.create(athlete=self.athlete, completed_activity=self.ride, name='Threshold',
                                              scheduled_date=self.ride.started_at.date(), workout_type='Threshold',
                                              duration_minutes=5, structure=STRUCTURE)
        Workout.objects.filter(pk=self.workout.pk).update(interval_result={
            'ride_id': self.ride.pk, 'started_at': (NOW - timedelta(days=1)).isoformat(), 'start_seconds': 400,
            'start_source': 'manual'})
        self.workout.refresh_from_db()

    def test_no_recording_keeps_the_riders_start(self):
        self.assertTrue(interval_results.refresh(self.ride, NOW, NOW, streams=[]))
        self.workout.refresh_from_db()
        self.assertEqual((self.workout.interval_result['start_seconds'], self.workout.interval_result['start_source']),
                         (400, 'manual'))

    @patch('training.services.interval_analysis.get_activity_streams', return_value=STREAMS)
    def test_a_start_past_the_recording_end_falls_back_in_a_corrected_refresh(self, streams):
        from training.services.correction_refresh import refresh_corrected_strava
        refresh_corrected_strava(self.ride)   # the 300-second recording ends before the saved start: no error
        self.assertEqual(streams.call_count, 2)
