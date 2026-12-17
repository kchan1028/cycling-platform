"""A ride's time in power zones beside the rider's usual share, each past ride zoned with its own day's FTP."""
from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete
from training.services.best_efforts import calculate_efforts, merge_efforts
from training.services.ride_zones import past_zone_shares, zone_record

NOW = timezone.now()


def zones(ftp, *seconds):
    return {'ftp': ftp, 'seconds': list(seconds)}


class ZoneRecordTests(TestCase):
    def test_an_analysis_saves_exact_zone_seconds_with_the_ftp_used(self):
        # FTP 300: Z1 below 165 W, Z2 from 165 W. Steady 160 W stays in Z1, as on the ride chart.
        samples = [(0, 160, 90, 0), (2, 164, 90, 10), (5, 165, 0, 20), (6, 0, 0, 25)]
        self.assertEqual(calculate_efforts(samples, zone_ftp=300.0)['power_zones'], zones(300.0, 5.0, 1.0, 0, 0, 0, 0))
        self.assertNotIn('power_zones', calculate_efforts(samples))   # no FTP for the day: nothing saved

    def test_a_new_analysis_replaces_the_saved_record(self):
        merged = merge_efforts({'power': {}, 'power_zones': zones(200.0, 1, 0, 0, 0, 0, 0)},
                               {'power': {}, 'power_zones': zones(300.0, 0, 1, 0, 0, 0, 0)})
        self.assertEqual(merged['power_zones']['ftp'], 300.0)

    def test_zone_record_matches_the_ride_chart_boundaries(self):
        self.assertEqual(zone_record([(60, 164.9), (30, 165)], 300.0), zones(300.0, 60.0, 30.0, 0, 0, 0, 0))


class PastZoneShareTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('zones-past')
        self.client.force_login(user)
        self.athlete = Athlete.objects.create(user=user, name='Rider', ftp=200, performance_data_confirmed=True,
                                              health_data_consent_at=NOW)
        with patch('django.utils.timezone.now', return_value=NOW - timedelta(days=20)):
            self.athlete.ftp = 300
            self.athlete.save(update_fields=['ftp'])
        self.ride = self.activity(0, {'power': {'5': {'value': 300, 'offset_seconds': 0}}})

    def activity(self, days_ago, efforts=None, **fields):
        fields.setdefault('sport_type', 'Ride')
        return Activity.objects.create(athlete=self.athlete, started_at=NOW - timedelta(days=days_ago),
                                       duration_seconds=3600, best_efforts=efforts, **fields)

    def test_past_rides_count_only_with_the_ftp_of_their_day(self):
        self.activity(30, {'power': {}, 'power_zones': zones(200.0, 0, 0, 0, 600, 0, 0)})   # FTP then: 200 W
        self.activity(10, {'power': {}, 'power_zones': zones(300.0, 0, 600, 0, 0, 0, 0)})   # FTP then: 300 W
        self.activity(12, {'power': {}, 'power_zones': zones(200.0, 600, 0, 0, 0, 0, 0)})   # zoned with a stale FTP
        self.activity(120, {'power': {}, 'power_zones': zones(200.0, 600, 0, 0, 0, 0, 0)})  # older than 90 days
        self.activity(-1, {'power': {}, 'power_zones': zones(300.0, 600, 0, 0, 0, 0, 0)})   # after this ride
        self.activity(5, {'power': {}})                                                     # no record yet
        self.activity(6, {'power': {}, 'power_zones': zones(300.0, 600, 0, 0, 0, 0, 0)}, sport_type='Run')
        past = past_zone_shares(self.ride, zones(300.0, 0, 0, 300, 300, 0, 0))
        self.assertEqual((past['days'], past['rides']), (90, 2))
        self.assertEqual([zone['pct'] for zone in past['zones']], [0, 50.0, 0, 50.0, 0, 0])
        self.assertEqual([zone['this_ride_pct'] for zone in past['zones']], [0, 0, 50.0, 50.0, 0, 0])
        self.assertEqual(past['zones'][1]['zone'], 'Z2 Endurance')

    def test_no_past_rides_and_no_confirmed_ftp(self):
        self.assertEqual(past_zone_shares(self.ride, None), {'days': 90, 'rides': 0, 'zones': []})
        self.athlete.performance_data_confirmed = False
        self.assertIsNone(past_zone_shares(self.ride, None))

    @patch('training.services.interval_analysis.get_activity_streams')
    def test_opening_a_ride_saves_its_zones_and_shows_the_usual_share(self, streams):
        self.activity(10, {'power': {}, 'power_zones': zones(300.0, 0, 600, 0, 0, 0, 0)})
        unanalysed = self.activity(3, strava_id=43)
        self.ride.strava_id = 42
        self.ride.save(update_fields=['strava_id'])
        streams.return_value = {'time': {'data': [0, 2, 4]}, 'watts': {'data': [160, 160, 160]}}
        power = self.client.post(f'/api/activities/{self.ride.pk}/timeline/', {'source': 'strava'}).json()['time_in_zones']['power']
        self.assertNotIn('record', power)
        self.assertEqual(power['past']['rides'], 1)
        self.assertEqual(power['past']['zones'][0]['this_ride_pct'], 100.0)   # 160 W is Z1 at 300 W, as charted
        self.ride.refresh_from_db()
        self.assertEqual(self.ride.best_efforts['power_zones'], zones(300.0, 4.0, 0, 0, 0, 0, 0))
        # A ride never analysed keeps no record, so the analysis queue still picks it up.
        self.client.post(f'/api/activities/{unanalysed.pk}/timeline/', {'source': 'strava'})
        unanalysed.refresh_from_db()
        self.assertIsNone(unanalysed.best_efforts)

    def test_a_fit_preview_never_saves_its_zones(self):
        from training.views import timeline_response
        record = zones(300.0, 0, 0, 0, 0, 0, 60)
        with patch('training.views.build_timeline', return_value={'time_in_zones': {'power': {'record': record}}}):
            timeline_response(self.ride, data=b'fit bytes')
        self.ride.refresh_from_db()
        self.assertNotIn('power_zones', self.ride.best_efforts)

    def test_no_power_or_changed_consent_never_overwrites_a_record(self):
        from training.services.ride_zones import save_timeline_records
        saved = zones(300.0, 0, 600, 0, 0, 0, 0)
        Activity.objects.filter(pk=self.ride.pk).update(best_efforts={'power': {'5': {}}, 'power_zones': saved})
        save_timeline_records(self.ride, {'power_zones': zones(300.0, 0, 0, 0, 0, 0, 0)}, self.athlete.health_data_consent_at)
        save_timeline_records(self.ride, {'power_zones': zones(300.0, 60, 0, 0, 0, 0, 0)}, NOW - timedelta(days=400))   # consent regranted since
        self.ride.refresh_from_db()
        self.assertEqual(self.ride.best_efforts['power_zones'], saved)
        save_timeline_records(self.ride, {'power_zones': zones(300.0, 60, 0, 0, 0, 0, 0)}, self.athlete.health_data_consent_at)
        self.ride.refresh_from_db()
        self.assertEqual(self.ride.best_efforts['power_zones'], zones(300.0, 60, 0, 0, 0, 0, 0))

    def test_the_ride_s_own_fit_file_saves_its_records(self):
        import hashlib
        from training.views import timeline_response
        data = b'the imported file'
        Activity.objects.filter(pk=self.ride.pk).update(source_file_sha256=hashlib.sha256(data).hexdigest())
        self.ride.refresh_from_db()
        record = zones(300.0, 0, 0, 0, 0, 0, 60)
        with patch('training.views.build_timeline', return_value={'time_in_zones': {'power': {'record': record}}}):
            timeline_response(self.ride, data=data)
        self.ride.refresh_from_db()
        self.assertEqual(self.ride.best_efforts['power_zones'], record)


