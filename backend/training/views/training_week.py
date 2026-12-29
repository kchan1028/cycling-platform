"""This week's plan: read it, generate it from stored Strava data, and edit
its sessions. Only ever the signed-in athlete's own week."""
from datetime import date, timedelta
import uuid

from django.db import transaction
from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.auth import current_athlete
from training.services.challenges import athlete_today
from training.services.coaching import adjustments, availability
from training.services.coaching.planner import FOCUS
from training.services.race_calendar import goal_race
from training.services.coaching.season_plan import season_plan
from training.services.ftp_suggestion import ftp_suggestion
from training.services.health_withdrawal import CONSENT_NEEDED, check_consent, consent_stamp
from training.services.season_analysis import rider_zone, week_load
from training.models import Athlete, Workout
from training.services.coaching.persist import (
    AdjustError, adjust, athlete_state, ftp_from_test, generate, manual_workouts, profile_ftp, refresh_targets, session_json, targets_behind_ftp,
    week_payload, week_preferences, week_start_for, zones_for,
)


# Weeks the app plans for; far older or later dates would overflow the date
# arithmetic that looks back over earlier weeks.
WEEKS = (date(2000, 1, 1), date(2100, 12, 31))


def _start(value):
    if not value:
        return week_start_for(timezone.localdate())
    try:
        start = week_start_for(date.fromisoformat(str(value)))
    except ValueError:
        return None
    return start if WEEKS[0] <= start <= WEEKS[1] else None


FOCUS_CHOICES = ('auto', *FOCUS)


def clean_preferences(data):
    """{'rest_days': [0-6], 'ride_days': [0-6], 'strength_per_week': 0-4,
    'focus': auto|easy|maintain|build, 'hours': 1-30 or None, 'long_day': 0-6 or None} or ValueError."""
    if not isinstance(data, dict):
        raise ValueError('Preferences must be an object.')
    prefs = {}
    for key in ('rest_days', 'ride_days'):
        days = data.get(key) or []
        # bool is an int in Python; true/false aren't weekdays.
        if not isinstance(days, list) or not all(isinstance(d, int) and not isinstance(d, bool) and 0 <= d <= 6 for d in days):
            raise ValueError(f'{key} must be a list of weekday numbers (0 = Monday).')
        prefs[key] = sorted(set(days))
    strength = data.get('strength_per_week', 0)
    if not isinstance(strength, int) or isinstance(strength, bool) or not 0 <= strength <= 4:
        raise ValueError('strength_per_week must be 0–4.')
    prefs['strength_per_week'] = strength
    # Riding days are standing choices; days the rider can't ride this week
    # win over them (planner._this_week), so the two may overlap.
    focus = data.get('focus')
    focus = 'auto' if focus is None or focus == '' else focus
    if focus not in FOCUS_CHOICES:
        raise ValueError('focus must be one of: ' + ', '.join(FOCUS_CHOICES) + '.')
    prefs['focus'] = focus
    hours = data.get('hours')
    if hours is not None and (isinstance(hours, bool) or not isinstance(hours, (int, float)) or not 1 <= hours <= 30):
        raise ValueError('hours must be a number from 1 to 30.')
    prefs['hours'] = hours
    long_day = data.get('long_day')
    if long_day is not None and (isinstance(long_day, bool) or not isinstance(long_day, int) or not 0 <= long_day <= 6):
        raise ValueError('long_day must be a weekday number (0 = Monday).')
    if long_day is not None and long_day in prefs['rest_days']:
        raise ValueError('The long-ride day cannot be a day you can\'t ride.')
    prefs['long_day'] = long_day
    ftp_test = data.get('ftp_test', False)
    if not isinstance(ftp_test, bool):
        raise ValueError('ftp_test must be true or false.')
    prefs['ftp_test'] = ftp_test
    if 'starting_point' in data:
        prefs['starting_point'] = _starting_point(data['starting_point'])
    # Per-weekday settings, kept only when given (a form without them leaves the saved ones alone).
    if 'day_hours' in data:
        prefs['day_hours'] = _day_hours(data['day_hours'])
    if 'day_kinds' in data:
        prefs['day_kinds'] = _day_kinds(data['day_kinds'])
    return prefs


DAY_KINDS = ('either', 'hard', 'easy')


