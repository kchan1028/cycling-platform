from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from training.models import Athlete
from training.services.category import estimate_category


class ProfileLimitTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('rider', password='password')
        self.athlete = Athlete.objects.create(user=user, name='Rider', weight_kg=70, health_data_consent_at=timezone.now())
        self.client.force_login(user)

    def save_weight(self, weight_kg):
        return self.client.patch(f'/api/athletes/{self.athlete.pk}/', {'weight_kg': weight_kg},
                                 content_type='application/json').status_code

    def test_a_weight_no_rider_has_is_refused(self):
        self.assertEqual([self.save_weight(kg) for kg in (5, 24.9, 25, 300, 301)], [400, 400, 200, 200, 400])

    def test_an_unlikely_weight_saved_before_the_limits_never_blocks_other_changes(self):
        for saved in (20, 320):
            Athlete.objects.filter(pk=self.athlete.pk).update(weight_kg=saved)
            response = self.client.patch(f'/api/athletes/{self.athlete.pk}/', {'weight_kg': saved, 'primary_goal': f'Goal {saved}'},
                                         content_type='application/json')
            self.athlete.refresh_from_db()
            self.assertEqual((response.status_code, self.athlete.weight_kg, self.athlete.primary_goal), (200, saved, f'Goal {saved}'))
            self.assertEqual(self.save_weight(saved + 0.5), 400)

    def test_no_gender_chosen_reads_differently_from_one_without_bands(self):
        self.assertEqual(estimate_category(self.athlete)['reason'], 'No gender is chosen, so there are no comparison bands to show.')
        self.athlete.gender = 'nonbinary'
        self.assertEqual(estimate_category(self.athlete)['reason'],
                         'No comparison benchmark is available for your selected gender.')
