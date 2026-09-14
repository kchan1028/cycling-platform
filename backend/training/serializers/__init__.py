from django.utils import timezone
from rest_framework import serializers

from training.models import Activity, Athlete, Challenge, DailyState, Workout
from training.services.category import estimate_category
from training.services.gamification import TRACKS


class AthleteSerializer(serializers.ModelSerializer):
    category_estimate = serializers.SerializerMethodField()

    def get_category_estimate(self, athlete):
        return estimate_category(athlete)

    ftp = serializers.IntegerField(min_value=1, max_value=2000, required=False)
    weight_kg = serializers.FloatField(min_value=1, max_value=500, required=False)
    weekly_hours = serializers.FloatField(min_value=0, max_value=168, required=False)

    class Meta:
        model=Athlete
        fields=['id','name','role','gender','performance_data_confirmed','category_estimate','ftp','weight_kg','weekly_hours','primary_goal','a_race_date','strava_athlete_id','strava_token_expires_at']
        read_only_fields=['role','strava_athlete_id','strava_token_expires_at']
class ActivitySerializer(serializers.ModelSerializer):
    class Meta:
        model=Activity
        fields='__all__'
        read_only_fields=['athlete']
class WorkoutSerializer(serializers.ModelSerializer):
    class Meta:
        model=Workout
        fields='__all__'
        # is_draft is only ever set by the coach-assignment/publish flow (training.views.coach),
        # never directly by the athlete's own create/update requests.
        read_only_fields=['athlete', 'completion_confirmed', 'is_draft']
class DailyStateSerializer(serializers.ModelSerializer):
    class Meta:
        model=DailyState
        fields='__all__'
        read_only_fields=['athlete']


class ChallengeInput(serializers.ModelSerializer):
    track = serializers.ChoiceField(choices=['all'] + [t[0] for t in TRACKS])

    class Meta:
        model = Challenge
        fields = ['name', 'description', 'track', 'starts_on', 'ends_on']

    def validate(self, data):
        if data['ends_on'] < data['starts_on']:
            raise serializers.ValidationError('End date must be on or after start date.')
        if data['starts_on'] < timezone.now().date():
            raise serializers.ValidationError('Start date must be today or later.')
        return data
