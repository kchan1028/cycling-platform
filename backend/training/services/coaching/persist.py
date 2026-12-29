"""Database side of the weekly planner: Strava import, saving a plan as a
TrainingWeek with ordinary Workout rows, editing a session (the structure is
rebuilt so the device export follows), and planned vs completed."""
import json
from dataclasses import asdict, is_dataclass
from datetime import date, datetime, time, timedelta
from types import SimpleNamespace

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from training.models import Activity, Athlete, TrainingWeek, Workout
from training.services import analysis_rules as rules, device_removal, garmin, race_calendar, wahoo
from training.services.challenges import athlete_today, athlete_zone
from training.services.check_in_flags import RETURN_DAYS, illness
from training.services.fueling import carb_target
from training.services.power_profile import plan_limiter
from training.services.ride_zones import heart_rate_zones
from training.services.rider_heart_rate_zones import RIDER, is_rider_zones, with_threshold
from training.services.workout_compliance import compliance
from training.services.workout_structure import NO_DEVICE_WORKOUT_TYPES, summary as structure_summary

from . import GENERATOR_VERSION
from . import availability, planner, season, sessions as lib
from .state import build_state
from .types import RIDE_SPORTS, STRENGTH_SPORTS, ActivityRecord, PlannedSession, Zones

DAY = planner.DAY
INTENSITY_OF = {'rest': 0, 'strength': 0, 'recovery': .5, 'endurance': .65, 'endurance_cadence': .65,
                'long_controlled': .7, 'tempo': .8, 'sweet_spot': .9, 'threshold': .97, 'vo2': 1.1,
                'anaerobic': 1.2, 'sprint': 1.0, 'ftp_test': 1.0}
DURATION_TYPES = ('recovery', 'endurance', 'endurance_cadence', 'long_controlled')
REPS_TYPES = ('endurance_cadence', *lib.INTERVALS)
RIDE_TYPES = tuple(t for t in lib.SESSION_TYPES if t != 'strength')


class AdjustError(ValueError):
    pass


def to_json(value):
    def default(obj):
        if isinstance(obj, (date, datetime)):
            return obj.isoformat()
        if is_dataclass(obj):
            return asdict(obj)
        raise TypeError(type(obj))
    return json.loads(json.dumps(value, default=default))


def week_start_for(day):
    return day - timedelta(days=day.weekday())


# ---------------------------------------------------------------- inputs

def local_day(dt):
    return timezone.localtime(dt).date() if timezone.is_aware(dt) else dt.date()


def activities_for(athlete, since, until):
    rows = athlete.activities.filter(started_at__date__gte=since, started_at__date__lt=until, duplicate_of__isnull=True)
    return [ActivityRecord(
        id=a.id, strava_id=a.strava_id, name=a.name, sport_type=a.sport_type or 'Ride',
        started_at=timezone.localtime(a.started_at) if timezone.is_aware(a.started_at) else a.started_at,
        moving_seconds=a.duration_seconds, distance_m=(a.distance_km or 0) * 1000, elevation_m=a.elevation_m,
        avg_watts=a.avg_power, avg_hr=a.avg_hr, max_hr=a.max_hr, avg_cadence=a.avg_cadence,
        relative_effort=a.relative_effort, power_bests=a.power_bests or {}, description=a.description or '',
    ) for a in rows]


def profile_ftp(athlete):
    """The profile FTP once the rider has confirmed it, else None. It beats Strava's FTP:
    the rider set it themselves."""
    return athlete.ftp if athlete.performance_data_confirmed else None


def rider_ftp(athlete):
    """The FTP the rider gave that the plan uses: the one entered on This Week,
    else the confirmed profile FTP. Else None. Changing the profile FTP clears the
    This Week one, so whichever the rider set last wins."""
    return athlete.plan_ftp or profile_ftp(athlete)


def ftp_from_test(athlete, week):
    """The FTP the week's ridden FTP test points to, when it differs from the
    FTP the plan uses: {'watts', 'twenty_minute', 'date' (the ride's day), 'ride'}
    from the latest test ride with 20-minute power, else None."""
    if not week:
        return None
    tests = week.sessions.filter(plan__session_type='ftp_test', completed_activity__isnull=False) \
        .select_related('completed_activity').order_by('-scheduled_date')
    for workout in tests:
        best = (workout.completed_activity.power_bests or {}).get('20min')
        if best:
            watts = round(best * lib.FTP_TEST_FACTOR)
            if watts == zones_for(athlete).ftp:
                return None
            # The day the test was ridden (it may not be the day it was planned).
            ride = workout.completed_activity
            return {'watts': watts, 'twenty_minute': round(best), 'date': local_day(ride.started_at).isoformat(), 'ride': ride.name}
    return None


def zones_for(athlete):
    data = athlete.training_zones or {}
    # Planned targets are defined for five zones; Strava can send another number.
    usable = len(heart_rate_zones(athlete)) == 5
    hr = {'hr_zones': data.get('hr_zones') if usable else None, 'hr_zone_source': data.get('hr_zone_source', '') if usable else ''}
    if rider_ftp(athlete) or not data.get('ftp'):
        # The rider's own FTP; the heart-rate zones may be the rider's or Strava's.
        ftp = rider_ftp(athlete)
        return Zones(ftp=ftp, ftp_source='this_week' if athlete.plan_ftp else 'profile' if ftp else '',
                     **hr)
    since = data.get('ftp_unchanged_since')
    return Zones(ftp=data.get('ftp'), ftp_is_estimated=data.get('ftp_is_estimated'), ftp_source='strava',
                 ftp_unchanged_since=date.fromisoformat(since) if since else None,
                 **hr)


