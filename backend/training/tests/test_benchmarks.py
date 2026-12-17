from datetime import timedelta
from importlib import import_module

from django.apps import apps
from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete, AthleteSetting, Climb, ClimbEffort, RecordedInterval, SavedRecording
from training.services.climbs import save_ride_climbs
from training.tests.test_climbs import climb_profile, ride_samples

NOW = timezone.now()


class BenchmarkTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user('rider', email='rider@example.com')
        self.athlete = Athlete.objects.create(user=self.user, name='Rider', health_data_consent_at=NOW,
                                              performance_data_confirmed=True)
        AthleteSetting.objects.filter(athlete=self.athlete).delete()
        AthleteSetting.objects.create(athlete=self.athlete, field='weight_kg', value=80)
        AthleteSetting.objects.create(athlete=self.athlete, field='weight_kg', value=70, effective_at=NOW - timedelta(days=5))
        self.athlete.refresh_from_db()
        self.client.force_login(self.user)

    def ride(self, days_ago, **fields):
        fields.setdefault('source', 'fit')
        return Activity.objects.create(athlete=self.athlete, started_at=NOW - timedelta(days=days_ago),
                                       duration_seconds=fields.pop('duration_seconds', 3600), name=f'Ride {days_ago}', **fields)

    def climb_ride(self, days_ago, **sample_options):
        ride = self.ride(days_ago)
        save_ride_climbs(ride, ride_samples(climb_profile(), length=3000, **sample_options),
                         self.athlete.health_data_consent_at)
        return ride

    def progress(self, kind, key):
        return self.client.get(f'/api/benchmarks/{kind}/', {'key': key})

    def test_lists_climbs_routes_and_saved_intervals(self):
        self.climb_ride(10)
        self.ride(9, route_label='River loop')
        kept = self.ride(3, route_label='river  LOOP')
        copy = self.ride(3, route_label='River loop')
        Activity.objects.filter(pk=copy.pk).update(duplicate_of=kept)
        RecordedInterval.objects.create(activity=self.ride(2), name='Hill rep', start_seconds=0, end_seconds=60, source='fit')
        options = self.client.get('/api/benchmarks/').json()['benchmarks']
        self.assertEqual([(option['kind'], option['attempts']) for option in options],
                         [('climb', 1), ('route', 2), ('interval', 1)])
        self.assertEqual(options[1]['name'], 'River loop')

    def test_climb_attempts_carry_heart_rate_and_efficiency_factor(self):
        old = self.climb_ride(20, watts=280, hr=160)
        recent = self.climb_ride(2, watts=250)
        ClimbEffort.objects.filter(activity=old).update(seconds=500)
        ClimbEffort.objects.filter(activity=recent).update(seconds=520)
        ClimbEffort.objects.filter(activity=recent).update(heart_rate_read=False)   # saved before heart rate was read
        Activity.objects.filter(pk=recent.pk).update(climbs_checked=False)
        data = self.progress('climb', Climb.objects.get().pk).json()
        first, latest = data['attempts']
        self.assertEqual((first['ride_id'], first['avg_hr'], first['efficiency_factor']), (old.pk, 160, 1.75))
        self.assertEqual(first['watts_per_kg'], 3.5)   # 280 W on the 80 kg in force that day
        AthleteSetting.objects.create(athlete=self.athlete, field='weight_kg', value=56, effective_at=NOW - timedelta(days=30))
        self.assertEqual(self.progress('climb', Climb.objects.get().pk).json()['attempts'][0]['watts_per_kg'], 5.0)
        Athlete.objects.filter(pk=self.athlete.pk).update(performance_data_confirmed=False)
        self.assertIsNone(self.progress('climb', Climb.objects.get().pk).json()['attempts'][0]['watts_per_kg'])
        Athlete.objects.filter(pk=self.athlete.pk).update(performance_data_confirmed=True)
        self.assertEqual((latest['avg_hr'], latest['efficiency_factor'], latest['hr_unread']), (None, None, 'pending'))
        self.assertIsNone(first['hr_unread'])
        self.assertEqual((data['best_id'], data['latest_id']), (first['id'], latest['id']))
        self.assertEqual(data['benchmark']['ef_power'], 'average')

    def test_route_attempts_use_weight_on_the_day_and_flag_conditions(self):
        self.ride(20, route_label='Loop', distance_km=40, avg_power=200, normalized_power=220, avg_hr=150,
                  duration_seconds=4000)
        self.ride(10, route_label='Loop', distance_km=40, avg_power=210, avg_power_source='estimated',
                  sport_type='VirtualRide', duration_seconds=3900)
        self.ride(2, route_label='Loop', distance_km=30, avg_power=210, normalized_power=231, avg_hr=140,
                  duration_seconds=3000)
        data = self.progress('route', 'loop').json()
        outdoor, indoor, short = data['attempts']
        self.assertEqual((outdoor['watts_per_kg'], outdoor['efficiency_factor']), (2.5, 1.47))
        self.assertEqual((short['watts_per_kg'], short['efficiency_factor']), (3.0, 1.65))
        self.assertEqual((indoor['indoor'], indoor['estimated_power'], indoor['avg_hr'], indoor['efficiency_factor']),
                         (True, True, None, None))
        self.assertEqual([attempt['partial'] for attempt in data['attempts']], [False, False, True])
        self.assertEqual(data['best_id'], indoor['id'])   # the short ride is fastest but partial
        self.assertEqual(data['latest_id'], short['id'])
        self.assertEqual(data['benchmark']['ef_power'], 'normalized')

    def test_interval_best_is_the_highest_power_and_weight_needs_confirming(self):
        Athlete.objects.filter(pk=self.athlete.pk).update(performance_data_confirmed=False)
        metrics = lambda power, hr: {'power': {'average': power, 'recorded_seconds': 300},
                                     'heart_rate': {'average': hr, 'recorded_seconds': 300 if hr else 0}}
        for days_ago, power, hr in ((9, 300, 165), (5, 320, None), (1, None, 150)):
            RecordedInterval.objects.create(activity=self.ride(days_ago), name='5 min test', start_seconds=100,
                                            end_seconds=400, source='fit', metrics=metrics(power, hr))
        data = self.progress('interval', '5 MIN test').json()
        first, best, latest = data['attempts']
        self.assertEqual(data['best_id'], best['id'])
        self.assertEqual((first['seconds'], first['efficiency_factor'], first['watts_per_kg'], first['no_weight']),
                         (300, 1.82, None, True))
        self.assertEqual((latest['avg_power'], latest['no_weight']), (None, False))
        self.assertFalse(data['benchmark']['weight_confirmed'])

    def test_needs_consent_a_known_kind_and_an_attempt(self):
        self.assertEqual(self.progress('segment', 'x').status_code, 400)
        self.assertEqual(self.progress('route', 'nowhere').status_code, 404)
        self.assertEqual(self.progress('climb', 'abc').status_code, 404)
        self.assertEqual(self.progress('climb', '²').status_code, 404)
        self.assertEqual(self.progress('climb', '9' * 40).status_code, 404)
        other = get_user_model().objects.create_user('other')
        Athlete.objects.create(user=other, name='Other', health_data_consent_at=NOW)
        self.climb_ride(3)
        self.client.force_login(other)
        self.assertEqual(self.progress('climb', Climb.objects.get().pk).status_code, 404)
        self.client.force_login(self.user)
        Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=None)
        self.assertEqual(self.client.get('/api/benchmarks/').status_code, 403)
        self.assertEqual(self.progress('climb', Climb.objects.get().pk).status_code, 403)

    def test_climbed_rides_that_can_be_read_again_are_rescanned_for_heart_rate(self):
        strava = self.climb_ride(5)
        Activity.objects.filter(pk=strava.pk).update(source='strava', strava_id=11)
        kept = self.climb_ride(4)
        SavedRecording.objects.create(activity=kept, filename='a.fit', sha256='x', size_bytes=1, stored_bytes=1, data=b'')
        gone = self.climb_ride(3)   # a FIT file that wasn't kept can't be read again
        import_module('training.migrations.0089_climb_effort_heart_rate').rescan_climbed_rides(apps, None)
        checked = dict(Activity.objects.values_list('pk', 'climbs_checked'))
        self.assertEqual((checked[strava.pk], checked[kept.pk], checked[gone.pk]), (False, False, True))

    def test_heart_rate_never_read_is_told_apart_from_none_recorded(self):
        ride = self.climb_ride(4)   # recorded without heart rate
        unread = self.climb_ride(3)
        ClimbEffort.objects.filter(activity=unread).update(heart_rate_read=False)   # its FIT file wasn't kept
        first, second = self.progress('climb', Climb.objects.get().pk).json()['attempts']
        self.assertEqual((first['ride_id'], first['hr_unread']), (ride.pk, None))
        self.assertEqual(second['hr_unread'], 'unavailable')
