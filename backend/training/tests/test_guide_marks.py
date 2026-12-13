from django.contrib.auth import get_user_model
from django.test import TestCase

from training.models import Athlete


class GuideMarkTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user('guide-rider')
        self.athlete = Athlete.objects.create(user=self.user, name='Rider', guides_read=['set-ftp'])
        self.client.force_login(self.user)

    def post(self, keys):
        return self.client.post('/api/guides/read/', {'keys': keys}, content_type='application/json')

    def test_adds_new_marks_once_and_returns_every_mark(self):
        response = self.post(['read-today', '/guides/ftp-test/', 'set-ftp', 'read-today'])
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'guides_read': ['set-ftp', 'read-today', '/guides/ftp-test/']})
        self.athlete.refresh_from_db()
        self.assertEqual(self.athlete.guides_read, ['set-ftp', 'read-today', '/guides/ftp-test/'])

    def test_marks_appear_on_the_athlete_and_cannot_be_written_through_it(self):
        self.assertEqual(self.client.get(f'/api/athletes/{self.athlete.pk}/').json()['guides_read'], ['set-ftp'])
        self.client.patch(f'/api/athletes/{self.athlete.pk}/', {'guides_read': []}, content_type='application/json')
        self.athlete.refresh_from_db()
        self.assertEqual(self.athlete.guides_read, ['set-ftp'])

    def test_refuses_anything_but_a_list_of_guide_keys(self):
        for body in ([], ['Bad Key'], ['https://example.com'], ['/guides/a/b/'], ['/guides/not-a-real-guide/'],
                     ['not-a-guide'], [1], 'set-ftp', ['set-ftp'] * 100):
            self.assertEqual(self.post(body).status_code, 400, body)
        self.athlete.refresh_from_db()
        self.assertEqual(self.athlete.guides_read, ['set-ftp'])

    def test_needs_a_signed_in_rider(self):
        self.client.logout()
        self.assertIn(self.post(['set-ftp']).status_code, (401, 403))


    def test_the_catalog_matches_every_guide_learn_can_mark(self):
        from training.views.guides import GUIDE_KEYS
        self.assertIn('read-a-ride', GUIDE_KEYS)
        self.assertIn('/guides/ftp-test/', GUIDE_KEYS)
        self.assertEqual(self.post(sorted(GUIDE_KEYS)).status_code, 200)
