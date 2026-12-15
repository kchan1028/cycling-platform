from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete, Workout
from training.services.ride_timeline import best_efforts
from training.tests.test_interval_analysis import START, recording, step


class RideTimelineTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('timeline-rider')
        self.client.force_login(user)
        self.athlete = Athlete.objects.create(user=user, name='Timeline Rider', health_data_consent_at=timezone.now())
        self.ride = Activity.objects.create(athlete=self.athlete, started_at=START, duration_seconds=75)
        self.url = f'/api/activities/{self.ride.pk}/timeline/'

    def test_fit_timeline_supports_an_unmatched_ride_and_preserves_missing_samples(self):
        data = recording((0, {'power': 0, 'cadence': 95}), (5, {'power': 220, 'heart_rate': 141}),
                         (10, {'altitude': -5, 'speed': 5}))
        result = self.client.post(self.url, {'file': SimpleUploadedFile('ride.fit', data)})
        self.assertEqual(result.status_code, 200, result.content)
        timeline = result.json()
        self.assertEqual(timeline['elapsed_seconds'], 100)
        self.assertEqual(timeline['bucket_seconds'], 1)
        self.assertEqual(timeline['series']['power'][0], {'average': 0, 'low': 0, 'high': 0})
        self.assertIsNone(timeline['series']['power'][1])
        self.assertEqual(timeline['series']['heart_rate'][5]['average'], 141)
        self.assertEqual(timeline['series']['elevation'][10]['average'], -5)
        self.assertIsNone(timeline['distance'])
        self.assertEqual(timeline['intervals'], [])
        self.assertIsNone(timeline['w_prime_balance_reason'])

    def test_fit_reading_at_the_session_end_closes_the_final_effort(self):
        # recording() ends the session at 100 s elapsed.
        data = recording(*[(second, {'power': 200}) for second in range(40, 101)])
        result = self.client.post(self.url, {'file': SimpleUploadedFile('full.fit', data)})
        self.assertEqual(result.status_code, 200, result.content)
        self.assertEqual(result.json()['best_efforts']['power']['60']['value'], 200)

    def test_fit_suggestions_keep_pauses_and_missing_power_outside_work_intervals(self):
        data = recording(*[
            (second, {'power': 105 if second < 25 or second >= 75 else 275})
            for second in range(101) if second != 52
        ], timer_stops=(47,), timer_starts=(54,))
        result = self.client.post(self.url, {'file': SimpleUploadedFile('intervals.fit', data)})
        self.assertEqual(result.status_code, 200, result.content)
        self.assertEqual(result.json()['suggested_intervals'], [
            {'start': 0, 'end': 25, 'kind': 'recovery', 'average_w': 105},
            {'start': 25, 'end': 45, 'kind': 'work', 'average_w': 275},
            {'start': 54, 'end': 74, 'kind': 'work', 'average_w': 275},
            {'start': 74, 'end': 99, 'kind': 'recovery', 'average_w': 112},
        ])

    @patch('training.services.interval_analysis.get_activity_streams')
    def test_strava_suggestions_require_confirmed_measured_power_and_respect_sensor_exclusions(self, streams):
        self.ride.source = 'strava'
        self.ride.strava_id = 12
        self.ride.avg_power_source = Activity.PowerSource.ESTIMATED
        self.ride.save(update_fields=['source', 'strava_id', 'avg_power_source'])
        streams.return_value = {'time': {'data': list(range(91))},
                                'watts': {'data': [100] * 25 + [280] * 40 + [100] * 26}}
        self.assertEqual(self.client.post(self.url, {'source': 'strava'}).json()['suggested_intervals'], [])
        self.ride.avg_power_source = Activity.PowerSource.MEASURED
        self.ride.save(update_fields=['avg_power_source'])
        analyzed = self.client.post(self.url, {'source': 'strava'}).json()
        self.assertIn({'start': 25, 'end': 65, 'kind': 'work', 'average_w': 280}, analyzed['suggested_intervals'])
        key = analyzed['sensor_correction']['recording_key']
        self.ride.sensor_corrections = {key: {'revision': 1, 'exclusions': [
            {'id': 1, 'sensor': 'power', 'start': 40, 'end': 55},
        ]}}
        self.ride.save(update_fields=['sensor_corrections'])
        self.assertEqual(self.client.post(self.url, {'source': 'strava'}).json()['suggested_intervals'], [])

    def test_fit_distance_respects_pause_and_uses_the_last_reading(self):
        data = recording(
            (90, {'distance': 0, 'power': 100}), (93, {'distance': 15, 'power': 250}),
            (96, {'distance': 30, 'power': 200}), (100, {'distance': 50}),
            timer_stops=(93,), timer_starts=(96,),
        )
        result = self.client.post(self.url, {'file': SimpleUploadedFile('distance.fit', data)})
        self.assertEqual(result.status_code, 200, result.content)
        distance = result.json()['distance']
        self.assertEqual(distance['end_metres'], 50)
        self.assertEqual(distance['coverage'], [True] * 15 + [False] * 15 + [True] * 20)
        self.assertEqual(distance['series']['power'][49]['average'], 200)

    @patch('training.services.interval_analysis.get_activity_streams')
    def test_strava_distance_keeps_recording_and_sensor_gaps(self, streams):
        self.ride.strava_id = 12
        self.ride.save(update_fields=['strava_id'])
        streams.return_value = {
            'time': {'data': [0, 1, 2, 3, 10, 11]},
            'distance': {'data': [0, 10, 20, 30, 90, 100]},
            'watts': {'data': [0, 220, None, 350, 270, 280]},
            'velocity_smooth': {'data': [6, 0, 8, 7, 5, 9]},
        }
        response = self.client.post(self.url, {'source': 'strava'})
        self.assertEqual(response.status_code, 200, response.content)
        distance = response.json()['distance']
        self.assertEqual(distance['end_metres'], 100)
        self.assertEqual(distance['coverage'], [True] * 30 + [False] * 60 + [True] * 10)
        self.assertEqual(distance['series']['power'][0]['average'], 0)
        self.assertIsNone(distance['series']['power'][20])
        self.assertEqual(distance['series']['speed'][20]['average'], 8)
        self.assertIsNone(distance['series']['speed'][50])
        self.assertIn('distance', streams.call_args.kwargs['keys'].split(','))

    def test_fit_lap_alignment_shifts_targets_and_reports_partial_sensor_coverage(self):
        self.athlete.performance_data_confirmed = True
        self.athlete.ftp = 250
        self.athlete.save(update_fields=['performance_data_confirmed', 'ftp'])
        steps = [step('work', 20, type='power_ftp', low=80, high=100),
                 step('recovery', 10, type='hr_bpm', low=110, high=130),
                 step('work', 20, type='power_watts', low=250, high=280)]
        steps[0]['cadence'] = {'low': 85, 'high': 95}
        Workout.objects.create(
            athlete=self.athlete, completed_activity=self.ride, scheduled_date=START.date(), name='Tempo',
            workout_type='Endurance', structure={'version': 1, 'steps': steps},
        )
        data = recording(
            (0, {'power': 80}), (72, {'power': 210, 'heart_rate': 115, 'cadence': 90}),
            (77, {'power': 230}), (81, {'power': 260, 'heart_rate': 140}),
            (83, {'power': 275}), (92, {'heart_rate': 120}), (96, {'heart_rate': 125}),
            (100, {'heart_rate': 131}), timer_stops=(79,), timer_starts=(81,),
            lap_starts=(-8, 72, 72, 100),
        )
        response = self.client.post(self.url, {
            'file': SimpleUploadedFile('laps.fit', data), 'workout_start_seconds': 72,
        })
        self.assertEqual(response.status_code, 200, response.content)
        result = response.json()
        self.assertEqual(result['lap_starts'], [72])
        self.assertEqual(result['lap_ranges'], [{'start': 72, 'end': 82}])
        self.assertEqual(result['workout_start_seconds'], 72)
        first, second, third = result['intervals']
        self.assertEqual([first['start_seconds'], second['start_seconds'], third['start_seconds']], [72, 92, 102])
        self.assertEqual(first['actual']['power'], {'average': 244, 'samples': 4})
        self.assertEqual(first['recorded_seconds'], {'power': 7, 'heart_rate': 7, 'cadence': 5})
        self.assertEqual(first['target_bands'], {
            'power': {'low': 200, 'high': 250, 'ramp': False}, 'cadence': {'low': 85, 'high': 95},
        })
        self.assertEqual(first['target_time'], {
            'power': {'status': 'low_coverage', 'below_seconds': 0, 'within_seconds': 5, 'above_seconds': 2},
            'cadence': {'status': 'low_coverage', 'below_seconds': 0, 'within_seconds': 5, 'above_seconds': 0},
        })
        self.assertEqual(second['recorded_seconds']['heart_rate'], 8)
        self.assertEqual(second['target_time']['heart_rate'], {
            'status': 'recorded', 'below_seconds': 0, 'within_seconds': 8, 'above_seconds': 0,
        })
        self.assertEqual(second['recording_end'], 'during_step')
        self.assertEqual(third['recording_end'], 'before_step')
        self.assertEqual(third['target_time']['power'], {'status': 'no_usable_time'})
        self.assertEqual(second['target_bands']['heart_rate'], {'low': 110, 'high': 130})
        self.assertEqual(third['recorded_seconds']['power'], 0)
        self.assertIsNone(third['actual']['power'])

    @patch('training.services.interval_analysis.get_activity_streams')
    def test_manually_align_strava_interval_to_sample_spanning_its_start(self, streams):
        self.ride.strava_id = 13
        self.ride.save(update_fields=['strava_id'])
        Workout.objects.create(
            athlete=self.athlete, completed_activity=self.ride, scheduled_date=START.date(), name='Tempo',
            workout_type='Endurance',
            structure={'version': 1, 'steps': [step('work', 4, type='power_watts', low=180, high=220)]},
        )
        streams.return_value = {
            'time': {'data': [1, 4, 8, 12]},
            'watts': {'data': [100, 200, None, 150]},
        }
        response = self.client.post(self.url, {'source': 'strava', 'workout_start_seconds': 3})
        self.assertEqual(response.status_code, 200, response.content)
        interval = response.json()['intervals'][0]
        self.assertEqual(interval['start_seconds'], 3)
        self.assertEqual(interval['actual']['power'], {'average': 200, 'samples': 1})
        self.assertEqual(interval['recorded_seconds']['power'], 4)
        self.assertEqual(interval['target_time']['power'], {
            'status': 'recorded', 'below_seconds': 1, 'within_seconds': 3, 'above_seconds': 0,
        })
        for invalid in (-1, '3.5', 'abc'):
            self.assertEqual(self.client.post(self.url, {
                'source': 'strava', 'workout_start_seconds': invalid,
            }).status_code, 400)
        self.assertEqual(self.client.post(self.url, {
            'source': 'strava', 'workout_start_seconds': 12,
        }).status_code, 422)

    def test_ftp_and_heart_rate_zone_boundaries_are_from_the_ride_date(self):
        self.athlete.performance_data_confirmed = True
        self.athlete.ftp = 250
        self.athlete.training_zones = {'hr_zones': [[0, 130], [130, 150], [150, -1]]}
        self.athlete.save()
        with patch('django.utils.timezone.now', return_value=START + timedelta(days=1)):
            self.athlete.ftp = 300
            self.athlete.training_zones = {'hr_zones': [[0, 100], [100, 120], [120, -1]]}
            self.athlete.save()
        Workout.objects.create(
            athlete=self.athlete, completed_activity=self.ride, scheduled_date=START.date(), name='Zones',
            workout_type='Endurance', structure={'version': 1, 'steps': [
                step('work', 4, type='power_ftp', low=80, high=90), step('work', 4, type='hr_zone', zone=2),
            ]},
        )
        data = recording(
            (0, {'power': 210}), (4, {'heart_rate': 129}), (5, {'heart_rate': 130}),
            (6, {'heart_rate': 149}), (7, {'heart_rate': 150}), (8, {}),
        )
        response = self.client.post(self.url, {'file': SimpleUploadedFile('zones.fit', data)})
        self.assertEqual(response.status_code, 200, response.content)
        power, heart_rate = response.json()['intervals']
        self.assertEqual(power['target_time']['power'], {
            'status': 'recorded', 'below_seconds': 0, 'within_seconds': 4, 'above_seconds': 0,
        })
        self.assertEqual(heart_rate['target_time']['heart_rate'], {
            'status': 'recorded', 'below_seconds': 1, 'within_seconds': 2, 'above_seconds': 1,
        })

    def test_ftp_and_max_hr_targets_need_their_settings_even_with_samples(self):
        steps = [step('work', 5, type='power_ftp', low=80, high=90), step('work', 5, type='hr_max_pct', low=70, high=80)]
        steps[0]['cadence'] = {'low': 85, 'high': 95}
        Workout.objects.create(
            athlete=self.athlete, completed_activity=self.ride, scheduled_date=START.date(), name='Two targets',
            workout_type='Endurance', structure={'version': 1, 'steps': steps},
        )
        self.ride.max_hr = 192
        self.ride.save(update_fields=['max_hr'])
        data = recording((0, {'power': 200, 'cadence': 90}), (5, {'heart_rate': 145}), (10, {}))
        response = self.client.post(self.url, {'file': SimpleUploadedFile('targets.fit', data)})
        self.assertEqual(response.status_code, 200, response.content)
        power, heart_rate = response.json()['intervals']
        self.assertEqual(power['target_time'], {
            'power': {'status': 'missing_settings'},
            'cadence': {'status': 'recorded', 'below_seconds': 0, 'within_seconds': 5, 'above_seconds': 0},
        })
        self.assertEqual(heart_rate['recorded_seconds']['heart_rate'], 5)
        self.assertEqual(heart_rate['target_time']['heart_rate'], {'status': 'missing_settings'})

    def test_fit_timer_pause_splits_best_efforts(self):
        data = recording(*[(second, {'power': 300}) for second in range(0, 21)], timer_stops=(10,), timer_starts=(12,))
        result = self.client.post(self.url, {'file': SimpleUploadedFile('paused.fit', data)})
        self.assertEqual(result.status_code, 200, result.content)
        power = result.json()['best_efforts']['power']
        self.assertIn('5', power)
        self.assertNotIn('15', power)

    @patch('training.services.interval_analysis.get_activity_streams')
    def test_strava_timeline_uses_bounded_series_and_original_samples_for_intervals(self, streams):
        self.ride.source = 'strava'
        self.ride.strava_id = 11
        self.ride.save(update_fields=['source', 'strava_id'])
        Workout.objects.create(
            athlete=self.athlete, completed_activity=self.ride, scheduled_date=START.date(), name='Sprint work',
            workout_type='Sprint', structure={'version': 1, 'steps': [step('work', 30, type='none')]},
        )
        streams.return_value = {
            'time': {'data': [0, 1, 7000]},
            'watts': {'data': [0, 600, 80]},
            'cadence': {'data': [91, 95, 30]},
            'velocity_smooth': {'data': [6, 7, 2]},
            'altitude': {'data': [10, 11, 14]},
            'heartrate': {'data': [130]},  # Misaligned stream is ignored.
        }
        result = self.client.post(self.url, {'source': 'strava'})
        self.assertEqual(result.status_code, 200, result.content)
        timeline = result.json()
        self.assertLessEqual(len(timeline['series']['power']), 600)
        self.assertEqual(timeline['series']['power'][0], {'average': 300, 'low': 0, 'high': 600})
        self.assertEqual(timeline['series']['speed'][0]['average'], 6.5)
        self.assertNotIn('heart_rate', timeline['series'])
        self.assertEqual(set(timeline['best_efforts']['power']), {'1'})  # One second of samples.
        self.assertIn('moving', streams.call_args.kwargs['keys'])
        self.assertEqual(timeline['workout_name'], 'Sprint work')
        self.assertIsNone(timeline['w_prime_balance'])
        self.assertEqual(timeline['w_prime_balance_reason'], 'no_cp_fit')
        self.assertEqual(timeline['intervals'][0]['actual']['power'], {'average': 300, 'samples': 2})
        streams.assert_called_once()

    @patch('training.services.interval_analysis.get_activity_streams')
    def test_requires_ownership_and_consent(self, streams):
        user = get_user_model().objects.create_user('other-rider')
        self.client.force_login(user)
        self.assertEqual(self.client.post(self.url).status_code, 404)
        self.client.force_login(self.athlete.user)
        self.athlete.health_data_consent_at = None
        self.athlete.save(update_fields=['health_data_consent_at'])
        self.assertEqual(self.client.post(self.url, {'source': 'strava'}).status_code, 403)
        streams.assert_not_called()

    @patch('training.services.interval_analysis.get_activity_streams')
    def test_strava_route_is_available_without_sensors_and_does_not_bridge_missing_gps(self, streams):
        self.ride.source = 'strava'
        self.ride.strava_id = 22
        self.ride.save(update_fields=['source', 'strava_id'])
        streams.return_value = {
            'time': {'data': [0, 1, 2, 3, 4, 5]},
            'latlng': {'data': [[37.1, -122.4], [37.2, -122.5], None, [91, 0],
                                [37.3, -122.6], [37.4, -122.7]]},
        }
        response = self.client.post(self.url, {'source': 'strava'})
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()['series'], {})
        self.assertIsNone(response.json()['w_prime_balance'])
        self.assertEqual(response.json()['w_prime_balance_reason'], 'no_power')
        self.assertEqual(response.json()['route'], [
            [[37.1, -122.4], [37.2, -122.5]], [[37.3, -122.6], [37.4, -122.7]],
        ])
        self.assertIn('latlng', streams.call_args.kwargs['keys'])

    def test_fit_gps_records_are_converted_from_semicircles(self):
        def gps(latitude, longitude):
            return {'position_lat': round(latitude * 2 ** 31 / 180),
                    'position_long': round(longitude * 2 ** 31 / 180)}

        data = recording((0, gps(37.1, -122.4)), (1, gps(37.2, -122.5)))
        response = self.client.post(self.url, {'file': SimpleUploadedFile('route.fit', data)})
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()['route'], [[[37.1, -122.4], [37.2, -122.5]]])

