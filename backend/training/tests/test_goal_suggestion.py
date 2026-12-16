"""A goal suggested for the power profile's limiter: the rule (recent best plus the larger of a modest gain and the
rider's trend, capped), when there's no suggestion, and who can read it (the rider and their active coach)."""
from datetime import date, datetime, timedelta, timezone as dt_timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from training.models import Activity, Athlete, AthleteSetting, CoachAthlete, PerformanceGoal
from training.services.goal_suggestion import suggest

NOW = datetime(2026, 12, 16, 18, tzinfo=dt_timezone.utc)
IN_12_WEEKS = (NOW.date() + timedelta(weeks=12)).isoformat()


def efforts(**watts_by_seconds):
    return {'power': {key.lstrip('s'): {'value': watts, 'offset_seconds': 0} for key, watts in watts_by_seconds.items()}}


class SuggestionTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('rider')
        user.date_joined = datetime(2025, 1, 1, tzinfo=dt_timezone.utc)
        user.save()
        self.rider = Athlete.objects.create(user=user, name='Rider', performance_data_confirmed=True,
                                            health_data_consent_at=NOW - timedelta(days=400))
        self.rider.settings_history.all().delete()
        AthleteSetting.objects.create(athlete=self.rider, field='ftp', value=280, effective_at=None)
        AthleteSetting.objects.create(athlete=self.rider, field='weight_kg', value=70, effective_at=None)

    def ride(self, when, **watts):
        started = when if isinstance(when, datetime) else NOW - timedelta(days=when)
        Activity.objects.create(athlete=self.rider, sport_type='Ride', duration_seconds=3600, started_at=started,
                                best_efforts=efforts(**watts))

    def sprint_limited(self, sprint=900):
        # 5 s is the limiter (85 against the rider's own average), as in the power profile tests.
        self.ride(3, s5=sprint, s60=480)
        self.ride(5, s300=340, s1200=300)
        self.ride(8, s1200=250)

    def test_a_modest_gain_on_the_recent_best_12_weeks_out(self):
        self.sprint_limited()
        reply = suggest(self.rider, NOW)
        self.assertIsNone(reply['reason'])
        suggestion = reply['suggestion']
        # 900 W over 70 kg is 12.86 W/kg; with no trend to judge, the target adds 3%.
        self.assertEqual((suggestion['metric'], suggestion['limiter'], suggestion['best']), ('w5', 5, 12.86))
        self.assertEqual((suggestion['target'], suggestion['target_date']), (round(900 / 70 * 1.03, 2), IN_12_WEEKS))
        self.assertEqual((suggestion['gain_pct'], suggestion['trend_per_month']), (3.0, None))
        self.assertIn('5 s is the relative limiter', suggestion['basis'])
        self.assertIn('a modest gain', suggestion['basis'])

    def test_watts_when_the_weight_is_not_confirmed(self):
        self.sprint_limited()
        self.rider.performance_data_confirmed = False
        self.rider.save(update_fields=['performance_data_confirmed'])
        suggestion = suggest(self.rider, NOW)['suggestion']
        self.assertEqual((suggestion['metric'], suggestion['best'], suggestion['target']), ('p5', 900, 927))

    def test_a_rising_trend_lifts_the_target_up_to_the_cap(self):
        # 5 s bests climbing 700, 800, 900 W over the autumn: far more than 3% in 12 weeks, so capped at 10%.
        self.ride(datetime(2026, 8, 10, tzinfo=dt_timezone.utc), s5=700)
        self.ride(datetime(2026, 10, 10, tzinfo=dt_timezone.utc), s5=800)
        self.sprint_limited(sprint=900)
        suggestion = suggest(self.rider, NOW)['suggestion']
        self.assertEqual(suggestion['target'], round(900 / 70 * 1.10, 2))
        self.assertGreater(suggestion['trend_per_month'], 0)
        self.assertIn('capped at 10%', suggestion['basis'])

    def test_a_gentle_trend_between_the_bounds_is_used_as_it_is(self):
        self.ride(datetime(2026, 8, 10, tzinfo=dt_timezone.utc), s5=860)
        self.ride(datetime(2026, 10, 10, tzinfo=dt_timezone.utc), s5=880)
        self.sprint_limited(sprint=900)
        suggestion = suggest(self.rider, NOW)['suggestion']
        self.assertGreater(suggestion['gain_pct'], 3)
        self.assertLess(suggestion['gain_pct'], 10)
        self.assertIn('the trend over 12 weeks.', suggestion['basis'])

    def test_no_suggestion_with_too_little_data_or_no_limiter(self):
        self.ride(3, s5=900, s60=480)
        self.assertEqual(suggest(self.rider, NOW), {'suggestion': None, 'reason': 'few_rides'})
        Activity.objects.all().delete()
        for days in (1, 2, 3):
            self.ride(days, s5=1170, s60=585, s300=336, s1200=300)   # an even shape: no limiter
        self.assertEqual(suggest(self.rider, NOW), {'suggestion': None, 'reason': 'no_limiter'})

    def test_no_suggestion_without_training_data_consent(self):
        self.sprint_limited()
        self.rider.health_data_consent_at = None
        self.rider.save(update_fields=['health_data_consent_at'])
        self.assertEqual(suggest(self.rider, NOW), {'suggestion': None, 'reason': 'no_consent'})


