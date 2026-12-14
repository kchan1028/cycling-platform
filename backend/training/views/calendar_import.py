"""Import a calendar CSV into the authenticated athlete's schedule."""
from django.db import transaction
from rest_framework.decorators import api_view, parser_classes
from rest_framework.parsers import MultiPartParser
from rest_framework.response import Response

from training.auth import current_athlete
from training.models import Athlete, Workout
from training.services.calendar_import import MAX_CALENDAR_BYTES, CalendarImportError, read_calendar_csv

WORKOUT_FIELDS = ('scheduled_date', 'name', 'workout_type', 'duration_minutes', 'target_intensity', 'notes')


@api_view(['POST'])
@parser_classes([MultiPartParser])
def import_calendar(request):
    files = request.FILES.getlist('file')
    if len(files) != 1 or not files[0].name.lower().endswith('.csv'):
        return Response({'detail': 'Choose one calendar CSV file.'}, status=400)

    try:
        workouts, skipped = read_calendar_csv(files[0].read(MAX_CALENDAR_BYTES + 1))
    except CalendarImportError as exc:
        return Response({'detail': str(exc)}, status=400)
    if not workouts:
        return Response({'imported_count': 0, 'first_date': None, 'skipped': skipped})

    athlete = current_athlete(request)
    dates = {fields['scheduled_date'] for _, fields in workouts}
    with transaction.atomic():
        # Calendar edits and coach publishing take this same lock. Repeated uploads
        # see the rows written by the first request before they check for matches.
        Athlete.objects.select_for_update().get(pk=athlete.pk)
        existing = set(Workout.objects.filter(
            athlete=athlete, is_draft=False, scheduled_date__in=dates,
        ).values_list(*WORKOUT_FIELDS))
        pending = []
        for line, fields in workouts:
            identity = tuple(fields[field] for field in WORKOUT_FIELDS)
            if identity in existing:
                skipped.append({'row': line, 'reason': 'An identical workout is already on your calendar.'})
                continue
            existing.add(identity)
            pending.append(Workout(athlete=athlete, **fields))
        Workout.objects.bulk_create(pending)

    return Response({
        'imported_count': len(pending),
        'first_date': min((workout.scheduled_date for workout in pending), default=None),
        'skipped': sorted(skipped, key=lambda item: item['row']),
    })
