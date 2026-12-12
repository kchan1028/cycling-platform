"""Endpoints for calendar events — a race, run, or club event, distinct from
a training Workout. Three flows:
  - An athlete or coach creates one on their own calendar (`events`), and
    can later edit or delete it (`event_detail`).
  - A coach creates one directly on a coached athlete's calendar
    (`assign_event`) — also edited/deleted via `event_detail`, since the
    coach is its `created_by`.
  - An admin broadcasts a location-targeted announcement to every athlete
    whose home_location matches (`announcements`). Any admin — not just the
    one who created it — can view, edit (`announcement_detail`), or delete
    one. Announcements are also the only events anyone can browse
    (`discover_events`) and join (`event_join`), which adds it to their own
    calendar regardless of a location match."""
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.auth import current_athlete
from training.models import CoachAthlete, Event, EventParticipant
from training.serializers.events import EventInputSerializer, EventSerializer, apply_event_input
from training.services.events import matched_announcements_for


@api_view(['GET', 'POST'])
def events(request):
    """The current athlete's own calendar events: ones they created for
    themselves, ones a coach assigned onto their calendar, and any
    announcement that matches their home_location or that they've joined."""
    athlete = current_athlete(request)
    if not athlete:
        return Response({'detail': 'No athlete profile found.'}, status=400)

    if request.method == 'POST':
        serializer = EventInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        created = Event(created_by=athlete, athlete=athlete, visibility='personal')
        error = apply_event_input(created, serializer.validated_data)
        if error:
            return Response({'detail': error}, status=400)
        created.save()
        return Response(EventSerializer(created, context={'athlete': athlete}).data, status=201)

    own_and_assigned = Event.objects.filter(athlete=athlete)
    combined = sorted(
        list(own_and_assigned) + list(matched_announcements_for(athlete)),
        key=lambda e: (e.event_date, e.id),
    )
    return Response(EventSerializer(combined, many=True, context={'athlete': athlete}).data)


@api_view(['PATCH', 'DELETE'])
def event_detail(request, event_id):
    """Edit or delete an event you created — whether it's your own personal
    event or one you (as a coach) assigned onto an athlete's calendar."""
    athlete = current_athlete(request)
    if not athlete:
        return Response({'detail': 'No athlete profile found.'}, status=400)
    event = Event.objects.filter(id=event_id, created_by=athlete).first()
    if not event:
        return Response({'detail': 'Event not found, or you did not create it.'}, status=404)

    if request.method == 'DELETE':
        event.delete()
        return Response(status=204)

    serializer = EventInputSerializer(data=request.data, partial=True)
    serializer.is_valid(raise_exception=True)
    error = apply_event_input(event, serializer.validated_data, ranked=event.visibility != 'announcement')
    if error:
        return Response({'detail': error}, status=400)
    event.save()
    return Response(EventSerializer(event, context={'athlete': athlete}).data)


@api_view(['POST'])
def assign_event(request, athlete_id):
    """A coach creates an event directly on a specific coached athlete's calendar."""
    coach = current_athlete(request)
    if not coach or coach.role != 'coach':
        return Response({'detail': 'Only coach accounts can assign events.'}, status=403)
    if not CoachAthlete.objects.filter(coach=coach, athlete_id=athlete_id, status='active').exists():
        return Response({'detail': 'You do not coach this athlete.'}, status=404)

    serializer = EventInputSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    created = Event(created_by=coach, athlete_id=athlete_id, visibility='assigned')
    error = apply_event_input(created, serializer.validated_data)
    if error:
        return Response({'detail': error}, status=400)
    created.save()
    return Response(EventSerializer(created, context={'athlete': coach}).data, status=201)


@api_view(['GET', 'POST'])
def announcements(request):
    """Admin-only: broadcast an event to every athlete whose home_location
    matches, or list every announcement any admin has sent."""
    athlete = current_athlete(request)
    if not athlete or athlete.role != 'admin':
        return Response({'detail': 'Only admin accounts can manage announcements.'}, status=403)

    if request.method == 'POST':
        serializer = EventInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        validated = serializer.validated_data
        if not validated.get('location', '').strip():
            return Response({'detail': 'A target location is required so athletes can be matched to it.'}, status=400)
        created = Event(created_by=athlete, athlete=None, visibility='announcement')
        error = apply_event_input(created, validated, ranked=False)
        if error:
            return Response({'detail': error}, status=400)
        created.save()
        return Response(EventSerializer(created, context={'athlete': athlete}).data, status=201)

    # Any admin manages every announcement, not just the ones they personally sent.
    qs = Event.objects.filter(visibility='announcement').order_by('-created_at')
    return Response(EventSerializer(qs, many=True, context={'athlete': athlete}).data)


@api_view(['PATCH', 'DELETE'])
def announcement_detail(request, event_id):
    athlete = current_athlete(request)
    if not athlete or athlete.role != 'admin':
        return Response({'detail': 'Only admin accounts can manage announcements.'}, status=403)
    event = Event.objects.filter(id=event_id, visibility='announcement').first()
    if not event:
        return Response({'detail': 'Announcement not found.'}, status=404)

    if request.method == 'DELETE':
        event.delete()
        return Response(status=204)

    serializer = EventInputSerializer(data=request.data, partial=True)
    serializer.is_valid(raise_exception=True)
    validated = serializer.validated_data
    if 'location' in validated and not validated['location'].strip():
        return Response({'detail': 'A target location is required so athletes can be matched to it.'}, status=400)
    error = apply_event_input(event, validated, ranked=False)
    if error:
        return Response({'detail': error}, status=400)
    event.save()
    return Response(EventSerializer(event, context={'athlete': athlete}).data)


@api_view(['GET'])
def discover_events(request):
    """Browse every announcement — not just ones matching your own home
    location — so you can join one from elsewhere and add it to your own
    calendar."""
    athlete = current_athlete(request)
    if not athlete:
        return Response({'detail': 'No athlete profile found.'}, status=400)
    qs = Event.objects.filter(visibility='announcement').order_by('event_date', 'id')
    return Response(EventSerializer(qs, many=True, context={'athlete': athlete}).data)


@api_view(['POST', 'DELETE'])
def event_join(request, event_id):
    """Join (or leave) an announcement — joining adds it to your own
    calendar regardless of a location match, and everyone can see who's
    joined via the event's participant list."""
    athlete = current_athlete(request)
    if not athlete:
        return Response({'detail': 'No athlete profile found.'}, status=400)
    event = Event.objects.filter(id=event_id, visibility='announcement').first()
    if not event:
        return Response({'detail': 'Event not found.'}, status=404)

    if request.method == 'POST':
        EventParticipant.objects.get_or_create(event=event, athlete=athlete)
    else:
        EventParticipant.objects.filter(event=event, athlete=athlete).delete()
    return Response(EventSerializer(event, context={'athlete': athlete}).data)
