from django.conf import settings
from django.db import models, transaction

from training.fields import EncryptedTextField


class Athlete(models.Model):
    # 'admin' can only ever be set by a superuser through Django admin
    # (training.auth.session's self-registration explicitly rejects it) —
    # it's the only role that can create a location-targeted announcement.
    user=models.OneToOneField(settings.AUTH_USER_MODEL,on_delete=models.CASCADE,null=True,blank=True,related_name="athlete")
    name=models.CharField(max_length=120)
    role=models.CharField(max_length=10,default='athlete',choices=[('athlete','Athlete'),('coach','Coach'),('admin','Admin')])
    gender = models.CharField(
        max_length=24, blank=True, default='',
        choices=[('woman', 'Woman'), ('man', 'Man'), ('nonbinary', 'Non-binary'),
                 ('self_described', 'Self-described'), ('undisclosed', 'Prefer not to say')],
    )
    performance_data_confirmed = models.BooleanField(default=False)
    ftp=models.PositiveIntegerField(default=250)
    # FTP the rider entered on This Week for planning: wins over Strava's and
    # the profile's until they clear it (the profile ftp is left as it was).
    plan_ftp=models.PositiveIntegerField(null=True,blank=True)
    # A coach's weekly time targets from the season plan: {week start (YYYY-MM-DD): minutes}.
    # Generating that week aims for it instead of the estimate from recent riding.
    week_targets=models.JSONField(default=dict,blank=True)
    weight_kg=models.FloatField(default=75)
    weekly_hours=models.FloatField(default=8)
    primary_goal=models.CharField(max_length=120,default='Road racing')
    a_race_date=models.DateField(null=True,blank=True)
    # Free-text home city/region, e.g. "Denver, CO" — matched (case-insensitive,
    # exact) against an announcement's target location to decide who sees it.
    home_location=models.CharField(max_length=120,blank=True,default='')
    # Where a full Strava history import resumes: {'strava_id', 'before', 'boundary_ids', 'scanned', 'imported'}.
    strava_history = models.JSONField(null=True, blank=True)
    # When Strava's data was last deleted (a disconnect or withdrawn consent), so an import begun before that
    # can tell and doesn't bring the data back.
    strava_purged_at=models.DateTimeField(null=True,blank=True)
    weight_unit = models.CharField(max_length=2, choices=[('kg', 'Kilograms'), ('lb', 'Pounds')], default='kg')
    distance_unit = models.CharField(max_length=2, choices=[('km', 'Kilometers'), ('mi', 'Miles')], default='km')
    # IANA time zone (e.g. America/Los_Angeles), for dates that are "today" for
    # this rider: challenge start, joining and scoring. Empty means UTC.
    timezone=models.CharField(max_length=64,blank=True,default='')
    # Guide slugs and public guide paths the rider has opened (Learn), so read marks follow them across devices.
    guides_read=models.JSONField(default=list,blank=True)
    # Guides setup steps the rider has finished that stay ticked once done: 'goal', 'notifications' and
    # 'power_profile' (services/setup_steps.py), so removing a goal later doesn't untick its step.
    setup_done=models.JSONField(default=list,blank=True)
    # Standing This Week choices that carry from week to week: ride_days,
    # rest_days, long_day, strength_per_week, starting_point, and per weekday
    # (Monday first) day_hours (hours or null) and day_kinds (hard, easy or either).
    plan_preferences=models.JSONField(default=dict,blank=True)
    strava_athlete_id=models.BigIntegerField(null=True,blank=True,unique=True)
    strava_access_token=EncryptedTextField(null=True,blank=True)
    strava_refresh_token=EncryptedTextField(null=True,blank=True)
    strava_token_expires_at=models.DateTimeField(null=True,blank=True)
    # Garmin Connect (Training API): sends workouts to the rider's Garmin calendar.
    garmin_user_id=models.CharField(max_length=64,null=True,blank=True,unique=True)
    garmin_access_token=EncryptedTextField(null=True,blank=True)
    garmin_refresh_token=EncryptedTextField(null=True,blank=True)
    garmin_token_expires_at=models.DateTimeField(null=True,blank=True)
    # Wahoo Cloud API: sends workouts to the rider's ELEMNT / Wahoo app.
    wahoo_user_id=models.CharField(max_length=64,null=True,blank=True,unique=True)
    wahoo_access_token=EncryptedTextField(null=True,blank=True)
    wahoo_refresh_token=EncryptedTextField(null=True,blank=True)
    wahoo_token_expires_at=models.DateTimeField(null=True,blank=True)
    # Snapshot of the rider's Strava training zones as last imported:
    # {"source": "strava", "fetched_on", "ftp", "ftp_is_estimated",
    #  "ftp_unchanged_since", "hr_zone_source", "hr_zones": [[min, max|null], ...]}.
    # Heart-rate zones from the threshold heart rate a rider enters in Profile are kept here too, with
    # "hr_zone_source": "rider" and "threshold_hr"; Strava's zones then wait in "strava_hr_zones"
    # (services/rider_heart_rate_zones.py).
    # Read by the weekly planner; never invented when Strava has no value.
    training_zones=models.JSONField(null=True,blank=True)
    # Year only (data minimisation): sign-up requires 18+ (training.auth.MIN_AGE).
    birth_year=models.PositiveSmallIntegerField(null=True,blank=True)
    # Set only on accounts from when sign-up was open to riders under 16 with a parent's agreement; no longer written.
    guardian_consent_at=models.DateTimeField(null=True,blank=True)
    # Explicit consent to process heart-rate, power and other training data
    # (GDPR Art. 9, WA MHMDA); null means not given or withdrawn.
    health_data_consent_at=models.DateTimeField(null=True,blank=True)
    health_data_consent_version=models.CharField(max_length=16,blank=True,default='')
    # How many times a withdrawal has deleted FTP, weight and plan figures (services/health_withdrawal.py). Above zero, a
    # page opened before it mustn't save them again: new values must name the consent they are given under.
    figure_deletions=models.PositiveIntegerField(default=0)
    # The athlete's opt-in to show their rides' GPS route maps to their coaches; null means off.
    # Off by default: a track shows where the athlete lives, and athletes can be minors.
    coach_route_sharing_at=models.DateTimeField(null=True,blank=True)
    email_verified_at=models.DateTimeField(null=True,blank=True)
    # An FTP change the athlete sent to their coach to approve: {'id', 'watts', 'source', 'sent_at',
    # 'link_ids'}, plus 'twenty_minute', 'date' and 'ride' from a ridden test, or 'efforts' (the best
    # efforts and rides behind it) from a suggestion. Approving sets plan_ftp.
    ftp_proposal=models.JSONField(null=True,blank=True)
    # Critical power and W′ from the rider's latest accepted critical power test: {cp_watts, w_prime_joules,
    # ride_id, workout_id, tested_on}. While recent it's used instead of the fit from the last 90 days' efforts.
    tested_power_model=models.JSONField(null=True,blank=True)
    # A test result waiting for the coach's approval: the same fields plus {id, sent_at, link_ids}.
    power_model_proposal=models.JSONField(null=True,blank=True)
    # Set when the inactive-account deletion warning is emailed; see purge_inactive_accounts.
    retention_notice_sent_at=models.DateTimeField(null=True,blank=True)
    # A coach's daily email about athletes who need attention (services/coach_email.py):
    # on unless the coach turns it off, when their athletes were last checked for it,
    # and when one was last sent (at most one a day).
    coach_daily_email=models.BooleanField(default=True)
    coach_email_checked_at=models.DateTimeField(null=True,blank=True)
    coach_email_sent_at=models.DateTimeField(null=True,blank=True)
    message_daily_email=models.BooleanField(default=False)
    # Browser alerts for new coaching messages and announcements, on every browser the rider subscribed.
    message_push=models.BooleanField(default=True)
    message_email_checked_at=models.DateTimeField(null=True,blank=True)
    # Workout reminders (services/workout_reminders.py): the morning reminder of the day's sessions and the
    # evening one before a long or key session, each off until the rider turns it on; how they arrive; and the
    # training day each was last sent for, so a rerun the same day sends nothing twice.
    workout_reminder_morning=models.BooleanField(default=False)
    workout_reminder_evening=models.BooleanField(default=False)
    workout_reminder_email=models.BooleanField(default=True)
    workout_reminder_push=models.BooleanField(default=False)
    workout_reminder_sent_on=models.DateField(null=True,blank=True)
    workout_eve_reminder_sent_on=models.DateField(null=True,blank=True)
    # Weekly summary (services/weekly_summary.py): off until the rider turns on Today, email or both.
    weekly_summary_today=models.BooleanField(default=False)
    weekly_summary_email=models.BooleanField(default=False)
    # Bike service reminders (services/bike_service.py): by email and on the rider's subscribed browsers.
    bike_service_email=models.BooleanField(default=False)
    bike_service_push=models.BooleanField(default=True)
    # Goal progress notices (services/goal_notices.py), off until turned on: about the rider's own goal, and for a
    # coach, about their athletes' goals.
    goal_notice_email=models.BooleanField(default=False)
    goal_notice_push=models.BooleanField(default=False)
    coach_goal_email=models.BooleanField(default=False)
    coach_goal_push=models.BooleanField(default=False)
    # One switch that stops every notification email (services/notifications.py). Each email's own setting is
    # kept, so turning this back off restores them; account emails such as password resets still go out.
    all_emails_off=models.BooleanField(default=False)

    def save(self, *args, **kwargs):
        """Records each confirmed FTP or weight change with the moment it took effect
        (AthleteSetting), so historical zones and W/kg use the value in force when a ride started."""
        fields = kwargs.get('update_fields')
        watched = (*AthleteSetting.FIELDS, 'performance_data_confirmed', 'training_zones')
        creating = self._state.adding
        if not creating and fields is not None and not set(watched) & set(fields):
            return super().save(*args, **kwargs)
        # One transaction, with the athlete row locked while the old values are read: the
        # profile and its history are written together, and concurrent saves queue in order.
        with transaction.atomic():
            before = {} if creating else \
                Athlete.objects.select_for_update().filter(pk=self.pk).values(*watched).first() or {}
            super().save(*args, **kwargs)
            # The values as saved: a partial save (update_fields) leaves other fields as another
            # request may have set them, so history follows the row, not this instance.
            after = Athlete.objects.filter(pk=self.pk).values(*watched).first()
            self._record_heart_rate_zones(before, after)
            dated = not creating and self.settings_history.filter(effective_at__isnull=False).exists()
            if not dated and not (after['performance_data_confirmed'] and before.get('performance_data_confirmed')):
                # Until the rider has confirmed a value and then changed it, the values are
                # placeholders or the first confirmed ones: kept undated, they stand for every
                # earlier ride (when they were set isn't known).
                for field in AthleteSetting.FIELDS:
                    AthleteSetting.objects.update_or_create(athlete=self, field=field, effective_at=None,
                                                            defaults={'value': after[field]})
                return
            from django.utils import timezone
            now = timezone.now()
            for field in AthleteSetting.FIELDS:
                if field in before and before[field] != after[field]:
                    AthleteSetting.objects.create(athlete=self, field=field, value=after[field], effective_at=now)

    def _record_heart_rate_zones(self, before, after):
        """Keeps the heart-rate zones with the moment they changed (HeartRateZoneSetting). The first
        zones the rider gets stand for every earlier ride, as a first FTP does; later changes, including
        clearing them on disconnect, take effect from now."""
        def hr_zones(training_zones):
            return training_zones.get('hr_zones') if isinstance(training_zones, dict) else None
        old, new = hr_zones(before.get('training_zones')), hr_zones(after['training_zones'])
        # Set or removed by the rider rather than Strava, so the row outlives a Strava disconnect.
        from training.services.rider_heart_rate_zones import is_rider_zones
        was_riders, now_riders = is_rider_zones(before.get('training_zones')), is_rider_zones(after['training_zones'])
        rider_entered = now_riders or (was_riders and not new)
        history = self.heart_rate_zone_history
        undated = history.filter(effective_at__isnull=True).first()
        # An empty or unusable list (Strava can send []) counts as no zones yet, so the first usable
        # zones still stand for every earlier ride.
        from training.services.ride_zones import parse_heart_rate_zones
        baseline_unset = undated is None or not parse_heart_rate_zones(undated.zones)
        if not history.filter(effective_at__isnull=False).exists() and baseline_unset:
            HeartRateZoneSetting.objects.update_or_create(athlete=self, effective_at=None, defaults={'zones': new, 'rider_entered': rider_entered})
        elif old != new or was_riders != now_riders:
            from django.utils import timezone
            HeartRateZoneSetting.objects.create(athlete=self, zones=new, effective_at=timezone.now(),
                                                rider_entered=rider_entered)

    def heart_rate_zones_lookup(self):
        """moment -> the saved heart-rate zones (as Strava sends them) in force then, or None. Reads the
        history once; an account without history falls back to its current zones."""
        rows = list(self.heart_rate_zone_history.values_list('zones', 'effective_at', 'id'))
        dated = sorted((row for row in rows if row[1] is not None), key=lambda row: (row[1], row[2]), reverse=True)
        undated = next((zones for zones, effective_at, _ in rows if effective_at is None), None)
        current = self.training_zones.get('hr_zones') if isinstance(self.training_zones, dict) else None
        fallback = undated if rows else current

        def lookup(moment):
            return next((zones for zones, effective_at, _ in dated if effective_at <= moment), fallback)
        return lookup

    def setting_on(self, field, moment):
        """(value, effective_at) of FTP or weight in force at a moment (a ride's start). effective_at
        is None for a value in use before dated records began; (None, None) when nothing covers it."""
        return self.setting_lookup(field)(moment)

    def setting_lookup(self, field):
        """setting_on for many moments: reads the field's history once and returns moment -> (value, effective_at)."""
        rows = list(self.settings_history.filter(field=field).values_list('value', 'effective_at', 'id'))
        dated = sorted((row for row in rows if row[1] is not None), key=lambda row: (row[1], row[2]), reverse=True)
        undated = next(((value, None) for value, effective_at, _ in rows if effective_at is None), None)
        fallback = undated or ((None, None) if rows else (getattr(self, field), None))

        def lookup(moment):
            return next(((value, effective_at) for value, effective_at, _ in dated if effective_at <= moment), fallback)
        return lookup

    @property
    def has_health_consent(self):
        return self.health_data_consent_at is not None

    @property
    def is_minor(self):
        from django.utils import timezone
        return self.birth_year is not None and timezone.now().year - self.birth_year < 18

