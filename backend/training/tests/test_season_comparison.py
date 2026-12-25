"""Season comparison: this season's weeks beside the weeks 52 earlier, with gaps where rides can't support a value."""
from datetime import datetime, timedelta, timezone as dt_timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from training.models import Activity, Athlete, CoachAthlete
from training.services.season_comparison import season_comparison
from training.services.season_analysis import rider_zone
from training.tests.test_block_response import FTP, efforts

# Wednesday 17 June 2026, 18:00 UTC. The season's first week starts Monday 29 Dec 2025; this one is number 24.
NOW = datetime(2026, 6, 17, 18, tzinfo=dt_timezone.utc)
YEAR = timedelta(weeks=52)


class SeasonComparisonTests(TestCase):
    def setUp(self):
        self.rider = Athlete.objects.create(
            name='Rider', timezone='UTC', health_data_consent_at=NOW, ftp=FTP, performance_data_confirmed=True,
            user=get_user_model().objects.create_user('rider'))

    def ride(self, started, saved=None, load=50, **fields):
        return Activity.objects.create(
            athlete=self.rider, name='Ride', started_at=started, training_load=load,
            best_efforts=efforts() if saved is None else saved,
            **{'avg_hr': 140, 'avg_power': 170, 'normalized_power': 175, 'duration_seconds': 3600, **fields})

    def result(self, now=NOW, ride_type='all'):
        zone = rider_zone(self.rider)
        return season_comparison(self.rider, now.astimezone(zone).date(), now, zone, ride_type)

    def test_weeks_pair_with_the_week_52_earlier(self):
        self.ride(NOW - timedelta(hours=8))
        self.ride(NOW - YEAR - timedelta(hours=8), duration_seconds=7200)
        self.ride(NOW - YEAR + timedelta(days=3), duration_seconds=1800)   # later that week last year: left out until then
        result = self.result()
        self.assertEqual((len(result['weeks']), result['current'], result['season']), (53, 24, 2026))
        week = result['weeks'][24]
        self.assertEqual((week['start'], week['last_start']), ('2026-06-15', '2025-06-16'))
        self.assertEqual((week['this']['hours'], week['last']['hours']), (1, 2))
        self.assertIsNone(result['weeks'][25]['this'])                 # not ridden yet
        self.assertEqual(result['weeks'][25]['last']['hours'], 0)      # last season runs on past today

    def test_to_date_stops_at_the_same_weekday_last_season(self):
        self.ride(NOW - YEAR - timedelta(days=300))                     # rides reach back before last season
        self.ride(NOW - YEAR - timedelta(days=1), duration_seconds=7200)
        self.ride(NOW - YEAR + timedelta(days=1))
        self.ride(NOW - timedelta(days=1))
        to_date = self.result()['to_date']
        self.assertEqual((to_date['this']['date'], to_date['last']['date']), ('2026-06-17', '2025-06-18'))
        self.assertEqual((to_date['this']['hours'], to_date['last']['hours']), (1, 2))
        self.assertIsNotNone(to_date['last']['fitness'])

    def test_no_comparison_from_before_the_first_ride(self):
        self.ride(NOW - YEAR - timedelta(days=10))
        result = self.result()
        self.assertEqual(result['rides_from'], '2025-06-08')
        self.assertIsNone(result['weeks'][0]['last'])
        self.assertIsNotNone(result['weeks'][24]['last'])
        # Ten days of rides: the 42-day average hasn't settled, and the season's hours are incomplete.
        self.assertEqual(result['to_date']['last'], {'date': '2025-06-18', 'hours': None, 'fitness': None})

    def test_strength_only_history_gives_fitness_but_no_riding_hours(self):
        Activity.objects.create(athlete=self.rider, name='Gym', started_at=NOW - YEAR - timedelta(days=100),
                                duration_seconds=3600, training_load=0, sport_type='WeightTraining', rpe=6)
        self.ride(NOW - timedelta(days=10))
        result = self.result()
        self.assertEqual((result['rides_from'], result['load_from']), ('2026-06-07', '2025-03-10'))
        last = result['weeks'][24]['last']
        self.assertIsNone(last['hours'])
        self.assertIsNotNone(last['fitness'])
        self.assertIsNone(result['to_date']['last']['hours'])
        self.assertIsNotNone(result['to_date']['last']['fitness'])

    def test_rides_without_load_do_not_settle_fitness(self):
        self.ride(NOW - YEAR - timedelta(days=300), load=0, avg_power=None, normalized_power=None, avg_hr=None)
        self.ride(NOW - YEAR - timedelta(days=5))
        last = self.result()['to_date']['last']
        self.assertEqual((last['hours'], last['fitness']), (1, None))

    def test_a_first_ride_after_the_compared_day_is_not_zero_hours(self):
        now = datetime(2026, 1, 1, 18, tzinfo=dt_timezone.utc)
        self.ride(datetime(2025, 1, 5, 9, tzinfo=dt_timezone.utc))   # the same week as the compared 2 Jan 2025, later
        result = self.result(now)
        self.assertEqual(result['to_date']['last'], {'date': '2025-01-02', 'hours': None, 'fitness': None})

    def test_season_totals_start_on_1_january(self):
        self.ride(datetime(2024, 12, 31, 9, tzinfo=dt_timezone.utc))    # in each season's first week,
        self.ride(datetime(2025, 12, 30, 9, tzinfo=dt_timezone.utc))    # but in the year before it
        self.ride(datetime(2025, 1, 1, 9, tzinfo=dt_timezone.utc), duration_seconds=7200)
        result = self.result()
        self.assertEqual((result['to_date']['this']['hours'], result['to_date']['last']['hours']), (0, 2))
        self.assertEqual((result['weeks'][0]['this']['hours'], result['weeks'][0]['last']['hours']), (1, 3))
        # 31 Dec 2026 pairs with 1 Jan 2026, whose rides belong to this season's total, not last season's.
        self.ride(datetime(2026, 1, 1, 9, tzinfo=dt_timezone.utc))
        to_date = self.result(datetime(2026, 12, 31, 18, tzinfo=dt_timezone.utc))['to_date']
        self.assertEqual((to_date['this']['hours'], to_date['last']['hours']), (1, 3))

    def test_every_day_counts_around_each_new_year(self):
        """An hour a day for years: each total must equal its days, whichever weekday 1 January falls on."""
        start = datetime(2025, 1, 1, 9, tzinfo=dt_timezone.utc)
        Activity.objects.bulk_create(Activity(
            athlete=self.rider, name='Ride', started_at=start + timedelta(days=index), duration_seconds=3600)
            for index in range((datetime(2034, 1, 10, tzinfo=dt_timezone.utc) - start).days))
        for year in range(2027, 2034):   # 1 January on every weekday, leap years included
            for month, day in ((1, 1), (1, 2), (1, 9), (3, 1), (12, 30), (12, 31)):
                now = datetime(year, month, day, 18, tzinfo=dt_timezone.utc)
                with self.subTest(now=now.date()):
                    result = self.result(now)
                    paired = min((now - YEAR).date(), now.date().replace(year=year - 1, month=12, day=31))
                    self.assertEqual(result['to_date']['this']['hours'], now.timetuple().tm_yday)
                    self.assertEqual(result['to_date']['last']['hours'], paired.timetuple().tm_yday)
                    weeks = result['weeks']
                    self.assertLessEqual(weeks[0]['last_start'], f'{year - 1}-01-07')
                    self.assertGreaterEqual(weeks[-1]['start'], f'{year}-12-25')
                    self.assertGreaterEqual(weeks[-1]['last_start'], f'{year - 1}-12-25')
                    for index, week in enumerate(weeks):
                        if index != result['current']:
                            began = datetime.fromisoformat(week['last_start']).date()
                            ridden = min(7, (now.date() - began).days + 1)   # a week still under way in January
                            self.assertEqual(week['last'] and week['last']['hours'], ridden if ridden > 0 else None)
                    pair = result['weeks'][result['current']]
                    self.assertEqual((pair['this']['hours'], pair['last']['hours']), (now.weekday() + 1,) * 2)

    def test_a_first_ride_by_7_january_counts_as_a_full_season(self):
        ride = self.ride(datetime(2025, 1, 7, 9, tzinfo=dt_timezone.utc))
        self.assertEqual(self.result()['to_date']['last']['hours'], 1)
        ride.started_at += timedelta(days=1)
        ride.save()
        self.assertIsNone(self.result()['to_date']['last']['hours'])

    def test_no_rides(self):
        result = self.result()
        self.assertIsNone(result['rides_from'])
        self.assertTrue(all(week['this'] is None and week['last'] is None for week in result['weeks']))

    def test_rolling_values_need_enough_rides_on_each_side(self):
        for days in (1, 5, 9):
            self.ride(NOW - timedelta(days=days), saved=efforts(five=300 + days))
        self.ride(NOW - YEAR - timedelta(days=1), saved=efforts(five=400))
        week = self.result()['weeks'][24]
        self.assertEqual((week['this']['best_power'], week['this']['ef']), ({'300': 309, '1200': None}, 1.25))
        self.assertEqual((week['last']['best_power'], week['last']['ef']), ({'300': None, '1200': None}, None))

    def test_a_part_finished_week_keeps_its_full_rolling_window(self):
        for back in (timedelta(0), YEAR):
            for days in (1, 10, 26):   # 26 days back is outside 28 days counted from the end of the week
                self.ride(NOW - back - timedelta(days=days), saved=efforts(five=300 + days))
        self.ride(NOW - YEAR + timedelta(days=2), saved=efforts(five=500))   # after this weekday last season
        week = self.result()['weeks'][24]
        self.assertEqual((week['this']['best_power']['300'], week['last']['best_power']['300']), (326, 326))

    def test_the_last_days_of_december_keep_a_week(self):
        now = datetime(2026, 12, 30, 18, tzinfo=dt_timezone.utc)
        self.ride(now - timedelta(days=1))
        self.ride(now - YEAR)
        result = self.result(now)
        self.assertEqual((len(result['weeks']), result['current']), (53, 52))
        self.assertEqual((result['weeks'][52]['this']['hours'], result['weeks'][52]['last']['hours']), (1, 1))

    def test_the_first_of_january_shows_all_of_last_season(self):
        now = datetime(2027, 1, 1, 18, tzinfo=dt_timezone.utc)
        self.ride(now - timedelta(days=200))
        result = self.result(now)
        self.assertEqual((result['season'], result['current'], len(result['weeks'])), (2027, 0, 53))
        self.assertIsNotNone(result['weeks'][51]['last'])
        self.assertEqual(result['weeks'][52]['last_start'], '2026-12-28')   # holds 28 to 31 December
        self.assertIsNotNone(result['weeks'][52]['last'])

    @patch('training.views.season_analysis.timezone.now', return_value=NOW)
    def test_the_rider_and_an_active_coach_see_it_with_consent(self, _now):
        self.ride(NOW - timedelta(days=1))
        path = '/api/performance/season-comparison/'
        self.assertIn(self.client.get(path).status_code, (401, 403))
        self.client.force_login(self.rider.user)
        own = self.client.get(path)
        self.assertEqual(own.status_code, 200)
        self.assertEqual(self.client.get(path + '?ride_type=gravel').status_code, 400)
        coach = Athlete.objects.create(name='Coach', role='coach', user=get_user_model().objects.create_user('coach'))
        link = CoachAthlete.objects.create(coach=coach, athlete=self.rider, status='active')
        self.client.force_login(coach.user)
        path = f'/api/coach/athletes/{self.rider.pk}/season-comparison/'
        self.assertEqual(self.client.get(path).json(), own.json())
        self.rider.health_data_consent_at = None
        self.rider.save()
        self.assertEqual(self.client.get(path).status_code, 403)
        link.status = 'pending'
        link.save()
        self.assertEqual(self.client.get(path).status_code, 404)
