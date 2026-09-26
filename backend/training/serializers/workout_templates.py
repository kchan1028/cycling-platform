"""Serializers for the read-only workout template catalog and template groups."""
from rest_framework import serializers

from training.models import WorkoutTemplate, WorkoutTemplateGroup, WorkoutTemplateGroupItem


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
