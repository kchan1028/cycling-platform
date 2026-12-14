from datetime import datetime, timedelta, timezone as dt_timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete, AthleteSetting
from training.services.performance import power_profile
from training.services.ride_zones import ride_ftp, time_in_zones


NOV_3 = datetime(2026, 11, 3, 18, tzinfo=dt_timezone.utc)
DEC_1 = datetime(2026, 12, 1, 18, tzinfo=dt_timezone.utc)


class SettingHistoryTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('dated')
        self.athlete = Athlete.objects.create(user=user, name='Dated', ftp=250, weight_kg=72,
                                              performance_data_confirmed=True)

    def change(self, moment, **fields):
        with patch('django.utils.timezone.now', return_value=moment):
            for field, value in fields.items():
                setattr(self.athlete, field, value)
            self.athlete.save(update_fields=list(fields))

    def history(self):
        return sorted(AthleteSetting.objects.filter(athlete=self.athlete).values_list('field', 'value', 'effective_at'),
                      key=lambda row: (row[0], row[2] or datetime.min.replace(tzinfo=dt_timezone.utc)))

    def test_a_new_account_starts_with_undated_values(self):
        self.assertEqual(self.history(), [('ftp', 250, None), ('weight_kg', 72, None)])

    def test_confirmed_changes_take_effect_at_the_moment_they_were_made(self):
        self.change(NOV_3, ftp=270)
        self.change(DEC_1, ftp=280, weight_kg=71)
        self.assertEqual(self.athlete.setting_on('ftp', NOV_3 - timedelta(hours=1)), (250, None))   # a ride that morning
        self.assertEqual(self.athlete.setting_on('ftp', NOV_3 + timedelta(hours=1)), (270, NOV_3))
        self.assertEqual(self.athlete.setting_on('ftp', DEC_1 + timedelta(days=5)), (280, DEC_1))
        self.assertEqual(self.athlete.setting_on('weight_kg', NOV_3 + timedelta(days=5)), (72, None))

    def test_saving_other_fields_or_the_same_value_records_nothing(self):
        self.change(NOV_3, weekly_hours=9)
        self.change(NOV_3, ftp=250)
        self.athlete.name = 'Renamed'
        self.athlete.save()
        self.assertEqual(len(self.history()), 2)

    def test_unconfirmed_values_are_placeholders_until_the_first_confirmation(self):
        user = get_user_model().objects.create_user('new')
        rider = Athlete.objects.create(user=user, name='New', ftp=250, weight_kg=75)
        with patch('django.utils.timezone.now', return_value=NOV_3):
            rider.ftp = 200          # Strava's estimate, still unconfirmed
            rider.save(update_fields=['ftp'])
            rider.ftp, rider.performance_data_confirmed = 300, True   # the rider confirms 300 W
            rider.save(update_fields=['ftp', 'performance_data_confirmed'])
        # The confirmed value stands for every earlier ride, not the placeholders before it.
        self.assertEqual(rider.setting_on('ftp', NOV_3 - timedelta(days=30)), (300, None))
        self.assertFalse(rider.settings_history.filter(effective_at__isnull=False).exists())

    def test_a_partial_save_records_the_saved_values_not_stale_ones(self):
        stale = Athlete.objects.get(pk=self.athlete.pk)        # loaded before another request's change
        self.change(NOV_3, weight_kg=80)                       # that other request
        with patch('django.utils.timezone.now', return_value=DEC_1):
            stale.ftp = 280
            stale.save(update_fields=['ftp'])                  # saves FTP only, with weight 72 in memory
        self.assertEqual(self.athlete.setting_on('weight_kg', DEC_1 + timedelta(days=1)), (80, NOV_3))
        self.assertEqual(self.athlete.setting_on('ftp', DEC_1 + timedelta(days=1)), (280, DEC_1))

    def test_a_failed_history_write_leaves_the_profile_unchanged(self):
        with patch.object(AthleteSetting.objects, 'create', side_effect=RuntimeError('db down')):
            with self.assertRaises(RuntimeError):
                self.change(NOV_3, ftp=270)
        self.athlete.refresh_from_db()
        self.assertEqual(self.athlete.ftp, 250)   # retrying the save will record the change

    def test_one_undated_value_per_field(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            AthleteSetting.objects.create(athlete=self.athlete, field='ftp', value=240)

    def test_a_moment_no_record_covers_is_unknown(self):
        AthleteSetting.objects.filter(athlete=self.athlete, effective_at__isnull=True).delete()
        AthleteSetting.objects.create(athlete=self.athlete, field='ftp', value=270, effective_at=NOV_3)
        self.assertEqual(self.athlete.setting_on('ftp', NOV_3 - timedelta(days=1)), (None, None))
        self.assertEqual(self.athlete.setting_on('ftp', NOV_3), (270, NOV_3))

    def test_an_account_without_history_falls_back_to_its_current_values(self):
        AthleteSetting.objects.filter(athlete=self.athlete).delete()
        self.assertEqual(self.athlete.setting_on('ftp', NOV_3), (250, None))


class RideDayZoneTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('zones')
        self.athlete = Athlete.objects.create(user=user, name='Zones', ftp=200, weight_kg=70,
                                              performance_data_confirmed=True, health_data_consent_at=timezone.now(),
                                              timezone='America/Los_Angeles')
        with patch('django.utils.timezone.now', return_value=NOV_3):
            self.athlete.ftp = 300
            self.athlete.save(update_fields=['ftp'])

    def test_power_zones_use_the_ftp_in_force_when_the_ride_started(self):
        self.assertEqual(ride_ftp(self.athlete, NOV_3 - timedelta(days=30)), (200, 'FTP of 200 W (when it was set isn’t known)'))
        self.assertEqual(ride_ftp(self.athlete, NOV_3 + timedelta(days=7)), (300, 'FTP of 300 W, in use from 3 Nov 2026'))
        samples = [(second, (250, None)) for second in range(601)]   # ten minutes at 250 W
        before = time_in_zones(self.athlete, samples, [], power_index=0, heart_rate_index=1, started_at=NOV_3 - timedelta(days=30))
        after = time_in_zones(self.athlete, samples, [], power_index=0, heart_rate_index=1, started_at=NOV_3 + timedelta(days=7))
        zone_of = lambda summary: next(zone['zone'] for zone in summary['power']['zones'] if zone['seconds'])
        self.assertNotEqual(zone_of(before), zone_of(after))   # 125% of 200 W against 83% of 300 W
        self.assertEqual(after['power']['basis'], 'FTP of 300 W, in use from 3 Nov 2026')

    def test_a_time_zone_change_doesnt_move_a_ride_across_an_ftp_change(self):
        ride_start = NOV_3 - timedelta(hours=2)   # 08:00 in Los Angeles, before the 10:00 change
        self.assertEqual(ride_ftp(self.athlete, ride_start)[0], 200)
        self.athlete.timezone = 'Pacific/Auckland'
        self.athlete.save(update_fields=['timezone'])
        self.assertEqual(ride_ftp(self.athlete, ride_start)[0], 200)

    def test_no_ftp_for_the_ride_leaves_zones_empty_and_says_why(self):
        AthleteSetting.objects.filter(athlete=self.athlete, effective_at__isnull=True).delete()
        summary = time_in_zones(self.athlete, [(second, (250, None)) for second in range(601)], [],
                                power_index=0, heart_rate_index=1, started_at=NOV_3 - timedelta(days=30))
        self.assertEqual(summary['power']['zones'], [])
        self.assertEqual(summary['power']['basis'], 'No FTP is recorded for the date of this ride.')

    def test_an_unconfirmed_ftp_gives_no_power_zones(self):
        self.athlete.performance_data_confirmed = False
        self.assertEqual(ride_ftp(self.athlete, NOV_3 + timedelta(days=7)), (None, None))

    def test_power_curve_w_kg_uses_the_weight_in_force_for_the_effort(self):
        with patch('django.utils.timezone.now', return_value=DEC_1):
            self.athlete.weight_kg = 80
            self.athlete.save(update_fields=['weight_kg'])
        for moment, watts in ((datetime(2026, 11, 20, 9, tzinfo=dt_timezone.utc), 350),
                              (datetime(2026, 12, 5, 9, tzinfo=dt_timezone.utc), 340)):
            Activity.objects.create(athlete=self.athlete, sport_type='Ride', duration_seconds=3600, started_at=moment,
                                    best_efforts={'power': {'300': {'value': watts}}})
        now = datetime(2026, 12, 13, 12, tzinfo=dt_timezone.utc)
        peaks = {point['seconds']: point for point in power_profile(self.athlete, now)['peaks']}
        self.assertEqual((peaks[300]['watts'], peaks[300]['w_kg'], peaks[300]['weight_kg']), (350, 5.0, 70))
