from zoneinfo import available_timezones

from django.db import transaction
from rest_framework import serializers

from training.models import Activity, Athlete, Challenge, DailyCheckIn, DailyState, Workout
from training.services import analysis_rules
from training.services.category import estimate_category
from training.services.coaching.persist import profile_ftp, refresh_targets
from training.services.coaching.planner import limiter_how
from training.services.fueling import carb_target, ride_fueling
from training.services.gamification import TRACKS
from training.services.health_withdrawal import CONSENT_NEEDED, check_consent, consent_stamp
from training.services.ride_zones import heart_rate_zones
from training.services.rider_heart_rate_zones import MAX_THRESHOLD_HR, MIN_THRESHOLD_HR, threshold_hr, with_threshold
from training.services.workout_structure import StructureError, summary, validate_structure
from training.services.workout_compliance import compliance

# A rider's plausible weight; anything outside is a typo (frontend/src/utils/weight.ts uses the same range).
MIN_WEIGHT_KG, MAX_WEIGHT_KG = DailyCheckIn.WEIGHT_KG_RANGE
NO_HEART_RATE_CONSENT = 'Turn on consent for training and heart-rate data in Privacy & data before adding your threshold heart rate.'


class AthleteSerializer(serializers.ModelSerializer):
    category_estimate = serializers.SerializerMethodField()

    def get_category_estimate(self, athlete):
        return estimate_category(athlete)

    def update(self, instance, validated_data):
        # Write only the fields sent, so a save that started before another
        # request changed, say, the time zone doesn't put the old value back.
        touches_ftp = bool({'ftp', 'weight_kg', 'performance_data_confirmed'} & set(validated_data))
        touches_zones = 'threshold_hr' in validated_data
        with transaction.atomic():
            if touches_ftp or touches_zones:
                # Compared under the lock, so a save racing another can't act on a stale FTP or zones.
                instance = Athlete.objects.select_for_update().get(pk=instance.pk)
            if touches_ftp and any(field in validated_data and validated_data[field] != getattr(instance, field)
                                   for field in ('ftp', 'weight_kg', 'performance_data_confirmed')):
                if not instance.has_health_consent:
                    raise serializers.ValidationError({'detail': CONSENT_NEEDED})
                check_consent(instance, self.initial_data)
            new_zones = touches_zones and validated_data['threshold_hr'] != threshold_hr(instance)
            if touches_zones:
                value = validated_data.pop('threshold_hr')
                if new_zones:
                    if value is not None and not instance.has_health_consent:
                        raise serializers.ValidationError({'threshold_hr': NO_HEART_RATE_CONSENT})
                    check_consent(instance, self.initial_data)   # removing one too: it may be newer than the page
                    validated_data['training_zones'] = with_threshold(instance.training_zones, value)
            before = profile_ftp(instance)     # the profile FTP planning may use (confirmed), else None
            for field, value in validated_data.items():
                setattr(instance, field, value)
            fields = list(validated_data)
            after = profile_ftp(instance)
            if after is not None and after != before and instance.plan_ftp:
                # The FTP set last wins: a profile FTP newly set or confirmed replaces the This Week one.
                instance.plan_ftp = None
                fields.append('plan_ftp')
            if fields:                         # nothing sent: nothing to write
                instance.save(update_fields=fields)
            if after != before or new_zones:
                refresh_targets(instance)      # sessions still to ride follow the FTP and zones now in use
        return instance

    def validate_timezone(self, value):
        if value and value not in available_timezones():
            raise serializers.ValidationError('Choose a time zone from the list.')
        return value

    # The threshold heart rate the rider entered; null removes it and the zones worked out from it.
    threshold_hr = serializers.IntegerField(min_value=MIN_THRESHOLD_HR, max_value=MAX_THRESHOLD_HR, required=False,
                                            allow_null=True, write_only=True)
    heart_rate_zones = serializers.SerializerMethodField()

    def get_heart_rate_zones(self, athlete):
        """The zones in use: whose they are ('rider', 'strava' or null for none), each zone's inclusive bpm range, and
        whether the owner has confirmed how a threshold becomes zones."""
        if not hasattr(self, '_zones_confirmed'):   # one lookup for a coach's whole roster
            self._zones_confirmed = analysis_rules.confirmed('heart_rate_zones')
        zones = heart_rate_zones(athlete)
        entered = threshold_hr(athlete)
        return {'source': None if not zones else 'rider' if entered else 'strava', 'threshold_hr': entered,
                'zones': [{'zone': zone['zone'], 'min': zone['min'],
                           'max': None if zone['max'] is None else zone['max'] - 1} for zone in zones],
                'confirmed': self._zones_confirmed}

    # Sent back with a new FTP, weight or threshold heart rate. Only for the rider, not their coach.
    consent_stamp = serializers.SerializerMethodField()

    def get_consent_stamp(self, athlete):
        request = self.context.get('request')
        return consent_stamp(athlete) if request and request.user.pk == athlete.user_id else None

    ftp = serializers.IntegerField(min_value=1, max_value=2000, required=False)

    def validate_ftp(self, value):
        # While the athlete has a coach, FTP changes go to the coach from This Week.
        if self.instance and value != self.instance.ftp and self.instance.coaches.filter(status='active').exists():
            raise serializers.ValidationError('Your coach approves FTP changes: send the new FTP from This Week.')
        return value
    weight_kg = serializers.FloatField(required=False)

    def validate_weight_kg(self, value):
        # A weight saved before these limits may stay as it is, so it never blocks other profile changes.
        if self.instance and value == self.instance.weight_kg:
            return value
        if not MIN_WEIGHT_KG <= value <= MAX_WEIGHT_KG:
            raise serializers.ValidationError(f'Enter a weight from {MIN_WEIGHT_KG} to {MAX_WEIGHT_KG} kg.')
        return value

    weekly_hours = serializers.FloatField(min_value=0, max_value=168, required=False)

    def validate(self, attrs):
        # Refused rather than ignored, so a Profile tab opened before the move can't report a saved opt-out.
        if 'coach_daily_email' in self.initial_data:
            raise serializers.ValidationError({'coach_daily_email': 'The daily athlete email moved to Profile, '
                                               'Notifications. Reload the page and change it there.'})
        return attrs

    class Meta:
        model=Athlete
        fields=['id','name','role','gender','performance_data_confirmed','category_estimate','ftp','weight_kg','weight_unit','weekly_hours','primary_goal','a_race_date','home_location','distance_unit','timezone','strava_athlete_id','strava_token_expires_at','guides_read','setup_done','threshold_hr','heart_rate_zones','consent_stamp']
        read_only_fields=['role','strava_athlete_id','strava_token_expires_at','guides_read','setup_done']