class PersonalAccessToken(models.Model):
    athlete = models.OneToOneField(Athlete, on_delete=models.CASCADE, related_name='personal_access_token')
    digest = models.CharField(max_length=64, editable=False)
    expires_at = models.DateTimeField()


class CalendarFeed(models.Model):
    """A private calendar subscription to one athlete's planned workouts, for the athlete or one of their coaches.
    Only a keyed digest of the link's token is kept, so the link is shown once, when it's made or replaced."""
    viewer = models.ForeignKey(Athlete, on_delete=models.CASCADE, related_name='calendar_feeds')
    athlete = models.ForeignKey(Athlete, on_delete=models.CASCADE, related_name='calendar_subscribers')
    # A coach's feed belongs to the coaching relationship it was made under: ending the coaching deletes the link,
    # and the feed with it, so coaching again later needs a new feed link.
    link = models.ForeignKey('CoachAthlete', on_delete=models.CASCADE, null=True, blank=True, related_name='calendar_feeds')
    digest = models.CharField(max_length=64, unique=True, editable=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['viewer', 'athlete'], name='one_calendar_feed_per_viewer')]


class ShareLink(models.Model):
    """A public link to one ride summary or one monthly recap. Only rides whose data came from a FIT upload or
    Wahoo are shown (Strava's terms don't allow showing its data to other people). Deleted when revoked, when the
    ride is deleted, or when training data consent is withdrawn."""
    KINDS = [('ride', 'Ride'), ('recap', 'Monthly recap')]
    athlete = models.ForeignKey(Athlete, on_delete=models.CASCADE, related_name='share_links')
    slug = models.CharField(max_length=32, unique=True)
    kind = models.CharField(max_length=5, choices=KINDS)
    activity = models.ForeignKey('Activity', on_delete=models.CASCADE, null=True, blank=True, related_name='share_links')
    month = models.DateField(null=True, blank=True)   # the first day of a shared recap's month
    route = models.JSONField(null=True, blank=True)   # the ride's route, only when the rider chose to include it
    created_at = models.DateTimeField(auto_now_add=True)


