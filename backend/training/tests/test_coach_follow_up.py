"""A coach's follow-up queue: flagged check-ins and missed or below-target key sessions,
by athlete, each markable reviewed by that coach alone."""
from datetime import datetime, time, timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete, CoachAthlete, DailyCheckIn, FollowUpReview, Workout
from training.services.challenges import athlete_today, athlete_zone
from training.services.interval_results import save as save_interval_result
from training.tests.consent import withdrawal

URL = '/api/coach/follow-up/'


class CoachFollowUpTests(TestCase):
    def setUp(self):
        users = get_user_model().objects
        self.coach_user = users.create_user('follow-coach')
        self.coach = Athlete.objects.create(user=self.coach_user, name='Coach', role='coach')
        self.ada = Athlete.objects.create(user=users.create_user('ada'), name='Ada', health_data_consent_at=timezone.now())
        self.bea = Athlete.objects.create(user=users.create_user('bea'), name='Bea')
        for athlete in (self.ada, self.bea):
            CoachAthlete.objects.create(coach=self.coach, athlete=athlete, status='active')
        self.today = athlete_today(self.ada)
        self.client.force_login(self.coach_user)

    def workout(self, athlete, days_ago, **fields):
        fields = {'name': 'VO2 intervals', 'workout_type': 'Intervals', 'duration_minutes': 75,
                  'target_intensity': 0.95, **fields}
        return Workout.objects.create(athlete=athlete, scheduled_date=self.today - timedelta(days=days_ago), **fields)

    def below_target(self, days_ago, below):
        zone = athlete_zone(self.ada)
        day = self.today - timedelta(days=days_ago)
        ride = Activity.objects.create(athlete=self.ada, name='Threshold ride', sport_type='Ride', duration_seconds=3600,
                                       started_at=datetime.combine(day, time(9), tzinfo=zone))
        workout = self.workout(self.ada, days_ago, name='Threshold', workout_type='Threshold', completed_activity=ride)
        save_interval_result(workout, ride, [{
            'step': {'kind': 'work', 'duration': {'seconds': 600}}, 'target_bands': {'power': {}},
            'target_time': {'power': {'below_seconds': below, 'within_seconds': 0, 'above_seconds': 600 - below}},
        }], 'fit', 0, self.ada.health_data_consent_at, timezone.now())
        return workout, ride

    def sleep_flag(self, athlete, last_days_ago):
        for n in range(3):
            DailyCheckIn.objects.create(athlete=athlete, date=self.today - timedelta(days=last_days_ago + n), sleep_hours=5)

    def queue(self, client=None):
        response = (client or self.client).get(URL)
        self.assertEqual(response.status_code, 200)
        return response.json()

    def mark(self, athlete, key, reviewed=True, client=None):
        return (client or self.client).post(URL, {'athlete_id': athlete.id, 'key': key, 'reviewed': reviewed},
                                            content_type='application/json')

    def test_items_by_athlete_from_the_digest_and_team_table_rules(self):
        missed = self.workout(self.ada, 2)
        assigned = self.workout(self.bea, 3, name='Endurance', target_intensity=0.6, assigned_by=self.coach)
        self.workout(self.ada, 1, name='Easy', target_intensity=0.6)              # not a key session
        self.workout(self.ada, 1, name='Draft', is_draft=True)
        self.workout(self.ada, 0, name='Today')                                     # not missed yet
        self.workout(self.ada, 20, name='Too old')
        graded, ride = self.below_target(4, below=480)
        self.sleep_flag(self.ada, 1)    # three short nights, the last yesterday: flagged once, from its first day
        self.sleep_flag(self.bea, 1)    # no consent: never shown

        data = self.queue()
        self.assertEqual(data['days'], 14)
        ada, bea = data['athletes']
        self.assertEqual(ada['athlete'], {'id': self.ada.id, 'label': 'Ada'})
        flag_day = (self.today - timedelta(days=1)).isoformat()
        self.assertEqual([(item['key'], item['kind'], item['ride_id'], item['reviewed_at']) for item in ada['items']], [
            (f'check_in:sleep:{flag_day}', 'check_in', None, None),
            (f'missed:{missed.id}', 'missed', None, None),
            (f'below_target:{graded.id}', 'below_target', ride.id, None),
        ])
        self.assertEqual(ada['items'][1]['text'], 'Missed VO2 intervals (75 min).')
        self.assertEqual(ada['items'][2]['text'], 'Threshold: 80% of work time below the power target.')
        self.assertEqual([item['key'] for item in bea['items']], [f'missed:{assigned.id}'])

    def test_each_coach_marks_their_own_and_the_source_stays_intact(self):
        other_user = get_user_model().objects.create_user('other-coach')
        other = Athlete.objects.create(user=other_user, name='Other', role='coach')
        CoachAthlete.objects.create(coach=other, athlete=self.ada, status='active')
        graded, _ = self.below_target(2, below=480)
        graded.refresh_from_db()
        before = (graded.interval_result, graded.status, graded.completed_activity_id)
        key = f'below_target:{graded.id}'

        response = self.mark(self.ada, key)
        self.assertEqual(response.status_code, 200)
        self.assertIsNotNone(response.json()['reviewed_at'])
        self.assertIsNotNone(self.queue()['athletes'][0]['items'][0]['reviewed_at'])
        graded.refresh_from_db()
        self.assertEqual((graded.interval_result, graded.status, graded.completed_activity_id), before)

        other_client = self.client_class()
        other_client.force_login(other_user)
        self.assertIsNone(self.queue(other_client)['athletes'][0]['items'][0]['reviewed_at'])

        # A new item for the same athlete still arrives open.
        missed = self.workout(self.ada, 1)
        items = {item['key']: item['reviewed_at'] for item in self.queue()['athletes'][0]['items']}
        self.assertIsNone(items[f'missed:{missed.id}'])
        self.assertIsNotNone(items[key])

        self.assertEqual(self.mark(self.ada, key, reviewed=False).json(), {'key': key, 'reviewed_at': None})
        self.assertIsNone(self.queue()['athletes'][0]['items'][-1]['reviewed_at'])

    def test_only_current_items_of_active_athletes_by_coaches(self):
        missed = self.workout(self.bea, 2)
        self.assertEqual(self.mark(self.bea, 'missed:999999').status_code, 404)
        self.assertEqual(self.mark(self.bea, f'missed:{missed.id}', reviewed='yes').status_code, 400)
        CoachAthlete.objects.filter(athlete=self.bea).update(status='pending')
        self.assertEqual(self.mark(self.bea, f'missed:{missed.id}').status_code, 404)
        self.assertEqual(self.queue()['athletes'], [])

        rider_client = self.client_class()
        rider_client.force_login(self.ada.user)
        self.assertEqual(rider_client.get(URL).status_code, 403)

    def test_withdrawing_consent_removes_health_items_and_their_marks(self):
        missed = self.workout(self.ada, 3)
        graded, _ = self.below_target(2, below=480)
        self.sleep_flag(self.ada, 0)
        keys = [item['key'] for item in self.queue()['athletes'][0]['items']]
        self.assertEqual(len(keys), 3)
        for key in keys:
            self.assertEqual(self.mark(self.ada, key).status_code, 200)

        rider_client = self.client_class()
        rider_client.force_login(self.ada.user)
        rider_client.post('/api/account/health-consent/', withdrawal(rider_client), content_type='application/json')

        self.assertEqual(list(FollowUpReview.objects.values_list('key', flat=True)), [f'missed:{missed.id}'])
        # The deleted ride leaves its session unridden, so it is a new, open item.
        items = self.queue()['athletes'][0]['items']
        self.assertEqual([(item['key'], bool(item['reviewed_at'])) for item in items],
                         [(f'missed:{graded.id}', False), (f'missed:{missed.id}', True)])
