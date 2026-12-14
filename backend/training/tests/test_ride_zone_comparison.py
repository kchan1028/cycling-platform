"""A ride's time in power zones beside the rider's usual share, each past ride zoned with its own day's FTP."""
from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete
from training.services.best_efforts import calculate_efforts, merge_efforts
from training.services.ride_zones import past_zone_shares, zone_seconds_from_bins

NOW = timezone.now()


class PowerBinTests(TestCase):
    def test_an_analysis_saves_seconds_per_10_w_band(self):
        samples = [(0, 195, 90, 0), (2, 204, 90, 10), (5, 0, 0, 20), (6, 0, 0, 25)]
        self.assertEqual(calculate_efforts(samples)['power_bins'], {'0': 1.0, '190': 2.0, '200': 3.0})

    def test_a_new_analysis_replaces_saved_bands(self):
        merged = merge_efforts({'power': {}, 'power_bins': {'100': 5.0}}, {'power': {}, 'power_bins': {'200': 9.0}})
        self.assertEqual(merged['power_bins'], {'200': 9.0})

    def test_bands_fall_in_the_zone_of_their_middle(self):
        # FTP 200: Z2 from 110 W, Z3 from 150 W. The 140-150 band's middle (145 W) is in Z2.
        self.assertEqual(zone_seconds_from_bins({'140': 60, '150': 30}, 200), [0, 60, 30, 0, 0, 0])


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

    def test_each_past_ride_is_zoned_with_the_ftp_of_its_day(self):
        self.activity(30, {'power': {}, 'power_bins': {'190': 600}})   # 195 W of a 200 W FTP: threshold
        self.activity(10, {'power': {}, 'power_bins': {'190': 600}})   # 195 W of a 300 W FTP: endurance
        self.activity(120, {'power': {}, 'power_bins': {'500': 600}})  # older than 90 days
        self.activity(-1, {'power': {}, 'power_bins': {'500': 600}})   # after this ride
        self.activity(5, {'power': {}})                                 # analysed before bands
        self.activity(6, {'power': {}, 'power_bins': {'190': 600}}, sport_type='Run')
        past = past_zone_shares(self.ride, {'250': 60})
        self.assertEqual((past['days'], past['rides']), (90, 2))
        self.assertEqual([zone['pct'] for zone in past['zones']], [0, 50.0, 0, 50.0, 0, 0])
        self.assertEqual(past['zones'][1]['zone'], 'Z2 Endurance')
        # This ride (255 W, 85% of a 300 W FTP) is classified from its bands the same way: tempo.
        self.assertEqual([zone['this_ride_pct'] for zone in past['zones']], [0, 0, 100.0, 0, 0, 0])

    def test_no_past_rides_and_no_confirmed_ftp(self):
        self.assertEqual(past_zone_shares(self.ride, {}), {'days': 90, 'rides': 0, 'zones': []})
        self.athlete.performance_data_confirmed = False
        self.assertIsNone(past_zone_shares(self.ride, {}))

    @patch('training.services.interval_analysis.get_activity_streams')
    def test_opening_a_ride_saves_its_bands_and_shows_the_usual_share(self, streams):
        self.activity(10, {'power': {}, 'power_bins': {'190': 600}})
        unanalysed = self.activity(3, strava_id=43)
        self.ride.strava_id = 42
        self.ride.save(update_fields=['strava_id'])
        streams.return_value = {'time': {'data': [0, 2, 4]}, 'watts': {'data': [195, 195, 195]}}
        power = self.client.post(f'/api/activities/{self.ride.pk}/timeline/', {'source': 'strava'}).json()['time_in_zones']['power']
        self.assertNotIn('bins', power)
        self.assertEqual(power['past']['rides'], 1)
        self.ride.refresh_from_db()
        self.assertEqual(self.ride.best_efforts['power_bins'], {'190': 4.0})
        # A ride never analysed keeps no bands, so the analysis queue still picks it up.
        self.client.post(f'/api/activities/{unanalysed.pk}/timeline/', {'source': 'strava'})
        unanalysed.refresh_from_db()
        self.assertIsNone(unanalysed.best_efforts)

    def test_a_fit_preview_never_saves_its_bands(self):
        from training.views import timeline_response
        with patch('training.views.build_timeline', return_value={'time_in_zones': {'power': {'bins': {'900': 60}}}}):
            timeline_response(self.ride, data=b'fit bytes')
        self.ride.refresh_from_db()
        self.assertNotIn('power_bins', self.ride.best_efforts)