def athlete_state(athlete, week_start):
    activities = activities_for(athlete, week_start - timedelta(weeks=8), week_start)
    week_end = week_start + timedelta(days=6)
    # A sick or injured spell from the rider's check-ins pauses the plan, then eases them back in.
    # As of the week's last day for a past week, so regenerating it later plans it as it was.
    today = athlete_today(athlete)
    spell = illness(athlete, min(today, week_end)) if athlete.has_health_consent else None
    # An open pause carries forward. A confirmed return applies only to weeks
    # that overlap the return window, and a later check-in never rewrites a past week.
    if spell and (week_end < spell['first'] or
                  (spell['ended'] and week_start >= spell['ended'] + timedelta(days=RETURN_DAYS))):
        spell = None
    b_race = race_calendar.b_race_between(athlete, week_start, week_end)
    return build_state(activities, zones_for(athlete), week_start, {
        'a_race_date': race_calendar.goal_race_date(athlete, week_start),
        'b_race': (max(b_race.event_date, week_start), b_race.title) if b_race else None,
        # Race days this week, plus the days just before and after it (weekday -1 and 7),
        # which only keep hard sessions off the edges of the week.
        'race_days': {(day - week_start).days: title for day, title in race_calendar.race_days_between(
            athlete, week_start - timedelta(days=1), week_end + timedelta(days=1)).items()},
        # Heat or altitude camp days this week (0-6): {weekday: {'kind', 'day' of the camp}}.
        'camp_days': {(day - week_start).days: camp for day, camp in race_calendar.camp_days_between(
            athlete, week_start, week_end).items()},
        'illness': spell,
    })


# The rider's switch (a standing choice; absent means on) for leaning the week's hard session
# toward their power-profile limiter. The rider, or their active coach, sets it with the profile.
LIMITER_KEY = 'train_limiter'

# Inputs that describe only the week they were given for. A week not yet
# generated starts with these unset.
ONE_WEEK = {'focus': 'auto', 'hours': None, 'ftp_test': False}
# Choices that carry from week to week, kept on the athlete profile.
STANDING = ('ride_days', 'rest_days', 'long_day', 'strength_per_week', 'starting_point', 'day_hours', 'day_kinds',
            availability.KEY, LIMITER_KEY)


def week_preferences(athlete, week):
    """A week's own inputs (or ONE_WEEK) with the rider's current standing choices."""
    own = (week.analysis or {}).get('preferences') if week else None
    # Standing choices come only from the profile, never from an older week.
    one_week = {key: value for key, value in (own or ONE_WEEK).items() if key not in STANDING}
    return {**one_week, **athlete.plan_preferences}


def standing_choices(prefs):
    return {key: prefs[key] for key in STANDING if key in prefs}


# ------------------------------------------------------------ generation

def manual_workouts(athlete, week_start):
    """Workouts the rider scheduled themselves (Calendar, templates) in this
    week: not generated, not a coach's unpublished draft."""
    return athlete.workouts.filter(training_week__isnull=True, is_draft=False,
                                   scheduled_date__range=(week_start, week_start + timedelta(days=6))) \
        .select_related('completed_activity').order_by('scheduled_date', 'id')


def _fixed_rides(manual):
    """(weekday -> minutes, weekday of each hard ride) of the rider's own rides
    (strength and rest don't take a riding day)."""
    fixed, hard = {}, []
    for workout in manual:
        if workout.workout_type not in ('Rest', 'Strength'):
            day = workout.scheduled_date.weekday()
            fixed[day] = fixed.get(day, 0) + workout.duration_minutes
            if (workout.target_intensity or 0) >= MANUAL_HARD_INTENSITY:
                hard.append(day)
    return fixed, hard


def _kept(manual):
    """The rider's own rides as generation used them: day, length and whether
    they're hard, so a later change to any of those is noticed."""
    return [{'date': w.scheduled_date.isoformat(), 'title': w.name, 'minutes': w.duration_minutes,
             'hard': (w.target_intensity or 0) >= MANUAL_HARD_INTENSITY}
            for w in manual if w.workout_type not in ('Rest', 'Strength')]


def _own_schedule(manual):
    """Everything about the rider's own workouts that generation depends on
    (rides and strength), to tell when a rebuild is due."""
    return [[w.scheduled_date.isoformat(), w.workout_type, w.duration_minutes,
             (w.target_intensity or 0) >= MANUAL_HARD_INTENSITY] for w in manual if w.workout_type != 'Rest']


def generate(athlete, week_start, prefs=None, review=None, save=True):
    with transaction.atomic():
        # The athlete row stays locked from reading the standing choices to
        # saving the week, so a profile edit can't land between the two.
        locked = Athlete.objects.select_for_update().get(pk=athlete.pk)
        athlete.plan_preferences, athlete.week_targets = locked.plan_preferences, locked.week_targets
        return _generate(athlete, week_start, prefs, review, save)


