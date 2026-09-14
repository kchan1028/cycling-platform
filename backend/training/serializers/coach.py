"""Serializers for a coach authoring their own training plan templates."""
from rest_framework import serializers


class WorkoutTemplateGroupItemInput(serializers.Serializer):
    day_offset = serializers.IntegerField(min_value=0, max_value=6, help_text='0 = Monday .. 6 = Sunday')
    title = serializers.CharField(max_length=160)
    workout_type = serializers.CharField(max_length=80)
    duration_minutes = serializers.IntegerField(min_value=0, max_value=1440)
    target_intensity = serializers.FloatField(min_value=0, max_value=3)
    notes = serializers.CharField(allow_blank=True, required=False, default='')


class WorkoutTemplateGroupInput(serializers.Serializer):
    name = serializers.CharField(max_length=160)
    description = serializers.CharField(max_length=2000, allow_blank=True, required=False, default='')
    items = WorkoutTemplateGroupItemInput(many=True)

    def validate_items(self, items):
        if not items:
            raise serializers.ValidationError('At least one workout is required.')
        return items
