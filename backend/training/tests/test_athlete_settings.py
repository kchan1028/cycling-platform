from datetime import date, datetime, timezone as dt_timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete, AthleteSetting
from training.services.performance import power_profile
from training.services.ride_zones import ride_day_ftp, time_in_zones


class SettingHistoryTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('dated')
        self.athlete = Athlete.objects.create(user=user, name='Dated', ftp=250, weight_kg=72,
                                              performance_data_confirmed=True)

    def change(self, day, **fields):
        with patch('training.services.challenges.athlete_today', lambda athlete: day):
            for field, value in fields.items():
                setattr(self.athlete, field, value)
            self.athlete.save(update_fields=list(fields))

    def test_a_new_account_starts_with_undated_values(self):
        rows = sorted(AthleteSetting.objects.filter(athlete=self.athlete).values_list('field', 'value', 'effective_from'))
        self.assertEqual(rows, [('ftp', 250, None), ('weight_kg', 72, None)])

    def test_changes_are_dated_and_the_last_one_on_a_day_wins(self):
        self.change(date(2026, 11, 3), ftp=265)
        self.change(date(2026, 11, 3), ftp=270)
        self.change(date(2026, 12, 1), ftp=280, weight_kg=71)
        self.assertEqual(self.athlete.setting_on('ftp', date(2026, 10, 1)), (250, None))
        self.assertEqual(self.athlete.setting_on('ftp', date(2026, 11, 3)), (270, date(2026, 11, 3)))
        self.assertEqual(self.athlete.setting_on('ftp', date(2026, 11, 30)), (270, date(2026, 11, 3)))
        self.assertEqual(self.athlete.setting_on('ftp', date(2026, 12, 13)), (280, date(2026, 12, 1)))
        self.assertEqual(self.athlete.setting_on('weight_kg', date(2026, 11, 30)), (72, None))
        self.assertEqual(AthleteSetting.objects.filter(athlete=self.athlete, field='ftp').count(), 3)

    def test_saving_other_fields_or_the_same_value_records_nothing(self):
        self.change(date(2026, 11, 3), weekly_hours=9)
        self.change(date(2026, 11, 4), ftp=250)
        self.athlete.name = 'Renamed'
        self.athlete.save()
        self.assertEqual(AthleteSetting.objects.filter(athlete=self.athlete).count(), 2)

    def test_a_failed_history_write_leaves_the_profile_unchanged(self):
        with patch.object(AthleteSetting.objects, 'update_or_create', side_effect=RuntimeError('db down')):
            with self.assertRaises(RuntimeError):
                self.change(date(2026, 11, 3), ftp=270)
        self.athlete.refresh_from_db()
        self.assertEqual(self.athlete.ftp, 250)   # retrying the save will record the change

    def test_one_value_per_field_per_day(self):
        AthleteSetting.objects.create(athlete=self.athlete, field='ftp', value=260, effective_from=date(2026, 11, 3))
        with self.assertRaises(IntegrityError), transaction.atomic():
            AthleteSetting.objects.create(athlete=self.athlete, field='ftp', value=265, effective_from=date(2026, 11, 3))
        with self.assertRaises(IntegrityError), transaction.atomic():
            AthleteSetting.objects.create(athlete=self.athlete, field='ftp', value=240)   # a second undated value

    def test_a_day_no_record_covers_is_unknown(self):
        AthleteSetting.objects.filter(athlete=self.athlete, effective_from__isnull=True).delete()
        self.change(date(2026, 11, 3), ftp=270)
        self.assertEqual(self.athlete.setting_on('ftp', date(2026, 10, 1)), (None, None))
        self.assertEqual(self.athlete.setting_on('ftp', date(2026, 11, 3)), (270, date(2026, 11, 3)))

    def test_an_account_without_history_falls_back_to_its_current_values(self):
        AthleteSetting.objects.filter(athlete=self.athlete).delete()
        self.assertEqual(self.athlete.setting_on('ftp', date(2026, 10, 1)), (250, None))


class RideDayZoneTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('zones')
        self.athlete = Athlete.objects.create(user=user, name='Zones', ftp=200, weight_kg=70,
                                              performance_data_confirmed=True, health_data_consent_at=timezone.now())
        with patch('training.services.challenges.athlete_today', lambda athlete: date(2026, 11, 3)):
            self.athlete.ftp = 300
            self.athlete.save(update_fields=['ftp'])

    def test_power_zones_use_the_ftp_in_force_on_the_ride_day(self):
        self.assertEqual(ride_day_ftp(self.athlete, date(2026, 10, 1)), (200, 'FTP of 200 W (when it was set isn’t known)'))
        self.assertEqual(ride_day_ftp(self.athlete, date(2026, 11, 10)), (300, 'FTP of 300 W, in use from 3 Nov 2026'))
        samples = [(second, (250, None)) for second in range(601)]   # ten minutes at 250 W
        before = time_in_zones(self.athlete, samples, [], power_index=0, heart_rate_index=1, day=date(2026, 10, 1))
        after = time_in_zones(self.athlete, samples, [], power_index=0, heart_rate_index=1, day=date(2026, 11, 10))
        zone_of = lambda summary: next(zone['zone'] for zone in summary['power']['zones'] if zone['seconds'])
        self.assertNotEqual(zone_of(before), zone_of(after))   # 125% of 200 W against 83% of 300 W
        self.assertEqual(after['power']['basis'], 'FTP of 300 W, in use from 3 Nov 2026')

    def test_no_ftp_for_the_day_leaves_zones_empty_and_says_why(self):
        AthleteSetting.objects.filter(athlete=self.athlete, effective_from__isnull=True).delete()
        summary = time_in_zones(self.athlete, [(second, (250, None)) for second in range(601)], [],
                                power_index=0, heart_rate_index=1, day=date(2026, 10, 1))
        self.assertEqual(summary['power']['zones'], [])
        self.assertEqual(summary['power']['basis'], 'No FTP is recorded for the date of this ride.')

    def test_an_unconfirmed_ftp_gives_no_power_zones(self):
        self.athlete.performance_data_confirmed = False
        self.assertEqual(ride_day_ftp(self.athlete, date(2026, 11, 10)), (None, None))

    def test_power_curve_w_kg_uses_the_weight_on_the_effort_day(self):
        with patch('training.services.challenges.athlete_today', lambda athlete: date(2026, 12, 1)):
            self.athlete.weight_kg = 80
            self.athlete.save(update_fields=['weight_kg'])
        for day, watts in ((date(2026, 11, 20), 350), (date(2026, 12, 5), 340)):
            Activity.objects.create(athlete=self.athlete, sport_type='Ride', duration_seconds=3600,
                                    started_at=datetime(day.year, day.month, day.day, 9, tzinfo=dt_timezone.utc),
                                    best_efforts={'power': {'300': {'value': watts}}})
        now = datetime(2026, 12, 13, 12, tzinfo=dt_timezone.utc)
        peaks = {point['seconds']: point for point in power_profile(self.athlete, now)['peaks']}
        self.assertEqual(peaks[300]['watts'], 350)
        self.assertEqual(peaks[300]['w_kg'], 5.0)   # 350 W at 70 kg on 20 Nov, not the 80 kg of today
