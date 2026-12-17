from datetime import timedelta
from unittest.mock import patch
from urllib.parse import parse_qs, urlparse

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, SimpleTestCase, override_settings
from django.utils import timezone

from training.models import Activity, Athlete
from training.services.best_efforts import calculate_efforts, merge_efforts, strava_efforts
from training.services.strava import StravaStreamError
from training.tests.test_interval_analysis import START, recording


class BestEffortCalculationTests(SimpleTestCase):
    def test_decoupling_is_saved_with_the_efforts_when_power_and_heart_rate_were_recorded(self):
        seconds = range(0, 4201)
        rows = [(t, 200, 90, t * 8, 140 if t < 2400 else 150) for t in seconds]
        self.assertEqual(calculate_efforts(rows)['aerobic_decoupling'],
                         {'percent': 6.7, 'start_seconds': 600, 'duration_seconds': 3600, 'first_hr': 140, 'second_hr': 150})
        # Worked out with no steady hour: saved as none, so it isn't worked out again.
        short = calculate_efforts(rows[:1800])
        self.assertIn('aerobic_decoupling', short)
        self.assertIsNone(short['aerobic_decoupling'])
        # Without heart rate, or without power, there's nothing to measure.
        self.assertNotIn('aerobic_decoupling', calculate_efforts([row[:4] for row in rows]))
        self.assertNotIn('aerobic_decoupling', calculate_efforts([(*row[:4], None) for row in rows]))   # strap not worn
        self.assertNotIn('aerobic_decoupling', calculate_efforts([(*row[:4], 0) for row in rows]))
        self.assertNotIn('aerobic_decoupling', calculate_efforts([(t, None, 90, t * 8, 140) for t in seconds]))
        # A new analysis replaces the saved decoupling; one without it keeps it.
        saved = {'power': {}, 'aerobic_decoupling': {'percent': 3.0}}
        self.assertEqual(merge_efforts(saved, {'aerobic_decoupling': None})['aerobic_decoupling'], None)
        self.assertEqual(merge_efforts(saved, {'power': {}})['aerobic_decoupling'], {'percent': 3.0})

    def test_rolling_windows_use_time_and_linear_distance(self):
        rows = [(0, 0, 65, 0), (2, 300, 95, 10), (5, 200, 70, 40),
                (8, 0, 60, 70), (12, 100, 80, 90), (15, 100, 80, 120)]
        result = calculate_efforts(rows)
        self.assertEqual(result['power']['5'], {'value': 260, 'offset_seconds': 2})
        self.assertEqual(result['cadence']['5']['value'], 85)
        self.assertEqual(result['distance']['15'], {'value': 120, 'offset_seconds': 0})
        self.assertNotIn('30', result['power'])

    def test_pauses_missing_samples_and_distance_resets_split_windows(self):
        streams = {
            'time': {'data': [0, 4, 7, 10, 13, 16, 20, 23, 26, 36, 40]},
            'watts': {'data': [300, 400, 200, 250, 250, None, 0, 0, 50, 500, 100]},
            'moving': {'data': [True, False, True, True, True, True, True, True, True, True, True]},
            'cadence': {'data': [90]},  # Unaligned source metric.
            'distance': {'data': [0, 20, 30, 50, 65, 4, 32, 42, 62, 100, 120]},
        }
        result = strava_efforts(streams)
        self.assertEqual(result['power']['1']['value'], 500)
        self.assertEqual(result['power']['5']['value'], 250)
        self.assertNotIn('15', result['power'])
        self.assertNotIn('cadence', result)
        self.assertNotIn('distance', result)


class BestEffortApiTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('effort-rider')
        self.athlete = Athlete.objects.create(user=user, name='Rider', health_data_consent_at=timezone.now())
        self.client.force_login(user)
        self.ride = Activity.objects.create(athlete=self.athlete, name='Weekend ride', started_at=START,
                                            duration_seconds=600, strava_id=10, source='strava')
        self.url = f'/api/activities/{self.ride.pk}/best-efforts/'

    def compare(self):
        day = START.date()
        yesterday = day - timedelta(days=1)
        return self.client.get('/api/performance/trends/compare/', {
            'first_start': day, 'first_end': day, 'second_start': yesterday, 'second_end': yesterday,
        }).json()

    @patch('training.views.get_activity_streams')
    def test_strava_analysis_is_cached_and_available_in_period_comparison(self, streams):
        streams.return_value = {key: {'data': data} for key, data in {
            'time': [0, 5, 10, 15, 20], 'watts': [100, 200, 300, 400, 500],
            'cadence': [70, 80, 90, 100, 120], 'distance': [0, 20, 40, 60, 100],
        }.items()}
        self.assertEqual(self.compare()['first']['efforts']['next_ride_ids'], [self.ride.pk])
        self.assertEqual(self.client.post(self.url).json(), {'has_efforts': True, 'unavailable': False, 'denied': False})
        self.assertEqual(self.client.post(self.url).json(), {'has_efforts': True, 'unavailable': False, 'denied': False})
        streams.assert_called_once()
        self.assertNotIn('best_efforts', self.client.get(f'/api/activities/{self.ride.pk}/').json())
        efforts = self.compare()['first']['efforts']
        self.assertEqual((efforts['analyzed'], efforts['pending']), (1, 0))
        self.assertEqual(efforts['records']['power']['5']['value'], 400)
        self.assertEqual(efforts['records']['cadence']['5']['ride_name'], 'Weekend ride')
        self.assertEqual(efforts['records']['distance']['15']['value'], 80)

    @patch('training.views.get_activity_streams')
    def test_unavailable_rides_advance_the_queue_without_refetching(self, streams):
        older = Activity.objects.create(athlete=self.athlete, started_at=START - timedelta(minutes=30),
                                        duration_seconds=600, strava_id=11, source='strava')
        for failed_stream, analyzed in ((StravaStreamError('Ride was removed', 422, unavailable=True), 0), ({}, 1)):
            with self.subTest(failed_stream=failed_stream):
                Activity.objects.filter(pk=self.ride.pk).update(best_efforts=None)
                streams.reset_mock()
                if isinstance(failed_stream, Exception):
                    streams.side_effect = failed_stream
                else:
                    streams.side_effect = None
                    streams.return_value = failed_stream
                self.assertEqual(self.compare()['first']['efforts']['next_ride_ids'], [self.ride.pk, older.pk])
                expected = {'has_efforts': False, 'unavailable': not analyzed, 'denied': False}
                self.assertEqual(self.client.post(self.url).json(), expected)
                self.assertEqual(self.client.post(self.url).json(), expected)
                streams.assert_called_once()
                efforts = self.compare()['first']['efforts']
                self.assertEqual(efforts['next_ride_ids'], [older.pk])
                self.assertEqual(efforts['analyzed'], analyzed)  # A removed ride was never analyzed.

    OLD_EFFORTS = {'power': {'5': {'value': 640, 'offset_seconds': 0}, '600': {'value': 280, 'offset_seconds': 0}},
                   'cadence': {'5': {'value': 110, 'offset_seconds': 0}}}

    def saved(self):
        self.ride.refresh_from_db()
        return self.ride.best_efforts

    @patch('training.views.get_activity_streams')
    def test_efforts_saved_before_durability_are_merged_with_a_new_analysis(self, streams):
        Activity.objects.filter(pk=self.ride.pk).update(best_efforts=self.OLD_EFFORTS)
        efforts = self.compare()['first']['efforts']
        self.assertEqual((efforts['analyzed'], efforts['next_ride_ids']), (1, [self.ride.pk]))
        self.assertEqual(efforts['records']['power']['5']['value'], 640)  # still counts while queued

        # A rate limit keeps the records and the ride stays queued.
        streams.side_effect = StravaStreamError('Rate limited', 429)
        self.assertEqual(self.client.post(self.url).status_code, 429)
        self.assertEqual(self.saved(), self.OLD_EFFORTS)
        self.assertEqual(self.compare()['first']['efforts']['next_ride_ids'], [self.ride.pk])

        # A shorter, watts-only response keeps the longer and cadence records and adds durability.
        streams.side_effect = None
        streams.return_value = {'time': {'data': [0, 5, 10]}, 'watts': {'data': [700, 300, 300]}}
        self.assertTrue(self.client.post(self.url).json()['has_efforts'])
        saved = self.saved()
        self.assertEqual(saved['power']['5']['value'], 700)
        self.assertEqual(saved['power']['600']['value'], 280)
        self.assertEqual(saved['cadence'], self.OLD_EFFORTS['cadence'])
        self.assertEqual(saved['after_kj'], {})
        self.assertEqual(self.compare()['first']['efforts']['next_ride_ids'], [])

    @override_settings(STRAVA_CLIENT_ID='test', STRAVA_CLIENT_SECRET='test')
    @patch('training.views.sync_athlete_activities', return_value={'status': 'success'})
    @patch('training.views.exchange_code_for_token', return_value={
        'athlete_id': 123, 'access_token': 'new', 'refresh_token': 'refresh', 'expires_at': 1900000000})
    @patch('training.views.get_activity_streams', side_effect=StravaStreamError('No access', 422, denied=True))
    def test_a_refused_durability_backfill_leaves_the_queue_until_strava_is_reconnected(self, streams, exchange, sync):
        from training.services.effort_backfill import ZONES_DENIED
        refused_refresh = Activity.objects.create(athlete=self.ride.athlete, sport_type='Ride', started_at=self.ride.started_at - timedelta(days=400),
                                                  duration_seconds=60, source='strava', strava_id=987654,
                                                  best_efforts={'power': {}, ZONES_DENIED: True})
        Activity.objects.filter(pk=self.ride.pk).update(best_efforts=self.OLD_EFFORTS)
        self.assertEqual(self.client.post(self.url).json(), {'has_efforts': True, 'unavailable': False, 'denied': False})
        self.assertEqual({k: v for k, v in self.saved().items() if k != 'after_kj_denied'}, self.OLD_EFFORTS)
        efforts = self.compare()['first']['efforts']
        self.assertEqual((efforts['analyzed'], efforts['next_ride_ids']), (1, []))
        self.assertEqual(efforts['records']['power']['5']['value'], 640)

        state = parse_qs(urlparse(self.client.get('/api/strava/connect/').json()['auth_url']).query)['state'][0]
        self.assertEqual(self.client.get('/api/strava/callback/', {'state': state, 'code': 'ok'}).status_code, 302)
        self.assertEqual(self.saved(), self.OLD_EFFORTS)
        self.assertEqual(self.compare()['first']['efforts']['next_ride_ids'], [self.ride.pk])
        refused_refresh.refresh_from_db()
        self.assertEqual(refused_refresh.best_efforts, {'power': {}})   # a refused zone refresh is queued again

    @patch('training.views.get_activity_streams')
    def test_rides_that_can_never_gain_durability_leave_the_queue_with_their_records(self, streams):
        for response in (StravaStreamError('Ride was removed', 422, unavailable=True), {'time': {'data': [0, 5]}}):
            with self.subTest(response=str(response)):
                Activity.objects.filter(pk=self.ride.pk).update(best_efforts=self.OLD_EFFORTS)
                streams.reset_mock()
                streams.side_effect = response if isinstance(response, Exception) else None
                streams.return_value = response
                self.assertTrue(self.client.post(self.url).json()['has_efforts'])
                self.assertEqual({k: v for k, v in self.saved().items() if k != 'after_kj_unavailable'},
                                 self.OLD_EFFORTS)
                self.assertEqual(self.compare()['first']['efforts']['next_ride_ids'], [])
                self.client.post(self.url)
                streams.assert_called_once()

    @patch('training.views.get_activity_streams')
    def test_a_successful_analysis_supersedes_a_concurrent_no_durability_marker(self, streams):
        Activity.objects.filter(pk=self.ride.pk).update(best_efforts=self.OLD_EFFORTS)

        def other_request_marks_the_ride_first(*args, **kwargs):
            Activity.objects.filter(pk=self.ride.pk).update(
                best_efforts={**self.OLD_EFFORTS, 'after_kj_unavailable': True})
            return {'time': {'data': [0, 5, 10]}, 'watts': {'data': [700, 300, 300]}}

        streams.side_effect = other_request_marks_the_ride_first
        self.client.post(self.url)
        saved = self.saved()
        self.assertEqual(saved['after_kj'], {})
        self.assertEqual(saved['power']['5']['value'], 700)
        self.assertNotIn('after_kj_unavailable', saved)

    def test_rides_never_analysed_come_before_durability_backfills(self):
        older = Activity.objects.create(athlete=self.athlete, started_at=START - timedelta(minutes=30),
                                        duration_seconds=600, strava_id=11, source='strava',
                                        best_efforts=self.OLD_EFFORTS)
        Activity.objects.filter(pk=self.ride.pk).update(best_efforts=self.OLD_EFFORTS)
        newest = Activity.objects.create(athlete=self.athlete, started_at=START + timedelta(minutes=30),
                                         duration_seconds=600, strava_id=12, source='strava')
        ids = self.compare()['first']['efforts']['next_ride_ids']
        self.assertEqual(ids[0], newest.pk)
        self.assertEqual(set(ids[1:]), {self.ride.pk, older.pk})

    @patch('training.views.get_activity_streams', side_effect=StravaStreamError('No access', 422))
    def test_lost_strava_access_keeps_the_ride_pending(self, _):
        self.assertEqual(self.client.post(self.url).status_code, 422)
        self.ride.refresh_from_db()
        self.assertIsNone(self.ride.best_efforts)
        self.assertEqual(self.compare()['first']['efforts']['next_ride_ids'], [self.ride.pk])

    def test_fit_efforts_do_not_continue_through_a_timer_pause(self):
        # A 3 s stop is short enough to look continuous from the record timestamps alone.
        seconds = [*range(0, 11), *range(13, 31)]
        data = recording(*[(second, {'power': 300, 'cadence': 90}) for second in seconds], timer_stops=(10,),
                         timer_starts=(13,))
        self.ride.delete()
        result = self.client.post('/api/fit/upload/', {'file': SimpleUploadedFile('paused.fit', data)})
        self.assertEqual(result.status_code, 201, result.content)
        efforts = self.athlete.activities.get().best_efforts
        self.assertEqual(efforts['power']['15']['value'], 300)
        self.assertNotIn('30', efforts['power'])

    def test_records_written_while_the_timer_is_stopped_do_not_count(self):
        # The device keeps logging 1 s records at 900 W through a 30 s stop.
        rows = [(second, 900 if 10 <= second < 40 else 200, 90, None) for second in range(0, 60)]
        data = recording(*[(second, {'power': power, 'cadence': cadence}) for second, power, cadence, _ in rows],
                         timer_stops=(10,), timer_starts=(40,))
        self.ride.delete()
        result = self.client.post('/api/fit/upload/', {'file': SimpleUploadedFile('stopped.fit', data)})
        self.assertEqual(result.status_code, 201, result.content)
        power = self.athlete.activities.get().best_efforts['power']
        self.assertEqual(power['15']['value'], 200)

    def test_a_pause_on_a_reading_keeps_that_reading_as_the_effort_end(self):
        rows = [(second, 200, 90, second * 10) for second in range(0, 16)] + [(18, 200, 90, 160), (19, 200, 90, 170)]
        result = calculate_efforts(rows, pauses=[(15, 18)])
        self.assertEqual(result['distance']['15'], {'value': 150, 'offset_seconds': 0})
        self.assertEqual(result['power']['15']['value'], 200)
        self.assertNotIn('30', result['power'])

    @patch('training.views.get_activity_streams', side_effect=StravaStreamError('Gone', 422, unavailable=True))
    def test_removed_ride_reports_unavailable(self, _):
        expected = {'has_efforts': False, 'unavailable': True, 'denied': False}
        self.assertEqual(self.client.post(self.url).json(), expected)
        self.assertEqual(self.client.post(self.url).json(), expected)

    @override_settings(STRAVA_CLIENT_ID='test', STRAVA_CLIENT_SECRET='test')
    @patch('training.views.sync_athlete_activities', return_value={'status': 'success'})
    @patch('training.views.exchange_code_for_token', return_value={
        'athlete_id': 123, 'access_token': 'new', 'refresh_token': 'refresh', 'expires_at': 1900000000})
    @patch('training.views.get_activity_streams', side_effect=StravaStreamError('Refused', 422, denied=True))
    def test_refused_ride_leaves_the_queue_until_strava_is_reconnected(self, streams, exchange, sync):
        self.assertEqual(self.client.post(self.url).json(), {'has_efforts': False, 'unavailable': False, 'denied': True})
        efforts = self.compare()['first']['efforts']
        self.assertEqual((efforts['analyzed'], efforts['pending'], efforts['denied']), (0, 0, 1))
        state = parse_qs(urlparse(self.client.get('/api/strava/connect/').json()['auth_url']).query)['state'][0]
        self.assertEqual(self.client.get('/api/strava/callback/', {'state': state, 'code': 'ok'}).status_code, 302)
        self.assertEqual(self.compare()['first']['efforts']['next_ride_ids'], [self.ride.pk])

    @patch('training.views.get_activity_streams')
    def test_a_refusal_under_the_old_grant_is_not_saved_after_a_reconnect(self, streams):
        Athlete.objects.filter(pk=self.athlete.pk).update(strava_refresh_token='old')

        def reconnect_then_refuse(*_args, **_kwargs):
            Athlete.objects.filter(pk=self.athlete.pk).update(strava_refresh_token='new')
            raise StravaStreamError('Refused', 422, denied=True)

        streams.side_effect = reconnect_then_refuse
        self.assertTrue(self.client.post(self.url).json()['denied'])
        self.ride.refresh_from_db()
        self.assertIsNone(self.ride.best_efforts)

    def test_strava_reported_power_best_is_kept_when_samples_give_less(self):
        Activity.objects.filter(pk=self.ride.pk).update(
            power_bests={'5min': 280, '20min': 240},
            best_efforts={'power': {'300': {'value': 250, 'offset_seconds': 0}, '1200': {'value': 245, 'offset_seconds': 0}}},
        )
        power = self.compare()['first']['efforts']['records']['power']
        self.assertEqual(power['300']['value'], 280)
        self.assertEqual(power['1200']['value'], 245)

    @patch('training.views.get_activity_streams', side_effect=StravaStreamError('Slow down', 429))
    def test_provider_rate_limit_keeps_the_ride_pending(self, _):
        self.assertEqual(self.client.post(self.url).status_code, 429)
        self.ride.refresh_from_db()
        self.assertIsNone(self.ride.best_efforts)
        self.assertEqual(self.compare()['first']['efforts']['pending'], 1)

    @patch('training.views.get_activity_streams')
    def test_requires_ownership_and_consent_before_requesting_streams(self, streams):
        self.client.force_login(get_user_model().objects.create_user('other-rider'))
        self.assertEqual(self.client.post(self.url).status_code, 404)
        self.client.force_login(self.athlete.user)
        self.athlete.health_data_consent_at = None
        self.athlete.save(update_fields=['health_data_consent_at'])
        self.assertEqual(self.client.post(self.url).status_code, 403)
        self.assertEqual(self.compare()['first']['efforts']['next_ride_ids'], [])
        streams.assert_not_called()

    def test_fit_upload_calculates_efforts_and_can_enrich_an_exact_duplicate(self):
        data = recording(*[(second, {'power': 250, 'cadence': 90, 'distance': second * 5})
                           for second in range(0, 31)])
        self.ride.delete()
        result = self.client.post('/api/fit/upload/', {'file': SimpleUploadedFile('efforts.fit', data)})
        self.assertEqual(result.status_code, 201, result.content)
        ride = self.athlete.activities.get()
        self.assertEqual(ride.best_efforts['power']['30']['value'], 250)
        self.assertEqual(ride.best_efforts['distance']['30']['value'], 150)
        ride.best_efforts = None
        ride.save(update_fields=['best_efforts'])
        result = self.client.post('/api/fit/upload/', {'file': SimpleUploadedFile('efforts.fit', data)})
        self.assertEqual(result.json()['status'], 'duplicate')
        ride.refresh_from_db()
        self.assertEqual(ride.best_efforts['cadence']['30']['value'], 90)
        self.assertEqual(self.athlete.activities.count(), 1)