def visible_to_coach(note, coach_id):
    """A coach (coach_id) sees every coach's notes, as before replies existed, but only the
    athlete's replies in their own thread; the athlete (coach_id None) sees everything."""
    return coach_id is None or not note.from_rider or note.coach_id == coach_id


class ActivitySerializer(serializers.ModelSerializer):
    # The coach-athlete conversation on this ride.
    coach_feedback = serializers.SerializerMethodField()

    # Coaches the athlete has now, whose threads take a reply; a coach viewing the ride gets none.
    reply_coach_ids = serializers.SerializerMethodField()

    # Carbohydrate the rider logged beside the planned target, or null for a ride too short to fuel.
    fueling = serializers.SerializerMethodField()

    def get_fueling(self, ride):
        return ride_fueling(ride)

    def get_reply_coach_ids(self, ride):
        if self.context.get('viewer_coach_id') is not None:
            return []
        return list(ride.athlete.coaches.filter(status='active').values_list('coach_id', flat=True))

    def get_coach_feedback(self, ride):
        # Each coach's thread with the athlete: the coach's notes and the athlete's replies, oldest first.
        return [{'id': note.id, 'coach_id': note.coach_id, 'coach_name': note.coach.name, 'from_rider': note.from_rider,
                 'author_name': ride.athlete.name if note.from_rider else note.coach.name, 'body': note.body,
                 'created_at': note.created_at, 'updated_at': note.updated_at} for note in ride.feedback.all()
                if visible_to_coach(note, self.context.get('viewer_coach_id'))]

    class Meta:
        model=Activity
        exclude=['best_efforts', 'route_label', 'import_context', 'sensor_corrections', 'distinct_from']
        read_only_fields=['athlete', 'duplicate_of', 'bike', 'strava_gear_id', 'workout_match_manual', 'wahoo_activity_id', 'is_indoor', 'is_race', 'race_type', 'rpe', 'rider_comment', 'carbs_g']


class SessionFeelInput(serializers.Serializer):
    """How a session felt, from the rider: RPE 1-10 and a comment. Sending both empty clears them."""
    rpe = serializers.IntegerField(min_value=1, max_value=10, allow_null=True, default=None)
    comment = serializers.CharField(max_length=500, allow_blank=True, default='', trim_whitespace=True)


class RideRouteInput(serializers.Serializer):
    route_label = serializers.CharField(max_length=80, allow_blank=True)

    def validate_route_label(self, value):
        return ' '.join(value.split())


class RideCarbsInput(serializers.Serializer):
    """Grams of carbohydrate taken on a ride; null clears the record, 0 means none taken."""
    carbs_g = serializers.IntegerField(min_value=0, max_value=2000, allow_null=True)


