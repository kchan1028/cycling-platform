"""Who can change an event a coach put on an athlete's calendar: the coach while
they coach the athlete; the athlete can remove it but not rewrite it."""
from django.contrib.auth import get_user_model
from django.test import Client, TestCase

from training.models import Athlete, CoachAthlete, Event


class CoachEventAccessTests(TestCase):
    def setUp(self):
        users = get_user_model().objects
        self.rider = Athlete.objects.create(user=users.create_user('event-rider'), name='Rider')
        self.coach = Athlete.objects.create(user=users.create_user('event-coach'), name='Coach', role='coach')
        self.link = CoachAthlete.objects.create(coach=self.coach, athlete=self.rider, status='active')
        self.as_coach = Client(); self.as_coach.force_login(self.coach.user)
        self.as_rider = Client(); self.as_rider.force_login(self.rider.user)
        created = self.as_coach.post(f'/api/coach/athletes/{self.rider.pk}/events/', {
            'title': 'Club race', 'event_type': 'race', 'event_date': '2027-05-01', 'priority': 'A'},
            content_type='application/json')
        self.assertEqual(created.status_code, 201, created.content)
        self.url = f"/api/events/{created.json()['id']}/"

    def patch(self, client, **fields):
        return client.patch(self.url, fields, content_type='application/json')

    def test_the_coach_edits_while_coaching(self):
        self.assertEqual(self.patch(self.as_coach, title='Club race (final)').status_code, 200)

    def test_a_removed_coach_can_no_longer_change_or_delete_it(self):
        self.link.delete()
        self.assertEqual(self.patch(self.as_coach, priority='C').status_code, 404)
        self.assertEqual(self.as_coach.delete(self.url).status_code, 404)
        event = Event.objects.get()
        self.assertEqual((event.title, event.priority), ('Club race', 'A'))

    def test_the_athlete_can_remove_but_not_rewrite_a_coach_event(self):
        response = self.patch(self.as_rider, title='Renamed')
        self.assertEqual(response.status_code, 403)
        # An invalid body still gets the permission answer, not a validation error.
        self.assertEqual(self.patch(self.as_rider, event_date='not a date').status_code, 403)
        self.assertEqual(Event.objects.get().title, 'Club race')
        self.assertEqual(self.as_rider.delete(self.url).status_code, 204)
        self.assertFalse(Event.objects.exists())

    def test_another_rider_cannot_touch_it(self):
        other = Client(); other.force_login(Athlete.objects.create(
            user=get_user_model().objects.create_user('event-other'), name='Other').user)
        self.assertEqual(other.delete(self.url).status_code, 404)
        self.assertEqual(self.patch(other, title='Mine').status_code, 404)
        self.assertTrue(Event.objects.exists())
