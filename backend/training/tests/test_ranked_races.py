from django.contrib.auth import get_user_model
from django.test import TestCase

from training.models import Athlete, CoachAthlete, Event


class RankedRaceTests(TestCase):
    def setUp(self):
        users = get_user_model().objects
        self.rider_user = users.create_user('ranked-rider')
        self.rider = Athlete.objects.create(user=self.rider_user, name='Rider')
        self.coach_user = users.create_user('ranked-coach')
        self.coach = Athlete.objects.create(user=self.coach_user, name='Coach', role='coach')
        self.admin_user = users.create_user('ranked-admin')
        Athlete.objects.create(user=self.admin_user, name='Admin', role='admin')
        CoachAthlete.objects.create(coach=self.coach, athlete=self.rider, status='active')
        self.client.force_login(self.rider_user)

    def create(self, **fields):
        return self.client.post('/api/events/', {'title': 'Tour of the Hills', 'event_type': 'race',
                                                 'event_date': '2027-05-01', **fields}, content_type='application/json')

    def test_a_stage_race_is_saved_with_its_rank_and_last_day(self):
        response = self.create(priority='A', end_date='2027-05-05')
        self.assertEqual(response.status_code, 201)
        self.assertEqual((response.json()['priority'], response.json()['end_date']), ('A', '2027-05-05'))
        listed = self.client.get('/api/events/').json()[0]
        self.assertEqual((listed['priority'], listed['end_date']), ('A', '2027-05-05'))

    def test_a_one_day_race_has_no_last_day_and_old_clients_still_work(self):
        response = self.create(end_date='2027-05-01')
        self.assertEqual(response.status_code, 201)
        self.assertEqual((response.json()['priority'], response.json()['end_date']), ('', None))

    def test_last_day_must_follow_the_first_and_fit_a_grand_tour(self):
        self.assertEqual(self.create(end_date='2027-04-30').json(),
                         {'detail': 'The last day must be on or after the first day.'})
        self.assertEqual(self.create(end_date='2027-05-23').status_code, 201)  # 23 days, a Grand Tour
        self.assertEqual(self.create(end_date='2027-05-24').status_code, 400)
        self.assertEqual(Event.objects.count(), 1)

    def test_only_races_keep_a_rank(self):
        response = self.create(event_type='club', priority='A')
        self.assertEqual(response.json()['priority'], '')
        self.assertEqual(self.create(priority='D').status_code, 400)

    def test_editing_keeps_the_rank_until_the_event_stops_being_a_race(self):
        event_id = self.create(priority='B').json()['id']
        url = f'/api/events/{event_id}/'
        self.assertEqual(self.client.patch(url, {'title': 'Renamed'}, content_type='application/json').json()['priority'], 'B')
        self.assertEqual(self.client.patch(url, {'priority': 'C', 'end_date': '2027-05-03'},
                                           content_type='application/json').json()['end_date'], '2027-05-03')
        # Moving the first day past the saved last day is refused, and nothing changes.
        response = self.client.patch(url, {'event_date': '2027-05-10'}, content_type='application/json')
        self.assertEqual(response.status_code, 400)
        self.assertEqual(Event.objects.get(pk=event_id).event_date.isoformat(), '2027-05-01')
        self.assertEqual(self.client.patch(url, {'event_type': 'other'}, content_type='application/json').json()['priority'], '')

    def test_a_coach_can_rank_a_race_on_a_riders_calendar(self):
        self.client.force_login(self.coach_user)
        response = self.client.post(f'/api/coach/athletes/{self.rider.pk}/events/', {
            'title': 'Nationals', 'event_type': 'race', 'event_date': '2027-06-20', 'priority': 'A',
        }, content_type='application/json')
        self.assertEqual(response.status_code, 201)
        self.assertEqual(Event.objects.get(pk=response.json()['id']).priority, 'A')

    def test_announcements_are_never_ranked(self):
        self.client.force_login(self.admin_user)
        response = self.client.post('/api/admin/announcements/', {
            'title': 'Club stage race', 'event_type': 'race', 'event_date': '2027-07-01', 'end_date': '2027-07-03',
            'location': 'Berkeley', 'priority': 'A',
        }, content_type='application/json')
        self.assertEqual(response.status_code, 201)
        self.assertEqual((response.json()['priority'], response.json()['end_date']), ('', '2027-07-03'))