class RideWorkoutMatchInput(serializers.Serializer):
    workout_id = serializers.IntegerField(min_value=1, allow_null=True)


class WorkoutSerializer(serializers.ModelSerializer):
    # Where a copy of this workout is, per provider: 'sent', 'out_of_date' (an
    # edit hasn't reached it; send again) or null (never sent), for calendar badges.
    device_status = serializers.SerializerMethodField()
    # Carbohydrate to take on the ride, {'per_hour', 'total'} grams, or null.
    fueling = serializers.SerializerMethodField()
    # How closely the ride followed the plan, {'state', 'reason'}, or null when there's nothing to judge yet.
    compliance = serializers.SerializerMethodField()
    # Sent back with an edit of the notes or steps, which is refused if they or the rider's consent
    # changed since. Needed once the rider has withdrawn consent.
    content_version = serializers.SerializerMethodField()

    def get_content_version(self, workout):
        from training.services.health_withdrawal import content_version
        return content_version(workout, workout.athlete)

    def get_fueling(self, workout):
        return carb_target(workout.workout_type, workout.duration_minutes, workout.target_intensity)

    def get_compliance(self, workout):
        return compliance(workout, self.context.get('today'))

    def get_device_status(self, workout):
        from training.services import wahoo
        garmin = 'out_of_date' if workout.garmin_out_of_date else 'sent' if workout.garmin_schedule_id else None
        wahoo_state = 'out_of_date' if wahoo.out_of_date(workout) else 'sent' if workout.wahoo_workout_id else None
        return {'garmin': garmin, 'wahoo': wahoo_state}

    def to_representation(self, workout):
        data = super().to_representation(workout)
        # A limiter session says how it was chosen (the rule alone if saved before notes were kept) and whether
        # its rule is still a working estimate, as of now rather than when planned.
        if isinstance(data.get('plan'), dict) and data['plan'].get('limiter'):
            data['plan'] = {**data['plan'], 'limiter_how': limiter_how(data['plan']),
                            'limiter_confirmed': analysis_rules.confirmed('limiter_sessions')}
        return data

    class Meta:
        model=Workout
        exclude = ['race_pacing_snapshot']
        # is_draft is only ever set by the coach-assignment/publish flow (training.views.coach),
        # never directly by the athlete's own create/update requests.
        # training_week/plan/completed_activity are owned by the weekly planner
        # (training.services.coaching) and its adjust endpoint.
        # garmin_* ids are set only by the Garmin send/sync service (training.services.garmin).
        read_only_fields=['athlete', 'completion_confirmed', 'interval_result', 'is_draft', 'training_week', 'plan', 'completed_activity', 'figures_removed',
                          'garmin_workout_id', 'garmin_schedule_id', 'garmin_out_of_date',
                          'wahoo_plan_id', 'wahoo_workout_id', 'wahoo_scheduled_date', 'wahoo_sent_snapshot',
                          # Set only when a coach publishes; the roster compares the session with the
                          # snapshot to show the coach what the athlete changed.
                          'assigned_by', 'assigned_snapshot']

    def validate_structure(self, value):
        return clean_structure(value)

    def validate(self, attrs):
        if self.instance is not None:
            attrs.pop('from_plan', None)   # where a workout came from is set once, when it's added
        return apply_structure_summary(attrs)


def clean_structure(value):
    """Validates a client-supplied canonical structure (None clears it)."""
    if value is None:
        return None
    try:
        return validate_structure(value)
    except StructureError as exc:
        raise serializers.ValidationError(str(exc))


def apply_structure_summary(attrs):
    """Duration/intensity follow the structured steps instead of being entered separately."""
    if attrs.get('structure'):
        minutes, intensity = summary(attrs['structure'])
        if minutes is not None:
            attrs['duration_minutes'] = minutes
        if intensity is not None:
            attrs['target_intensity'] = intensity
    return attrs
class DailyStateSerializer(serializers.ModelSerializer):
    class Meta:
        model=DailyState
        # Never measured: every row was saved with the same made-up number, so it's neither shown nor used.
        exclude=['workout_completion']
        read_only_fields=['athlete']


class ChallengeInput(serializers.ModelSerializer):
    track = serializers.ChoiceField(choices=['all'] + [t[0] for t in TRACKS])

    class Meta:
        model = Challenge
        fields = ['name', 'description', 'track', 'starts_on', 'ends_on']

    def validate(self, data):
        if data['ends_on'] < data['starts_on']:
            raise serializers.ValidationError('End date must be on or after start date.')
        # Today where the rider is, so a US evening's "today" isn't rejected as already past in UTC.
        if data['starts_on'] < self.context['today']:
            raise serializers.ValidationError('Start date must be today or later.')
        return data
