"""Daily readiness is worked out by the app (the dashboard), never written by
the client: there is no /api/states/ to read or change it through."""
from django.contrib.auth import get_user_model
from django.test import TestCase

from training.models import Athlete, DailyState


class StatesApiRemovedTests(TestCase):
    def test_there_is_no_states_api(self):
        user = get_user_model().objects.create_user('no-states')
        self.client.force_login(user)
        Athlete.objects.create(user=user, name='Rider')
        self.assertEqual(self.client.get('/api/states/').status_code, 404)
        response = self.client.post('/api/states/', {'date': '2026-12-01', 'readiness': 99}, content_type='application/json')
        self.assertEqual(response.status_code, 404)
        self.assertFalse(DailyState.objects.exists())
