"""Weekly hours by intensity: rides bucketed into the rider's Monday-Sunday
weeks and rated easy, moderate or hard, beside the hours planned at each level."""
from datetime import date, datetime, timezone as dt_timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete, Workout
from training.services.weekly_intensity import planned_level

# Wednesday 16 Dec 2026, 18:00 UTC: 10:00 in Los Angeles.
NOW = datetime(2026, 12, 16, 18, tzinfo=dt_timezone.utc)
URL = '/api/performance/weekly-intensity/'


@patch('training.views.trends.django_timezone.now', return_value=NOW)
class WeeklyIntensityTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('rider')
        self.client.force_login(user)
        self.athlete = Athlete.objects.create(user=user, name='Rider', ftp=250, performance_data_confirmed=True,
                                              timezone='America/Los_Angeles', health_data_consent_at=timezone.now())

    def ride(self, started, seconds=3600, **fields):
        return Activity.objects.create(athlete=self.athlete, name=fields.pop('name', 'Ride'), started_at=started,
                                       duration_seconds=seconds, **fields)

    def week(self, data, start):
        return next(week for week in data['weeks'] if week['week_start'] == start)

    def test_twelve_weeks_end_with_the_current_week(self, _now):
        data = self.client.get(URL).json()
        self.assertEqual(data['today'], '2026-12-16')
        self.assertEqual(len(data['weeks']), 12)
        self.assertEqual(data['weeks'][0]['week_start'], '2026-09-28')
        self.assertEqual(data['weeks'][-1]['week_start'], '2026-12-14')

    def test_rides_are_rated_and_bucketed_in_the_riders_week(self, _now):
        self.ride(datetime(2026, 12, 14, 17, tzinfo=dt_timezone.utc), avg_power=140)            # 56% FTP: easy
        self.ride(datetime(2026, 12, 15, 17, tzinfo=dt_timezone.utc), 5400, avg_power=170)      # 68%: moderate
        self.ride(datetime(2026, 12, 16, 15, tzinfo=dt_timezone.utc), 1800, name='VO2 5x4')     # named intervals: hard
        self.ride(datetime(2026, 12, 15, 19, tzinfo=dt_timezone.utc), 1800)                     # nothing to rate
        # Monday 01:00 UTC is still Sunday evening in Los Angeles: the week before.
        self.ride(datetime(2026, 12, 14, 1, tzinfo=dt_timezone.utc), 7200, avg_power=140)
        self.ride(datetime(2026, 12, 15, 20, tzinfo=dt_timezone.utc), 3600, sport_type='Run')  # not a ride
        data = self.client.get(URL).json()
        self.assertEqual(self.week(data, '2026-12-14')['ridden'], {'easy': 1.0, 'moderate': 1.5, 'hard': 0.5, 'unknown': 0.5})
        self.assertEqual(self.week(data, '2026-12-07')['ridden']['easy'], 2.0)

    def test_planned_hours_by_target_intensity_skip_rest_strength_and_drafts(self, _now):
        day = date(2026, 12, 17)
        for name, kind, intensity, minutes, draft in (
                ('Endurance', 'Endurance', .65, 120, False), ('Long steady', 'Custom', .72, 60, False),
                # Warm-up and recoveries pull a 2x12 tempo session's average target to 0.68.
                ('2x12 tempo', 'Tempo', .68, 60, False), ('Gym', 'Strength', 0, 45, False),
                ('Off', 'Rest', 0, 0, False), ('Draft VO2', 'VO2', 1.1, 60, True)):
            Workout.objects.create(athlete=self.athlete, scheduled_date=day, name=name, workout_type=kind,
                                   target_intensity=intensity, duration_minutes=minutes, is_draft=draft)
        week = self.week(self.client.get(URL).json(), '2026-12-14')
        self.assertEqual(week['planned'], {'easy': 2.0, 'moderate': 1.0, 'hard': 1.0})

    def test_planned_level_uses_the_type_then_the_target(self, _now):
        self.assertEqual([planned_level(.68, kind) for kind in ('Tempo', 'Recovery', 'Durability')], ['hard', 'easy', 'moderate'])
        self.assertEqual([planned_level(v, 'Custom') for v in (.5, .69, .7, .79, .8, 1.1)],
                         ['easy', 'easy', 'moderate', 'moderate', 'hard', 'hard'])

    def test_needs_training_data_consent(self, _now):
        Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=None)
        self.assertEqual(self.client.get(URL).status_code, 403)