class AthleteSetting(models.Model):
    """One FTP or weight value and the moment it took effect. effective_at is null for the value in
    use before dated records began (an account's starting or first confirmed values): when it was
    set isn't known, so it covers every earlier ride."""
    FIELDS = ('ftp', 'weight_kg')
    athlete = models.ForeignKey(Athlete, on_delete=models.CASCADE, related_name='settings_history')
    field = models.CharField(max_length=16, choices=[('ftp', 'FTP'), ('weight_kg', 'Weight')])
    value = models.FloatField()
    effective_at = models.DateTimeField(null=True, blank=True)
    recorded_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['athlete', 'field', 'effective_at', 'id']
        indexes = [models.Index(fields=['athlete', 'field', 'effective_at'])]
        constraints = [
            # One undated starting value per field.
            models.UniqueConstraint(fields=['athlete', 'field'],
                                    condition=models.Q(effective_at__isnull=True), name='one_undated_setting'),
        ]


class HeartRateZoneSetting(models.Model):
    """The rider's heart-rate zones (a list as Strava sends hr_zones, or null for none) and the moment they took
    effect. effective_at is null for the zones in use before dated records began: when they were set
    isn't known, so they cover every earlier ride."""
    athlete = models.ForeignKey(Athlete, on_delete=models.CASCADE, related_name='heart_rate_zone_history')
    zones = models.JSONField(null=True, blank=True)
    # Set or removed by the rider in Profile; other rows came from Strava and go when Strava's data does.
    rider_entered = models.BooleanField(default=False)
    effective_at = models.DateTimeField(null=True, blank=True)
    recorded_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['athlete', 'effective_at', 'id']
        indexes = [models.Index(fields=['athlete', 'effective_at'])]
        constraints = [
            models.UniqueConstraint(fields=['athlete'], condition=models.Q(effective_at__isnull=True),
                                    name='one_undated_heart_rate_zones'),
        ]