def _day_hours(value):
    """Seven entries, Monday first: the most hours the rider has that day (0.5-12), or None for no limit."""
    if not isinstance(value, list) or len(value) != 7 or not all(
            hours is None or (isinstance(hours, (int, float)) and not isinstance(hours, bool) and 0.5 <= hours <= 12)
            for hours in value):
        raise ValueError('day_hours must list seven days (Monday first), each empty or 0.5 to 12 hours.')
    return value


def _day_kinds(value):
    """Seven entries, Monday first: 'hard' (hard sessions go here first), 'easy' (never a hard session) or 'either'."""
    if not isinstance(value, list) or len(value) != 7 or not all(kind in DAY_KINDS for kind in value):
        raise ValueError('day_kinds must list seven days (Monday first), each hard, easy or either.')
    return value


# The beginner questions: (key, lowest, highest).
# Ride lengths start at 30 minutes, the shortest ride the planner plans (budget.MIN_SESSION_MINUTES).
STARTING_POINT = (('longest_minutes', 30, 600), ('rides_per_week', 1, 7), ('ride_minutes', 30, 300))


def _starting_point(value):
    """None, or where the rider starts with no recent rides to go on: the
    longest ride they could do now and how long most rides can be (minutes),
    and the rides a week they plan."""
    if value is None:
        return None
    if not isinstance(value, dict):
        raise ValueError('starting_point must be an object.')
    start = {}
    for key, low, high in STARTING_POINT:
        number = value.get(key)
        if isinstance(number, bool) or not isinstance(number, int) or not low <= number <= high:
            raise ValueError(f'starting_point.{key} must be a whole number from {low} to {high}.')
        start[key] = number
    return start


def _race_date(value):
    """'' or None clears the race date; otherwise YYYY-MM-DD or ValueError."""
    if value is None or value == '':
        return None
    if not isinstance(value, str):
        raise ValueError('race_date must be a date (YYYY-MM-DD).')
    try:
        return date.fromisoformat(value)
    except ValueError:
        raise ValueError('race_date must be a date (YYYY-MM-DD).') from None


def _ftp(value):
    """None clears the rider's FTP (Strava's is used again); otherwise whole
    watts 1-2000 or ValueError."""
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, int) or not 1 <= value <= 2000:
        raise ValueError('ftp must be whole watts from 1 to 2000.')
    return value


def needs_starting_point(athlete, start):
    """No cycling in the 8 weeks before this week: the plan needs the rider's starting point."""
    return not athlete_state(athlete, start).facts['avg8_hours']


def _response(athlete, start):
    week = athlete.training_weeks.filter(week_start=start).first()
    # Without a generated week, the rider's own workouts still show (the week
    # payload includes them once it exists).
    today = timezone.localdate()
    scheduled = [] if week else [session_json(w, today) for w in manual_workouts(athlete, start)]
    goal = goal_race(athlete, start)
    zone = rider_zone(athlete)
    now = timezone.now()
    pending = pending_ftp_proposal(athlete)
    return Response({'week_start': start.isoformat(), 'week': week_payload(week) if week else None,
                     # Planned and done training load, and how fast fitness rises this week
                     # (training analysis, so only with training data consent, like Trends).
                     'load': week_load(athlete, start, now.astimezone(zone).date(), now, zone)
                     if athlete.has_health_consent else None,
                     'scheduled': scheduled, 'suggestions': adjustments.propose(week, today) if week else [],
                     'has_activities': athlete.activities.exists(), 'preferences': week_preferences(athlete, week),
                     'race_date': athlete.a_race_date.isoformat() if athlete.a_race_date else None,
                     'consent_stamp': consent_stamp(athlete),   # sent back with a new FTP
                     'ftp': athlete.plan_ftp, 'profile_ftp': profile_ftp(athlete),
                     # The FTP the plan uses and whose it is ('this_week', 'profile' or 'strava').
                     'ftp_in_use': _ftp_in_use(athlete),
                     # A ridden FTP test in this week, and the FTP it points to.
                     'ftp_from_test': ftp_from_test(athlete, week),
                     # A coached athlete sends a test's FTP to their coach, who approves it.
                     'has_coach': athlete.coaches.filter(status='active').exists(),
                     # Pending only while a coach it went to still coaches them; otherwise the athlete decides again.
                     'ftp_proposal': pending,
                     # The FTP the rider's 90-day CP fit points to, with the efforts behind it, when it
                     # differs enough from the FTP in use; not while an FTP change waits for the coach.
                     'ftp_suggestion': None if pending else ftp_suggestion(athlete, now),
                     # No riding in the 8 weeks before this week: the form asks where the rider is starting from.
                     'needs_starting_point': needs_starting_point(athlete, start),
                     'strava_ftp': (athlete.training_zones or {}).get('ftp'),
                     # A calendar A race replaces the Profile date as the season's goal.
                     # plan_date: the date the plan counts back from (the week start while a stage race is under way).
                     'goal_race': {'title': goal.title, 'date': goal.event_date.isoformat(),
                                   'plan_date': max(goal.event_date, start).isoformat()} if goal else None})


