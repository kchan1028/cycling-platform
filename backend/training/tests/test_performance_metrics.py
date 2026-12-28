from datetime import datetime, timedelta, timezone as dt_timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete
from training.services import analysis_rules as rules


def efforts(after_kj=None, **watts_by_seconds):
    saved = {'power': {seconds.lstrip('s'): {'value': watts, 'offset_seconds': 0}
                       for seconds, watts in watts_by_seconds.items()}}
    if after_kj is not None:
        saved['after_kj'] = {kj: {str(seconds): {'value': watts, 'offset_seconds': 0}
                                  for seconds, watts in by_seconds.items()}
                             for kj, by_seconds in after_kj.items()}
    return saved


class PerformanceMetricsTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('perf-rider')
        self.athlete = Athlete.objects.create(user=user, name='Rider', ftp=300, weight_kg=75,
                                              health_data_consent_at=timezone.now(), performance_data_confirmed=True)
        self.client.force_login(user)
        self.now = timezone.now()

    def ride(self, days_ago, name, **fields):
        return Activity.objects.create(athlete=self.athlete, name=name, sport_type='Ride',
                                       started_at=self.now - timedelta(days=days_ago),
                                       duration_seconds=3600, **fields)

    def metrics(self):
        return self.client.get('/api/performance/').json()

    def test_no_rides_returns_no_invented_numbers(self):
        data = self.metrics()
        self.assertEqual(data['power_curve'], [])
        self.assertEqual(data['peak_performances'], [])
        self.assertEqual(data['power_curve_rides'], {'in_window': 0, 'with_power': 0})
        self.assertIsNone(data['hr_vs_power']['efficiency_factor'])
        self.assertIsNone(data['cadence']['avg_rpm'])
        for invented in ('workout_completion_pct', 'rpe'):
            self.assertNotIn(invented, data)
        self.assertNotIn('readiness', data['training_load'])

    def test_power_curve_uses_best_saved_efforts_in_the_last_90_days(self):
        self.ride(3, 'Hill repeats', best_efforts=efforts(s5=900, s60=480, s300=360, s1200=310))
        self.ride(10, 'Long ride', best_efforts=efforts(s5=850, s1200=320, s3600=280))
        self.ride(200, 'Old race', best_efforts=efforts(s5=1200))
        self.ride(5, 'Commute')  # no saved efforts
        self.ride(-30, 'Wrong clock', best_efforts=efforts(s5=2000))  # dated in the future

        data = self.metrics()
        curve = {point['duration']: point for point in data['power_curve']}
        self.assertEqual({d: p['watts'] for d, p in curve.items()},
                         {'5s': 900, '1m': 480, '5m': 360, '20m': 320, '1h': 280})
        self.assertEqual(curve['20m']['ride'], 'Long ride')
        self.assertEqual(curve['20m']['w_kg'], 4.3)
        self.assertEqual(data['power_curve_rides'], {'in_window': 3, 'with_power': 2})

        # All-time peaks include the older race; FTP multiples never appear.
        peaks = {peak['title']: peak for peak in data['peak_performances']}
        self.assertEqual(peaks['Peak 5s Sprint']['value'], '1200 W')
        self.assertIn('Old race', peaks['Peak 5s Sprint']['detail'])
        self.assertNotIn(f'{int(300 * 3.8)} W', [peak['value'] for peak in data['peak_performances']])

    def test_efficiency_factor_only_uses_rides_with_power_and_heart_rate(self):
        self.ride(1, 'Both', normalized_power=200, avg_hr=140)
        self.ride(2, 'Heart rate only', avg_hr=100)
        self.ride(3, 'Average power only', avg_power=300, avg_hr=150)
        Activity.objects.create(athlete=self.athlete, name='Run', sport_type='Run', started_at=self.now,
                                duration_seconds=3600, normalized_power=100, avg_hr=150, distance_km=500)

        hr_vs_power = self.metrics()['hr_vs_power']
        self.assertEqual(hr_vs_power['rides'], 1)
        self.assertEqual(hr_vs_power['efficiency_factor'], round(200 / 140, 2))

    def test_ride_type_filters_power_durability_and_efficiency_together(self):
        self.ride(1, 'Trainer', is_indoor=True, normalized_power=240, avg_hr=150,
                  best_efforts=efforts(s300=350, after_kj={'1000': {300: 300}}))
        self.ride(2, 'Road', normalized_power=200, avg_hr=160,
                  best_efforts=efforts(s300=300, after_kj={'1000': {300: 260}}))
        for ride_type, name, watts, ef in (('indoor', 'Trainer', 350, 1.6), ('outdoor', 'Road', 300, 1.25)):
            with self.subTest(ride_type=ride_type):
                data = self.client.get('/api/performance/', {'ride_type': ride_type}).json()
                self.assertEqual(data['power_curve_rides'], {'in_window': 1, 'with_power': 1})
                self.assertEqual(data['power_curve'][0]['watts'], watts)
                self.assertEqual({point['ride'] for point in data['durability_trend']['points']}, {name})
                self.assertEqual(data['hr_vs_power']['efficiency_factor'], ef)
                self.assertEqual(data['period_comparison']['efficiency']['current'], {'value': ef, 'rides': 1})
        self.assertEqual(self.client.get('/api/performance/', {'ride_type': 'invalid'}).status_code, 400)

    def test_ride_records_ignore_other_sports(self):
        self.ride(1, 'Gran fondo', distance_km=160, normalized_power=0)
        Activity.objects.create(athlete=self.athlete, name='Ultra run', sport_type='Run', started_at=self.now,
                                duration_seconds=36000, distance_km=200)
        peaks = {peak['title']: peak for peak in self.metrics()['peak_performances']}
        self.assertEqual(peaks['Longest Ride']['sub'], 'Gran fondo')
        self.assertNotIn('Highest NP Activity', peaks)  # a zero reading is not a record

    def test_unavailable_and_denied_efforts_are_not_counted_as_power(self):
        self.ride(1, 'Denied', best_efforts={'denied': True})
        self.ride(2, 'No streams', best_efforts={'unavailable': True})
        self.ride(3, 'Power meter off', best_efforts=efforts(s5=0, s60=0))
        self.ride(4, 'Corrupt cache', best_efforts={'power': [300, 250]})
        data = self.metrics()
        self.assertEqual(data['power_curve'], [])
        self.assertEqual(data['power_curve_rides'], {'in_window': 4, 'with_power': 0})

    def test_durability_compares_power_after_work_with_fresh_power(self):
        self.ride(2, 'Fresh test', best_efforts=efforts(s300=400, s1200=330))
        self.ride(4, 'Long race', best_efforts=efforts(s300=380, s1200=300, after_kj={
            '1000': {300: 360, 1200: 297}, '2000': {300: 340}}))
        self.ride(6, 'Old analysis', best_efforts=efforts(s300=350))  # analysed before durability existed

        durability = self.metrics()['durability']
        self.assertEqual(durability['rides_analysed'], 1)
        first = durability['levels'][0]
        self.assertEqual(first['kj'], 1000)
        self.assertEqual(first['efforts'][0], {
            'duration': '5m', 'seconds': 300, 'watts': 360, 'fresh_watts': 400, 'retention_pct': 90,
            'ride': 'Long race', 'date': first['efforts'][0]['date'],
        })
        self.assertEqual(first['efforts'][1]['retention_pct'], 90)
        self.assertEqual([level['kj'] for level in durability['levels']], [1000, 2000])

    def test_no_durability_data(self):
        self.assertEqual(self.metrics()['durability'], {'rides_analysed': 0, 'levels': []})

    def test_power_to_weight_is_missing_without_a_saved_weight(self):
        self.assertEqual(self.metrics()['w_kg'], 4.0)
        Athlete.objects.filter(pk=self.athlete.pk).update(weight_kg=0)
        self.assertIsNone(self.metrics()['w_kg'])

    def test_strava_power_bests_count_when_higher_than_the_stream_analysis(self):
        self.ride(2, 'Strava only', power_bests={'20min': 330, '5s': 'bad'})
        self.ride(3, 'Both', power_bests={'5min': 350}, best_efforts=efforts(s300=370, s1200=300))
        data = self.metrics()
        curve = {point['duration']: (point['watts'], point['ride']) for point in data['power_curve']}
        self.assertEqual(curve, {'5m': (370, 'Both'), '20m': (330, 'Strava only')})
        self.assertEqual(data['power_curve_rides'], {'in_window': 2, 'with_power': 2})

    def test_dates_are_shown_in_the_riders_time_zone(self):
        Athlete.objects.filter(pk=self.athlete.pk).update(timezone='America/Los_Angeles')
        started = self.now.replace(hour=3, minute=0, second=0, microsecond=0) - timedelta(days=2)
        Activity.objects.create(athlete=self.athlete, name='Night ride', sport_type='Ride', started_at=started,
                                duration_seconds=3600, distance_km=40, best_efforts=efforts(s1200=300))
        local_day = (started - timedelta(hours=8)).date()  # 03:00 UTC is the previous evening in California
        data = self.metrics()
        self.assertEqual(data['power_curve'][0]['date'], local_day.isoformat())
        longest = {peak['title']: peak for peak in data['peak_performances']}['Longest Ride']
        self.assertEqual(longest['detail'], f'{local_day:%b} {local_day.day}, {local_day.year}')

    def test_default_profile_does_not_supply_power_to_weight_or_zones(self):
        Athlete.objects.filter(pk=self.athlete.pk).update(performance_data_confirmed=False)
        self.ride(2, 'Measured', best_efforts=efforts(s300=320))
        data = self.metrics()
        self.assertIsNone(data['w_kg'])
        self.assertEqual(data['power_zones'], [])
        self.assertEqual(data['power_curve'][0]['watts'], 320)
        self.assertIsNone(data['power_curve'][0]['w_kg'])

    def test_recorded_coasting_after_the_work_threshold_is_zero_watts(self):
        self.ride(1, 'Long ride', best_efforts=efforts(s300=300, after_kj={'1000': {300: 0}}))
        effort = self.metrics()['durability']['levels'][0]['efforts'][0]
        self.assertEqual((effort['watts'], effort['retention_pct']), (0, 0))


