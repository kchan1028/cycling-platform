"""A coach opens an active athlete's ride page, read-only: the ride, its
Strava timeline, and a roster link from the session the ride completed."""
from datetime import datetime, timezone as dt_timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client, TestCase
from django.utils import timezone

from training.models import Activity, Athlete, CoachAthlete, RideFeedback, Workout


class CoachRidePageTests(TestCase):
    def setUp(self):
        User = get_user_model()
        consent = timezone.now()
        self.coach = Athlete.objects.create(user=User.objects.create_user('coach', password='pw-12345678'), name='Coach', role='coach')
        self.ath = Athlete.objects.create(user=User.objects.create_user('a', password='pw-12345678'), name='Ann',
                                          health_data_consent_at=consent)
        self.pending = Athlete.objects.create(user=User.objects.create_user('p', password='pw-12345678'), name='Pat',
                                              health_data_consent_at=consent)
        CoachAthlete.objects.create(coach=self.coach, athlete=self.ath, status='active')
        CoachAthlete.objects.create(coach=self.coach, athlete=self.pending, status='pending')
        self.ride = self.make_ride(self.ath)
        self.client = Client(); self.client.force_login(self.coach.user)

    def make_ride(self, athlete, **fields):
        return Activity.objects.create(athlete=athlete, name='Tempo', duration_seconds=3600, source=fields.pop('source', 'strava'),
                                       strava_id=fields.pop('strava_id', 501),
                                       started_at=datetime(2026, 12, 7, 8, tzinfo=dt_timezone.utc), **fields)

    def url(self, athlete=None, ride=None, timeline=False):
        return f'/api/coach/athletes/{(athlete or self.ath).id}/rides/{(ride or self.ride).id}/' + ('timeline/' if timeline else '')

    def test_coach_reads_the_ride_with_every_coachs_feedback(self):
        RideFeedback.objects.create(activity=self.ride, coach=self.coach, body='Steady')
        response = self.client.get(self.url())
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()['name'], 'Tempo')
        self.assertEqual([n['body'] for n in response.json()['coach_feedback']], ['Steady'])

    def test_the_coach_sees_the_same_highlights_as_the_athlete(self):
        best = lambda watts: {'power': {'5': {'value': watts, 'offset_seconds': 0}}}
        self.ride.best_efforts = best(500); self.ride.save()
        earlier = self.make_ride(self.ath, strava_id=510, best_efforts=best(450))
        earlier.started_at = self.ride.started_at.replace(month=11); earlier.save()
        # The coach's own rides are never the comparison.
        self.make_ride(self.coach, strava_id=511, best_efforts=best(999)).save()
        highlights = self.client.get(self.url()).json()['highlights']
        rider = Client(); rider.force_login(self.ath.user)
        self.assertEqual(highlights, rider.get(f'/api/activities/{self.ride.id}/').json()['highlights'])
        self.assertEqual([(h['metric'], h['seconds'], h['previous_value']) for h in highlights], [('power', 5, 450)])

    def test_only_an_active_coach_sees_that_athletes_cycling_rides(self):
        self.assertEqual(self.client.get(self.url(athlete=self.pending, ride=self.make_ride(self.pending, strava_id=502))).status_code, 404)
        self.assertEqual(self.client.get(self.url(ride=self.make_ride(self.pending, strava_id=503))).status_code, 404)
        self.assertEqual(self.client.get(self.url(ride=self.make_ride(self.ath, strava_id=504, sport_type='Run'))).status_code, 404)
        rider = Client(); rider.force_login(self.ath.user)
        self.assertEqual(rider.get(self.url()).status_code, 403)

    def test_withdrawn_consent_hides_the_ride(self):
        Athlete.objects.filter(pk=self.ath.pk).update(health_data_consent_at=None)
        self.assertEqual(self.client.get(self.url()).status_code, 403)
        self.assertEqual(self.client.post(self.url(timeline=True)).status_code, 403)

    def test_the_page_is_read_only(self):
        self.assertEqual(self.client.patch(self.url(), {'name': 'Renamed'}, content_type='application/json').status_code, 405)
        self.assertEqual(self.client.delete(self.url()).status_code, 405)
        self.ride.refresh_from_db()
        self.assertEqual(self.ride.name, 'Tempo')

    @patch('training.services.interval_analysis.get_activity_streams')
    def test_timeline_comes_from_strava_and_never_from_an_uploaded_file(self, streams):
        streams.return_value = {'time': {'data': [0, 1, 2]}, 'watts': {'data': [200, 210, 220]}}
        response = self.client.post(self.url(timeline=True), {'file': SimpleUploadedFile('ride.fit', b'not used')})
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()['series']['power'][0]['average'], 200)
        streams.assert_called_once()

    @patch('training.services.interval_analysis.get_activity_streams')
    def test_the_coach_timeline_leaves_out_the_gps_route(self, streams):
        streams.return_value = {'time': {'data': [0, 1, 2]}, 'watts': {'data': [200, 210, 220]},
                                'latlng': {'data': [[37.87, -122.27], [37.871, -122.271], [37.872, -122.272]]}}
        response = self.client.post(self.url(timeline=True))
        self.assertEqual(response.status_code, 200, response.content)
        self.assertNotIn('route', response.json())
        self.assertFalse({'drag_analysis', 'drag_waiting'} & set(response.json()))   # only the rider sees their drag test
        self.assertEqual(response.json()['series']['power'][0]['average'], 200)

    @patch('training.services.interval_analysis.get_activity_streams')
    def test_the_coach_gets_the_route_once_the_athlete_shares_it(self, streams):
        streams.return_value = {'time': {'data': [0, 1, 2]}, 'watts': {'data': [200, 210, 220]},
                                'latlng': {'data': [[37.87, -122.27], [37.871, -122.271], [37.872, -122.272]]}}
        Athlete.objects.filter(pk=self.ath.pk).update(coach_route_sharing_at=timezone.now())
        response = self.client.post(self.url(timeline=True))
        self.assertEqual(response.status_code, 200, response.content)
        self.assertTrue(response.json()['route'])

    @patch('training.services.interval_analysis.get_activity_streams')
    def test_race_review_requires_route_sharing_and_uses_the_linked_workout(self, streams):
        self.ride.avg_power_source = Activity.PowerSource.MEASURED
        self.ride.save(update_fields=['avg_power_source'])
        Workout.objects.create(
            athlete=self.ath, completed_activity=self.ride, scheduled_date=self.ride.started_at.date(),
            name='Race pacing', workout_type='Race', plan={'race_pacing_event': 1},
            race_pacing_snapshot={'route': [[[0, 45, 7], [100, 45.0009, 7]]],
                                  'sections': [{'start_m': 0, 'end_m': 100, 'target_w': 220, 'time_s': 12}]},
        )
        streams.return_value = {'time': {'data': list(range(11))}, 'watts': {'data': [250] * 11},
                                'latlng': {'data': [[45 + i * 0.00009, 7] for i in range(11)]}}
        self.assertNotIn('race_pacing_review', self.client.post(self.url(timeline=True)).json())
        Athlete.objects.filter(pk=self.ath.pk).update(coach_route_sharing_at=timezone.now())
        review = self.client.post(self.url(timeline=True)).json()['race_pacing_review']
        self.assertEqual(review['status'], 'matched')
        self.assertEqual(review['sections'][0]['power_recorded_w'], 250)
        self.assertNotIn('route', review)

    @patch('training.services.interval_analysis.get_activity_streams')
    def test_sharing_turned_off_during_the_fetch_keeps_the_route_back(self, streams):
        Athlete.objects.filter(pk=self.ath.pk).update(coach_route_sharing_at=timezone.now())
        def stop_sharing(*args, **kwargs):
            Athlete.objects.filter(pk=self.ath.pk).update(coach_route_sharing_at=None)
            return {'time': {'data': [0, 1, 2]}, 'latlng': {'data': [[37.87, -122.27], [37.871, -122.271], [37.872, -122.272]]}}
        streams.side_effect = stop_sharing
        self.assertNotIn('route', self.client.post(self.url(timeline=True)).json())

    @patch('training.services.interval_analysis.get_activity_streams')
    def test_a_coach_removed_during_the_fetch_gets_no_route(self, streams):
        Athlete.objects.filter(pk=self.ath.pk).update(coach_route_sharing_at=timezone.now())
        def remove_coach(*args, **kwargs):
            CoachAthlete.objects.filter(coach=self.coach, athlete=self.ath).update(status='removed')
            return {'time': {'data': [0, 1, 2]}, 'latlng': {'data': [[37.87, -122.27], [37.871, -122.271], [37.872, -122.272]]}}
        streams.side_effect = remove_coach
        response = self.client.post(self.url(timeline=True))
        self.assertNotIn('route', response.json())

    def test_a_ride_without_strava_has_no_coach_timeline(self):
        fit_ride = self.make_ride(self.ath, strava_id=None, source='fit')
        self.assertEqual(self.client.post(self.url(ride=fit_ride, timeline=True)).status_code, 400)

    def test_roster_links_a_completed_session_to_its_ride(self):
        Workout.objects.create(athlete=self.ath, completed_activity=self.ride, scheduled_date=self.ride.started_at.date(),
                               name='Tempo', workout_type='Tempo', duration_minutes=60)
        roster = self.client.get('/api/coach/roster/?start=2026-12-07').json()
        session = roster['athletes'][0]['sessions'][0]
        self.assertEqual(session['ride_id'], self.ride.id)
        # Without consent the ride page would refuse, so the roster offers no link.
        Athlete.objects.filter(pk=self.ath.pk).update(health_data_consent_at=None)
        roster = self.client.get('/api/coach/roster/?start=2026-12-07').json()
        self.assertIsNone(roster['athletes'][0]['sessions'][0]['ride_id'])
        self.assertEqual(roster['athletes'][0]['sessions'][0]['status'], 'completed')

    def test_ride_list_says_whether_each_ride_page_opens(self):
        self.assertTrue(self.client.get(f'/api/coach/athletes/{self.ath.id}/rides/').json()[0]['has_page'])
        Athlete.objects.filter(pk=self.ath.pk).update(health_data_consent_at=None)
        self.assertFalse(self.client.get(f'/api/coach/athletes/{self.ath.id}/rides/').json()[0]['has_page'])

    def test_roster_links_only_a_session_completed_by_a_ride(self):
        run = self.make_ride(self.ath, strava_id=505, sport_type='Run')
        Workout.objects.create(athlete=self.ath, completed_activity=run, scheduled_date=run.started_at.date(),
                               name='Easy run', workout_type='Endurance', duration_minutes=30)
        session = self.client.get('/api/coach/roster/?start=2026-12-07').json()['athletes'][0]['sessions'][0]
        self.assertEqual((session['name'], session['status'], session['ride_id']), ('Easy run', 'completed', None))

    @patch('training.services.interval_analysis.get_activity_streams')
    def test_access_removed_during_the_strava_fetch_returns_nothing(self, streams):
        def revoke(*args, **kwargs):
            CoachAthlete.objects.filter(coach=self.coach, athlete=self.ath).delete()
            return {'time': {'data': [0, 1]}, 'watts': {'data': [200, 210]}, 'latlng': {'data': [[37.8, -122.3], [37.8, -122.3]]}}
        streams.side_effect = revoke
        response = self.client.post(self.url(timeline=True))
        self.assertEqual(response.status_code, 403)
        self.assertNotIn('series', response.json())

    @patch('training.services.interval_analysis.get_activity_streams')
    def test_consent_withdrawn_during_the_strava_fetch_returns_nothing(self, streams):
        def withdraw(*args, **kwargs):
            Athlete.objects.filter(pk=self.ath.pk).update(health_data_consent_at=None)
            return {'time': {'data': [0, 1]}, 'watts': {'data': [200, 210]}}
        streams.side_effect = withdraw
        self.assertEqual(self.client.post(self.url(timeline=True)).status_code, 403)

    @patch('training.services.interval_analysis.get_activity_streams')
    def test_ride_deleted_or_strava_disconnected_during_the_fetch_returns_nothing(self, streams):
        streams.side_effect = lambda *a, **k: (Activity.objects.filter(pk=self.ride.pk).delete(), {'time': {'data': [0]}})[1]
        self.assertEqual(self.client.post(self.url(timeline=True)).status_code, 403)
        fit_copy = self.make_ride(self.ath, strava_id=506, source='fit')
        streams.side_effect = lambda *a, **k: (Activity.objects.filter(pk=fit_copy.pk).update(strava_id=None), {'time': {'data': [0]}})[1]
        self.assertEqual(self.client.post(self.url(ride=fit_copy, timeline=True)).status_code, 403)
