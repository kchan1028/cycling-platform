"""Weekly time in each power and heart-rate zone: the zone seconds saved on each ride, added up by the rider's
Monday-Sunday weeks, with the period distribution, the Zone 3 share and the polarization index."""
from datetime import datetime, timedelta, timezone as dt_timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from training.models import Activity, Athlete, AthleteSetting, HeartRateZoneSetting
from training.services.weekly_zone_time import polarization, zone_split

# Wednesday 16 Dec 2026, 18:00 UTC: 10:00 in Los Angeles.
NOW = datetime(2026, 12, 16, 18, tzinfo=dt_timezone.utc)
URL = '/api/performance/weekly-zone-time/'
HR_ZONES = [[0, 120], [121, 140], [141, 160], [161, 180], [181, -1]]
HR_BOUNDS = [[0, 121], [121, 141], [141, 161], [161, 181], [181, None]]
HOUR = 3600


def power(ftp, *seconds):
    return {'ftp': ftp, 'seconds': list(seconds)}


def heart(*seconds, bounds=HR_BOUNDS):
    return {'bounds': bounds, 'seconds': list(seconds)}


@patch('training.services.weekly_zone_time.timezone.now', return_value=NOW)
@patch('training.views.trends.django_timezone.now', return_value=NOW)
class WeeklyZoneTimeTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('rider')
        self.client.force_login(user)
        self.athlete = Athlete.objects.create(user=user, name='Rider', ftp=250, performance_data_confirmed=True,
                                              timezone='America/Los_Angeles', health_data_consent_at=NOW,
                                              training_zones={'hr_zones': HR_ZONES})

    def ride(self, started, efforts=None, **fields):
        fields.setdefault('avg_power', 200)
        fields.setdefault('avg_hr', 140)
        return Activity.objects.create(athlete=self.athlete, name='Ride', started_at=started, duration_seconds=3600,
                                       best_efforts=efforts, **fields)

    def get(self, **params):
        return self.client.get(URL, params).json()

    def test_twelve_weeks_by_default_up_to_twenty_four(self, *_):
        data = self.get()
        self.assertEqual(len(data['weeks']), 12)
        self.assertEqual((data['weeks'][0], data['weeks'][-1]), ('2026-09-28', '2026-12-14'))
        self.assertEqual(len(data['power']['weeks']), 12)
        self.assertEqual([period['weeks'] for period in data['power']['periods']], [4, 8, 12])
        self.assertEqual(len(self.get(weeks=24)['weeks']), 24)
        for weeks in (11, 25, 'many'):
            self.assertEqual(self.client.get(URL, {'weeks': weeks}).status_code, 400)
        self.assertFalse(data['rule_confirmed'])

    def test_needs_training_data_consent(self, *_):
        Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=None)
        self.assertEqual(self.client.get(URL).status_code, 403)

    def test_power_zone_time_by_week_with_the_ftp_of_each_rides_day(self, *_):
        AthleteSetting.objects.create(athlete=self.athlete, field='ftp', value=200,
                                            effective_at=datetime(2026, 1, 1, tzinfo=dt_timezone.utc))
        AthleteSetting.objects.create(athlete=self.athlete, field='ftp', value=250,
                                            effective_at=datetime(2026, 12, 10, tzinfo=dt_timezone.utc))
        self.ride(datetime(2026, 12, 15, 17, tzinfo=dt_timezone.utc), {'power_zones': power(250, 0, 3000, 600, 0, 0, 0)})
        self.ride(datetime(2026, 12, 8, 17, tzinfo=dt_timezone.utc), {'power_zones': power(200, 0, 0, 0, 1200, 0, 0)})
        # Monday 01:00 UTC is still Sunday evening in Los Angeles: the week before.
        self.ride(datetime(2026, 12, 14, 1, tzinfo=dt_timezone.utc), {'power_zones': power(250, 60, 0, 0, 0, 0, 0)})
        self.ride(datetime(2026, 12, 15, 19, tzinfo=dt_timezone.utc), {'power_zones': power(200, 600, 0, 0, 0, 0, 0)})  # zoned with an FTP since replaced
        self.ride(datetime(2026, 12, 16, 15, tzinfo=dt_timezone.utc), {'power': {}}, avg_power=None, avg_hr=None)     # no power
        self.ride(datetime(2026, 12, 16, 16, tzinfo=dt_timezone.utc), {'power': {'5': {'value': 300}}})               # awaiting zones
        self.ride(datetime(2026, 12, 16, 17, tzinfo=dt_timezone.utc), {'power_zones': power(250, 600, 0, 0, 0, 0, 0)}, sport_type='Run')
        kept = self.ride(datetime(2026, 12, 15, 18, tzinfo=dt_timezone.utc), {'power_zones': power(250, 0, 600, 0, 0, 0, 0)})
        self.ride(datetime(2026, 12, 15, 18, tzinfo=dt_timezone.utc), {'power_zones': power(250, 0, 600, 0, 0, 0, 0)}, duplicate_of=kept)
        self.ride(datetime(2026, 9, 1, tzinfo=dt_timezone.utc), {'power_zones': power(200, 600, 0, 0, 0, 0, 0)})     # before the 12 weeks
        data = self.get()['power']
        self.assertEqual(data['zones'], ['Z1 Recovery', 'Z2 Endurance', 'Z3 Tempo', 'Z4 Threshold', 'Z5 VO2max', 'Z6 Anaerobic'])
        self.assertEqual(data['weeks'][-1], [0, 3600, 600, 0, 0, 0])
        self.assertEqual(data['weeks'][-2], [60, 0, 0, 1200, 0, 0])
        self.assertEqual(data['rides'], 4)
        self.assertEqual(data['left_out'], {'old_ftp': 1, 'no_power': 1, 'not_analysed': 1})

    def test_no_power_zones_without_a_confirmed_ftp(self, *_):
        Athlete.objects.filter(pk=self.athlete.pk).update(performance_data_confirmed=False)
        self.ride(datetime(2026, 12, 15, 17, tzinfo=dt_timezone.utc), {'power_zones': power(250, 0, 3000, 0, 0, 0, 0)})
        data = self.get()['power']
        self.assertEqual((data['rides'], data['left_out']), (0, {'no_ftp': 1}))

    def test_heart_rate_zone_time_with_the_zones_of_each_rides_day(self, *_):
        self.ride(datetime(2026, 12, 15, 17, tzinfo=dt_timezone.utc), {'heart_rate_zones': heart(600, 2400, 300, 0, 0)})
        self.ride(datetime(2026, 12, 15, 18, tzinfo=dt_timezone.utc), {'heart_rate_zones': heart(60, 0, 0, 0, 0, bounds=[[0, 151], [151, 161], [161, 171], [171, 181], [181, None]])})
        # Two zones on its day, correctly zoned with them, but not comparable with today's five.
        HeartRateZoneSetting.objects.create(athlete=self.athlete, zones=[[0, 149], [150, -1]],
                                            effective_at=datetime(2026, 11, 1, tzinfo=dt_timezone.utc))
        HeartRateZoneSetting.objects.create(athlete=self.athlete, zones=HR_ZONES,
                                            effective_at=datetime(2026, 12, 1, tzinfo=dt_timezone.utc))
        self.ride(datetime(2026, 11, 10, 18, tzinfo=dt_timezone.utc), {'heart_rate_zones': heart(60, 0, bounds=[[0, 150], [150, None]])})
        self.ride(datetime(2026, 12, 15, 19, tzinfo=dt_timezone.utc), {'power': {}}, avg_hr=None)
        self.ride(datetime(2026, 12, 15, 20, tzinfo=dt_timezone.utc), {'power': {}})
        data = self.get()['heart_rate']
        self.assertEqual(data['zones'], ['Z1', 'Z2', 'Z3', 'Z4', 'Z5'])
        self.assertEqual(data['weeks'][-1], [600, 2400, 300, 0, 0])
        self.assertEqual(data['rides'], 1)
        self.assertEqual(data['left_out'], {'old_zones': 1, 'other_zone_count': 1, 'no_heart_rate': 1, 'not_analysed': 1})

    def test_heart_rate_without_saved_zones_is_left_out(self, *_):
        # As after a Strava disconnect: the zones and their history go.
        Athlete.objects.filter(pk=self.athlete.pk).update(training_zones=None)
        self.athlete.heart_rate_zone_history.all().delete()
        self.ride(datetime(2026, 12, 15, 17, tzinfo=dt_timezone.utc), {'power': {}})
        self.ride(datetime(2026, 12, 15, 18, tzinfo=dt_timezone.utc), {'power': {}}, avg_hr=None)
        data = self.get()['heart_rate']
        self.assertEqual((data['zones'], data['rides'], data['left_out']), ([], 0, {'no_zones': 1, 'no_heart_rate': 1}))
        self.assertEqual(data['periods'][-1]['polarization'], None)

    def test_period_distribution_zone_3_share_and_polarization(self, *_):
        # Last 4 weeks: 8 h endurance, 12 min tempo, 12 min threshold, 1 h VO2max.
        self.ride(datetime(2026, 12, 15, 17, tzinfo=dt_timezone.utc), {'power_zones': power(250, 0, 8 * HOUR, 720, 720, HOUR, 0)})
        # Eight weeks ago: 4 h of tempo, which only the longer periods include.
        self.ride(datetime(2026, 10, 20, 17, tzinfo=dt_timezone.utc), {'power_zones': power(250, 0, 0, 4 * HOUR, 0, 0, 0)})
        periods = {period['weeks']: period for period in self.get()['power']['periods']}
        recent = periods[4]
        self.assertEqual(recent['seconds'], [0, 28800, 720, 720, 3600, 0])
        self.assertEqual(recent['pct'], [0.0, 85.1, 2.1, 2.1, 10.6, 0.0])
        self.assertEqual(recent['zone3_pct'], 2.1)
        # log10(0.851 / 0.0426 x 0.106 x 100) = 2.33, with more low than high time and more high than middle.
        self.assertEqual(recent['polarization'], {'index': 2.33, 'polarized': True,
                                                  'low_pct': 85.1, 'middle_pct': 4.3, 'high_pct': 10.6})
        self.assertEqual(periods[12]['zone3_pct'], 31.3)
        self.assertFalse(periods[12]['polarization']['polarized'])
        self.assertEqual(periods[8]['seconds'], recent['seconds'])