# The kind of race a ride marked as a race, or a race event, was (blank: not set). Lab's race
# demands filter by it; rides marked as races before it existed stay blank until the rider sets one.
RACE_TYPES = [
    ('road_race', 'Road race'),
    ('criterium', 'Criterium'),
    ('time_trial', 'Time trial'),
    ('gravel', 'Gravel'),
    ('mountain_bike', 'Mountain bike'),
    ('track', 'Track'),
    ('other', 'Other'),
]


class Activity(models.Model):
    class PowerSource(models.TextChoices):
        MEASURED = 'measured', 'Measured'
        ESTIMATED = 'estimated', 'Estimated'
        UNKNOWN = 'unknown', 'Unknown'

    athlete=models.ForeignKey(Athlete,on_delete=models.CASCADE,related_name='activities')
    strava_id=models.BigIntegerField(null=True,blank=True,unique=True)
    wahoo_activity_id=models.BigIntegerField(null=True,blank=True,unique=True)
    name=models.CharField(max_length=255,default='Cycling Activity')
    started_at=models.DateTimeField()
    duration_seconds=models.PositiveIntegerField()
    distance_km=models.FloatField(default=0)
    avg_power=models.FloatField(null=True,blank=True)
    avg_power_source = models.CharField(max_length=9, choices=PowerSource.choices, default=PowerSource.UNKNOWN)
    normalized_power=models.FloatField(null=True,blank=True)
    avg_hr=models.FloatField(null=True,blank=True)
    avg_cadence=models.FloatField(null=True,blank=True)
    training_load=models.FloatField(default=0)
    source=models.CharField(max_length=32,default='fit')
    # Bounded metadata from this activity's current import source.
    import_context = models.JSONField(default=dict, blank=True)
    # A rider chose a workout or explicitly left this ride unmatched.
    workout_match_manual=models.BooleanField(default=False)
    # Strava sport type (Ride, VirtualRide, Run, WeightTraining, ...). Older
    # rows only ever held rides.
    sport_type=models.CharField(max_length=32,default='Ride')
    is_indoor = models.BooleanField(null=True, blank=True)
    is_race = models.BooleanField(default=False)
    # Set by the rider, on races only (services/race_types.py suggests one).
    race_type = models.CharField(max_length=16, choices=RACE_TYPES, blank=True, default='')
    route_label = models.CharField(max_length=80, blank=True, default='')
    elevation_m=models.FloatField(null=True,blank=True)
    max_hr=models.FloatField(null=True,blank=True)
    relative_effort=models.PositiveIntegerField(null=True,blank=True)
    # Best mean power for the durations Strava reported, e.g. {"5min": 276, "20min": 222}.
    power_bests=models.JSONField(null=True,blank=True)
    best_efforts = models.JSONField(null=True, blank=True)
    sensor_corrections = models.JSONField(default=dict, blank=True)
    description=models.TextField(blank=True,default='')
    # How hard the rider says the session felt (RPE 1-10) and what they want the
    # coach to know about it. Load comes from RPE when there's no power or heart rate.
    rpe=models.PositiveSmallIntegerField(null=True,blank=True)
    rider_comment=models.CharField(max_length=500,blank=True,default='')
    # Carbohydrate the rider says they took on the ride, in grams. Null means not
    # logged; 0 means they logged taking none.
    carbs_g=models.PositiveSmallIntegerField(null=True,blank=True)
    # SHA-256 of an uploaded .FIT file, so the same file is never imported twice.
    source_file_sha256=models.CharField(max_length=64,blank=True,default='',db_index=True)
    # The Strava gear the ride was recorded with (blank when none or not from Strava), and the bike the rider
    # chose for it; with no bike chosen the ride counts for the bike linked to that gear, else the default bike.
    strava_gear_id = models.CharField(max_length=32, blank=True, default='')
    bike = models.ForeignKey('Bike', null=True, blank=True, on_delete=models.SET_NULL, related_name='rides')
    # The rider confirmed this record is the same ride as `duplicate_of`: it stays (with its match, notes and
    # intervals) but is counted once, through that record. Cleared to undo, or when that record is deleted.
    duplicate_of = models.ForeignKey('self', null=True, blank=True, on_delete=models.SET_NULL, related_name='duplicates')
    # Records the rider said are different rides, so they aren't offered as a probable duplicate again.
    distinct_from = models.ManyToManyField('self', symmetrical=True, blank=True)
    # The ride's distance, elevation and position streams were scanned for climbs (services/climbs.py).
    climbs_checked = models.BooleanField(default=False)
    # Strava refused the climb scan; reconnecting Strava clears it, so the ride is scanned again.
    climbs_denied = models.BooleanField(default=False)


