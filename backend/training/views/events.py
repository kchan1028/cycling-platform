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
    calendar regardless of a location match.
A race on a rider's calendar also takes a result (`race_result`) once it has
started, shown beside the power the rider produced in it."""
from django.db import transaction
from django.http import JsonResponse
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.auth import current_athlete
from training.models import CoachAthlete, Event, EventParticipant, Workout
from training.serializers.events import EventInputSerializer, EventSerializer, apply_event_input
from training.services.challenges import athlete_today
from training.services.events import matched_announcements_for
from training.services.race_review import race_review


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
    with transaction.atomic():
        # The event is locked from read to save: two edits to the dates can't each pass against the old range.
        event = Event.objects.select_for_update().filter(id=event_id).first()
        mine = event is not None and event.created_by_id == athlete.pk
        # A coach manages an event on an athlete's calendar only while they still coach them. The link
        # row is locked with it, so removing the coach waits for this request or has already won.
        if mine and event.visibility == 'assigned' and event.athlete_id != athlete.pk:
            mine = CoachAthlete.objects.select_for_update().filter(
                coach=athlete, athlete_id=event.athlete_id, status='active').first() is not None
        if not mine:
            # The athlete may remove a coach's event from their own calendar, but not rewrite it.
            theirs = event is not None and event.visibility == 'assigned' and event.athlete_id == athlete.pk
            if theirs and request.method == 'DELETE':
                event.delete()
                return Response(status=204)
            if theirs:
                return Response({'detail': 'Your coach added this event. You can remove it, but not edit it.'}, status=403)
            return Response({'detail': 'Event not found, or you did not create it.'}, status=404)

        if request.method == 'DELETE':
            event.delete()
            return Response(status=204)
        # Validated only once the caller may edit, so a bad body never hides a 403 or 404.
        serializer = EventInputSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        error = apply_event_input(event, serializer.validated_data, ranked=event.visibility != 'announcement')
        if error:
            return Response({'detail': error}, status=400)
        # Only the fields this edit sets (apply_event_input may also clear the priority and end date, and
        # the race type when the type changes), so a race result or race type saved meanwhile is not written back over.
        cleared = {'race_type'} if 'event_type' in serializer.validated_data else set()
        event.save(update_fields={*serializer.validated_data, 'priority', 'end_date', *cleared})
    return Response(EventSerializer(event, context={'athlete': athlete}).data)


class RaceResultInput(serializers.Serializer):
    position = serializers.IntegerField(min_value=1, max_value=2000, allow_null=True, default=None)
    field_size = serializers.IntegerField(min_value=1, max_value=2000, allow_null=True, default=None)
    note = serializers.CharField(max_length=300, allow_blank=True, default='')

    def validate(self, attrs):
        if attrs['position'] and attrs['field_size'] and attrs['position'] > attrs['field_size']:
            raise serializers.ValidationError('The finishing place cannot be beyond the number of riders.')
        return attrs


def _result_json(event, review, started, can_record):
    return {'event_id': event.id, 'title': event.title, 'date': event.event_date.isoformat(),
            'athlete_id': event.athlete_id, 'started': started, 'can_record': can_record,
            'end_date': event.end_date.isoformat() if event.end_date else None,
            'result': {'position': event.result_position, 'field_size': event.result_field_size, 'note': event.result_note},
            'review': review}


@api_view(['GET', 'PUT'])
def race_result(request, event_id):
    """The result of a race on the rider's calendar and its race-power review.
    The rider reads and records it once the race has started; their active
    coach reads it, with the power review only while the rider has given
    health-data consent (as for ride pages)."""
    athlete = current_athlete(request)
    if not athlete:
        return Response({'detail': 'No athlete profile found.'}, status=400)
    event = Event.objects.filter(id=event_id, event_type='race', visibility__in=('personal', 'assigned')) \
        .select_related('athlete').first()
    rider = event.athlete if event else None
    is_rider = rider is not None and rider.id == athlete.id
    is_coach = rider is not None and athlete.role == 'coach' and \
        CoachAthlete.objects.filter(coach=athlete, athlete=rider, status='active').exists()
    if not (is_rider or is_coach):
        return Response({'detail': 'Race not found.'}, status=404)
    if request.method == 'PUT':
        if not is_rider:
            return Response({'detail': 'Only the rider records a race result.'}, status=403)
        if event.event_date > athlete_today(rider):
            return Response({'detail': 'A result can be recorded once the race has started.'}, status=400)
        if not isinstance(request.data, dict):
            return Response({'detail': 'Send the result as an object.'}, status=400)
        unknown = sorted(set(request.data) - set(RaceResultInput().fields))
        if unknown:
            # A mistyped field must not pass as an empty result and clear the saved one.
            return Response({'detail': f"Unknown field: {', '.join(unknown)}."}, status=400)
        data = RaceResultInput(data=request.data)
        data.is_valid(raise_exception=True)
        with transaction.atomic():
            # Re-read under the lock calendar edits take: the race can't move or stop being one meanwhile.
            event = Event.objects.select_for_update().filter(pk=event.pk, event_type='race').first()
            if event is None:
                return Response({'detail': 'Race not found.'}, status=404)
            if event.event_date > athlete_today(rider):
                return Response({'detail': 'A result can be recorded once the race has started.'}, status=400)
            before = (event.result_position, event.result_field_size, event.result_note)
            event.result_position = data.validated_data['position']
            event.result_field_size = data.validated_data['field_size']
            event.result_note = data.validated_data['note'].strip()
            result = (event.result_position, event.result_field_size, event.result_note)
            # Stamped only when the result changes (a retried save isn't news for the coach's
            # email), and cleared with it.
            if result != before:
                event.result_recorded_at = timezone.now() if any(result) else None
            event.save(update_fields=['result_position', 'result_field_size', 'result_note', 'result_recorded_at'])
    started = event.event_date <= athlete_today(rider)
    review = race_review(event) if started and (is_rider or rider.has_health_consent) else None
    return Response(_result_json(event, review, started, is_rider))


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


class CourseAssumptionsInput(serializers.Serializer):
    """The pacing assumptions a rider or coach may change; each within a range real riders use."""
    cda = serializers.FloatField(min_value=0.15, max_value=0.6, required=False)
    crr = serializers.FloatField(min_value=0.002, max_value=0.015, required=False)
    bike_kg = serializers.FloatField(min_value=4, max_value=30, required=False)

    def validate(self, data):
        # "NaN" passes float() and slips past both range checks, so finiteness is checked here.
        from math import isfinite
        if not all(isfinite(value) for value in data.values()):
            raise serializers.ValidationError('Send finite numbers.')
        return data


def _course_json(course):
    return {'name': course.name, 'distance_m': course.distance_m, 'climbing_m': course.climbing_m,
            'profile': course.profile, 'cda': course.cda, 'crr': course.crr, 'bike_kg': course.bike_kg,
            'uploaded_at': course.uploaded_at, 'has_review_route': bool(course.route)}


def _course_race(request, event_id):
    """(requester, race) when the requester is the race's rider or their active coach, the people
    who manage its course and pacing; otherwise (refusal response, None)."""
    athlete = current_athlete(request)
    if not athlete:
        return Response({'detail': 'No athlete profile found.'}, status=400), None
    event = Event.objects.filter(id=event_id, event_type='race', visibility__in=('personal', 'assigned')) \
        .select_related('athlete').first()
    rider = event.athlete if event else None
    allowed = rider is not None and (rider.id == athlete.id or (athlete.role == 'coach' and CoachAthlete.objects.filter(
        coach=athlete, athlete=rider, status='active').exists()))
    if not allowed:
        return Response({'detail': 'Race not found.'}, status=404), None
    return athlete, event


@api_view(['GET', 'PUT', 'PATCH', 'DELETE'])
def race_course(request, event_id):
    """A race's course for pacing. The rider and their active coach read it and manage it: PUT a GPX
    file to set or replace it, PATCH the pacing assumptions, DELETE to remove it."""
    from training.models import RaceCourse
    from training.services.race_course import CourseError, course_profile, course_route, read_gpx
    athlete, event = _course_race(request, event_id)
    if event is None:
        return athlete   # the refusal
    course = RaceCourse.objects.filter(event=event).first()
    if request.method == 'GET':
        # A literal null when there's no course yet, so the client always gets JSON.
        return JsonResponse(_course_json(course) if course else None, safe=False)
    if request.method == 'DELETE':
        if course:
            course.delete()
        return Response(status=204)
    if request.method == 'PATCH':
        if not course:
            return Response({'detail': 'Upload the course first.'}, status=404)
        if not isinstance(request.data, dict) or set(request.data) - set(CourseAssumptionsInput().fields):
            return Response({'detail': 'Send cda, crr or bike_kg.'}, status=400)
        data = CourseAssumptionsInput(data=request.data)
        data.is_valid(raise_exception=True)
        with transaction.atomic():
            # Locked, so a removal at the same moment makes this a 404 rather than a failed save.
            course = RaceCourse.objects.select_for_update().filter(event=event).first()
            if not course:
                return Response({'detail': 'Upload the course first.'}, status=404)
            for field, value in data.validated_data.items():
                setattr(course, field, value)
            course.save(update_fields=[*data.validated_data, 'uploaded_at'])
        return Response(_course_json(course))
    upload = request.FILES.get('file')
    if not upload or not upload.name.lower().endswith('.gpx'):
        return Response({'detail': 'Attach a .gpx course file as file.'}, status=400)
    try:
        name, points = read_gpx(upload.read(MAX_GPX_READ))
        summary = {**course_profile(points), 'route': course_route(points)}
    except CourseError as exc:
        return Response({'detail': str(exc)}, status=400)
    with transaction.atomic():
        if not Event.objects.select_for_update().filter(pk=event.pk, event_type='race').exists():
            return Response({'detail': 'Race not found.'}, status=404)
        course, _ = RaceCourse.objects.update_or_create(event=event, defaults={'name': name, **summary})
    return Response(_course_json(course))


# One byte past the limit, so an oversized file is recognised without reading all of it.
MAX_GPX_READ = 10 * 1024 * 1024 + 1


@api_view(['GET'])
def race_pacing(request, event_id):
    """A pacing plan for a race's course from the rider's CP and W′ (fitted to their efforts in the
    90 days before now) and the weight in force on race day. Says what's missing instead of guessing."""
    athlete, event = _course_race(request, event_id)
    if event is None:
        return athlete   # the refusal
    status, plan = _race_plan(event)
    if status != 'paced':
        return Response({'status': status})
    # Only the rider adds the plan to their calendar; their coach sees the plan.
    workout = _pacing_workout(event).values_list('id', flat=True).first()
    return Response({'status': status, **plan, 'can_add_workout': athlete.id == event.athlete_id,
                     'workout_id': workout})