class DurabilityEffortTests(SimpleTestCase):
    @staticmethod
    def steady(blocks):
        """Samples every second from (seconds, watts) blocks."""
        rows, second = [], 0
        for seconds, watts in blocks:
            for _ in range(seconds):
                rows.append((second, watts, 90, second * 10))
                second += 1
        rows.append((second, 0, 90, second * 10))
        return rows

    def test_best_power_after_each_level_of_work(self):
        # 1,000 kJ is done at 4,000 s; a 20-minute 300 W block follows, then easy riding.
        result = calculate_efforts(self.steady([(4000, 250), (1200, 300), (3600, 200)]))
        after = result['after_kj']
        self.assertEqual(after['1000']['1200'], {'value': 300, 'offset_seconds': 4000})
        self.assertEqual(after['1000']['300']['value'], 300)
        self.assertNotIn('3000', after)  # the ride only reaches about 2,080 kJ

    def test_threshold_crossed_inside_a_run_and_across_a_gap(self):
        # 500 kJ, a recording gap, then 2,000 s at 400 W: 1,000 kJ falls 1,250 s into the second run.
        rows = self.steady([(2000, 250)])
        rows += [(row[0] + 2100, row[1], row[2], row[3]) for row in self.steady([(2000, 400)])]
        after = calculate_efforts(rows)['after_kj']
        self.assertEqual(after['1000']['300'], {'value': 400, 'offset_seconds': 3350})
        self.assertNotIn('1200', after['1000'])  # only 750 s of riding is left after 1,000 kJ

    def test_coasting_right_after_reaching_a_threshold_counts(self):
        # Exactly 1,000 kJ at 1,000 s, then 30 s of coasting and 270 s at 400 W.
        after = calculate_efforts(self.steady([(1000, 1000), (30, 0), (270, 400)]))['after_kj']
        self.assertEqual(after['1000']['300'], {'value': 360, 'offset_seconds': 1000})

    def test_coasting_to_the_end_of_a_run_after_reaching_a_threshold_exactly_counts(self):
        # Exactly 1,000 kJ at 1,000 s, then five minutes at 0 W before the recording stops.
        after = calculate_efforts(self.steady([(1000, 1000), (300, 0)]))['after_kj']
        self.assertEqual(after['1000']['300'], {'value': 0, 'offset_seconds': 1000})

    def test_short_ride_is_marked_analysed_with_no_levels(self):
        self.assertEqual(calculate_efforts(self.steady([(600, 200)]))['after_kj'], {})
        self.assertNotIn('after_kj', calculate_efforts([(0, None, 90, 0), (1, None, 90, 10)]))