def _generate(athlete, week_start, prefs, review, save):
    existing = athlete.training_weeks.filter(week_start=week_start).first()
    # Standing choices the inputs leave out (plan_week sends no long-ride day)
    # come from the profile, so the plan is built with them. Only choices the
    # caller gave are saved back to the profile.
    given = {} if prefs is None else standing_choices(prefs)
    prefs = week_preferences(athlete, existing) if prefs is None else {**athlete.plan_preferences, **prefs}
    manual = list(manual_workouts(athlete, week_start))
    fixed, fixed_hard = _fixed_rides(manual)
    done_minutes, done_days = 0, set()
    if prefs.get('hours'):
        # Generated rides already done stay in the week on a rebuild, so they
        # count toward the hours the rider has, like their own rides.
        done = existing.sessions.filter(completed_activity__isnull=False).exclude(
            workout_type__in=('Rest', 'Strength')) if existing else []
        for w in done:
            day = w.scheduled_date.weekday()
            fixed[day] = fixed.get(day, 0) + (w.duration_minutes or 0)
            done_minutes += w.duration_minutes or 0
            done_days.add(w.scheduled_date)
            if (w.target_intensity or 0) >= MANUAL_HARD_INTENSITY:
                fixed_hard.append(day)   # a hard ride already done uses the week's hard quota
    titles = {}
    for w in manual:
        if w.workout_type not in ('Rest', 'Strength'):
            titles.setdefault(w.scheduled_date.weekday(), w.name)
    # Strength already on the calendar counts toward the weekly strength preference.
    own_strength = sum(1 for w in manual if w.workout_type == 'Strength')
    plan_prefs = {**prefs, 'strength_per_week': max(0, (prefs.get('strength_per_week') or 0) - own_strength)}
    coach_target = athlete.week_targets.get(week_start.isoformat())
    if coach_target:
        plan_prefs['coach_target'] = coach_target   # the coach's target for this week (season plan)
    if existing and existing.sessions.filter(plan__session_type='ftp_test', completed_activity__isnull=False).exists():
        plan_prefs['ftp_test'] = False   # the week's test is ridden: a rebuild doesn't add another
    # Dates the rider can't ride or has less time on win over their weekday settings.
    plan_prefs = availability.for_week(plan_prefs, week_start)
    own_rides = [{'day': w.scheduled_date.weekday(), 'minutes': w.duration_minutes, 'title': w.name,
                  'hard': (w.target_intensity or 0) >= MANUAL_HARD_INTENSITY}
                 for w in manual if w.workout_type not in ('Rest', 'Strength')]
    own_strength_days = sorted({w.scheduled_date.weekday() for w in manual if w.workout_type == 'Strength'})
    state = athlete_state(athlete, week_start)
    if prefs.get(LIMITER_KEY, True):
        # The power profile as of the week's start (or now, for a week already under way), so a
        # rebuild later in the week leans the same way.
        start = timezone.make_aware(datetime.combine(week_start, time.min), athlete_zone(athlete))
        state.facts['limiter'] = plan_limiter(athlete, min(timezone.now(), start))
    plan = planner.build_plan(state, plan_prefs, fixed=fixed, fixed_hard=fixed_hard,
                              fixed_titles=titles, own_rides=own_rides, own_strength=own_strength_days)
    plan.kept = _kept(manual)
    plan.own_schedule = _own_schedule(manual)
    plan.done_minutes, plan.done_days = done_minutes, done_days
    if review:
        plan = planner.apply_review(plan, review)
    week = save_plan(athlete, plan, prefs, reviewed=bool(review), review_note=(review or {}).get('note', ''),
                     standing=given) if save else None
    return plan, week


def _season_json(race_in_days, applied):
    block = season.block_for(race_in_days)
    if not block:
        return None
    # applied: whether the block chose this week (False when another rule did).
    return {'block': block.key, 'label': block.label, 'weeks_to_race': block.weeks_to_race, 'purpose': block.purpose,
            'applied': applied}


def analysis_json(plan, prefs, review_note=''):
    state = plan.state
    facts = {k: v for k, v in state.facts.items() if isinstance(v, (int, float, str, type(None)))}
    return to_json({
        'objective_label': plan.objective_label, 'objective_reason': plan.objective_reason,
        'target_minutes': plan.target_minutes, 'review_note': review_note,
        'preferences': {k: v for k, v in prefs.items() if k != availability.KEY},
        # The dates and hours the week was planned around (never the notes), so a later change is noticed.
        'availability': availability.week_basis(prefs, plan.week_start),
        'ftp_status': state.ftp_status, 'target_mode': state.target_mode, 'zones': state.zones,
        'assessments': state.assessments, 'snapshot': state.snapshot, 'observations': state.observations,
        'data_gaps': state.data_gaps, 'load_checks': plan.load_checks, 'targets': planner.targets_context(state),
        'facts': facts, 'kept_scheduled': plan.kept,
        'season': _season_json(state.facts.get('race_in_days'), plan.season_applied), 'own_schedule': plan.own_schedule,
    })


def _notes(session):
    if session.session_type == 'strength':
        return session.params.get('notes', '')
    g = session.guidance
    if session.session_type == 'rest':
        return ''
    lines = [g.get('summary', '')]
    lines += [f"{name}: {g[key]}" for key, name in (('hr', 'HR'), ('power', 'Power'), ('rpe', 'RPE'), ('talk', 'Talk test'),
                                                    ('camp', 'Camp')) if g.get(key)]
    return '\n'.join(line for line in lines if line)


