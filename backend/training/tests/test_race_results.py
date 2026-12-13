"""A rider records a race's result and sees the power they produced in it
against their usual best; their coach reads it."""
from datetime import date, datetime, time, timedelta, timezone as utc
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete, CoachAthlete, Event
from training.serializers.events import apply_event_input
from training.services.challenges import athlete_today


def efforts(**watts):
    return {'power': {seconds: {'value': value} for seconds, value in
                      (('5', watts.get('sprint')), ('60', watts.get('one')), ('300', watts.get('five'))) if value}}


class RaceResultTests(TestCase):
    def setUp(self):
        users = get_user_model().objects
        self.user = users.create_user('race-rider')
        self.rider = Athlete.objects.create(user=self.user, name='Rider', health_data_consent_at=timezone.now())
        self.today = athlete_today(self.rider)
        self.race = Event.objects.create(created_by=self.rider, athlete=self.rider, title='Club crit', event_type='race',
                                         priority='B', event_date=self.today - timedelta(days=1))
        self.client.force_login(self.user)

    def ride(self, days_ago, hour=10, **fields):
        started = datetime.combine(self.today - timedelta(days=days_ago), time(hour), utc.utc)
        return Activity.objects.create(athlete=self.rider, name=fields.pop('name', 'Ride'), sport_type='Ride',
                                       started_at=started, duration_seconds=3600, **fields)

    def url(self, event=None):
        return f'/api/events/{(event or self.race).id}/result/'

    def put(self, **body):
        return self.client.put(self.url(), body, content_type='application/json')

    def test_the_rider_records_a_result_and_sees_race_power_against_their_usual_best(self):
        self.ride(20, best_efforts=efforts(sprint=1000, one=500, five=380))
        self.ride(200, best_efforts=efforts(sprint=1400))      # older than 90 days: not usual
        self.ride(1, name='Club crit', normalized_power=290, best_efforts=efforts(sprint=1100, one=450))
        response = self.put(position=4, field_size=60, note='  Missed the winning move  ')
        self.assertEqual(response.status_code, 200, response.content)
        data = response.json()
        self.assertEqual(data['result'], {'position': 4, 'field_size': 60, 'note': 'Missed the winning move'})
        [ride] = data['review']['rides']
        self.assertEqual((ride['name'], ride['normalized_power'], ride['coach_page']), ('Club crit', 290, True))
        self.assertEqual(ride['efforts'], [{'seconds': 5, 'watts': 1100, 'usual_best': 1000, 'percent': 110},
                                           {'seconds': 60, 'watts': 450, 'usual_best': 500, 'percent': 90}])
        self.assertEqual(self.client.get(self.url()).json()['result']['position'], 4)
        # A result saved while a calendar edit is in flight is not written back over.
        def result_saved_meanwhile(event, validated, **options):
            Event.objects.filter(pk=event.pk).update(result_position=7)
            return apply_event_input(event, validated, **options)
        with patch('training.views.events.apply_event_input', side_effect=result_saved_meanwhile):
            self.assertEqual(self.client.patch(f'/api/events/{self.race.id}/', {'title': 'Club crit (final)'},
                                               content_type='application/json').status_code, 200)
        self.assertEqual(Event.objects.values_list('title', 'result_position').get(pk=self.race.pk), ('Club crit (final)', 7))
        self.assertEqual(self.put().json()['result'], {'position': None, 'field_size': None, 'note': ''})   # cleared

    def test_bad_results_and_future_races_are_refused(self):
        for body in ({'position': 0}, {'position': 5, 'field_size': 4}, {'note': 'x' * 301}, {'fieldSize': 40}):
            self.assertEqual(self.put(**body).status_code, 400, body)
        self.assertEqual(self.client.put(self.url(), [], content_type='application/json').status_code, 400)
        later = Event.objects.create(created_by=self.rider, athlete=self.rider, title='Nationals', event_type='race',
                                     event_date=self.today + timedelta(days=3))
        self.assertEqual(self.client.put(self.url(later), {'position': 1}, content_type='application/json').status_code, 400)
        self.assertIsNone(self.client.get(self.url(later)).json()['review'])
        ancient = Event.objects.create(created_by=self.rider, athlete=self.rider, title='Old race', event_type='race',
                                       event_date=date(1, 1, 5))
        self.assertEqual(self.client.put(self.url(ancient), {'position': 1}, content_type='application/json').json()['review'],
                         {'rides': []})
        club = Event.objects.create(created_by=self.rider, athlete=self.rider, title='Club ride', event_type='club',
                                    event_date=self.today)
        self.assertEqual(self.client.get(self.url(club)).status_code, 404)

    def test_a_coach_reads_the_result_and_sees_power_only_with_consent(self):
        coach_user = get_user_model().objects.create_user('race-coach')
        coach = Athlete.objects.create(user=coach_user, name='Coach', role='coach')
        self.put(position=2, field_size=30)
        self.client.force_login(coach_user)
        self.assertEqual(self.client.get(self.url()).status_code, 404)    # not their athlete
        link = CoachAthlete.objects.create(coach=coach, athlete=self.rider, status='active')
        Athlete.objects.filter(pk=coach.pk).update(role='athlete')
        self.assertEqual(self.client.get(self.url()).status_code, 404)    # no longer a coach
        Athlete.objects.filter(pk=coach.pk).update(role='coach')
        self.assertEqual(self.client.get(self.url()).json()['review'], {'rides': []})
        self.assertEqual(self.client.put(self.url(), {'position': 1}, content_type='application/json').status_code, 403)
        Athlete.objects.filter(pk=self.rider.pk).update(health_data_consent_at=None)
        data = self.client.get(self.url()).json()
        self.assertEqual((data['result']['position'], data['review']), (2, None))
