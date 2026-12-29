"""Serializers for the read-only workout template catalog and template groups."""
from rest_framework import serializers

from training.models import SavedWorkout, WorkoutTemplate, WorkoutTemplateGroup, WorkoutTemplateGroupItem
from training.serializers import apply_structure_summary, clean_structure
from training.services.health_withdrawal import consent_stamp


class SavedWorkoutSerializer(serializers.ModelSerializer):
    # Sent back with a copy of a plan's entry, so one from before a withdrawal of consent is told apart.
    consent_stamp = serializers.SerializerMethodField()

    def get_consent_stamp(self, saved):
        return consent_stamp(saved.athlete) if saved.from_plan else None

    class Meta:
        model = SavedWorkout
        fields = ['id', 'name', 'workout_type', 'duration_minutes', 'target_intensity', 'notes', 'structure', 'from_plan', 'consent_stamp']

    def validate_structure(self, value):
        return clean_structure(value)

    def validate(self, attrs):
        return apply_structure_summary(attrs)


class WorkoutTemplateSerializer(serializers.ModelSerializer):
    class Meta:
        model = WorkoutTemplate
        fields = ['id', 'title', 'workout_type', 'duration_minutes', 'target_intensity', 'notes', 'structure']


class WorkoutTemplateGroupItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = WorkoutTemplateGroupItem
        fields = ['id', 'day_offset', 'title', 'workout_type', 'duration_minutes', 'target_intensity', 'notes', 'structure']


class WorkoutTemplateGroupSerializer(serializers.ModelSerializer):
    items = WorkoutTemplateGroupItemSerializer(many=True, read_only=True)

    class Meta:
        model = WorkoutTemplateGroup
        # created_by is null for the built-in plans; a coach's own /coach/templates/
        # listing only ever includes their own custom groups alongside the built-ins,
        # so a non-null created_by there always means "a plan this coach authored".
        fields = ['id', 'key', 'name', 'description', 'created_by', 'items']
        read_only_fields = ['created_by']