class WPrimeComparisonTests(TestCase):
    """A ride's lowest W′ balance against the rider's modeled rides in the 90 days before it."""

    def setUp(self):
        user = get_user_model().objects.create_user('wprime-past')
        self.client.force_login(user)
        self.athlete = Athlete.objects.create(user=user, name='Rider', ftp=300, performance_data_confirmed=True,
                                              health_data_consent_at=NOW)
        self.ride = Activity.objects.create(athlete=self.athlete, sport_type='Ride', started_at=NOW, duration_seconds=3600,
                                            best_efforts={'power': {'5': {'value': 900, 'offset_seconds': 0}}})

    def past(self, days_ago, low_pct):
        Activity.objects.create(athlete=self.athlete, sport_type='Ride', started_at=NOW - timedelta(days=days_ago),
                                duration_seconds=3600,
                                best_efforts={'power': {}, 'w_prime_low': {'low_pct': low_pct, 'cp_watts': 280, 'capacity_kj': 20}})

    def test_counts_the_modeled_rides_this_one_went_deeper_than(self):
        from training.services.ride_zones import w_prime_past, w_prime_record
        for days, low in ((5, 40.0), (20, 15.0), (60, 60.0), (200, 5.0)):
            self.past(days, low)
        record = w_prime_record({'minimum_kj': 5, 'capacity_kj': 20, 'cp_watts': 280})
        self.assertEqual(record, {'low_pct': 25.0, 'cp_watts': 280, 'capacity_kj': 20})
        self.assertEqual(w_prime_past(self.ride, record), {'days': 90, 'rides': 3, 'low_pct': 25.0, 'deeper_than': 2, 'shallower_than': 1, 'lowest_pct': 15.0})

    def test_no_estimate_no_comparison(self):
        from training.services.ride_zones import w_prime_past, w_prime_record
        self.assertIsNone(w_prime_record(None))
        self.assertIsNone(w_prime_past(self.ride, None))

    def test_the_timeline_saves_the_low_point_and_compares_it(self):
        from training.views import timeline_response
        self.past(10, 50.0)
        balance = {'minimum_kj': 2.0, 'capacity_kj': 20.0, 'cp_watts': 280, 'buckets': [20.0, 2.0]}
        with patch('training.views.build_timeline', return_value={
                'time_in_zones': {'power': {'record': None}}, 'w_prime_balance': dict(balance)}):
            data = timeline_response(self.ride).data
        self.assertEqual(data['w_prime_balance']['past'], {'days': 90, 'rides': 1, 'low_pct': 10.0, 'deeper_than': 1, 'shallower_than': 0, 'lowest_pct': 50.0})
        self.ride.refresh_from_db()
        self.assertEqual(self.ride.best_efforts['w_prime_low'], {'low_pct': 10.0, 'cp_watts': 280, 'capacity_kj': 20.0})

    def test_the_timeline_saves_the_ride_s_decoupling_even_when_it_has_none(self):
        from training.views import timeline_response
        Activity.objects.filter(pk=self.ride.pk).update(best_efforts={'power': {'5': {}}})
        for decoupling in ({'percent': 4.2, 'start_seconds': 600, 'duration_seconds': 3600, 'first_hr': 140, 'second_hr': 146},
                           None):
            with patch('training.views.build_timeline', return_value={
                    'time_in_zones': {'power': {'record': None}}, 'aerobic_decoupling': decoupling}):
                timeline_response(self.ride)
            self.ride.refresh_from_db()
            self.assertEqual(self.ride.best_efforts['aerobic_decoupling'], decoupling)

    def test_a_fresh_timeline_without_an_estimate_clears_the_saved_low_point(self):
        from training.views import timeline_response
        Activity.objects.filter(pk=self.ride.pk).update(best_efforts={
            'power': {'5': {}}, 'w_prime_low': {'low_pct': 10.0, 'cp_watts': 280, 'capacity_kj': 20}})
        with patch('training.views.build_timeline', return_value={
                'time_in_zones': {'power': {'record': None}}, 'w_prime_balance': None}):
            timeline_response(self.ride)
        self.ride.refresh_from_db()
        self.assertNotIn('w_prime_low', self.ride.best_efforts)
        self.assertEqual(self.ride.best_efforts['power'], {'5': {}})


HR_ZONES = [[100, 129], [130, 149], [150, -1]]   # saved as Strava sends them: inclusive maxima, -1 for open