@api_view(['GET'])
def training_week(request):
    athlete = current_athlete(request)
    start = _start(request.query_params.get('start'))
    if not start:
        return Response({'detail': 'start must be a date (YYYY-MM-DD).'}, status=400)
    if targets_behind_ftp(athlete):
        # Planned before the FTP in use changed (say, before a confirmed Profile FTP came ahead of
        # Strava's): sessions still to ride catch up before the rider sees them.
        with transaction.atomic():
            athlete = Athlete.objects.select_for_update().get(pk=athlete.pk)
            refresh_targets(athlete)
    return _response(athlete, start)


@api_view(['GET'])
def season_plan_view(request):
    """Every week from this one to the goal race: block, target time, what is planned, races, camps and tests."""
    athlete = current_athlete(request)
    today = timezone.now().astimezone(rider_zone(athlete)).date()
    return Response(season_plan(athlete, today, with_riding=athlete.has_health_consent))


@api_view(['POST'])
def set_plan_ftp(request):
    """Saves the rider's This Week FTP (as from an FTP test). The week isn't regenerated, but its
    sessions still to ride get targets from the new FTP."""
    athlete = current_athlete(request)
    start = _start(request.data.get('start'))
    if not start:
        return Response({'detail': 'start must be a date (YYYY-MM-DD).'}, status=400)
    try:
        ftp = _ftp(request.data.get('ftp'))
    except ValueError as exc:
        return Response({'detail': str(exc)}, status=400)
    if ftp is None:
        return Response({'detail': 'ftp must be whole watts from 1 to 2000.'}, status=400)
    with transaction.atomic():
        athlete = Athlete.objects.select_for_update().get(pk=athlete.pk)
        if not athlete.has_health_consent:
            return Response({'detail': CONSENT_NEEDED}, status=403)
        check_consent(athlete, request.data)
        if athlete.coaches.filter(status='active').exists():
            send_ftp_to_coach(athlete, ftp)   # the coach approves it before the plan uses it
        else:
            athlete.plan_ftp = ftp
            athlete.save(update_fields=['plan_ftp'])
            refresh_targets(athlete)
        return _response(athlete, start)


def pending_ftp_proposal(athlete, coach=None):
    """The athlete's FTP proposal while a coaching link it was sent through (or
    `coach`'s link) is still active, else None. Links, not accounts: a coach
    removed and added again has a new link and doesn't inherit the old proposal."""
    proposal = athlete.ftp_proposal
    if not proposal:
        return None
    links = athlete.coaches.filter(status='active', pk__in=proposal.get('link_ids') or [])
    if coach:
        links = links.filter(coach=coach)
    return proposal if links.exists() else None


def _link_ids(athlete):
    return list(athlete.coaches.filter(status='active').values_list('pk', flat=True))


def _ftp_in_use(athlete):
    zones = zones_for(athlete)
    return {'watts': zones.ftp, 'source': zones.ftp_source} if zones.ftp else None


def send_ftp_to_coach(athlete, watts, test=None, suggestion=None):
    """While the athlete has a coach, an FTP change waits for them: it's stored as
    a proposal (with an id, and the coaching links it went through) instead of
    changing the plan. watts None asks to go back to the Strava or profile FTP.
    A suggestion carries the efforts behind it, so the coach sees the same rides."""
    source = 'test' if test else 'suggestion' if suggestion else 'entered'
    athlete.ftp_proposal = {'id': uuid.uuid4().hex, 'watts': watts, 'source': source,
                            **({k: test[k] for k in ('twenty_minute', 'date', 'ride')} if test else {}),
                            **({key: suggestion[key] for key in ('efforts', 'interval_evidence') if key in suggestion}
                               if suggestion else {}),
                            'sent_at': timezone.now().isoformat(), 'link_ids': _link_ids(athlete)}
    athlete.save(update_fields=['ftp_proposal'])