def _race_plan(event, course=None):
    """('paced', plan with its inputs) or (what's missing, None)."""
    from django.utils import timezone as django_timezone
    from training.models import RaceCourse
    from training.services.race_pacing import pace_course
    from training.services.season_analysis import FIT_PERIOD, power_model
    rider = event.athlete
    course = course or RaceCourse.objects.defer('route').filter(event=event).first()
    if not course:
        return 'no_course', None
    now = django_timezone.now()
    fit = power_model(rider, now - FIT_PERIOD, now)   # an accepted critical power test, else the 90-day fit
    if fit['status'] not in ('estimated', 'tested'):
        return 'no_cp_fit', None
    race_day = django_timezone.make_aware(django_timezone.datetime.combine(event.event_date, django_timezone.datetime.min.time()))
    weight = rider.setting_lookup('weight_kg')(race_day)[0] if rider.performance_data_confirmed else None
    if not weight or weight <= 0:
        return 'no_weight', None
    plan = pace_course(course.profile, fit['cp_watts'], fit['w_prime_joules'], weight, course.bike_kg, course.cda, course.crr)
    return 'paced', {**plan, 'inputs': {
        'cp_w': fit['cp_watts'], 'w_prime_kj': round(fit['w_prime_joules'] / 1000, 1), 'rider_kg': weight,
        'bike_kg': course.bike_kg, 'cda': course.cda, 'crr': course.crr}}