class PolarizationRuleTests(TestCase):
    def test_no_high_time_gives_zero_and_no_middle_time_uses_the_floor(self):
        self.assertEqual(polarization([0, 10 * HOUR, 0, 0, 0, 0], 'power')['index'], 0.0)
        # low 0.9, middle 0 (counted as 0.01), high 0.1: log10(0.9 / 0.01 x 0.1 x 100) = 2.95.
        self.assertEqual(polarization([0, 9 * HOUR, 0, 0, HOUR, 0], 'power')['index'], 2.95)

    def test_an_index_shown_as_the_cut_off_is_not_above_it(self):
        # low 0.9, middle 0.045, high 0.055: log10(0.9 / 0.045 x 0.055 x 100) = 2.0414 -> 2.04; just under the cut-off it shows 2.00.
        with patch('training.services.weekly_zone_time.rules.POLARIZED_INDEX', 2.04):
            self.assertFalse(polarization([0, 900 * 36, 45 * 36, 0, 55 * 36, 0], 'power')['polarized'])

    def test_the_floor_replaces_only_a_middle_share_of_zero(self):
        # low 98.7%, middle 0.5%, high 0.8%: log10(0.987 / 0.005 x 0.008 x 100) = 2.20, not 1.90 with a 1% floor.
        result = polarization([0, 98.7 * 360, 0.5 * 360, 0, 0.8 * 360, 0], 'power')
        self.assertEqual(result['index'], 2.2)
        self.assertTrue(result['polarized'])

    def test_too_little_time_or_unmapped_zones_give_no_index(self):
        self.assertIsNone(polarization([0, 2 * HOUR, 0, 0, 0, 0], 'power'))
        self.assertIsNone(polarization([HOUR] * 4, 'heart_rate'))
        self.assertIsNone(zone_split([0] * 6, 'power'))

    def test_high_share_for_block_response(self):
        self.assertEqual(zone_split([0, 3 * HOUR, 0, 0, HOUR, 0], 'power')['high'], 0.25)
        self.assertEqual(zone_split([HOUR, HOUR, 0, HOUR, HOUR], 'heart_rate')['high'], 0.5)