def _intensity(session_type, structure):
    if structure:
        _, value = structure_summary(structure)
        if value is not None:
            return value
    return INTENSITY_OF[session_type]


def _plan_json(session, edited=False):
    plan = {'session_type': session.session_type, 'purpose': session.purpose, 'why': session.why,
            'guidance': session.guidance, 'params': session.params, 'hard': session.hard, 'edited': edited}
    if session.limiter:
        plan['limiter'] = session.limiter
        plan['limiter_how'] = session.limiter_how
    return to_json(plan)


def save_plan(athlete, plan, prefs, reviewed=False, review_note='', standing=None):
    from .block_review import BASELINE, capture_baseline, follow_regeneration

    with transaction.atomic():
        # Athlete row first, before the week: the lock order every path uses
        # (the generate endpoint and Garmin exchanges), so none can deadlock.
        locked = type(athlete).objects.select_for_update().filter(pk=athlete.pk).first()
        # Choices given for this week become the standing ones for the next.
        standing = {**locked.plan_preferences, **(standing or {})}
        if standing != locked.plan_preferences:
            type(athlete).objects.filter(pk=athlete.pk).update(plan_preferences=standing)
        athlete.plan_preferences = standing
        previous = athlete.training_weeks.filter(week_start=plan.week_start).values_list('analysis', flat=True).first()
        baseline = (previous or {}).get(BASELINE)
        week, _ = TrainingWeek.objects.update_or_create(
            athlete=athlete, week_start=plan.week_start,
            defaults={'objective': plan.objective, 'analysis': analysis_json(plan, prefs, review_note),
                      'coach_notes': to_json(plan.coach_notes), 'generator_version': GENERATOR_VERSION,
                      'reviewed': reviewed})
        # Regenerating replaces planned sessions but never one already done.
        # Locked, so a Garmin replacement running at the same time finishes first
        # and its current ids are the ones removed.
        replaced = list(week.sessions.filter(completed_activity__isnull=True).select_for_update())
        # Their Garmin copies are queued in this transaction (so the ids can't be
        # lost) and removed once the new week is saved; failures stay queued.
        Workout.objects.filter(pk__in=[w.pk for w in replaced]).delete()
        queued = [garmin.queue_removal(athlete, w.garmin_workout_id, w.garmin_schedule_id) for w in replaced]
        if any(queued):
            # One bounded pass (garmin.DRAIN_BATCH); the rest go on the dashboard's status checks.
            transaction.on_commit(lambda: garmin.flush_removals(athlete))
        # Wahoo copies the same way, so a regenerated week leaves no old sessions on the device.
        if any([wahoo.queue_removal(athlete, w.wahoo_plan_id, w.wahoo_workout_id) for w in replaced]):
            transaction.on_commit(lambda: wahoo.flush_removals(athlete))
        done = {(w.scheduled_date, w.workout_type == 'Strength') for w in week.sessions.all()}
        created = []
        for session in plan.sessions:
            if (session.day, session.session_type == 'strength') in done:
                continue
            created.append(Workout.objects.create(
                athlete=athlete, training_week=week, scheduled_date=session.day, name=session.title,
                workout_type=session.workout_type, duration_minutes=session.duration_minutes,
                target_intensity=_intensity(session.session_type, session.structure), notes=_notes(session),
                structure=session.structure, plan=_plan_json(session)))
        if baseline is not None:
            week.analysis[BASELINE] = follow_regeneration(baseline, replaced, created)
        elif week.week_start >= week_start_for(athlete_today(locked)):
            week.analysis[BASELINE] = capture_baseline(
                week, [*week.sessions.all(), *manual_workouts(athlete, week.week_start)],
            )
        if BASELINE in week.analysis:
            TrainingWeek.objects.filter(pk=week.pk).update(analysis=week.analysis)
        match_completed(week)
    return week


# ----------------------------------------------------------------- edits

def _why_after(action, session_type, title, plan):
    """The session's reason after an edit: a replaced session gets its own
    (the old one described a different workout); other edits keep it."""
    if action != 'replace':
        return plan.get('why', '')
    if session_type == 'ftp_test':
        return f'You swapped this day for an FTP test. {lib.TEST_HOW}'
    return f'You swapped this day for {title.lower()}.'