class PeriodComparisonTests(TestCase):
    """Efficiency, cadence and form tiles compare the last 28 days with the 28 before."""

    def setUp(self):
        user = get_user_model().objects.create_user('period-rider')
        self.athlete = Athlete.objects.create(user=user, name='Rider', ftp=300, weight_kg=75,
                                              health_data_consent_at=timezone.now(), performance_data_confirmed=True)
        self.client.force_login(user)
        self.now = timezone.now()

    def ride(self, days_ago, **fields):
        return Activity.objects.create(athlete=self.athlete, name='Ride', sport_type='Ride',
                                       started_at=self.now - timedelta(days=days_ago), duration_seconds=3600, **fields)

    def comparison(self):
        return self.client.get('/api/performance/').json()['period_comparison']

    def test_efficiency_and_cadence_compare_the_last_28_days_with_the_28_before(self):
        self.ride(3, normalized_power=220, avg_hr=140, avg_cadence=90)
        self.ride(10, normalized_power=240, avg_hr=150, avg_cadence=88)
        self.ride(12, avg_cadence=80)                                    # no power: cadence only
        self.ride(35, normalized_power=200, avg_hr=140, avg_cadence=84)
        self.ride(70, normalized_power=300, avg_hr=150, avg_cadence=100)  # older than both periods
        data = self.comparison()
        self.assertEqual(data['days'], 28)
        self.assertEqual(data['efficiency'], {'current': {'value': 1.59, 'rides': 2},   # 460 W over 290 bpm
                                              'previous': {'value': 1.43, 'rides': 1}})
        self.assertEqual(data['cadence'], {'current': {'value': 86.0, 'rides': 3}, 'previous': {'value': 84.0, 'rides': 1}})

    def test_form_compares_today_with_28_days_ago(self):
        self.ride(40, training_load=150)
        self.ride(2, training_load=200)
        form = self.comparison()['form']
        self.assertEqual(form['current'], self.client.get('/api/performance/').json()['training_load']['tsb'])
        self.assertNotEqual(form['current'], form['previous'])

    def test_empty_periods_are_null_not_zero(self):
        data = self.comparison()
        self.assertEqual(data['efficiency']['previous'], {'value': None, 'rides': 0})
        self.assertEqual(data['cadence']['current'], {'value': None, 'rides': 0})