@patch('django.utils.timezone.now', return_value=NOW)
class SuggestionAccessTests(TestCase):
    def setUp(self):
        User = get_user_model()
        self.rider = Athlete.objects.create(user=User.objects.create_user('ann'), name='Ann', health_data_consent_at=NOW)
        self.coach = Athlete.objects.create(user=User.objects.create_user('coach'), name='Coach', role='coach')
        self.outsider = Athlete.objects.create(user=User.objects.create_user('other'), name='Other', role='coach')
        self.link = CoachAthlete.objects.create(coach=self.coach, athlete=self.rider, status='active')
        for days, watts in ((3, {'s5': 900, 's60': 480}), (5, {'s300': 340, 's1200': 300}), (8, {'s1200': 250})):
            Activity.objects.create(athlete=self.rider, sport_type='Ride', duration_seconds=3600,
                                    started_at=NOW - timedelta(days=days), best_efforts=efforts(**watts))
        self.url = f'/api/coach/athletes/{self.rider.id}/goal/suggestion/'

    def get(self, user, url):
        self.client.force_login(user)
        return self.client.get(url)

    def test_the_rider_and_their_active_coach_get_it_and_nothing_is_saved(self, _now):
        mine = self.get(self.rider.user, '/api/goal/suggestion/')
        self.assertEqual(mine.status_code, 200)
        self.assertEqual(mine.json()['suggestion']['metric'], 'p5')   # weight not confirmed: watts
        coached = self.get(self.coach.user, self.url)
        self.assertEqual(coached.json()['suggestion'], mine.json()['suggestion'])
        self.assertFalse(PerformanceGoal.objects.exists())

    def test_nobody_else_gets_it(self, _now):
        self.assertEqual(self.get(self.outsider.user, self.url).status_code, 404)
        self.assertEqual(self.get(self.rider.user, self.url).status_code, 403)   # not a coach account
        self.link.status = 'ended'
        self.link.save(update_fields=['status'])
        self.assertEqual(self.get(self.coach.user, self.url).status_code, 404)

    def test_a_coach_gets_none_without_the_athletes_consent(self, _now):
        self.rider.health_data_consent_at = None
        self.rider.save(update_fields=['health_data_consent_at'])
        self.assertEqual(self.get(self.coach.user, self.url).json(), {'suggestion': None, 'reason': 'no_consent'})

    def test_the_suggestion_saves_through_the_goal_save(self, _now):
        suggestion = self.get(self.rider.user, '/api/goal/suggestion/').json()['suggestion']
        body = {key: suggestion[key] for key in ('metric', 'target', 'target_date')}
        saved = self.client.put('/api/goal/', {**body, 'target': 950, 'revision': None}, content_type='application/json')
        self.assertEqual(saved.status_code, 200)
        self.assertEqual((saved.json()['goal']['metric'], saved.json()['goal']['target']), ('p5', 950))