class SavedRecording(models.Model):
    """The rider's original FIT file for a ride, kept privately (gzip-compressed) so ride analysis can reopen
    it on later visits. Deleted with the ride, so withdrawing training data consent or deleting the account
    removes it too."""
    activity = models.OneToOneField(Activity, on_delete=models.CASCADE, related_name='saved_recording')
    filename = models.CharField(max_length=255)
    sha256 = models.CharField(max_length=64)       # of the file as uploaded, the key its sensor corrections use
    size_bytes = models.PositiveIntegerField()      # the file as uploaded
    stored_bytes = models.PositiveIntegerField()    # compressed, counted against the rider's storage cap
    data = models.BinaryField()
    created_at = models.DateTimeField(auto_now_add=True)


class RecordedInterval(models.Model):
    activity = models.ForeignKey(Activity, on_delete=models.CASCADE, related_name='recorded_intervals')
    name = models.CharField(max_length=100)
    start_seconds = models.PositiveIntegerField()
    end_seconds = models.PositiveIntegerField()
    source = models.CharField(max_length=6, choices=[('strava', 'Strava'), ('fit', 'FIT')])
    fit_sha256 = models.CharField(max_length=64, blank=True)
    metrics = models.JSONField(default=dict)
    sensor_revision = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ['start_seconds', 'id']
        constraints = [
            models.CheckConstraint(condition=models.Q(end_seconds__gt=models.F('start_seconds')),
                                   name='recorded_interval_end_after_start'),
        ]


class RideFeedback(models.Model):
    """A message in the conversation between a coach and their athlete about one
    ride: the coach's notes, and the athlete's replies (from_rider). Each coach has
    their own thread with the athlete on a ride; `coach` names it."""
    activity=models.ForeignKey(Activity,on_delete=models.CASCADE,related_name='feedback')
    coach=models.ForeignKey(Athlete,on_delete=models.CASCADE,related_name='ride_feedback_given')
    from_rider=models.BooleanField(default=False)
    body=models.TextField()
    created_at=models.DateTimeField(auto_now_add=True)
    updated_at=models.DateTimeField(auto_now=True)

    class Meta:
        ordering=['created_at','id']


class PendingGarminDeletion(models.Model):
    """A copy on Garmin Connect whose workout was deleted here. Queued in the
    same transaction as the delete, removed right after, and kept for retry
    on the rider's next Garmin action if that fails
    (training.services.garmin.flush_removals)."""
    athlete=models.ForeignKey(Athlete,on_delete=models.CASCADE,related_name='pending_garmin_deletions')
    # The Garmin account the copy lives in; only that account's token can remove it.
    garmin_user_id=models.CharField(max_length=64)
    garmin_workout_id=models.CharField(max_length=64)
    garmin_schedule_id=models.CharField(max_length=64,blank=True,default='')
    created_at=models.DateTimeField(auto_now_add=True)
    # Retries go oldest-attempt first, so items that keep failing don't starve the rest.
    last_attempt_at=models.DateTimeField(null=True,blank=True)


class PendingWahooDeletion(models.Model):
    """A copy on Wahoo whose workout was deleted or replaced here. Queued in the
    same transaction as the delete, removed right after, and kept for retry on
    the rider's next Wahoo status check if that fails
    (training.services.wahoo.flush_removals)."""
    athlete=models.ForeignKey(Athlete,on_delete=models.CASCADE,related_name='pending_wahoo_deletions')
    # The Wahoo account the copy lives in; only that account's token can remove it.
    wahoo_user_id=models.CharField(max_length=64)
    wahoo_plan_id=models.CharField(max_length=64,blank=True,default='')
    wahoo_workout_id=models.CharField(max_length=64,blank=True,default='')
    created_at=models.DateTimeField(auto_now_add=True)
    # Retries go oldest-attempt first, so items that keep failing don't starve the rest.
    last_attempt_at=models.DateTimeField(null=True,blank=True)


class TrainingWeek(models.Model):
    """One generated week (Monday start) and the analysis behind it. Its
    sessions are ordinary Workouts linked by `training_week`, so the calendar,
    editor and device export keep working on them unchanged."""
    athlete=models.ForeignKey(Athlete,on_delete=models.CASCADE,related_name='training_weeks')
    week_start=models.DateField()
    objective=models.CharField(max_length=32)
    # Metrics, athlete state, load checks and data gaps, each item tagged with
    # its provenance ('strava' | 'calculated' | 'coach'); see training.services.coaching.
    analysis=models.JSONField(default=dict)
    coach_notes=models.JSONField(default=dict)
    generator_version=models.CharField(max_length=16)
    reviewed=models.BooleanField(default=False)
    created_at=models.DateTimeField(auto_now_add=True)
    updated_at=models.DateTimeField(auto_now=True)

    class Meta:
        unique_together=('athlete','week_start')