class DurabilityTrendTests(TestCase):
    """Each ride's 5 and 20-minute power after more work, linked to its ride, with kJ/kg from that day's weight."""

    def setUp(self):
        from unittest.mock import patch
        user = get_user_model().objects.create_user('trend-rider')
        self.athlete = Athlete.objects.create(user=user, name='Rider', ftp=300, weight_kg=80,
                                              health_data_consent_at=timezone.now(), performance_data_confirmed=True)
        self.client.force_login(user)
        self.now = timezone.now()
        with patch('django.utils.timezone.now', return_value=self.now - timedelta(days=5)):
            self.athlete.weight_kg = 75   # the rider lost weight five days ago
            self.athlete.save(update_fields=['weight_kg'])

    def ride(self, days_ago, name, **fields):
        return Activity.objects.create(athlete=self.athlete, name=name, sport_type='Ride',
                                       started_at=self.now - timedelta(days=days_ago), duration_seconds=3600, **fields)

    def trend(self):
        return self.client.get('/api/performance/').json()['durability_trend']

    def test_each_rides_efforts_after_work_are_points_linked_to_the_ride(self):
        early = self.ride(10, 'Gran fondo', best_efforts=efforts(s300=380, after_kj={
            '1000': {300: 360, 1200: 300, 3600: 260}, '2000': {300: 330}}))
        late = self.ride(2, 'Long race', best_efforts=efforts(s300=390, after_kj={'1000': {300: 370}}))
        self.ride(3, 'Short ride', best_efforts=efforts(s300=400, after_kj={}))   # analysed, never reached 1,000 kJ
        self.ride(4, 'Old analysis', best_efforts=efforts(s300=350))              # analysed before durability
        self.ride(120, 'Last season', best_efforts=efforts(after_kj={'1000': {300: 340}}))   # outside 90 days

        trend = self.trend()
        self.assertEqual(trend['rides'], 2)
        points = [(p['ride_id'], p['seconds'], p['kj'], p['watts'], p['kj_per_kg']) for p in trend['points']]
        self.assertEqual(points, [
            (early.id, 300, 1000, 360, 12.5), (early.id, 1200, 1000, 300, 12.5), (early.id, 300, 2000, 330, 25.0),
            (late.id, 300, 1000, 370, 13.3),
        ])   # 60-minute efforts are left to the table; kJ/kg uses 80 kg before the change and 75 kg after

    def test_efforts_from_the_last_45_days_are_marked_apart_from_the_45_before(self):
        self.ride(44, 'Recent', best_efforts=efforts(s300=390, after_kj={'1000': {300: 370}}))
        self.ride(46, 'Earlier', best_efforts=efforts(s300=380, after_kj={'1000': {300: 360}}))
        self.assertEqual([(p['ride'], p['recent']) for p in self.trend()['points']],
                         [('Earlier', False), ('Recent', True)])

    def test_no_kj_per_kg_without_a_confirmed_weight(self):
        Athlete.objects.filter(pk=self.athlete.pk).update(performance_data_confirmed=False)
        self.ride(2, 'Long race', best_efforts=efforts(s300=390, after_kj={'1000': {300: 370}}))
        self.assertIsNone(self.trend()['points'][0]['kj_per_kg'])

    def test_no_trend_without_durability_data(self):
        self.assertEqual(self.trend(), {'rides': 0, 'points': []})

    def test_the_weight_history_is_read_once_for_all_rides(self):
        from django.db import connection
        from django.test.utils import CaptureQueriesContext
        for days in range(1, 9):
            self.ride(days, f'Ride {days}', best_efforts=efforts(s300=380, after_kj={'1000': {300: 360}}))
        with CaptureQueriesContext(connection) as queries:
            self.trend()
        self.assertLessEqual(sum('training_athletesetting' in q['sql'] for q in queries.captured_queries), 1)


