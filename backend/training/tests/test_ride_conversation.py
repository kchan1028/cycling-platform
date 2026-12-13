"""A coach and their athlete talk about a ride: the athlete replies in the coach's
thread, and each side changes only their own messages."""
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete, CoachAthlete, RideFeedback


class RideConversationTests(TestCase):
    def setUp(self):
        users = get_user_model().objects
        self.rider_user = users.create_user('talk-rider')
        self.rider = Athlete.objects.create(user=self.rider_user, name='Ada', health_data_consent_at=timezone.now())
        self.coach_user = users.create_user('talk-coach')
        self.coach = Athlete.objects.create(user=self.coach_user, name='Coach Kim', role='coach')
        CoachAthlete.objects.create(coach=self.coach, athlete=self.rider, status='active')
        self.ride = Activity.objects.create(athlete=self.rider, name='Long ride', sport_type='Ride', duration_seconds=3600,
                                            started_at=timezone.now() - timedelta(days=1))
        self.note = RideFeedback.objects.create(activity=self.ride, coach=self.coach, body='Pace the climbs.')

    def reply(self, body='Flatted on the descent', coach_id=None):
        return self.client.post(f'/api/activities/{self.ride.id}/replies/', {'coach_id': coach_id or self.coach.id, 'body': body},
                                content_type='application/json')

    def test_the_athlete_replies_and_both_sides_see_the_thread(self):
        self.client.force_login(self.rider_user)
        response = self.reply()
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual((response.json()['from_rider'], response.json()['author_name']), (True, 'Ada'))
        thread = self.client.get(f'/api/activities/{self.ride.id}/').json()['coach_feedback']
        self.assertEqual([(m['author_name'], m['from_rider'], m['body']) for m in thread],
                         [('Coach Kim', False, 'Pace the climbs.'), ('Ada', True, 'Flatted on the descent')])
        self.client.force_login(self.coach_user)
        rides = self.client.get(f'/api/coach/athletes/{self.rider.id}/rides/').json()
        self.assertEqual([m['author_name'] for m in rides[0]['feedback']], ['Coach Kim', 'Ada'])

    def test_replies_go_only_to_a_current_coach_and_must_have_text(self):
        self.client.force_login(self.rider_user)
        self.assertEqual(self.reply(body='  ').status_code, 400)
        self.assertEqual(self.client.post(f'/api/activities/{self.ride.id}/replies/', {'body': 'Hi'},
                                          content_type='application/json').status_code, 400)
        stranger = Athlete.objects.create(user=get_user_model().objects.create_user('stranger'), name='Stranger', role='coach')
        self.assertEqual(self.reply(coach_id=stranger.id).status_code, 404)
        self.assertEqual(self.client.get(f'/api/activities/{self.ride.id}/').json()['reply_coach_ids'], [self.coach.id])
        CoachAthlete.objects.filter(coach=self.coach).update(status='pending')
        self.assertEqual(self.reply().status_code, 404)
        self.assertEqual(self.client.get(f'/api/activities/{self.ride.id}/').json()['reply_coach_ids'], [])
        other = Athlete.objects.create(user=get_user_model().objects.create_user('other-rider'), name='Other')
        CoachAthlete.objects.create(coach=self.coach, athlete=other, status='active')
        theirs = Activity.objects.create(athlete=other, name='Ride', sport_type='Ride', duration_seconds=60, started_at=timezone.now())
        self.assertEqual(self.client.post(f'/api/activities/{theirs.id}/replies/', {'coach_id': self.coach.id, 'body': 'Hi'},
                                          content_type='application/json').status_code, 404)
        self.assertFalse(RideFeedback.objects.filter(from_rider=True).exists())

    def test_each_side_deletes_or_edits_only_their_own_messages(self):
        self.client.force_login(self.rider_user)
        reply_id = self.reply().json()['id']
        self.assertEqual(self.client.delete(f'/api/activities/{self.ride.id}/replies/{self.note.id}/').status_code, 404)  # coach's note
        self.client.force_login(self.coach_user)
        detail = f'/api/coach/athletes/{self.rider.id}/rides/{self.ride.id}/feedback/{reply_id}/'
        self.assertEqual(self.client.patch(detail, {'body': 'Changed'}, content_type='application/json').status_code, 404)
        self.assertEqual(self.client.delete(detail).status_code, 404)
        self.client.force_login(self.rider_user)
        self.assertEqual(self.client.delete(f'/api/activities/{self.ride.id}/replies/{reply_id}/').status_code, 204)
        self.assertEqual(list(RideFeedback.objects.values_list('body', flat=True)), ['Pace the climbs.'])

    def test_a_coach_does_not_see_replies_written_to_another_coach(self):
        other_user = get_user_model().objects.create_user('second-coach')
        other = Athlete.objects.create(user=other_user, name='Coach Lee', role='coach')
        CoachAthlete.objects.create(coach=other, athlete=self.rider, status='active')
        self.client.force_login(self.rider_user)
        self.reply(body='Only for Kim')
        self.client.force_login(other_user)
        page = self.client.get(f'/api/coach/athletes/{self.rider.id}/rides/{self.ride.id}/').json()['coach_feedback']
        rides = self.client.get(f'/api/coach/athletes/{self.rider.id}/rides/').json()[0]['feedback']
        for thread in (page, rides):
            self.assertEqual([m['body'] for m in thread], ['Pace the climbs.'])   # Kim's note, not the reply to Kim

