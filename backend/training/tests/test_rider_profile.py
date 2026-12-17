from datetime import datetime, timedelta, timezone as dt_timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from training.models import Activity, Athlete, AthleteSetting, CoachAthlete
from training.services.power_profile import plan_limiter

NOW = datetime(2026, 12, 16, 18, tzinfo=dt_timezone.utc)
PATH = '/api/performance/rider-profile/'


def efforts(after_2000=None, **watts_by_seconds):
    saved = {'power': {key.lstrip('s'): {'value': watts, 'offset_seconds': 0} for key, watts in watts_by_seconds.items()}}
    if after_2000 is not None:
        saved['after_kj'] = {'2000': {'1200': {'value': after_2000, 'offset_seconds': 0}}}
    return saved


def axes(series):
    return {axis['axis']: axis for axis in series['axes']}


@patch('django.utils.timezone.now', return_value=NOW)
class RiderProfileTests(TestCase):
    def setUp(self):
        self.rider = Athlete.objects.create(name='Rider', ftp=280, weight_kg=70, performance_data_confirmed=True,
                                            health_data_consent_at=NOW, user=get_user_model().objects.create_user('rider'))
        self.coach = Athlete.objects.create(name='Coach', role='coach', user=get_user_model().objects.create_user('coach'))

    def ride(self, days_ago, name='Ride', sport='Ride', race=False, after_2000=None, race_type='', **watts):
        return Activity.objects.create(athlete=self.rider, name=name, sport_type=sport, duration_seconds=3600, is_race=race,
                                       race_type=race_type, started_at=NOW - timedelta(days=days_ago),
                                       best_efforts=efforts(after_2000, **watts))

    def profile(self, query=''):
        self.client.force_login(self.rider.user)
        return self.client.get(PATH + query).json()

    def test_compares_the_last_90_days_the_90_before_all_time_and_races(self, _now):
        recent = self.ride(5, 'Hill repeats', s5=980, s60=560, s300=350, s1200=315, after_2000=280)
        self.ride(10, s5=700)
        self.ride(30, s1200=300)
        self.ride(120, 'Spring race', race=True, s5=1100, s60=600, s1200=320, after_2000=304)
        self.ride(400, 'Old best', s300=400)
        data = self.profile()
        series = {s['key']: s for s in data['series']}
        self.assertEqual([s['key'] for s in data['series']], ['recent', 'previous', 'all_time', 'races'])
        self.assertEqual((series['recent']['start'], series['recent']['end'], series['previous']['end']),
                         ('2026-09-17', '2026-12-16', '2026-09-17'))

        five = axes(series['recent'])['5']
        self.assertEqual((five['value'], five['watts'], five['ride_id'], five['ride'], five['date']),
                         (14.0, 980, recent.pk, 'Hill repeats', '2026-12-11'))
        # 280 W after 2,000 kJ against the same rides' best fresh 20 minutes (315 W).
        durability = axes(series['recent'])['durability']
        self.assertEqual((durability['value'], durability['watts'], durability['fresh_watts']), (89, 280, 315))

        self.assertEqual(axes(series['previous'])['5']['value'], 15.7)
        self.assertEqual(axes(series['previous'])['300'], {**axes(series['previous'])['300'], 'value': None, 'reason': 'no_effort'})
        self.assertEqual(axes(series['all_time'])['300']['value'], 5.7)
        self.assertEqual(axes(series['all_time'])['durability']['value'], 95)
        self.assertEqual((series['races']['rides'], axes(series['races'])['5']['ride']), (1, 'Spring race'))
        self.assertEqual(axes(series['races'])['300']['reason'], 'no_effort')

    def test_an_axis_without_an_effort_or_weight_says_why(self, _now):
        self.ride(5, s5=900, after_2000=250)
        data = self.profile()
        recent = axes(data['series'][0])
        self.assertEqual((recent['60']['value'], recent['60']['reason']), (None, 'no_effort'))
        # Work done but no fresh 20 minutes saved on that ride: no baseline, so no durability.
        self.assertEqual((recent['durability']['value'], recent['durability']['reason']), (None, 'no_effort'))
        self.assertEqual(axes(data['series'][3])['durability']['reason'], 'no_effort')

        self.rider.performance_data_confirmed = False
        self.rider.save(update_fields=['performance_data_confirmed'])
        five = axes(self.profile()['series'][0])['5']
        self.assertEqual((five['value'], five['reason'], five['watts']), (None, 'no_weight', 900))

    def test_durability_never_passes_100_percent_across_rides(self, _now):
        self.ride(5, after_2000=250)              # no fresh 20-minute best saved on this ride
        self.ride(10, s1200=200)
        self.assertIsNone(axes(self.profile()['series'][0])['durability']['value'])
        self.ride(15, s1200=240, after_2000=230)  # a ride with both counts
        durability = axes(self.profile()['series'][0])['durability']
        self.assertEqual((durability['value'], durability['watts'], durability['fresh_watts']), (96, 230, 240))

    def test_w_kg_uses_the_weight_on_the_efforts_day(self, _now):
        AthleteSetting.objects.filter(athlete=self.rider, field='weight_kg').update(effective_at=NOW - timedelta(days=30))
        AthleteSetting.objects.create(athlete=self.rider, field='weight_kg', value=80, effective_at=NOW - timedelta(days=200))
        self.ride(40, s1200=320)
        twenty = axes(self.profile()['series'][0])['1200']
        self.assertEqual((twenty['watts'], twenty['weight_kg'], twenty['value']), (320, 80, 4.0))
        # Fewer watts at a lighter weight is the higher W/kg, so it is the best on that axis.
        self.ride(10, s1200=315)
        twenty = axes(self.profile()['series'][0])['1200']
        self.assertEqual((twenty['watts'], twenty['weight_kg'], twenty['value']), (315, 70, 4.5))

    def test_the_weakest_axis_is_the_power_profiles_limiter(self, _now):
        self.ride(3, s5=900, s60=480)
        self.ride(5, s300=340, s1200=300)
        self.ride(8, s1200=250)
        weakest = self.profile()['weakest']
        self.assertEqual((weakest['axis'], weakest['label'], weakest['relative']), ('5', '5 s', 85))
        self.assertEqual(plan_limiter(self.rider, NOW)['seconds'], 5)

    def test_no_weakest_axis_when_the_block_cannot_be_judged_or_is_even(self, _now):
        self.ride(3, s5=1170, s60=585, s300=336, s1200=300)
        self.assertEqual(self.profile()['weakest'], {'judged': False, 'reason': 'few_rides', 'rides_with_power': 1})
        self.ride(4, s5=1170, s60=585, s300=336, s1200=300)
        self.ride(5, s5=1170, s60=585, s300=336, s1200=300)
        self.assertEqual(self.profile()['weakest'], {'judged': True, 'axis': None})

    def test_races_follow_the_chosen_kind_and_future_rides_are_left_out(self, _now):
        self.ride(20, 'Crit', race=True, s5=1200)
        self.ride(25, 'Zwift race', sport='VirtualRide', race=True, s5=1000)
        self.ride(-2, 'Wrong clock', race=True, s5=3000)
        races = lambda query: axes(self.profile(query)['series'][3])['5']['ride']
        self.assertEqual(races(''), 'Crit')
        self.assertEqual(races('?ride_type=indoor'), 'Zwift race')
        self.assertEqual(races('?ride_type=outdoor'), 'Crit')
        # Older clients sent indoor or outdoor as race_type.
        self.assertEqual(races('?race_type=indoor'), 'Zwift race')
        self.assertEqual(races('?race_type=outdoor'), 'Crit')
        self.assertEqual(self.profile('?race_type=outdoor')['race_type'], 'outdoor')
        self.assertEqual(self.profile('?ride_type=indoor')['ride_type'], 'indoor')
        self.assertEqual(self.client.get(PATH + '?ride_type=gravel').status_code, 400)

    def test_races_filter_by_race_type_and_count_the_untyped(self, _now):
        self.ride(10, 'Crit', race=True, race_type='criterium', s5=1200)
        self.ride(12, 'Gravel race', sport='GravelRide', race=True, race_type='gravel', s5=1100)
        self.ride(14, 'Old race', race=True, s5=1300)
        self.ride(16, 'Zwift race', sport='VirtualRide', race=True, s5=900)
        races = lambda query: self.profile(query)['series'][3]
        everything = self.profile('')
        self.assertEqual((everything['series'][3]['rides'], everything['untyped_races']), (4, 2))
        crits = self.profile('?race_type=criterium')
        self.assertEqual((crits['race_type'], crits['series'][3]['rides'], crits['untyped_races']), ('criterium', 1, 2))
        self.assertEqual(axes(crits['series'][3])['5']['ride'], 'Crit')
        self.assertEqual(races('?race_type=track')['rides'], 0)
        # Both filters together: the untyped count follows indoor or outdoor.
        outdoor = self.profile('?race_type=gravel&ride_type=outdoor')
        self.assertEqual((outdoor['series'][3]['rides'], outdoor['untyped_races']), (1, 1))
        # Older clients sent indoor or outdoor as race_type, and label the series from the race_type echoed back.
        legacy = self.profile('?race_type=indoor')
        self.assertEqual((legacy['race_type'], legacy['ride_type'], legacy['series'][3]['rides']), ('indoor', 'indoor', 1))
        self.assertEqual(axes(legacy['series'][3])['5']['ride'], 'Zwift race')
        self.assertEqual(self.client.get(PATH + '?race_type=indoor&ride_type=outdoor').status_code, 400)

    def test_coach_reads_it_only_with_an_active_link_and_consent(self, _now):
        self.ride(3, s5=1170, s1200=300)
        own = self.profile()
        path = f'/api/coach/athletes/{self.rider.pk}/rider-profile/'
        self.assertEqual(self.client.get(path).status_code, 403)   # a rider isn't a coach

        self.client.force_login(self.coach.user)
        link = CoachAthlete.objects.create(coach=self.coach, athlete=self.rider, status='pending')
        self.assertEqual(self.client.get(path).status_code, 404)
        link.status = 'active'
        link.save(update_fields=['status'])
        self.assertEqual(self.client.get(path).json(), own)
        self.assertEqual(self.client.post(path).status_code, 405)   # read-only

        self.rider.health_data_consent_at = None
        self.rider.save(update_fields=['health_data_consent_at'])
        self.assertEqual(self.client.get(path).status_code, 403)
        link.status = 'ended'
        link.save(update_fields=['status'])
        self.assertEqual(self.client.get(path).status_code, 404)