def adjust(workout, action, value=None, sync=True):
    """Edit a generated session. Returns the workout, or None when deleted."""
    week = workout.training_week
    plan = dict(workout.plan or {})
    if not week or not plan:
        raise AdjustError('Only sessions from a weekly plan can be adjusted here.')
    session_type = plan['session_type']
    params = dict(plan.get('params') or {})
    original = plan.get('original') or {'title': workout.name, 'why': plan.get('why', '')}
    if action == 'delete':
        device_removal.delete_workout(workout)
        return None
    if action == 'move':
        try:
            day = date.fromisoformat(str(value))
        except ValueError:
            raise AdjustError('Choose a date in this week.')
        if not week.week_start <= day <= week.week_start + timedelta(days=6):
            raise AdjustError('Choose a date in this week.')
        with transaction.atomic():
            Athlete.objects.select_for_update().get(pk=workout.athlete_id)
            workout = Workout.objects.select_for_update().get(pk=workout.pk)
            workout.scheduled_date = day
            if not (workout.completed_activity and workout.completed_activity.workout_match_manual):
                workout.completed_activity = None
                workout.status = 'completed' if workout.completion_confirmed else 'planned'
            workout.save(update_fields=['scheduled_date', 'completed_activity', 'status'])
            garmin.mark_needs_sync(workout.pk)
            # Moved onto, off or within a camp: targets, guidance and reason follow the new
            # date, saved with the move under the same lock (from the row as it is now).
            plan = dict(workout.plan or {})
            session_type = plan.get('session_type', session_type)   # as the locked row has it now
            camp = _camp_on(workout.athlete, day)
            why = _with_camp_why(plan.get('why', ''), camp, session_type)
            note = planner.CAMP_NOTE[camp['kind']] if camp else None
            if session_type not in ('rest', 'strength') and (note != (plan.get('guidance') or {}).get('camp')
                                                             or why != (plan.get('why') or '')):
                workout = _rebuild(workout, week, {**plan, 'why': why}, session_type, dict(plan.get('params') or {}),
                                   plan.get('original') or original, note, plan.get('edited', False), sync=False,
                                   keep_title=True)
        match_completed(week)
        if sync:   # callers in a larger transaction sync after it commits
            garmin.sync_change(workout)
        return workout
    if session_type == 'strength':
        raise AdjustError('Strength sessions can be moved or deleted.')
    if action == 'rest':
        session_type, params = 'rest', {}
    elif action == 'replace':
        if value not in RIDE_TYPES:
            raise AdjustError('Unknown workout type.')
        keep = {'duration_min': params['duration_min']} if 'duration_min' in params and value in DURATION_TYPES else {}
        session_type, params = value, keep
    elif action == 'duration':
        if session_type not in DURATION_TYPES:
            raise AdjustError('Change the number of intervals instead.' if session_type in lib.INTERVALS else 'This session has no duration to change.')
        params['duration_min'] = _int(value, 20, 360)
    elif action == 'intensity':
        if session_type == 'rest':
            raise AdjustError('A rest day has no intensity.')
        if session_type == 'ftp_test':
            raise AdjustError('An FTP test is ridden at your best effort, so it has no intensity to change.')
        params['intensity'] = max(-3, min(2, int(params.get('intensity', 0)) + _int(value, -3, 3)))
    elif action == 'reps':
        if session_type not in REPS_TYPES:
            raise AdjustError('This session has no intervals.')
        params['reps'] = max(1, min(12, int(params.get('reps') or lib.defaults(session_type)['reps']) + _int(value, -5, 5)))
        if session_type == 'endurance_cadence':
            params['duration_min'] = max(params.get('duration_min', 60), 15 + 5 * params['reps'])
    else:
        raise AdjustError('Unknown change.')
    with transaction.atomic():
        # Locked and reloaded, so a move committed meanwhile decides the camp (its date wins).
        Athlete.objects.select_for_update().get(pk=workout.athlete_id)
        workout = Workout.objects.select_for_update().get(pk=workout.pk)
        camp = _camp_on(workout.athlete, workout.scheduled_date)
        workout = _rebuild(workout, week, plan, session_type, params, original,
                           planner.CAMP_NOTE[camp['kind']] if camp else None, True, sync=False,
                           action=action, camp_day=camp)
    if sync:
        garmin.sync_change(workout)
    return workout


def refresh_targets(athlete):
    """After the plan's FTP changes, rebuild the targets of this week's and later weeks' sessions
    still to ride, so power replaces heart rate once the FTP is trusted (and watts follow the new FTP).
    Edits, moves and titles are kept; ridden, past, rest and strength sessions are left alone.
    Call inside the caller's transaction, with the athlete row locked; devices sync after it commits."""
    today = athlete_today(athlete)
    rebuilt = []
    for week in athlete.training_weeks.filter(week_start__gte=week_start_for(today)):
        state = athlete_state(athlete, week.week_start)
        targets = planner.targets_context(state)
        if to_json(targets) == week.analysis.get('targets'):
            continue
        week.analysis = {**week.analysis, 'targets': to_json(targets), 'ftp_status': state.ftp_status,
                         'target_mode': state.target_mode}
        week.save(update_fields=['analysis'])
        sessions = (week.sessions.select_for_update().filter(scheduled_date__gte=today, completed_activity__isnull=True,
                                                             is_draft=False).exclude(status='completed'))
        for workout in sessions:
            plan = dict(workout.plan or {})
            session_type = plan.get('session_type')
            if session_type in (None, 'rest', 'strength'):
                continue
            camp = _camp_on(athlete, workout.scheduled_date)
            rebuilt.append(_rebuild(workout, week, plan, session_type, dict(plan.get('params') or {}),
                                    plan.get('original') or {'title': workout.name, 'why': plan.get('why', '')},
                                    planner.CAMP_NOTE[camp['kind']] if camp else None, plan.get('edited', False),
                                    sync=False, keep_title=True))
    transaction.on_commit(lambda: [garmin.sync_change(w) for w in rebuilt])
    return rebuilt