class HeartRateZoneTests(TestCase):
    """Heart-rate zones are compared like power zones, among rides zoned with the same bounds."""

    def setUp(self):
        user = get_user_model().objects.create_user('hr-past')
        self.client.force_login(user)
        self.athlete = Athlete.objects.create(user=user, name='Rider', health_data_consent_at=NOW,
                                              training_zones={'hr_zones': HR_ZONES})
        self.ride = Activity.objects.create(athlete=self.athlete, sport_type='Ride', started_at=NOW, duration_seconds=3600,
                                            best_efforts={'power': {'5': {'value': 300, 'offset_seconds': 0}}})

    def bounds(self):
        from training.services.ride_zones import heart_rate_zones
        return [[zone['min'], zone['max']] for zone in heart_rate_zones(self.athlete)]

    def past(self, days_ago, seconds, bounds=None):
        Activity.objects.create(athlete=self.athlete, sport_type='Ride', started_at=NOW - timedelta(days=days_ago),
                                duration_seconds=3600, best_efforts={
                                    'power': {}, 'heart_rate_zones': {'bounds': bounds or self.bounds(), 'seconds': seconds}})

    def test_an_analysis_saves_heart_rate_zone_seconds_with_the_bounds_used(self):
        from training.services.ride_zones import heart_rate_zones
        samples = [(0, None, None, None, 120), (2, None, None, None, 149.6), (5, None, None, None, 0), (6, None, None, None, 155),
                   (8, None, None, None, None)]
        record = calculate_efforts(samples, hr_zones=heart_rate_zones(self.athlete))['heart_rate_zones']
        self.assertEqual(record, {'bounds': self.bounds(), 'seconds': [2.0, 3.0, 2.0]})   # a 0 bpm reading is no data
        self.assertNotIn('heart_rate_zones', calculate_efforts(samples))

    def test_strava_streams_bring_heart_rate_into_the_analysis(self):
        from training.services.best_efforts import strava_efforts
        from training.services.ride_zones import heart_rate_zones
        streams = {'time': {'data': [0, 2, 4]}, 'heartrate': {'data': [140, 140, 140]}}
        record = strava_efforts(streams, hr_zones=heart_rate_zones(self.athlete))['heart_rate_zones']
        self.assertEqual(record['seconds'], [0, 4.0, 0])

    def test_only_rides_zoned_with_the_same_bounds_count(self):
        from training.services.ride_zones import past_heart_rate_shares
        self.past(5, [600, 0, 0])
        self.past(10, [0, 300, 300])
        self.past(15, [0, 0, 600], bounds=[[90, 120], [120, None]])    # older zones: left out
        past = past_heart_rate_shares(self.ride, {'bounds': self.bounds(), 'seconds': [0, 0, 60]})
        self.assertEqual(past['rides'], 2)
        self.assertEqual([zone['pct'] for zone in past['zones']], [50.0, 25.0, 25.0])
        self.assertEqual([zone['this_ride_pct'] for zone in past['zones']], [0, 0, 100.0])

    def test_no_saved_zones_no_comparison(self):
        from training.services.ride_zones import past_heart_rate_shares
        from training.models import HeartRateZoneSetting
        HeartRateZoneSetting.objects.filter(athlete=self.athlete).update(zones=None)   # none in force that day
        self.assertIsNone(past_heart_rate_shares(self.ride, None))

    @patch('training.services.interval_analysis.get_activity_streams')
    def test_opening_a_ride_saves_its_heart_rate_zones_and_shows_the_usual_share(self, streams):
        self.past(5, [600, 0, 0])
        self.ride.strava_id = 42
        self.ride.save(update_fields=['strava_id'])
        streams.return_value = {'time': {'data': [0, 2, 4]}, 'heartrate': {'data': [140, 140, 140]}}
        heart = self.client.post(f'/api/activities/{self.ride.pk}/timeline/', {'source': 'strava'}).json()['time_in_zones']['heart_rate']
        self.assertNotIn('record', heart)
        self.assertEqual((heart['past']['rides'], heart['past']['zones'][1]['this_ride_pct']), (1, 100.0))
        self.ride.refresh_from_db()
        self.assertEqual(self.ride.best_efforts['heart_rate_zones'], {'bounds': self.bounds(), 'seconds': [0, 4.0, 0]})

    def test_a_heart_rate_only_ride_keeps_its_record_from_the_timeline(self):
        from training.services.ride_zones import save_timeline_records
        Activity.objects.filter(pk=self.ride.pk).update(best_efforts={})   # analysed: no power or cadence
        record = {'bounds': self.bounds(), 'seconds': [0, 60.0, 0]}
        save_timeline_records(self.ride, {'heart_rate_zones': record}, self.athlete.health_data_consent_at)
        self.ride.refresh_from_db()
        self.assertEqual(self.ride.best_efforts, {'heart_rate_zones': record})

    @patch('training.views.get_activity_streams')
    def test_reanalysing_an_older_ride_without_power_keeps_the_heart_rate_record(self, streams):
        old = {'power': {'5': {'value': 300, 'offset_seconds': 0}}}   # saved before durability
        Activity.objects.filter(pk=self.ride.pk).update(best_efforts=old, strava_id=42, source='strava')
        streams.return_value = {'time': {'data': [0, 2, 4]}, 'heartrate': {'data': [140, 140, 140]}}
        self.client.post(f'/api/activities/{self.ride.pk}/best-efforts/')
        self.ride.refresh_from_db()
        self.assertEqual(self.ride.best_efforts['power'], old['power'])
        self.assertEqual(self.ride.best_efforts['heart_rate_zones']['seconds'], [0, 4.0, 0])

    @patch('training.services.effort_backfill.get_activity_streams')
    def test_the_backfill_counts_a_heart_rate_only_ride_as_analysed(self, streams):
        from training.services.effort_backfill import analyse_ride
        Activity.objects.filter(pk=self.ride.pk).update(best_efforts=None, strava_id=42, source='strava')
        self.ride.refresh_from_db()
        streams.return_value = {'time': {'data': [0, 2, 4]}, 'heartrate': {'data': [140, 140, 140]}}
        self.assertEqual(analyse_ride(self.ride), 'analysed')
        self.ride.refresh_from_db()
        self.assertEqual(self.ride.best_efforts['heart_rate_zones']['seconds'], [0, 4.0, 0])

    def test_heart_rate_outside_every_zone_gives_no_record(self):
        from training.services.ride_zones import heart_rate_zones
        samples = [(0, None, None, None, 90), (2, None, None, None, 95), (4, None, None, None, None)]
        self.assertNotIn('heart_rate_zones', calculate_efforts(samples, hr_zones=heart_rate_zones(self.athlete)))

    @patch('training.views.get_activity_streams')
    def test_consent_given_again_during_the_fetch_saves_nothing(self, streams):
        Activity.objects.filter(pk=self.ride.pk).update(best_efforts=None, strava_id=42, source='strava')

        def regrant(*args, **kwargs):
            Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=NOW + timedelta(minutes=1))
            return {'time': {'data': [0, 2, 4]}, 'heartrate': {'data': [140, 140, 140]}}
        streams.side_effect = regrant
        self.assertEqual(self.client.post(f'/api/activities/{self.ride.pk}/best-efforts/').status_code, 403)
        self.ride.refresh_from_db()
        self.assertIsNone(self.ride.best_efforts)