class Workout(models.Model):
    athlete=models.ForeignKey(Athlete,on_delete=models.CASCADE,related_name='workouts')
    scheduled_date=models.DateField()
    name=models.CharField(max_length=160)
    workout_type=models.CharField(max_length=80)
    duration_minutes=models.PositiveIntegerField(default=60)
    target_intensity=models.FloatField(default=.65)
    status=models.CharField(max_length=32,default='planned')
    completion_confirmed=models.BooleanField(default=False)
    # Time in target from the latest interval analysis of the completed ride, kept so the calendars can judge
    # it without fetching the recording: {ride_id, metric, within_seconds, targeted_seconds, intervals, source,
    # start_seconds, saved_at}. Used only while ride_id is still the workout's completed ride.
    interval_result = models.JSONField(null=True, blank=True)
    notes=models.TextField(blank=True)
    is_draft=models.BooleanField(default=False)
    # Canonical structured workout (see training.services.workout_structure).
    # Null for workouts created before this existed; those are normalized from
    # `notes` at read time instead of being rewritten.
    structure=models.JSONField(null=True,blank=True)
    # Set for sessions generated into a TrainingWeek. `plan` holds the session
    # type, its parameters (so edits regenerate the structure), purpose, the
    # data-based reason it was chosen and HR/RPE guidance.
    training_week=models.ForeignKey(TrainingWeek,on_delete=models.CASCADE,null=True,blank=True,related_name='sessions')
    plan=models.JSONField(null=True,blank=True)
    # Private course geometry and targets saved for comparison with the completed ride.
    race_pacing_snapshot = models.JSONField(null=True, blank=True)
    # Copied from a session or pacing plan the app wrote, so its targets and notes may hold the rider's own numbers.
    from_plan = models.BooleanField(default=False)
    # A withdrawal of consent took those numbers out, so the next one leaves what was typed since. Cleared if they return.
    figures_removed = models.BooleanField(default=False)
    # Ids of the copy last sent to Garmin Connect, so a resend replaces it.
    garmin_workout_id=models.CharField(max_length=64,blank=True,default='')
    garmin_schedule_id=models.CharField(max_length=64,blank=True,default='')
    # True after a sync with Garmin failed: the copy there may not match this workout.
    garmin_out_of_date=models.BooleanField(default=False)
    # Ids of the copy last sent to Wahoo (plan + the workout that schedules it), so a resend replaces it.
    wahoo_plan_id=models.CharField(max_length=64,blank=True,default='')
    wahoo_workout_id=models.CharField(max_length=64,blank=True,default='')
    # The date that copy is scheduled for on Wahoo (it doesn't follow later moves here).
    wahoo_scheduled_date=models.DateField(null=True,blank=True)
    # The workout as it was sent to Wahoo (the fields a device shows), so a later
    # edit shows the Wahoo copy as out of date. Empty for copies sent before this.
    wahoo_sent_snapshot=models.JSONField(null=True,blank=True)
    # Set when a coach assigned this workout; the snapshot (date, name,
    # duration, structure) is taken at publish, so the roster can show when
    # the athlete changed it.
    assigned_by=models.ForeignKey(Athlete,on_delete=models.SET_NULL,null=True,blank=True,related_name='assigned_workouts')
    assigned_snapshot=models.JSONField(null=True,blank=True)
    # The cycling or strength activity linked to this session.
    completed_activity=models.ForeignKey(Activity,on_delete=models.SET_NULL,null=True,blank=True,related_name='planned_workouts')

class SavedWorkout(models.Model):
    athlete = models.ForeignKey(Athlete, on_delete=models.CASCADE, related_name='saved_workouts')
    name = models.CharField(max_length=160)
    workout_type = models.CharField(max_length=80)
    duration_minutes = models.PositiveIntegerField(default=60)
    target_intensity = models.FloatField(default=.65)
    notes = models.TextField(blank=True)
    structure = models.JSONField(null=True, blank=True)
    from_plan = models.BooleanField(default=False)   # as on Workout

    class Meta:
        ordering = ['name', 'id']


class WorkoutTemplate(models.Model):
    # Tags a template as the one the daily recommendation engine should hand
    # out for that scenario (see training.services.training.recommendation),
    # so which structured plan gets recommended is a DB row a coach/admin
    # can retag or edit, not a value hardcoded in Python. Blank means "just a
    # regular catalog entry, not used by the recommendation engine".
    RECOMMENDATION_TAGS = [
        ('recovery', 'Recovery: low readiness or high fatigue'),
        ('low_completion', 'Recent completion below target'),
        ('high_readiness', 'High readiness: quality intensity'),
        ('default', 'Default steady-state recommendation'),
    ]

    title=models.CharField(max_length=160)
    workout_type=models.CharField(max_length=80)
    duration_minutes=models.PositiveIntegerField(default=60)
    target_intensity=models.FloatField(default=.65)
    notes=models.TextField(blank=True)
    # Deprecated: legacy step-builder shape, kept until `structure` is confirmed
    # in every environment (see 0019_backfill_workout_structure). Not read by the app.
    steps=models.JSONField(default=list, blank=True)
    structure=models.JSONField(null=True,blank=True)
    order=models.PositiveIntegerField(default=0)
    recommendation_tag=models.CharField(max_length=32, blank=True, default='', choices=RECOMMENDATION_TAGS)

    class Meta:
        ordering=['order','id']

    def __str__(self):
        return self.title


