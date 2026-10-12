"""Serializers for calendar events: an athlete's/coach's own race, run, or
club event, a coach's event assigned onto a coached athlete's calendar, or
an admin's location-targeted announcement. `visibility`, `athlete`, and
`created_by` are always set by the view based on which endpoint was hit,
never by the client, so EventInputSerializer only carries the fields any of
those three flows actually let the caller choose."""
from rest_framework import serializers

from training.models import Event


class EventInputSerializer(serializers.Serializer):
    title = serializers.CharField(max_length=160)
    description = serializers.CharField(max_length=2000, allow_blank=True, required=False, default='')
    event_type = serializers.ChoiceField(choices=[c[0] for c in Event.EVENT_TYPES], default='other')
    event_date = serializers.DateField()
    location = serializers.CharField(max_length=120, allow_blank=True, required=False, default='')
    link = serializers.URLField(max_length=500, allow_blank=True, required=False, default='')


class EventSerializer(serializers.ModelSerializer):
    """Pass context={'athlete': <viewing athlete>} when serializing so
    `joined` reflects that specific viewer rather than the event's creator."""
    created_by_name = serializers.CharField(source='created_by.name', read_only=True)
    participant_count = serializers.SerializerMethodField()
    participant_names = serializers.SerializerMethodField()
    joined = serializers.SerializerMethodField()

    def get_participant_count(self, event):
        return event.participants.count()

    def get_participant_names(self, event):
        return list(event.participants.select_related('athlete').order_by('joined_at').values_list('athlete__name', flat=True))

    def get_joined(self, event):
        athlete = self.context.get('athlete')
        return bool(athlete and event.participants.filter(athlete=athlete).exists())

    class Meta:
        model = Event
        fields = [
            'id', 'title', 'description', 'event_type', 'event_date', 'location', 'link',
            'visibility', 'athlete', 'created_by', 'created_by_name', 'created_at',
            'participant_count', 'participant_names', 'joined',
        ]
        read_only_fields = ['visibility', 'athlete', 'created_by', 'created_by_name', 'created_at']
