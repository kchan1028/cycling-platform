from django.contrib.auth import get_user_model
from django.test import TestCase

from training.models import Athlete


class DistancePreferenceTests(TestCase):
    def test_profile_distance_unit_is_validated_and_saved_for_the_owner(self):
        rider = get_user_model().objects.create_user(username='rider')
        athlete = Athlete.objects.create(user=rider, name='Rider')
        other = get_user_model().objects.create_user(username='other')
        other_athlete = Athlete.objects.create(user=other, name='Other')
        self.client.force_login(rider)

        url = f'/api/athletes/{athlete.pk}/'
        self.assertEqual(self.client.get(url).json()['distance_unit'], 'km')
        response = self.client.patch(url, {'distance_unit': 'mi'}, content_type='application/json')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.client.get(url).json()['distance_unit'], 'mi')
        self.assertEqual(self.client.patch(url, {'distance_unit': 'yd'}, content_type='application/json').status_code, 400)
        self.assertEqual(
            self.client.patch(f'/api/athletes/{other_athlete.pk}/', {'distance_unit': 'mi'},
                              content_type='application/json').status_code,
            404,
        )
        other_athlete.refresh_from_db()
        self.assertEqual(other_athlete.distance_unit, 'km')

    def test_weight_units_persist_independently_of_distance_and_canonical_weight(self):
        rider = get_user_model().objects.create_user(username='weight-rider')
        athlete = Athlete.objects.create(user=rider, name='Rider', weight_kg=81.6466266, distance_unit='mi')
        self.client.force_login(rider)
        url = f'/api/athletes/{athlete.pk}/'
        self.assertEqual(self.client.get(url).json()['weight_unit'], 'kg')
        self.assertEqual(self.client.patch(url, {'weight_unit': 'lb'}, content_type='application/json').status_code, 200)
        profile = self.client.get(url).json()
        self.assertEqual(profile['weight_unit'], 'lb')
        self.assertEqual(profile['distance_unit'], 'mi')
        self.assertEqual(profile['weight_kg'], 81.6466266)
        self.assertEqual(self.client.patch(url, {'weight_unit': 'oz'}, content_type='application/json').status_code, 400)