def targets_behind_ftp(athlete):
    """True when a week from this one on was planned with a different FTP, or the same watts from
    someone else's FTP, than the one in use now: e.g. a week built before a confirmed Profile FTP
    came ahead of Strava's. The source matters because each session names it."""
    zones = zones_for(athlete)
    weeks = athlete.training_weeks.filter(week_start__gte=week_start_for(athlete_today(athlete)))
    return any(((week.analysis.get('targets') or {}).get('ftp'), (week.analysis.get('targets') or {}).get('ftp_source'))
               != (zones.ftp, zones.ftp_source) for week in weeks.only('analysis'))


def _camp_on(athlete, day):
    """{'kind', 'day'} for a heat or altitude camp on that day, else None."""
    return race_calendar.camp_days_between(athlete, day, day).get(day)


def _with_camp_why(why, camp, session_type):
    """The reason with its camp sentence matching the session's date and hardness."""
    base = planner.CAMP_WHY.sub('', why or '')
    if session_type in ('rest', 'strength'):
        return base
    return base + planner.camp_why(camp, session_type in lib.HARD_TYPES)


def _rebuild(workout, week, plan, session_type, params, original, camp, edited, sync, keep_title=False,
             action=None, camp_day=None):
    """Rebuilds the session's structure, guidance and notes; a camp-day ride is ridden by feel."""
    ctx = week.analysis.get('targets') or {'mode': 'rpe'}
    if camp:
        ctx = {**ctx, 'mode': 'rpe'}
    structure, title, workout_type, summary_line, params = lib.build(session_type, params, ctx)
    minutes = round(lib_seconds(structure) / 60) if structure else 0
    workout.structure = structure
    if not keep_title:   # a move keeps the session's own name ('Long endurance ride', a coach's title)
        workout.name = title
    workout.workout_type = workout_type
    workout.duration_minutes = minutes
    workout.target_intensity = _intensity(session_type, structure)
    guidance = {**lib.guidance(session_type, ctx), 'summary': summary_line}
    if camp and guidance.get('primary'):
        guidance = planner.camp_guidance(guidance, camp)
    why = plan.get('why', '')
    if action is not None:   # an edit: a replaced session gets its own reason, then the camp sentence for its date
        why = _with_camp_why(_why_after(action, session_type, title, plan), camp_day, session_type)
    # The limiter reason stays while the session is still the type it was chosen as.
    kept = session_type == plan.get('session_type')
    limiter, limiter_how = (plan.get('limiter', ''), plan.get('limiter_how', '')) if kept else ('', '')
    session = PlannedSession(workout.scheduled_date, session_type, workout.name, workout_type, minutes,
                             session_type in lib.HARD_TYPES, lib.PURPOSE[session_type], why,
                             guidance, params, structure, limiter, limiter_how)
    workout.notes = _notes(session)
    workout.plan = {**_plan_json(session, edited=edited), 'original': original}
    if 'eased_from' in plan:
        workout.plan['eased_from'] = plan['eased_from']
    if workout.athlete.health_data_consent_at:
        workout.figures_removed = False   # by a withdrawal of consent; it's planned from the rider's own data again
    # Only the edited fields: a full save could write stale Garmin ids over a
    # concurrent send's (garmin._replace_copy owns those).
    with transaction.atomic():
        workout.save(update_fields=['structure', 'name', 'workout_type', 'duration_minutes', 'target_intensity',
                                    'notes', 'plan', 'figures_removed'])
        garmin.mark_needs_sync(workout.pk)
    if sync:
        garmin.sync_change(workout)
    return workout


def lib_seconds(structure):
    from training.services.workout_structure import estimated_seconds
    return estimated_seconds(structure) or 0


def _int(value, low, high):
    try:
        number = int(value)
    except (TypeError, ValueError):
        raise AdjustError('Enter a whole number.')
    if not low <= number <= high:
        raise AdjustError(f'Enter a number between {low} and {high}.')
    return number


# ---------------------------------------------------- planned vs completed

@transaction.atomic
def match_completed(week):
    """Links each planned session to the activity that fulfilled it (same day,
    same kind, closest duration). The comparison is what adaptive planning
    will build on; nothing is adjusted automatically yet."""
    start, end = week.week_start, week.week_start + timedelta(days=7)
    Athlete.objects.select_for_update().get(pk=week.athlete_id)
    activities = list(Activity.objects.filter(
        athlete_id=week.athlete_id, started_at__date__gte=start, started_at__date__lt=end,
        workout_match_manual=False, duplicate_of__isnull=True,   # a confirmed duplicate keeps its match but isn't matched anew
    ))
    # Rides already matched, and the record a matched duplicate counts as (whatever day that duplicate
    # started on): one ride completes one workout.
    ids = [a.id for a in activities]
    linked = set()
    for ride_id, kept_id in Workout.objects.filter(
            Q(completed_activity_id__in=ids) | Q(completed_activity__duplicate_of_id__in=ids)
    ).values_list('completed_activity_id', 'completed_activity__duplicate_of_id'):
        linked |= {ride_id, kept_id} - {None}
    for workout in week.sessions.filter(completed_activity__isnull=True).exclude(workout_type='Rest').order_by('scheduled_date', 'id'):
        sports = STRENGTH_SPORTS if workout.workout_type == 'Strength' else RIDE_SPORTS
        candidates = [a for a in activities if a.id not in linked and a.sport_type in sports
                      and local_day(a.started_at) == workout.scheduled_date]
        if candidates:
            best = min(candidates, key=lambda a: abs(a.duration_seconds / 60 - workout.duration_minutes))
            workout.completed_activity = best
            workout.status = 'completed'
            workout.save(update_fields=['completed_activity', 'status'])
            linked.add(best.id)


