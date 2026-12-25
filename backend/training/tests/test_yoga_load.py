"""Yoga is recorded and shown but adds no training load anywhere, while its time still counts."""
from datetime import datetime, timedelta, timezone as utc
from importlib import import_module
from unittest.mock import MagicMock, patch

from django.apps import apps
from django.contrib.auth import get_user_model
from django.test import TestCase

from training.models import Activity, Athlete
from training.services.monthly_recap import _fitness
from training.services.season_analysis import season_load
from training.services.strava import sync_athlete_activities

NOW = datetime(2026, 6, 17, 18, tzinfo=utc.utc)


class YogaLoadTests(TestCase):
    def setUp(self):
        self.athlete = Athlete.objects.create(user=get_user_model().objects.create_user('yogi'), name='Yogi', timezone='UTC',
                                              health_data_consent_at=NOW, strava_access_token='token')

    def add(self, sport, days_ago, **fields):
        return Activity.objects.create(athlete=self.athlete, name=sport, sport_type=sport, duration_seconds=3600,
                                       started_at=NOW - timedelta(days=days_ago), **fields)

    def load(self):
        return season_load(self.athlete, NOW.date(), NOW, utc.utc, until=NOW.date(), hours=True)

    def test_yoga_adds_time_but_no_load_even_when_rated(self):
        self.add('Yoga', 10, rpe=8)
        self.assertEqual(self.load()['days'], [])   # no load yet, so fitness hasn't started
        self.assertIsNone(_fitness(self.athlete, NOW.date(), NOW.date(), utc.utc))
        self.add('WeightTraining', 3)
        result = self.load()
        self.assertEqual(result['days'][0]['date'], '2026-06-14')
        self.assertEqual(result['strength_sessions'], 1)
        self.assertEqual(result['hours'], {'2026-06-07': 1.0, '2026-06-14': 1.0})

    @patch('training.services.strava.ensure_valid_token', return_value='token')
    @patch('training.services.strava.requests.get')
    def test_an_imported_yoga_session_saves_no_load(self, get, _token):
        acts = [{'id': 900 + index, 'name': sport, 'sport_type': sport, 'moving_time': 3600,
                 'start_date': f'2026-06-1{index}T08:00:00Z'} for index, sport in enumerate(('Yoga', 'WeightTraining'))]
        get.return_value = MagicMock(status_code=200, ok=True, json=MagicMock(return_value=acts))
        sync_athlete_activities(self.athlete)
        self.assertEqual(dict(Activity.objects.values_list('sport_type', 'training_load')), {'Yoga': 0, 'WeightTraining': 50})

    def test_the_migration_clears_only_yoga(self):
        self.add('Yoga', 2, training_load=50)
        self.add('Ride', 1, training_load=80)
        import_module('training.migrations.0096_yoga_adds_no_load').clear_yoga_load(apps, None)
        self.assertEqual(dict(Activity.objects.values_list('sport_type', 'training_load')), {'Yoga': 0, 'Ride': 80})