class WorkoutTemplateGroup(models.Model):
    key=models.SlugField(max_length=48,unique=True)
    name=models.CharField(max_length=160)
    description=models.TextField(blank=True)
    order=models.PositiveIntegerField(default=0)
    created_by=models.ForeignKey(Athlete,on_delete=models.CASCADE,null=True,blank=True,related_name='created_template_groups')

    class Meta:
        ordering=['order','id']

    def __str__(self):
        return self.name


class WorkoutTemplateGroupItem(models.Model):
    group=models.ForeignKey(WorkoutTemplateGroup,on_delete=models.CASCADE,related_name='items')
    # Days from the plan's first Monday: week = day_offset // 7 + 1, weekday = day_offset % 7.
    day_offset=models.PositiveSmallIntegerField(default=0)
    title=models.CharField(max_length=160)
    workout_type=models.CharField(max_length=80)
    duration_minutes=models.PositiveIntegerField(default=60)
    target_intensity=models.FloatField(default=.65)
    notes=models.TextField(blank=True)
    steps=models.JSONField(default=list, blank=True)  # Deprecated, see WorkoutTemplate.steps.
    structure=models.JSONField(null=True,blank=True)
    order=models.PositiveIntegerField(default=0)

    class Meta:
        ordering=['group','order','day_offset']

    def __str__(self):
        return f'{self.group.name}: {self.title}'


class DailyState(models.Model):
    athlete=models.ForeignKey(Athlete,on_delete=models.CASCADE,related_name='daily_states')
    date=models.DateField()
    acute_load=models.FloatField(default=0)
    chronic_load=models.FloatField(default=0)
    form=models.FloatField(default=0)
    readiness=models.PositiveIntegerField(default=75)
    sleep_score=models.PositiveIntegerField(null=True,blank=True)
    workout_completion=models.FloatField(default=1)

    class Meta:
        unique_together=('athlete','date')


class DailyCheckIn(models.Model):
    """How the rider says they are on a day, entered by the rider (health data:
    saved only with consent, deleted when it is withdrawn). Every measure is
    optional, so a rider can log just what they track."""
    STATUSES = [('well', 'Well'), ('sick', 'Sick'), ('injured', 'Injured')]
    # Plausible ranges; anything outside them is a typo, not a reading.
    RESTING_HR_RANGE = (25, 120)
    HRV_RANGE = (5, 300)
    SLEEP_HOURS_RANGE = (0, 16)
    SORENESS_RANGE = (1, 5)   # 1 none, 5 very sore
    WEIGHT_KG_RANGE = (25, 300)   # the profile weight uses it too

    athlete = models.ForeignKey(Athlete, on_delete=models.CASCADE, related_name='check_ins')
    date = models.DateField()
    resting_hr = models.PositiveSmallIntegerField(null=True, blank=True)
    hrv_ms = models.PositiveSmallIntegerField(null=True, blank=True)
    sleep_hours = models.DecimalField(max_digits=3, decimal_places=1, null=True, blank=True)
    soreness = models.PositiveSmallIntegerField(null=True, blank=True)
    # For the recovery chart only: W/kg, plans and fueling elsewhere use the weight in the rider's profile.
    weight_kg = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    status = models.CharField(max_length=8, choices=STATUSES, default='well')
    note = models.CharField(max_length=500, blank=True, default='')
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-date']
        constraints = [models.UniqueConstraint(fields=['athlete', 'date'], name='unique_check_in_per_day')]


class CoachAthlete(models.Model):
    coach=models.ForeignKey(Athlete,on_delete=models.CASCADE,related_name='coached_athletes')
    athlete=models.ForeignKey(Athlete,on_delete=models.CASCADE,related_name='coaches')
    # A coach adding an athlete creates an invitation; the coach gets no access
    # to the athlete's profile or calendar until the athlete accepts it.
    status=models.CharField(max_length=10,default='pending',choices=[('pending','Pending'),('active','Active')])
    created_at=models.DateTimeField(auto_now_add=True)
    # The coach's private profile of this athlete (views/athlete_profile.py): never shown
    # to the athlete or another coach, and deleted with the link.
    PROFILE_LIMITS = {'goals': 1000, 'limiters': 500, 'injury_history': 2000, 'notes': 4000}
    goals=models.TextField(blank=True,default='',max_length=1000)
    limiters=models.TextField(blank=True,default='',max_length=500)
    injury_history=models.TextField(blank=True,default='',max_length=2000)
    notes=models.TextField(blank=True,default='',max_length=4000)
    profile_updated_at=models.DateTimeField(null=True,blank=True)

    def profile(self):
        """The coach's private profile, as the coach's views send it."""
        return {**{field: getattr(self, field) for field in self.PROFILE_LIMITS},
                'updated_at': self.profile_updated_at.isoformat() if self.profile_updated_at else None}

    class Meta:
        constraints=[models.UniqueConstraint(fields=['coach','athlete'],name='unique_coach_athlete')]


class Challenge(models.Model):
    creator = models.ForeignKey(Athlete, on_delete=models.CASCADE, related_name='created_challenges')
    name = models.CharField(max_length=120)
    description = models.TextField(blank=True, max_length=2000)
    track = models.CharField(max_length=20)
    starts_on = models.DateField()
    ends_on = models.DateField()
    created_at = models.DateTimeField(auto_now_add=True)


class ChallengeRegistration(models.Model):
    challenge = models.ForeignKey(Challenge, on_delete=models.CASCADE, related_name='registrations')
    athlete = models.ForeignKey(Athlete, on_delete=models.CASCADE, related_name='challenge_registrations')
    joined_at = models.DateTimeField(auto_now_add=True)
    # The rider's own date when they joined; scoring counts from it. Empty on
    # older registrations, which fall back to joined_at's UTC date.
    joined_on = models.DateField(null=True, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['challenge', 'athlete'], name='unique_challenge_registration')]