@api_view(['POST'])
def propose_plan_ftp(request):
    """A coached athlete sends the FTP their ridden test points to to their coach.
    The FTP comes from the test itself, never from the request."""
    athlete = current_athlete(request)
    start = _start(request.data.get('start') if isinstance(request.data, dict) else None)
    if not start:
        return Response({'detail': 'start must be a date (YYYY-MM-DD).'}, status=400)
    with transaction.atomic():
        athlete = Athlete.objects.select_for_update().get(pk=athlete.pk)
        if not athlete.coaches.filter(status='active').exists():
            return Response({'detail': 'You have no coach to send it to; save it as your FTP instead.'}, status=400)
        test = ftp_from_test(athlete, athlete.training_weeks.filter(week_start=start).first())
        if not test:
            return Response({'detail': 'There is no ridden FTP test this week to send.'}, status=400)
        send_ftp_to_coach(athlete, test['watts'], test)
        return _response(athlete, start)


@api_view(['POST'])
def accept_ftp_suggestion(request):
    """Takes the FTP the rider's own rides point to: saved as their This Week FTP, or sent to their
    coach to approve. Worked out again here, never taken from the request; `revision` must match it,
    so a suggestion whose FTP, current FTP or efforts changed since the page loaded isn't accepted unseen."""
    athlete = current_athlete(request)
    data = request.data if isinstance(request.data, dict) else {}
    start = _start(data.get('start'))
    if not start:
        return Response({'detail': 'start must be a date (YYYY-MM-DD).'}, status=400)
    with transaction.atomic():
        athlete = Athlete.objects.select_for_update().get(pk=athlete.pk)
        suggestion = None if pending_ftp_proposal(athlete) else ftp_suggestion(athlete, timezone.now())
        if not suggestion or suggestion['revision'] != data.get('revision'):
            return Response({'detail': 'Your rides now point to a different FTP. Reload the page to see it.'},
                            status=409)
        if athlete.coaches.filter(status='active').exists():
            send_ftp_to_coach(athlete, suggestion['watts'], suggestion=suggestion)
        else:
            athlete.plan_ftp = suggestion['watts']
            athlete.save(update_fields=['plan_ftp'])
            refresh_targets(athlete)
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
    asked_race = 'race_date' in request.data
    if asked_race:
        try:
            race_date = _race_date(request.data['race_date'])
        except ValueError as exc:
            return Response({'detail': str(exc)}, status=400)
    asked_ftp = 'ftp' in request.data
    if asked_ftp:
        try:
            ftp = _ftp(request.data['ftp'])
        except ValueError as exc:
            return Response({'detail': str(exc)}, status=400)
    # The race date, FTP and the week they shape are saved together or not at all,
    # from the profile as it is now (locked, so a concurrent edit can't slip in).
    with transaction.atomic():
        athlete = Athlete.objects.select_for_update().get(pk=athlete.pk)
        if asked_ftp and ftp and not athlete.has_health_consent:
            return Response({'detail': CONSENT_NEEDED}, status=403)
        if asked_ftp and ftp != athlete.plan_ftp:
            check_consent(athlete, request.data)   # clearing it too: it may be newer than the page
        # With no cycling in the last 8 weeks, the week is built from the rider's
        # starting point (sent now, or saved on the profile), so one is needed.
        starting = prefs['starting_point'] if prefs and 'starting_point' in prefs else athlete.plan_preferences.get('starting_point')
        if needs_starting_point(athlete, start) and not starting:
            return Response({'detail': 'No recent rides to plan from. Import your Strava rides, or tell us how you ride now.'},
                            status=400)
        if asked_race and race_date != athlete.a_race_date:
            # The same target race as the profile's, so the season blocks follow it.
            athlete.a_race_date = race_date
            athlete.save(update_fields=['a_race_date'])
        if asked_ftp and ftp != athlete.plan_ftp:
            # The rider's FTP for the plan, or None to go back to Strava's (or
            # the confirmed profile FTP). The profile itself is left as it was.
            # With a coach, a new FTP waits for their approval and the week uses the current one.
            if athlete.coaches.filter(status='active').exists():
                send_ftp_to_coach(athlete, ftp)   # None: back to the Strava or profile FTP, once approved
            else:
                athlete.plan_ftp = ftp
                athlete.save(update_fields=['plan_ftp'])
        generate(athlete, start, prefs)
        # Built under the lock, so the plan and the race date it used match.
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


