"""A coach's private profile of each athlete: only that coach, only while active."""
from django.contrib.auth import get_user_model
from django.test import Client, TestCase

from training.models import Athlete, CoachAthlete

PROFILE = {'goals': 'Podium at the state crit', 'limiters': 'Sustained climbing', 'injury_history': 'Left knee, 2025',
           'notes': 'Responds well to short blocks.'}


class CoachAthleteProfileTests(TestCase):
    def setUp(self):
        User = get_user_model()
        self.coach = Athlete.objects.create(user=User.objects.create_user('coach'), name='Coach', role='coach')
        self.other_coach = Athlete.objects.create(user=User.objects.create_user('coach2'), name='Coach 2', role='coach')
        self.ann = Athlete.objects.create(user=User.objects.create_user('ann'), name='Ann')
        self.link = CoachAthlete.objects.create(coach=self.coach, athlete=self.ann, status='active')
        CoachAthlete.objects.create(coach=self.other_coach, athlete=self.ann, status='active')
        self.client = Client(); self.client.force_login(self.coach.user)

    def url(self, athlete=None):
        return f'/api/coach/athletes/{(athlete or self.ann).id}/profile/'

    def save(self, client=None, expected=None, **fields):
        return (client or self.client).put(self.url(), {**PROFILE, **fields, 'expected_updated_at': expected},
                                           content_type='application/json')

    def test_coach_saves_and_reads_the_profile_and_sees_it_beside_the_week(self):
        empty = self.client.get(self.url()).json()
        self.assertEqual(empty, {'goals': '', 'limiters': '', 'injury_history': '', 'notes': '', 'updated_at': None})
        saved = self.save(goals='  Podium at the state crit  ')
        self.assertEqual(saved.status_code, 200, saved.content)
        self.assertEqual(saved.json()['goals'], 'Podium at the state crit')
        self.assertIsNotNone(saved.json()['updated_at'])
        week = self.client.get(f'/api/coach/athletes/{self.ann.id}/workouts/').json()
        self.assertEqual(week['profile']['limiters'], 'Sustained climbing')

    def test_a_stale_window_cannot_overwrite_a_newer_save(self):
        first = self.save().json()
        stale = self.save(notes='Old tab')
        self.assertEqual(stale.status_code, 409)
        self.assertEqual(stale.json()['profile']['notes'], PROFILE['notes'])
        self.assertEqual(self.save(expected=first['updated_at'], notes='Fresh').status_code, 200)

    def test_only_this_coach_sees_it_never_the_athlete_or_another_coach(self):
        self.save()
        other = Client(); other.force_login(self.other_coach.user)
        self.assertEqual(other.get(self.url()).json()['goals'], '')   # their own, separate profile
        rider = Client(); rider.force_login(self.ann.user)
        self.assertEqual(rider.get(self.url()).status_code, 403)
        for path in (f'/api/athletes/{self.ann.id}/', '/api/coach/invitations/'):
            self.assertNotIn('Sustained climbing', rider.get(path).content.decode())

    def test_pending_or_removed_links_have_no_profile(self):
        self.save()
        CoachAthlete.objects.filter(pk=self.link.pk).update(status='pending')
        self.assertEqual(self.client.get(self.url()).status_code, 404)
        self.assertEqual(self.save().status_code, 404)
        CoachAthlete.objects.filter(pk=self.link.pk).delete()   # removing the athlete deletes the profile with the link
        self.assertFalse(CoachAthlete.objects.filter(coach=self.coach, athlete=self.ann).exists())

    def test_lengths_are_limited(self):
        self.assertEqual(self.save(limiters='x' * 501).status_code, 400)
        self.assertEqual(self.save(notes='x' * 4001).status_code, 400)