def _pacing_workout(event):
    """The workout this race's plan was added to the rider's calendar as, if any."""
    from training.models import Workout
    return Workout.objects.filter(athlete_id=event.athlete_id, plan__race_pacing_event=event.id)


@api_view(['POST'])
def race_pacing_workout(request, event_id):
    """Adds the pacing plan to the rider's calendar on race day as a structured workout (one distance
    step per stretch at a power target), or brings the one added before up to date, so it can go to
    Garmin or Wahoo or be downloaded like any other workout. Only the rider adds it."""
    from training.services import garmin
    from training.services.race_pacing import pacing_structure
    from training.services.workout_structure import validate_structure
    athlete, event = _course_race(request, event_id)
    if event is None:
        return athlete   # the refusal
    if athlete.id != event.athlete_id:
        return Response({'detail': 'Only the rider can add the plan to their calendar.'}, status=403)
    with transaction.atomic():
        # The race row is locked and read again before anything is worked out from it: a race moved or
        # deleted meanwhile is seen here, and two first adds at once (no workout row yet to lock)
        # can't both create one.
        event = Event.objects.select_for_update(of=('self',)).select_related('athlete').filter(
            pk=event.pk, event_type='race', athlete_id=athlete.id, visibility__in=('personal', 'assigned')).first()
        if event is None:
            return Response({'detail': 'Race not found.'}, status=404)
        from training.models import RaceCourse
        course = RaceCourse.objects.select_for_update().filter(event=event).first()
        status, plan = _race_plan(event, course) if course else ('no_course', None)
        if status != 'paced':
            return Response({'detail': 'There’s no pacing plan for this race yet.', 'status': status}, status=409)
        fields = {
            'scheduled_date': event.event_date,
            'name': f'Race pacing: {event.title}'[:160],
            'workout_type': 'Race',
            'duration_minutes': max(1, round(plan['time_s'] / 60)),
            'target_intensity': round(plan['average_w'] / plan['inputs']['cp_w'], 2),
            'notes': (f"Pacing plan for {event.title}: about {round(plan['time_s'] / 60)} min at "
                      f"{plan['average_w']} W average, from CP {plan['inputs']['cp_w']} W and W′ "
                      f"{plan['inputs']['w_prime_kj']} kJ, keeping {plan['reserve_kj']} kJ of W′ for the finish."),
            'structure': validate_structure(pacing_structure(plan)),
        }
        workout = _pacing_workout(event).select_for_update().first()
        created = workout is None
        # Once the race ends or a ride is linked, keep the original targets even if
        # the rider later regenerates the workout from a new power model or a new course.
        if athlete_today(event.athlete) <= (event.end_date or event.event_date) and (
            created or workout.completed_activity_id is None
        ):
            fields['race_pacing_snapshot'] = {'sections': plan['sections'], 'route': course.route}
        if created:
            workout = Workout.objects.create(athlete=event.athlete, plan={'race_pacing_event': event.id, 'written': fields['notes']}, **fields)
        else:
            fields['figures_removed'] = False   # by a withdrawal of consent; it has them again
            fields['plan'] = {**workout.plan, 'written': fields['notes']}   # as written, whatever the notes are edited to
            for name, value in fields.items():
                setattr(workout, name, value)
            # Only these fields: a full save could write stale Garmin ids over a concurrent send's.
            workout.save(update_fields=list(fields))
            garmin.mark_needs_sync(workout.pk)
    if not created:
        garmin.sync_change(workout)
    return Response({'workout_id': workout.id, 'created': created}, status=201 if created else 200)

