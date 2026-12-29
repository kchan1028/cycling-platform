"""Strava rides analysed soon after they arrive: the webhook queues a ride and analyse_new_rides finds its best
efforts and climbs, retrying failures and leaving a ride for the backfill after repeated ones."""
from datetime import timedelta
from io import StringIO
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.management import call_command
from django.test import TestCase, override_settings
from django.utils import timezone

from training.management.commands.backfill_best_efforts import LOCK_KEY as BACKFILL_LOCK_KEY
from training.models import Activity, Athlete, QueuedStravaRide
from training.services import analysis_queue
from training.services.effort_backfill import BackfillStopped, claim_climb_scan
from training.services.strava import StravaStreamError
from training.tests.consent import withdrawal


def run(execute=True, **options):
    out = StringIO()
    call_command('analyse_new_rides', execute=execute, stdout=out, **options)
    return out.getvalue()


def make_due(*jobs):
    """Time passes: the rides' waits are over."""
    QueuedStravaRide.objects.filter(pk__in=[job.pk for job in jobs]).update(next_attempt_at=timezone.now() - timedelta(seconds=1))


class QueueTestCase(TestCase):
    def setUp(self):
        cache.clear()
        self.user = get_user_model().objects.create_user('queue-rider', email='rider@example.com')
        self.athlete = Athlete.objects.create(user=self.user, name='Rider', strava_athlete_id=77,
                                              strava_refresh_token='refresh', health_data_consent_at=timezone.now())

    def ride(self, strava_id, **fields):
        return Activity.objects.create(athlete=self.athlete, started_at=timezone.now() - timedelta(hours=1),
                                       duration_seconds=3600, source='strava', strava_id=strava_id, **fields)

    def queue(self, strava_id, athlete=None):
        return QueuedStravaRide.objects.create(athlete=athlete or self.athlete, strava_id=strava_id)


@override_settings(STRAVA_WEBHOOK_SUBSCRIPTION_ID='42')
@patch('training.views.sync_athlete_activities')
class WebhookQueueTests(QueueTestCase):
    def event(self, **event):
        return self.client.post('/api/strava/webhook/', {'subscription_id': 42, 'owner_id': 77, **event},
                                content_type='application/json')

    @patch('training.services.analysis_queue.analyse_ride')
    @patch('training.services.effort_backfill.get_activity_streams')
    def test_a_new_ride_is_queued_once_and_never_analysed_in_the_webhook(self, streams, analyse, sync):
        for aspect in ('create', 'update', 'create'):
            self.assertEqual(self.event(object_type='activity', aspect_type=aspect, object_id=901).status_code, 200)
        self.event(object_type='activity', aspect_type='create', object_id='not-an-id')
        self.event(object_type='activity', aspect_type='create', object_id=-3)
        self.event(object_type='activity', aspect_type='create', object_id=2 ** 63)   # beyond the column
        self.assertEqual(list(QueuedStravaRide.objects.values_list('strava_id', flat=True)), [901])
        streams.assert_not_called(); analyse.assert_not_called()

    def test_nothing_is_queued_without_consent(self, sync):
        Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=None)
        self.event(object_type='activity', aspect_type='create', object_id=901)
        self.assertFalse(QueuedStravaRide.objects.exists())

    def test_forged_events_queue_a_bounded_number_of_rides(self, sync):
        with patch('training.services.analysis_queue.MAX_QUEUED_PER_ATHLETE', 2):
            for strava_id in (1, 2, 3):
                self.event(object_type='activity', aspect_type='create', object_id=strava_id)
        self.assertEqual(QueuedStravaRide.objects.count(), 2)

    @patch('training.views.strava_activity_gone', return_value=True)
    def test_a_ride_deleted_on_strava_leaves_the_queue(self, gone, sync):
        self.ride(5)
        self.queue(5)
        self.event(object_type='activity', aspect_type='delete', object_id=5)
        self.assertFalse(QueuedStravaRide.objects.exists())