class LeanPastReadTests(TestCase):
    def test_past_rides_are_read_by_the_saved_record_not_the_whole_analysis(self):
        from django.db import connection
        from django.test.utils import CaptureQueriesContext
        user = get_user_model().objects.create_user('lean-reader')
        athlete = Athlete.objects.create(user=user, name='Rider', ftp=300, performance_data_confirmed=True)
        ride = Activity.objects.create(athlete=athlete, sport_type='Ride', started_at=NOW, duration_seconds=3600)
        Activity.objects.create(athlete=athlete, sport_type='Ride', started_at=NOW - timedelta(days=5), duration_seconds=3600,
                                best_efforts={'power': {'5': {'value': 900}}, 'power_zones': zones(300.0, 0, 60, 0, 0, 0, 0)})
        with CaptureQueriesContext(connection) as queries:
            past = past_zone_shares(ride, None)
        self.assertEqual(past['rides'], 1)
        sql = ' '.join(q['sql'] for q in queries.captured_queries if 'training_activity' in q['sql'])
        self.assertIn('power_zones', sql)


    def test_a_stored_string_is_never_read_as_a_record(self):
        import json
        user = get_user_model().objects.create_user('string-records')
        athlete = Athlete.objects.create(user=user, name='Rider', ftp=300, performance_data_confirmed=True)
        ride = Activity.objects.create(athlete=athlete, sport_type='Ride', started_at=NOW, duration_seconds=3600)
        record = zones(300.0, 0, 60, 0, 0, 0, 0)
        Activity.objects.create(athlete=athlete, sport_type='Ride', started_at=NOW - timedelta(days=5), duration_seconds=3600,
                                best_efforts={'power': {}, 'power_zones': json.dumps(record),
                                              'w_prime_low': json.dumps({'low_pct': 10.0})})
        self.assertEqual(past_zone_shares(ride, None)['rides'], 0)
        from training.services.ride_zones import w_prime_past
        self.assertEqual(w_prime_past(ride, {'low_pct': 20.0})['rides'], 0)