# ------------------------------------------------------------ API payload

# A rider's own workout counts as hard at or above this share of FTP
# (threshold and up); generated sessions say so themselves.
MANUAL_HARD_INTENSITY = 0.88


def session_json(workout, today):
    plan = workout.plan or {}
    manual = workout.training_week_id is None
    activity = workout.completed_activity
    rest = workout.workout_type == 'Rest'
    done = activity or (manual and workout.status == 'completed')
    status = ('rest' if rest else 'completed' if done else
              'missed' if workout.scheduled_date < today else 'planned')
    completed = None
    if activity:
        minutes = round(activity.duration_seconds / 60)
        completed = {'name': activity.name, 'minutes': minutes, 'difference_minutes': minutes - workout.duration_minutes,
                     'avg_hr': activity.avg_hr, 'avg_watts': activity.avg_power, 'distance_km': activity.distance_km,
                     'strava_id': activity.strava_id}
    params = plan.get('params') or {}
    return {
        'id': workout.id, 'date': workout.scheduled_date.isoformat(), 'title': workout.name,
        'workout_type': workout.workout_type, 'session_type': plan.get('session_type'),
        'duration_minutes': workout.duration_minutes,
        'hard': bool(plan.get('hard')) if not manual else (workout.target_intensity or 0) >= MANUAL_HARD_INTENSITY,
        'source': 'manual' if manual else 'generated', 'purpose': plan.get('purpose', ''),
        'why': plan.get('why', ''), 'limiter': plan.get('limiter', ''),
        'limiter_how': planner.limiter_how(plan) if plan.get('limiter') else '', 'limiter_confirmed': rules.confirmed('limiter_sessions'),
        'guidance': plan.get('guidance') or {}, 'params': params,
        'edited': bool(plan.get('edited')), 'original': plan.get('original'), 'structure': workout.structure,
        'exportable': bool(workout.structure) and workout.workout_type not in NO_DEVICE_WORKOUT_TYPES,
        'exercises': params.get('exercises'), 'status': status, 'completed': completed,
        'fueling': carb_target(workout.workout_type, workout.duration_minutes, workout.target_intensity),
        'compliance': compliance(workout, today),
    }


def _kind_of(workout_type):
    """Session kind for a rider's own workout, which has no plan to say so."""
    return {'Strength': 'strength', 'Rest': 'rest'}.get(workout_type, 'endurance')


def week_payload(week, today=None):
    """The week as the rider will ride it: generated sessions and the
    workouts they scheduled themselves, together in days, totals and checks."""
    today = today or timezone.localdate()
    workouts = sorted(list(week.sessions.filter(is_draft=False).select_related('completed_activity')) +
                      list(manual_workouts(week.athlete, week.week_start)),
                      key=lambda w: (w.scheduled_date, w.training_week_id is None, w.id))
    prefs = week.athlete.plan_preferences
    # A workout on a date the rider since blocked, or whose workouts now take longer than the hours they
    # have that date, is flagged for review.
    totals = availability.day_minutes(workouts)
    sessions = [{**session_json(w, today), 'conflict': availability.conflict(prefs, w, totals.get(w.scheduled_date, 0))
                 if w.scheduled_date >= today else None} for w in workouts]
    rides = [s for s in sessions if s['workout_type'] not in ('Rest', 'Strength')]
    strength = [s for s in sessions if s['workout_type'] == 'Strength']
    long = max(rides, key=lambda s: s['duration_minutes'], default=None)
    # Load checks follow edits, so they're recomputed from the current sessions.
    current = [PlannedSession(date.fromisoformat(s['date']), s['session_type'] or _kind_of(s['workout_type']), s['title'], s['workout_type'],
                              s['duration_minutes'], s['hard'], '', '', {}, {}, None) for s in sessions]
    facts = week.analysis.get('facts') or {}
    checks = planner.load_checks(current, SimpleNamespace(facts=facts)) if facts else []
    days = []
    for offset in range(7):
        day = week.week_start + timedelta(days=offset)
        days.append({'date': day.isoformat(), 'weekday': DAY[offset], 'availability': availability.on_day(prefs, day),
                     'sessions': [s for s in sessions if s['date'] == day.isoformat()]})
    analysis = {k: v for k, v in week.analysis.items()
                if k not in ('facts', 'load_checks', 'own_schedule', 'block_review_baseline', 'availability')}
    # The rider's own rides as they are now; if they changed since the week was
    # generated, the plan around them may no longer fit.
    own_now = [w for w in workouts if w.training_week_id is None]
    analysis['kept_scheduled'] = _kept(own_now)
    analysis['schedule_changed'] = _own_schedule(own_now) != week.analysis.get('own_schedule', [])
    # Date exceptions for the week added, changed or removed since it was generated.
    analysis['availability_changed'] = availability.week_basis(prefs, week.week_start) != week.analysis.get('availability', [])
    return {
        'id': week.id, 'week_start': week.week_start.isoformat(),
        'week_end': (week.week_start + timedelta(days=6)).isoformat(),
        'objective': week.objective, 'reviewed': week.reviewed, 'generated_at': week.updated_at.isoformat(),
        'analysis': analysis, 'coach_notes': week.coach_notes, 'load_checks': to_json(checks),
        'totals': {
            'ride_minutes': sum(s['duration_minutes'] for s in rides),
            'ride_days': len({s['date'] for s in rides}),
            'hard_sessions': sum(1 for s in rides if s['hard']),
            'long_ride': {'date': long['date'], 'minutes': long['duration_minutes']} if long else None,
            'strength_sessions': len(strength),
            'strength_minutes': sum(s['duration_minutes'] for s in strength),
            'completed': sum(1 for s in sessions if s['status'] == 'completed'),
        },
        'days': days,
    }