@api_view(['GET', 'POST'])
def session_swaps(request, workout_id):
    """GET: shorter, easier and moved versions of an upcoming generated session, each with the week's
    planned load before and after. POST {kind, value}: applies that swap if it still stands as shown,
    worked out again now; otherwise 409, so a stale preview is never applied."""
    from training.services import garmin as garmin_service
    from training.services.coaching.swaps import chosen_swap, swap_options
    athlete = current_athlete(request)
    workout = (Workout.objects.select_related('training_week', 'athlete')
               .filter(id=workout_id, athlete=athlete, training_week__isnull=False, is_draft=False).first())
    if not workout:
        return Response({'detail': 'Session not found.'}, status=404)
    today = timezone.localdate()
    if request.method == 'GET':
        return Response({'swaps': swap_options(workout, today)})
    data = request.data if isinstance(request.data, dict) else {}
    with transaction.atomic():
        # The athlete row first, as adjust() locks it: no other edit to the rider's week can land between
        # checking the swap and applying it.
        Athlete.objects.select_for_update().get(pk=athlete.pk)
        workout = Workout.objects.select_related('training_week', 'athlete').get(pk=workout.pk)
        swap = chosen_swap(workout, today, data.get('revision'))
        if not swap:
            return Response({'detail': 'That swap no longer fits this week. Here are the ones that do now.',
                             'swaps': swap_options(workout, today)}, status=409)
        try:
            workout = adjust(workout, swap['action'], swap['value'], sync=False)
        except AdjustError as exc:
            return Response({'detail': str(exc)}, status=400)
    garmin_service.sync_change(workout)
    return _response(athlete, workout.training_week.week_start)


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


def availability_json(athlete):
    """The rider's date exceptions and the upcoming workouts they block or shorten."""
    return {'exceptions': availability.exceptions(athlete.plan_preferences),
            'conflicts': availability.conflicts(athlete, athlete_today(athlete))}


@api_view(['GET', 'POST'])
def date_availability(request):
    """GET: the rider's date exceptions and the workouts that need review. POST {start, end, hours, note}:
    adds one (hours null: no riding on those dates; 0.5-12: the most hours they have each day)."""
    athlete = current_athlete(request)
    if request.method == 'GET':
        return Response(availability_json(athlete))
    try:
        exception = availability.clean_exception(request.data, athlete_today(athlete))
    except ValueError as exc:
        return Response({'detail': str(exc)}, status=400)
    with transaction.atomic():
        # Locked like every other edit to the preferences, so none is lost.
        athlete = Athlete.objects.select_for_update().get(pk=athlete.pk)
        try:
            listed = availability.added(athlete.plan_preferences, exception, athlete_today(athlete))
        except ValueError as exc:
            return Response({'detail': str(exc)}, status=400)
        athlete.plan_preferences = {**athlete.plan_preferences, availability.KEY: listed}
        athlete.save(update_fields=['plan_preferences'])
    return Response(availability_json(athlete), status=201)


@api_view(['DELETE'])
def date_availability_detail(request, exception_id):
    """Removes one date exception; the standing weekday settings apply to those dates again."""
    athlete = current_athlete(request)
    with transaction.atomic():
        athlete = Athlete.objects.select_for_update().get(pk=athlete.pk)
        listed = availability.exceptions(athlete.plan_preferences)
        kept = [e for e in listed if e['id'] != exception_id]
        if len(kept) == len(listed):
            return Response({'detail': 'Date exception not found.'}, status=404)
        athlete.plan_preferences = {**athlete.plan_preferences, availability.KEY: kept}
        athlete.save(update_fields=['plan_preferences'])
    return Response(availability_json(athlete))