@patch('training.services.effort_backfill.get_activity_streams', return_value=[])
class AnalyseNewRidesTests(QueueTestCase):
    def test_dry_run_changes_nothing(self, streams):
        self.ride(1)
        self.queue(1)
        self.assertIn('1 queued Strava rides due of 1 waiting (dry run)', run(execute=False))
        streams.assert_not_called()
        self.assertTrue(QueuedStravaRide.objects.exists())

    def test_finds_a_queued_rides_efforts_and_climbs(self, streams):
        ride = self.ride(1)
        self.queue(1)
        self.assertIn('Done: 1 analysed. 0 rides still queued.', run())
        ride.refresh_from_db()
        self.assertIsNotNone(ride.best_efforts)
        self.assertTrue(ride.climbs_checked)
        self.assertEqual([call.args[1] for call in streams.call_args_list], [1, 1])
        # An overlapping run finishing doesn't clear it: the backfill waits until it lapses.
        self.assertIn('nothing due', run())
        self.assertEqual(cache.get(analysis_queue.ACTIVE_KEY), 1)

    def test_a_ride_already_analysed_on_its_page_costs_no_request(self, streams):
        self.ride(1, best_efforts={'power': {}}, climbs_checked=True)
        self.queue(1)
        self.assertIn('1 analysed', run())
        streams.assert_not_called()
        self.assertFalse(QueuedStravaRide.objects.exists())

    def test_a_ride_the_page_is_scanning_waits_and_the_page_skips_a_scanned_ride(self, streams):
        ride = self.ride(1)
        job = self.queue(1)
        self.assertTrue(claim_climb_scan(ride))   # the rider opened it a moment ago
        self.assertIn('1 being scanned from the ride page', run())
        ride.refresh_from_db()
        self.assertIsNotNone(ride.best_efforts)   # efforts were still found
        self.assertFalse(ride.climbs_checked)
        self.assertIn('nothing due', run())   # waits for the page's scan
        cache.clear(); make_due(job)
        self.assertIn('1 analysed', run())
        # Opening the ride now finds nothing left to scan.
        from training.views.climbs import climbs_pending
        ride.refresh_from_db()
        self.assertFalse(climbs_pending(ride))

    def test_a_failing_ride_is_retried_with_a_growing_wait_then_left_for_the_backfill(self, streams):
        streams.side_effect = StravaStreamError('network', 502)
        ride = self.ride(1)
        job = self.queue(1)
        waits = []
        for attempt in range(1, analysis_queue.MAX_ATTEMPTS):
            before = timezone.now()
            self.assertIn('1 to retry', run())
            job.refresh_from_db()
            self.assertEqual(job.attempts, attempt)
            waits.append(job.next_attempt_at - before)
            self.assertIn('nothing due', run())
            make_due(job)
        self.assertEqual(waits, sorted(waits))
        self.assertGreaterEqual(waits[0], timedelta(minutes=5))
        self.assertIn('1 left for the backfill', run())
        self.assertFalse(QueuedStravaRide.objects.exists())
        ride.refresh_from_db()
        from training.services.effort_backfill import unanalysed_rides
        self.assertIn(ride, unanalysed_rides(self.athlete))

    def test_a_rate_limit_stops_the_run_without_counting_a_failure(self, streams):
        streams.side_effect = StravaStreamError('Strava is limiting requests.', 429)
        self.ride(1); self.ride(2)
        first, second = self.queue(1), self.queue(2)
        output = run()
        self.assertIn('Stopped early: Strava is limiting requests.', output)
        self.assertEqual(streams.call_count, 1)
        first.refresh_from_db(); second.refresh_from_db()
        self.assertEqual((first.attempts, second.attempts), (0, 0))
        self.assertGreater(first.next_attempt_at, timezone.now())

    @patch('training.services.analysis_queue.sync_athlete_activities')
    def test_a_ride_not_imported_yet_is_imported_once_per_rider_per_run(self, sync, streams):
        def imports(athlete):
            self.ride(1)
            return {'status': 'success'}
        sync.side_effect = imports
        self.queue(1)
        missing = self.queue(2)   # not listed by Strava yet (or older, deleted, or a forged event)
        self.assertIn('Done: 1 analysed, 1 to retry.', run())
        sync.assert_called_once()
        self.assertEqual(list(QueuedStravaRide.objects.values_list('pk', 'attempts')), [(missing.pk, 1)])

    @patch('training.services.analysis_queue.sync_athlete_activities', return_value={'status': 'error', 'message': 'x'})
    def test_a_failed_import_is_retried(self, sync, streams):
        job = self.queue(1)
        self.assertIn('1 to retry', run())
        job.refresh_from_db()
        self.assertEqual(job.attempts, 1)

    def test_rides_without_consent_or_strava_are_dropped_and_withdrawing_consent_empties_the_queue(self, streams):
        other = Athlete.objects.create(name='Other', strava_refresh_token='r', health_data_consent_at=None)
        self.queue(1, athlete=other)
        self.assertIn('1 dropped', run())
        streams.assert_not_called()
        self.queue(2)
        self.client.force_login(self.user)
        self.assertEqual(self.client.post('/api/account/health-consent/', withdrawal(self.client),
                                          content_type='application/json').status_code, 200)
        self.assertFalse(QueuedStravaRide.objects.exists())

    def test_waits_while_a_backfill_runs(self, streams):
        self.ride(1)
        self.queue(1)
        cache.set(BACKFILL_LOCK_KEY, 'token', 60)
        self.assertIn('A backfill is running', run())
        streams.assert_not_called()
        self.assertTrue(QueuedStravaRide.objects.exists())

    def test_a_backfill_does_not_start_while_new_rides_are_analysed(self, streams):
        from django.core.management.base import CommandError
        cache.set(analysis_queue.ACTIVE_KEY, 1, 60)
        with self.assertRaisesMessage(CommandError, 'New Strava rides are being analysed'):
            call_command('backfill_best_efforts', email='rider@example.com', stdout=StringIO())
        self.assertIsNone(cache.get(BACKFILL_LOCK_KEY))   # its lock is released

    def test_nothing_is_queued_once_consent_is_withdrawn_or_strava_disconnected(self, streams):
        stale = Athlete.objects.get(pk=self.athlete.pk)
        Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=None)
        self.assertFalse(analysis_queue.enqueue(stale, 1))
        Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=timezone.now(), strava_athlete_id=None)
        self.assertFalse(analysis_queue.enqueue(stale, 1))
        self.assertFalse(QueuedStravaRide.objects.exists())

    def test_a_claimed_ride_is_not_taken_by_an_overlapping_run(self, streams):
        first, second = self.queue(1), self.queue(2)
        now = timezone.now()
        self.assertEqual(analysis_queue.claim(now).pk, first.pk)
        self.assertEqual(analysis_queue.claim(now).pk, second.pk)
        self.assertIsNone(analysis_queue.claim(now))
        # A run killed mid-ride leaves it to be taken again once its claim lapses.
        self.assertEqual(analysis_queue.claim(now + analysis_queue.LEASE).pk, first.pk)

    def test_a_run_whose_claim_lapsed_changes_nothing(self, streams):
        self.ride(1, best_efforts={'power': {}}, climbs_checked=True)
        self.queue(1)
        now = timezone.now()
        stale = analysis_queue.claim(now)
        fresh = analysis_queue.claim(now + analysis_queue.LEASE)   # the first run was too slow
        self.assertEqual(analysis_queue._failed(stale, now), 'retry')
        analysis_queue.release(stale, now)
        fresh_row = QueuedStravaRide.objects.get()
        self.assertEqual((fresh_row.attempts, fresh_row.next_attempt_at), (0, fresh.next_attempt_at))
        self.assertEqual(analysis_queue.analyse_queued(stale, {}, now), 'analysed')
        self.assertTrue(QueuedStravaRide.objects.exists())   # the other run's claim holds it
        self.assertEqual(analysis_queue.analyse_queued(fresh, {}, now), 'analysed')
        self.assertFalse(QueuedStravaRide.objects.exists())

    def test_a_run_takes_only_rides_queued_before_it_began(self, streams):
        self.ride(1, best_efforts={'power': {}}, climbs_checked=True)
        job = self.queue(1)
        self.assertIsNone(analysis_queue.claim(timezone.now(), queued_before=job.created_at))
        self.assertEqual(analysis_queue.claim(timezone.now(), queued_before=timezone.now()).pk, job.pk)

    @patch('training.services.analysis_queue.analyse_ride')
    def test_consent_withdrawn_mid_ride_drops_it(self, analyse, streams):
        def withdraw(ride):
            Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=None)
            raise BackfillStopped('Training data consent is required to save best efforts.')
        analyse.side_effect = withdraw
        self.ride(1)
        self.queue(1)
        self.assertIn('1 dropped', run())
        self.assertFalse(QueuedStravaRide.objects.exists())
