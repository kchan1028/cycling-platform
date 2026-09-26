"""Serializers for authoring a multi-day training plan template: used both
by a coach (via /coach/templates/) and by an athlete authoring their own
plan (via /training-plans/)."""
from rest_framework import serializers

from training.serializers import apply_structure_summary, clean_structure


class WorkoutTemplateGroupItemInput(serializers.Serializer):
    day_offset = serializers.IntegerField(min_value=0, max_value=83, help_text='Days from the first Monday: week = day_offset // 7 + 1 (up to 12 weeks)')
    title = serializers.CharField(max_length=160)
    workout_type = serializers.CharField(max_length=80)
    duration_minutes = serializers.IntegerField(min_value=0, max_value=1440)
    target_intensity = serializers.FloatField(min_value=0, max_value=3)
    notes = serializers.CharField(allow_blank=True, required=False, default='')
    structure = serializers.JSONField(required=False, allow_null=True, default=None)

    def validate_structure(self, value):
        return clean_structure(value)

    def validate(self, attrs):
        return apply_structure_summary(attrs)


class WorkoutTemplateGroupInput(serializers.Serializer):
    name = serializers.CharField(max_length=160)
    description = serializers.CharField(max_length=2000, allow_blank=True, required=False, default='')
    items = WorkoutTemplateGroupItemInput(many=True)

    def validate_items(self, items):
        if not items:
            raise serializers.ValidationError('At least one workout is required.')
        return items