class RideBestEffortTests(TestCase):
    @staticmethod
    def samples(*rows):
        # rows: (second, power, cadence, speed); heart rate and elevation unused.
        return [(second, (power, None, cadence, speed, None)) for second, power, cadence, speed in rows]

    def test_finds_the_highest_continuous_average_for_each_metric(self):
        rows = [(second, 100, 80, 8) for second in range(0, 20)]
        rows += [(second, 400, 110, 12) for second in range(20, 26)]
        rows += [(second, 150, 90, 9) for second in range(26, 81)]
        efforts = best_efforts(self.samples(*rows))
        self.assertEqual(efforts['power']['5'], {'value': 400, 'start_seconds': 20})
        self.assertEqual(efforts['cadence']['5'], {'value': 110, 'start_seconds': 20})
        self.assertEqual(efforts['speed']['5']['value'], 12)
        self.assertEqual(efforts['power']['60']['value'], round((6 * 400 + 54 * 150) / 60, 2))
        self.assertNotIn('300', efforts['power'])

    def test_holds_sparse_readings_and_splits_on_gaps_or_missing_values(self):
        # 5 s spacing is held; the 30 s gap and the missing power break the effort.
        rows = [(0, 300, 90, 10), (5, 300, 90, 10), (10, 300, 90, 10), (40, 300, 90, 10),
                (41, None, 90, 10), (42, 300, 90, 10), (43, 300, 90, 10)]
        efforts = best_efforts(self.samples(*rows))
        self.assertEqual(efforts['power']['5'], {'value': 300, 'start_seconds': 0})
        self.assertEqual(set(efforts['power']), {'1', '5'})
        self.assertNotIn('15', efforts['cadence'])
        self.assertEqual(best_efforts(self.samples((0, None, None, None), (1, None, None, None))), {})

    def test_sub_second_samples_count_only_the_time_they_cover(self):
        rows = [(index / 2, 500, 90, 10) for index in range(6)] + [(second, 100, 90, 10) for second in range(3, 7)]
        efforts = best_efforts(self.samples(*rows))
        self.assertEqual(efforts['power']['5'], {'value': 340, 'start_seconds': 0})  # 3 s at 500 W, 2 s at 100 W.

    def test_an_effort_that_exactly_fills_a_fractional_run_counts(self):
        rows = [(3.04 + second, 250, 90, 10) for second in range(5)] + [(8.04, 250, 90, 10)]
        self.assertEqual(best_efforts(self.samples(*rows))['power']['5']['value'], 250)

    def test_pauses_split_efforts_like_stored_best_efforts(self):
        rows = [(second, 300, 90, 10) for second in range(0, 21)]
        efforts = best_efforts(self.samples(*rows), pauses=[(10, 12)])
        self.assertIn('5', efforts['power'])
        self.assertNotIn('15', efforts['power'])

    def test_weights_alternating_half_second_readings_by_time_and_stays_inside_the_run(self):
        rows = [(index / 2, 500 if index % 2 == 0 else 100, 90, 10) for index in range(12)]  # 0 to 5.5 s
        efforts = best_efforts(self.samples(*rows))
        self.assertEqual(efforts['power']['5']['value'], 300)
        rows = [(0.9 + second, 200, 90, 10) for second in range(5)] + [(5.1, 200, 90, 10)]  # 4.2 s of data
        self.assertNotIn('5', best_efforts(self.samples(*rows)).get('power', {}))