class Event(models.Model):
    """A single-day calendar event distinct from a Workout — a race, run, or
    club meetup rather than a training session. Three ways one gets created,
    tracked by `visibility`:
      - 'personal': an athlete or coach puts it on their own calendar
        (athlete == created_by).
      - 'assigned': a coach puts it directly on a coached athlete's calendar
        (athlete == the coached athlete, created_by == the coach).
      - 'announcement': an admin broadcasts it to every athlete whose
        home_location matches `location` (athlete is null — it's not tied
        to one person's calendar until matched, or joined, at read time).
        Any admin (not just the one who created it) can view, edit, or
        delete an announcement. Announcements are also the only events an
        athlete can browse and join (see EventParticipant) — joining adds
        it to their own calendar regardless of location match."""
    EVENT_TYPES = [
        ('race', 'Bike Race'),
        ('run', 'Running Event'),
        ('club', 'Club Event'),
        # Training camps the weekly plan adapts to (race_calendar.camp_days_between):
        # easy first days, and rides guided by feel.
        ('heat_camp', 'Heat camp'),
        ('altitude_camp', 'Altitude camp'),
        ('other', 'Other'),
    ]
    # How much a race matters to the season: A races are the goals the plan builds
    # toward, B races get a short taper and C races none. Only races are ranked.
    PRIORITIES = [
        ('A', 'A race'),
        ('B', 'B race'),
        ('C', 'C race'),
    ]
    # A stage race can run this many days after its first day (a Grand Tour is 23).
    MAX_EVENT_DAYS = 23
    VISIBILITY = [
        ('personal', 'Personal'),
        ('assigned', 'Coach Assigned'),
        ('announcement', 'Announcement'),
    ]

    created_by = models.ForeignKey(Athlete, on_delete=models.CASCADE, related_name='created_events')
    athlete = models.ForeignKey(Athlete, on_delete=models.CASCADE, null=True, blank=True, related_name='events')
    visibility = models.CharField(max_length=16, choices=VISIBILITY, default='personal')
    event_type = models.CharField(max_length=16, choices=EVENT_TYPES, default='other')
    title = models.CharField(max_length=160)
    description = models.TextField(blank=True)
    event_date = models.DateField()
    # The last day of an event that spans several days, such as a stage race; null for one day.
    end_date = models.DateField(null=True, blank=True)
    priority = models.CharField(max_length=1, choices=PRIORITIES, blank=True, default='')
    # Races only; blank when not set.
    race_type = models.CharField(max_length=16, choices=RACE_TYPES, blank=True, default='')
    # For 'personal'/'assigned' this is just a free-text venue name; for
    # 'announcement' it's the target home_location athletes are matched on.
    location = models.CharField(max_length=120, blank=True, default='')
    # Optional external link — race registration page, club site, route, etc.
    link = models.URLField(max_length=500, blank=True, default='')
    # The rider's result once a race has started: finishing place, riders in the
    # field and a short note (DNF, the move that decided it). Races only.
    result_position = models.PositiveSmallIntegerField(null=True, blank=True)
    result_field_size = models.PositiveSmallIntegerField(null=True, blank=True)
    result_note = models.CharField(max_length=300, blank=True, default='')
    # When the rider last saved the result, for the coach's daily email.
    result_recorded_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['event_date', 'id']

    def __str__(self):
        return self.title


class RaceCourse(models.Model):
    """A race's course for pacing, from a GPX file: the elevation every COURSE_STEP_M metres along it
    ([[distance_m, elevation_m], ...]) and a separate route for matching recorded GPS. The pacing
    assumptions sit with the course, since they depend on the bike and position the rider races in."""
    event = models.OneToOneField(Event, on_delete=models.CASCADE, related_name='course')
    name = models.CharField(max_length=120, blank=True, default='')
    profile = models.JSONField()
    route = models.JSONField(default=list, blank=True)
    distance_m = models.FloatField()
    climbing_m = models.FloatField()
    # Drag area (m²), rolling resistance coefficient and bike plus kit weight (kg).
    cda = models.FloatField(default=0.32)
    crr = models.FloatField(default=0.005)
    bike_kg = models.FloatField(default=9.0)
    uploaded_at = models.DateTimeField(auto_now=True)


class EventParticipant(models.Model):
    """An athlete who has joined an announcement event — surfaces it on
    their own calendar (in addition to, or instead of, a plain home_location
    match) and lets everyone see who else is going."""
    event = models.ForeignKey(Event, on_delete=models.CASCADE, related_name='participants')
    athlete = models.ForeignKey(Athlete, on_delete=models.CASCADE, related_name='joined_events')
    joined_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['event', 'athlete'], name='unique_event_participant')]


from .messaging import CoachNote, MessagePushDelivery, MessagePushSubscription, MessageRead, TeamAnnouncement  # noqa: E402
from .equipment import Bike, BikePart, BikeServiceNotice  # noqa: E402
from .climbs import Climb, ClimbEffort  # noqa: E402
from .fit_imports import FitArchiveFile, FitArchiveImport  # noqa: E402
from .goals import CoachExplanation, GoalNotice, GoalWatch, PastGoal, PerformanceGoal  # noqa: E402
from .analysis_queue import QueuedStravaRide  # noqa: E402
from .weekly_summary import WeeklySummary  # noqa: E402
from .follow_up import FollowUpReview  # noqa: E402
from .scheduled_jobs import JobRun  # noqa: E402
from .invites import AccountInvite, InviteRequest  # noqa: E402
from .rule_confirmations import RuleConfirmation  # noqa: E402
from .drag_test import DragTest  # noqa: E402