class DurabilityRetentionTests(TestCase):
    """Each month's best 5 and 20-minute power after 2,000 kJ as a share of that month's best fresh power."""
    NOW = datetime(2026, 7, 20, 12, tzinfo=dt_timezone.utc)

    def setUp(self):
        user = get_user_model().objects.create_user('retention-rider')
        self.athlete = Athlete.objects.create(user=user, name='Rider', ftp=300, weight_kg=75,
                                              health_data_consent_at=self.NOW, performance_data_confirmed=True)
        self.client.force_login(user)

    def ride(self, day, name, **fields):
        return Activity.objects.create(athlete=self.athlete, name=name, sport_type='Ride', started_at=day,
                                       duration_seconds=3600, **fields)

    def retention(self, **params):
        with patch('django.utils.timezone.now', return_value=self.NOW):
            return self.client.get('/api/performance/', params).json()['durability_retention']

    @staticmethod
    def month(retention, month, seconds=300):
        row = next(row for row in retention['months'] if row['month'] == month)
        return next(d for d in row['durations'] if d['seconds'] == seconds)

    def test_a_month_shows_its_best_power_after_2000_kj_against_its_best_fresh_power(self):
        self.ride(datetime(2026, 7, 4, tzinfo=dt_timezone.utc), 'Fondo',
                  best_efforts=efforts(s300=300, s1200=280, after_kj={'2000': {300: 270, 1200: 250}}))
        self.ride(datetime(2026, 7, 11, tzinfo=dt_timezone.utc), 'Long ride',
                  best_efforts=efforts(s300=310, after_kj={'1000': {300: 300}, '2000': {300: 260}}))
        self.ride(datetime(2026, 7, 15, tzinfo=dt_timezone.utc), 'Short and hard',   # fresh best, no long work
                  best_efforts=efforts(s300=320, after_kj={}))
        retention = self.retention()
        self.assertEqual((retention['kj'], retention['min_rides'], retention['confirmed']), (2000, 2, False))
        self.assertEqual([row['month'] for row in retention['months']][::11], ['2025-08', '2026-07'])
        self.assertEqual(len(retention['months']), 12)
        self.assertEqual(self.month(retention, '2026-07'),
                         {'seconds': 300, 'rides': 2, 'watts': 270, 'fresh_watts': 320, 'retention_pct': 84})
        # Only one ride reached 2,000 kJ with a 20-minute effort: counted, left blank.
        self.assertEqual(self.month(retention, '2026-07', 1200),
                         {'seconds': 1200, 'rides': 1, 'watts': None, 'fresh_watts': None, 'retention_pct': None})
        self.assertEqual(self.month(retention, '2026-06')['rides'], 0)

    def test_the_minimum_rides_comes_from_the_analysis_rules(self):
        self.ride(datetime(2026, 6, 4, tzinfo=dt_timezone.utc), 'Fondo',
                  best_efforts=efforts(s300=300, after_kj={'2000': {300: 270}}))
        with patch.object(rules, 'RETENTION_MIN_RIDES', 1):
            self.assertEqual(self.month(self.retention(), '2026-06')['retention_pct'], 90)
        self.assertIsNone(self.month(self.retention(), '2026-06')['retention_pct'])

    def test_older_rides_and_the_other_ride_type_are_left_out(self):
        for day in (3, 10):
            self.ride(datetime(2025, 7, day, tzinfo=dt_timezone.utc), 'Last summer',   # before the 12 months
                      best_efforts=efforts(s300=300, after_kj={'2000': {300: 270}}))
            self.ride(datetime(2026, 5, day, tzinfo=dt_timezone.utc), 'Trainer', is_indoor=True,
                      best_efforts=efforts(s300=300, after_kj={'2000': {300: 240}}))
        self.assertNotIn('2025-07', [row['month'] for row in self.retention()['months']])
        self.assertEqual(self.month(self.retention(), '2026-05')['retention_pct'], 80)
        self.assertEqual(self.month(self.retention(ride_type='outdoor'), '2026-05')['rides'], 0)


class OnePassFormTests(TestCase):
    def test_form_on_an_earlier_day_matches_a_separate_calculation(self):
        from training.services.training import compute_pmc_for_athlete
        user = get_user_model().objects.create_user('pmc-rider')
        athlete = Athlete.objects.create(user=user, name='Rider')
        now = timezone.now()
        for days, load in ((60, 120), (35, 200), (20, 90), (3, 150)):
            Activity.objects.create(athlete=athlete, name='Ride', sport_type='Ride', duration_seconds=3600,
                                    started_at=now - timedelta(days=days), training_load=load)
        today = now.date()
        earlier = today - timedelta(days=28)
        both = compute_pmc_for_athlete(athlete, end_date=today, also_on=(earlier,))
        self.assertEqual(both['form'], compute_pmc_for_athlete(athlete, end_date=today)['form'])
        self.assertEqual(both['form_on'][earlier.isoformat()], compute_pmc_for_athlete(athlete, end_date=earlier)['form'])