# --------------------------------------------------------- Strava import

class ImportRefused(ValueError):
    """The export can't be saved to this rider's account; the message says why."""


@transaction.atomic
def import_strava(athlete, payload):
    """Upserts activities and zones from a Strava MCP export (see the
    weekly-training-plan skill for the shape). Returns counts. Refuses with ImportRefused unless the rider's
    consent is the one `athlete` was loaded with and Strava's data hasn't been deleted since."""
    # The rider's row stays locked to the end: a withdrawal of consent, a disconnect or a Profile save made
    # meanwhile happens wholly before or wholly after the import, and what came before is read here.
    consent_at, purged_at = athlete.health_data_consent_at, athlete.strava_purged_at
    athlete = Athlete.objects.select_for_update().get(pk=athlete.pk)
    if not athlete.has_health_consent or athlete.health_data_consent_at != consent_at:
        raise ImportRefused('The rider has not consented to training and heart-rate data, or changed that consent '
                            'during the import. Nothing was imported.')
    if athlete.strava_purged_at != purged_at:   # don't bring back what a disconnect deleted
        raise ImportRefused('The rider disconnected Strava during the import. Nothing was imported.')
    zones = payload.get('zones') or {}
    # An export without hr_zones says nothing about them, so Strava's saved ones stay; null or [] clears them.
    from_strava = zones if 'hr_zones' in zones else with_threshold(athlete.training_zones, None) or {}
    zone_source = from_strava.get('hr_zone_source', '')
    strava_zones = {
        'source': 'strava', 'fetched_on': payload.get('pulled_at'), 'ftp': zones.get('ftp'),
        'ftp_is_estimated': zones.get('ftp_is_estimated'), 'ftp_unchanged_since': zones.get('ftp_unchanged_since'),
        # Only Profile marks zones as the rider's own.
        'hr_zone_source': '' if zone_source == RIDER else zone_source, 'hr_zones': from_strava.get('hr_zones'),
    }
    fields = ['training_zones']
    profile = payload.get('athlete') or {}
    # Strava values replace the app's defaults only until the athlete confirms their own.
    if not athlete.performance_data_confirmed:
        if zones.get('ftp'):
            athlete.ftp = int(zones['ftp'])
            fields.append('ftp')
        if profile.get('weight_kg'):
            athlete.weight_kg = round(float(profile['weight_kg']), 1)
            fields.append('weight_kg')
    # Zones the rider entered in Profile come ahead of Strava's.
    saved = athlete.training_zones
    athlete.training_zones = with_threshold(strava_zones, saved['threshold_hr']) if is_rider_zones(saved) else strava_zones
    athlete.save(update_fields=fields)

    created = updated = 0
    skipped = []
    days = set()
    for item in payload.get('activities') or []:
        try:
            strava_id = int(item['id'])
            started = datetime.fromisoformat(item['start_local'])
            moving = int(item['moving_time'])
        except (KeyError, TypeError, ValueError):
            skipped.append(f"{item.get('id', '?')}: missing id, start_local or moving_time")
            continue
        existing = Activity.objects.filter(strava_id=strava_id).first()
        if existing and existing.athlete_id != athlete.id:
            skipped.append(f'{strava_id}: already belongs to another account')
            continue
        if timezone.is_naive(started):
            started = timezone.make_aware(started)
        defaults = {
            'athlete': athlete, 'name': (item.get('name') or 'Activity')[:255], 'started_at': started,
            'duration_seconds': moving, 'distance_km': (item.get('distance') or 0) / 1000,
            'sport_type': (item.get('sport_type') or 'Ride')[:32], 'elevation_m': item.get('elevation_gain'),
            'avg_power': item.get('avg_watts') if item.get('has_power', True) else None,
            'avg_hr': item.get('avg_hr') if item.get('has_heartrate', True) else None,
            'max_hr': item.get('max_hr'), 'avg_cadence': item.get('avg_cadence'),
            'relative_effort': item.get('relative_effort'), 'power_bests': item.get('power_bests') or None,
            'description': item.get('description') or '', 'source': 'strava',
        }
        _, was_created = Activity.objects.update_or_create(strava_id=strava_id, defaults=defaults)
        created += was_created
        updated += not was_created
        days.add(started.date())
    for week in athlete.training_weeks.filter(week_start__in={week_start_for(d) for d in days}):
        match_completed(week)
    return {'created': created, 'updated': updated, 'skipped': skipped}
