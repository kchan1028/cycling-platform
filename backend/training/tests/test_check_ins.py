from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from training.models import Athlete, DailyCheckIn
from training.services.challenges import athlete_today
from training.tests.consent import withdrawal


class CheckInTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user('check-in-rider', password='pw')
        self.athlete = Athlete.objects.create(user=self.user, name='Rider', health_data_consent_at=timezone.now())
        self.client.force_login(self.user)
        self.today = athlete_today(self.athlete)

    def put(self, day, **fields):
        return self.client.put(f'/api/check-ins/{day}/', fields, content_type='application/json')

    def test_a_check_in_is_saved_replaced_and_listed(self):
        response = self.put(self.today, resting_hr=48, hrv_ms=72, sleep_hours='7.5', soreness=2, weight_kg='68.17')
        self.assertEqual(response.status_code, 200, response.content)
        saved = response.json()
        self.assertEqual({k: v for k, v in saved.items() if k != 'updated_at'},
                         {'date': self.today.isoformat(), 'resting_hr': 48, 'hrv_ms': 72,
                          'sleep_hours': 7.5, 'soreness': 2, 'weight_kg': 68.17, 'status': 'well', 'note': ''})
        # Saving the day again replaces it: a field left out is cleared, not kept.
        self.put(self.today, status='sick', note='Sore throat')
        self.put(self.today - timedelta(days=3), resting_hr=50)
        data = self.client.get('/api/check-ins/').json()
        self.assertEqual((data['today'], data['weight_unit']), (self.today.isoformat(), 'kg'))
        self.assertEqual([entry['date'] for entry in data['check_ins']],
                         [self.today.isoformat(), (self.today - timedelta(days=3)).isoformat()])
        self.assertEqual((data['check_ins'][0]['status'], data['check_ins'][0]['resting_hr']), ('sick', None))
        self.assertEqual(len(self.client.get('/api/check-ins/', {'days': 2}).json()['check_ins']), 1)

    def test_implausible_values_and_days_are_refused(self):
        for bad in ({'resting_hr': 20}, {'hrv_ms': 301}, {'sleep_hours': 17}, {'soreness': 0}, {'soreness': 6},
                    {'weight_kg': 24}, {'weight_kg': 301}, {'weight_kg': 'heavy'},
                    {'status': 'tired'}, {'note': 'x' * 501}):
            self.assertEqual(self.put(self.today, **bad).status_code, 400, bad)
        self.assertEqual(self.put(self.today + timedelta(days=1)).status_code, 400)
        self.assertEqual(self.put(self.today - timedelta(days=365)).status_code, 400)
        self.assertEqual(self.put('yesterday').status_code, 400)
        for body in ([], None, 'text'):
            self.assertEqual(self.client.put(f'/api/check-ins/{self.today}/', body, content_type='application/json').status_code, 400, body)
        self.assertEqual(self.client.get('/api/check-ins/', {'days': 0}).status_code, 400)
        self.assertEqual(self.client.get('/api/check-ins/', {'days': 'week'}).status_code, 400)
        self.assertFalse(DailyCheckIn.objects.exists())

    def test_a_logged_weight_leaves_the_profile_weight_alone(self):
        before = self.athlete.weight_kg
        self.assertEqual(self.put(self.today, weight_kg=68).status_code, 200)
        self.athlete.refresh_from_db()
        self.assertEqual(self.athlete.weight_kg, before)
        self.assertFalse(self.athlete.settings_history.filter(field='weight_kg', effective_at__isnull=False).exists())

    def test_a_check_in_can_be_deleted(self):
        self.put(self.today, resting_hr=48)
        self.assertEqual(self.client.delete(f'/api/check-ins/{self.today}/').status_code, 204)
        self.assertFalse(DailyCheckIn.objects.exists())
        # A check-in older than the editing window can still be deleted.
        DailyCheckIn.objects.create(athlete=self.athlete, date=self.today - timedelta(days=400), resting_hr=50)
        self.assertEqual(self.client.delete(f'/api/check-ins/{self.today - timedelta(days=400)}/').status_code, 204)
        self.assertFalse(DailyCheckIn.objects.exists())

    def test_today_is_the_riders_own_day(self):
        Athlete.objects.filter(pk=self.athlete.pk).update(timezone='Pacific/Kiritimati')  # UTC+14
        self.athlete.refresh_from_db()
        local_today = athlete_today(self.athlete)
        self.assertEqual(self.put(local_today, resting_hr=48).status_code, 200)
        self.assertEqual(self.client.get('/api/check-ins/').json()['today'], local_today.isoformat())

    def test_check_ins_need_health_consent(self):
        Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=None)
        self.assertEqual(self.put(self.today, resting_hr=48).status_code, 403)
        self.assertEqual(self.client.get('/api/check-ins/').status_code, 403)
        self.assertFalse(DailyCheckIn.objects.exists())

    def test_riders_only_see_their_own_check_ins(self):
        other = Athlete.objects.create(user=get_user_model().objects.create_user('other-rider'), name='Other',
                                       health_data_consent_at=timezone.now())
        DailyCheckIn.objects.create(athlete=other, date=self.today, resting_hr=60)
        self.assertEqual(self.client.get('/api/check-ins/').json()['check_ins'], [])
        self.client.delete(f'/api/check-ins/{self.today}/')
        self.assertTrue(DailyCheckIn.objects.filter(athlete=other).exists())

    def test_export_includes_and_consent_withdrawal_deletes_check_ins(self):
        self.put(self.today, resting_hr=48, note='Felt fresh', weight_kg=68)
        exported = self.client.get('/api/account/export/').json()
        self.assertEqual(float(exported['check_ins'][0]['weight_kg']), 68)
        self.assertEqual(exported['check_ins'][0]['note'], 'Felt fresh')
        self.assertEqual(self.client.post('/api/account/health-consent/', withdrawal(self.client),
                                          content_type='application/json').status_code, 200)
        self.assertFalse(DailyCheckIn.objects.exists())

    def test_a_save_from_a_stale_form_is_refused(self):
        # Two tabs open before any check-in: the first save wins, the second is told and nothing is lost.
        first = self.put(self.today, expected_updated_at=None, resting_hr=48, hrv_ms=72).json()
        stale = self.put(self.today, expected_updated_at=None, note='Only a note')
        self.assertEqual(stale.status_code, 409)
        self.assertEqual(stale.json()['check_in']['resting_hr'], 48)
        self.assertEqual(self.put(self.today, expected_updated_at='2020-01-01T00:00:00+00:00', note='x').status_code, 409)
        # Saving against the version it loaded works, and moves the version on.
        fresh = self.put(self.today, expected_updated_at=first['updated_at'], resting_hr=49)
        self.assertEqual(fresh.status_code, 200)
        self.assertEqual(self.put(self.today, expected_updated_at=first['updated_at'], resting_hr=50).status_code, 409)
        self.assertEqual(DailyCheckIn.objects.get().resting_hr, 49)

    def test_a_save_from_today_is_refused_once_the_day_has_changed(self):
        yesterday = self.today - timedelta(days=1)
        response = self.put(yesterday, for_today=True, resting_hr=48)
        self.assertEqual(response.status_code, 409)
        self.assertIn(self.today.isoformat(), response.json()['detail'])
        self.assertFalse(DailyCheckIn.objects.exists())
        self.assertEqual(self.put(self.today, for_today=True, resting_hr=48).status_code, 200)
        self.assertEqual(self.put(yesterday, resting_hr=50).status_code, 200)   # back-filling a past day still works
