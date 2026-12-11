"""This week's plan: read it, generate it from stored Strava data, and edit
its sessions. Only ever the signed-in athlete's own week."""
from datetime import date, timedelta

from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.auth import current_athlete
from training.services.coaching import adjustments
from training.models import Workout
from training.services.coaching.persist import (
    AdjustError, adjust, generate, last_preferences, manual_workouts, session_json, week_payload, week_start_for,
)


def _start(value):
    if not value:
        return week_start_for(timezone.localdate())
    try:
        start = week_start_for(date.fromisoformat(str(value)))
    except ValueError:
        return None
    # The whole week must fit in the calendar (the last week of year 9999 doesn't).
    return start if start <= date.max - timedelta(days=6) else None


def clean_preferences(data):
    """{'rest_days': [0-6], 'ride_days': [0-6], 'strength_per_week': 0-4} or ValueError."""
    if not isinstance(data, dict):
        raise ValueError('Preferences must be an object.')
    prefs = {}
    for key in ('rest_days', 'ride_days'):
        days = data.get(key) or []
        if not isinstance(days, list) or not all(isinstance(d, int) and 0 <= d <= 6 for d in days):
            raise ValueError(f'{key} must be a list of weekday numbers (0 = Monday).')
        prefs[key] = sorted(set(days))
    strength = data.get('strength_per_week', 0)
    if not isinstance(strength, int) or not 0 <= strength <= 4:
        raise ValueError('strength_per_week must be 0–4.')
    prefs['strength_per_week'] = strength
    if set(prefs['rest_days']) & set(prefs['ride_days']):
        raise ValueError('A day cannot be both a rest day and a riding day.')
    return prefs


def _response(athlete, start):
    week = athlete.training_weeks.filter(week_start=start).first()
    # Without a generated week, the rider's own workouts still show (the week
    # payload includes them once it exists).
    today = timezone.localdate()
    scheduled = [] if week else [session_json(w, today) for w in manual_workouts(athlete, start)]
    return Response({'week_start': start.isoformat(), 'week': week_payload(week) if week else None,
                     'scheduled': scheduled, 'suggestions': adjustments.propose(week, today) if week else [],
                     'has_activities': athlete.activities.exists(), 'preferences': last_preferences(athlete)})


@api_view(['GET'])
def training_week(request):
    athlete = current_athlete(request)
    start = _start(request.query_params.get('start'))
    if not start:
        return Response({'detail': 'start must be a date (YYYY-MM-DD).'}, status=400)
    return _response(athlete, start)


@api_view(['POST'])
def generate_training_week(request):
    athlete = current_athlete(request)
    start = _start(request.data.get('start'))
    if not start:
        return Response({'detail': 'start must be a date (YYYY-MM-DD).'}, status=400)
    prefs = None
    if 'preferences' in request.data:
        try:
            prefs = clean_preferences(request.data['preferences'])
        except ValueError as exc:
            return Response({'detail': str(exc)}, status=400)
    if not athlete.activities.exists():
        return Response({'detail': 'No activities yet. Import your Strava rides first.'}, status=400)
    generate(athlete, start, prefs)
    return _response(athlete, start)


@api_view(['POST'])
def adjust_training_session(request, workout_id):
    athlete = current_athlete(request)
    workout = (Workout.objects.select_related('training_week')
               .filter(id=workout_id, athlete=athlete, training_week__isnull=False).first())
    if not workout:
        return Response({'detail': 'Session not found.'}, status=404)
    start = workout.training_week.week_start
    try:
        adjust(workout, request.data.get('action'), request.data.get('value'))
    except AdjustError as exc:
        return Response({'detail': str(exc)}, status=400)
    return _response(athlete, start)


@api_view(['POST'])
def apply_suggestions(request):
    """{"start": date, "keys": [...]}: applies the chosen suggested changes."""
    athlete = current_athlete(request)
    start = _start(request.data.get('start'))
    keys = request.data.get('keys')
    if not start or not isinstance(keys, list) or not all(isinstance(k, str) for k in keys):
        return Response({'detail': 'start must be a date and keys a list of suggestion keys.'}, status=400)
    week = athlete.training_weeks.filter(week_start=start).first()
    if not week:
        return Response({'detail': 'No plan for this week.'}, status=404)
    applied, skipped = adjustments.apply(week, keys, timezone.localdate())
    response = _response(athlete, start)
    response.data.update(applied=applied, skipped=skipped)
    return response
