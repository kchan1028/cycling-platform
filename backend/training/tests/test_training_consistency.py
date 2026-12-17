"""Training consistency on Training analysis: a day for each of the last 12 months (load, hours and what kind of day
it was) and each week's change in fitness against the ramp band, with weeks above it at risk by This Week's rule."""
from datetime import date, datetime, time, timedelta, timezone as dt_timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from training.models import Activity, Athlete, DailyCheckIn, Workout
from training.services import analysis_rules as rules
from training.services.season_analysis import STEEP_RAMP, steep_ramp, strength_load, week_load
from training.services.training_consistency import ramp_band, training_consistency

UTC = dt_timezone.utc
TODAY = date(2026, 10, 7)   # a Wednesday
NOW = datetime.combine(TODAY, time(20), UTC)
FIRST_RIDE = date(2026, 8, 3)   # a Monday
BIG_WEEK = date(2026, 9, 7)     # a Monday


def at(day, hour=9):
    return datetime.combine(day, time(hour), UTC)


class TrainingConsistencyTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('steady@example.com', email='steady@example.com', password='x')
        self.athlete = Athlete.objects.create(user=user, name='Steady', timezone='UTC', health_data_consent_at=NOW)

    def ride(self, day, **fields):
        fields.setdefault('duration_seconds', 3600)
        return Activity.objects.create(athlete=self.athlete, name='Ride', sport_type=fields.pop('sport_type', 'Ride'),
                                       distance_km=30, started_at=at(day), **fields)

    def consistency(self):
        return training_consistency(self.athlete, TODAY, NOW, UTC)

    def test_the_band_and_the_steep_rule_come_from_analysis_rules(self):
        self.assertEqual((rules.RAMP_BAND_LOW, rules.RAMP_BAND_HIGH), (3, 7))
        self.assertEqual(STEEP_RAMP, rules.RAMP_BAND_HIGH)
        self.assertEqual([ramp_band(value) for value in (None, -4, 2.9, 3, 7, 7.1)],
                         [None, 'below', 'below', 'within', 'within', 'above'])
        self.assertEqual([steep_ramp(value) for value in (None, 7, 7.1)], [False, False, True])
        result = self.consistency()
        self.assertEqual(result['band'], {'low': 3, 'high': 7})
        self.assertIs(result['band_confirmed'], False)

    def test_twelve_months_of_whole_weeks_ending_today(self):
        result = self.consistency()
        first = date.fromisoformat(result['days'][0]['date'])
        self.assertEqual(first.weekday(), 0)
        self.assertLessEqual(first, TODAY - timedelta(days=364))
        self.assertGreater(first, TODAY - timedelta(days=371))
        self.assertEqual(result['days'][-1]['date'], TODAY.isoformat())
        self.assertEqual(len(result['weeks']), (TODAY - first).days // 7 + 1)
        self.assertTrue(result['weeks'][-1]['partial'])
        self.assertFalse(any(week['partial'] for week in result['weeks'][:-1]))
        # No rides at all: every day has no data and no week has a ramp.
        self.assertEqual({day['kind'] for day in result['days']}, {'no_data'})
        self.assertEqual({week['ramp'] for week in result['weeks']}, {None})

    def test_each_kind_of_day(self):
        self.ride(FIRST_RIDE, training_load=100, avg_power=200)
        self.ride(FIRST_RIDE, sport_type='WeightTraining', duration_seconds=1800)
        DailyCheckIn.objects.create(athlete=self.athlete, date=FIRST_RIDE + timedelta(days=2), status='sick')
        Workout.objects.create(athlete=self.athlete, name='Endurance', workout_type='Endurance', duration_minutes=60,
                               scheduled_date=FIRST_RIDE + timedelta(days=3))
        Workout.objects.create(athlete=self.athlete, name='Rest', workout_type='Rest', duration_minutes=0,
                               scheduled_date=FIRST_RIDE + timedelta(days=4))
        Workout.objects.create(athlete=self.athlete, name='Draft', workout_type='Endurance', duration_minutes=60,
                               scheduled_date=FIRST_RIDE + timedelta(days=5), is_draft=True)
        self.ride(FIRST_RIDE + timedelta(days=8), duration_seconds=2700)   # no power, heart rate or load: time only
        self.ride(BIG_WEEK + timedelta(days=1), training_load=80, avg_power=210)
        DailyCheckIn.objects.create(athlete=self.athlete, date=BIG_WEEK + timedelta(days=1), status='injured')

        days = {day['date']: day for day in self.consistency()['days']}
        def day(offset, base=FIRST_RIDE):
            return days[(base + timedelta(days=offset)).isoformat()]

        self.assertEqual(day(-1)['kind'], 'no_data')
        self.assertEqual(day(0), {'date': FIRST_RIDE.isoformat(), 'kind': 'trained', 'load': round(100 + strength_load(30), 1),
                                  'hours': 1.5, 'status': None})
        self.assertEqual(day(1)['kind'], 'rest')
        self.assertEqual((day(2)['kind'], day(2)['status']), ('paused', 'sick'))
        self.assertEqual(day(3)['kind'], 'planned')
        self.assertEqual(day(4)['kind'], 'rest')   # a planned rest day is a rest day
        self.assertEqual(day(5)['kind'], 'rest')   # drafts aren't planned yet
        self.assertEqual((day(8)['kind'], day(8)['load'], day(8)['hours']), ('trained', 0, 0.75))
        self.assertEqual((day(1, BIG_WEEK)['kind'], day(1, BIG_WEEK)['status']), ('trained', 'injured'))

    def test_a_week_above_the_band_is_at_risk_by_this_weeks_rule(self):
        self.ride(FIRST_RIDE, training_load=100, avg_power=200)
        for offset in range(7):
            self.ride(BIG_WEEK + timedelta(days=offset), training_load=150, avg_power=230)

        weeks = {week['start']: week for week in self.consistency()['weeks']}
        first = weeks[FIRST_RIDE.isoformat()]
        self.assertEqual((first['ramp'], first['band'], first['at_risk']), (round(100 / 42 * (41 / 42) ** 6, 1), 'below', False))
        self.assertIsNone(weeks[(FIRST_RIDE - timedelta(days=7)).isoformat()]['ramp'])
        self.assertLess(weeks[(FIRST_RIDE + timedelta(days=7)).isoformat()]['ramp'], 0)

        big = weeks[BIG_WEEK.isoformat()]
        this_week = week_load(self.athlete, BIG_WEEK, TODAY, NOW, UTC)
        self.assertEqual((big['ramp'], big['at_risk']), (this_week['ramp'], this_week['steep']))
        self.assertTrue(big['at_risk'])
        self.assertEqual(big['band'], 'above')
        self.assertEqual(this_week['steep_limit'], rules.RAMP_BAND_HIGH)

    def test_rides_with_time_but_no_load_count_before_any_loaded_ride(self):
        self.ride(FIRST_RIDE, duration_seconds=5400)
        days = {day['date']: day for day in self.consistency()['days']}
        self.assertEqual((days[FIRST_RIDE.isoformat()]['kind'], days[FIRST_RIDE.isoformat()]['hours']), ('trained', 1.5))
        self.assertEqual(days[(FIRST_RIDE + timedelta(days=1)).isoformat()]['kind'], 'no_data')

    def test_planned_days_show_only_for_all_cycling(self):
        self.ride(FIRST_RIDE, training_load=100, avg_power=200, is_indoor=True)
        Workout.objects.create(athlete=self.athlete, name='Endurance', workout_type='Endurance', duration_minutes=60,
                               scheduled_date=FIRST_RIDE + timedelta(days=1))
        def kind(ride_type):
            days = {day['date']: day for day in training_consistency(self.athlete, TODAY, NOW, UTC, ride_type)['days']}
            return days[(FIRST_RIDE + timedelta(days=1)).isoformat()]['kind']
        self.assertEqual(kind('all'), 'planned')
        self.assertEqual(kind('indoor'), 'rest')

    @patch('training.views.season_analysis.timezone.now', return_value=NOW)
    def test_the_analysis_reply_carries_consistency_only_with_consent(self, _now):
        self.ride(FIRST_RIDE, training_load=100, avg_power=200)
        self.client.force_login(self.athlete.user)
        reply = self.client.get('/api/performance/analysis/').json()
        self.assertEqual(reply['consistency'], self.consistency())
        self.athlete.health_data_consent_at = None
        self.athlete.save(update_fields=['health_data_consent_at'])
        self.assertEqual(self.client.get('/api/performance/analysis/').status_code, 403)
