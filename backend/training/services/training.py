from datetime import date, timedelta

from ..models import WorkoutTemplate
from .activity_load import unique_activity_loads
from .challenges import athlete_today, athlete_zone
from .workout_structure import normalize, normalize_template, structure_of

# Only used if the tagged template row is missing from the DB (e.g. a fresh
# database before migrations have run, or the row was deleted/retagged) so a
# recommendation is always returned even then. Mirrors the structure of the
# WorkoutTemplate rows tagged in 0013_workouttemplate_recommendation_tag so
# behavior stays the same either way.
FALLBACK_WORKOUTS = {
    'recovery': {'name': 'Recovery Spin', 'workout_type': 'Recovery', 'duration_minutes': 45, 'target_intensity': 0.50, 'notes': '45 min easy spin 50% FTP'},
    'high_readiness': {'name': 'VO2 5 x 4 min', 'workout_type': 'VO2', 'duration_minutes': 75, 'target_intensity': 1.15, 'notes': '15 min Z2 55-70% FTP\n5x: 4 min 110-120% / 4 min easy\n20 min cooldown 50%'},
    'default': {'name': 'Aerobic Endurance', 'workout_type': 'Endurance', 'duration_minutes': 75, 'target_intensity': 0.68, 'notes': '10 min Z2 55-65% FTP\n55 min Z2 65-72% FTP\n10 min cooldown 50%'},
}


def compute_pmc_for_athlete(athlete, end_date=None, also_on=()):
    """Fitness, fatigue and form on end_date (the rider's today by default), counting each activity on the day it
    started in the rider's time zone. `also_on` dates (on or before end_date) get their form
    recorded under 'form_on' (ISO date -> form) during the same pass, so a comparison needs no second one;
    without `also_on` the result has no 'form_on'. 'has_load' says whether any activity up to end_date had a load."""
    if end_date is None:
        end_date = athlete_today(athlete)

    rows = athlete.activities.filter(duplicate_of__isnull=True).values_list('started_at', 'training_load')   # a confirmed duplicate counts once
    loads = unique_activity_loads(rows.iterator())
    if not loads:
        return {
            'acute_load': 0.0,
            'chronic_load': 0.0,
            'form': 0.0,
            'readiness': 80,
            'has_load': False,
            **({'form_on': {day.isoformat(): 0.0 for day in also_on}} if also_on else {}),
        }

    # Map dates to total TSS for that day
    zone = athlete_zone(athlete)
    daily_tss = {}
    for started, load in loads:
        act_date = started.astimezone(zone).date()
        daily_tss[act_date] = daily_tss.get(act_date, 0.0) + (load or 0.0)
    start_date = min(min(daily_tss), end_date - timedelta(days=90))

    ctl = 0.0
    atl = 0.0
    wanted = set(also_on)
    form_on = {day.isoformat(): 0.0 for day in wanted if day < start_date}

    curr = start_date
    while curr <= end_date:
        tss = daily_tss.get(curr, 0.0)
        ctl = ctl + (tss - ctl) / 42.0
        atl = atl + (tss - atl) / 7.0
        if curr in wanted:
            form_on[curr.isoformat()] = round(ctl - atl, 1)
        curr += timedelta(days=1)

    form = ctl - atl
    # Readiness score from 0-100 based on form and acute load
    readiness = max(0, min(100, int(80 + form)))

    return {
        'acute_load': round(atl, 1),
        'chronic_load': round(ctl, 1),
        'form': round(form, 1),
        'readiness': readiness,
        'has_load': any(load > 0 and day <= end_date for day, load in daily_tss.items()),
        # Only when asked for, so other callers see the same result as before.
        **({'form_on': form_on} if also_on else {}),
    }


def recommendation(state, athlete, has_load=True):
    reasons = []
    if not has_load:
        # No load to judge from, so nothing hard: a new rider's zero form isn't a rested rider's.
        tag = 'default'
        reasons.append('There’s no training load from your rides yet, so this starts you with easy endurance riding.')
    elif state.readiness < 55 or state.form < -25:
        tag = 'recovery'
        reasons.append('Readiness and fatigue suggest reducing intensity today.')
    elif state.readiness >= 80 and state.form > -10:
        tag = 'high_readiness'
        reasons.append('Readiness is high and fatigue is controlled, making today suitable for quality intensity.')
    else:
        tag = 'default'
        reasons.append('Current load supports productive endurance without adding excessive fatigue.')
    # Without training data consent there's only a placeholder FTP, and a calendar copy may not name one.
    reasons.append(f'Current FTP is {athlete.ftp} W and weekly availability is about {athlete.weekly_hours:g} hours.'
                   if athlete.has_health_consent else f'Weekly availability is about {athlete.weekly_hours:g} hours.')

    # Which structured plan backs each scenario is a DB row (tagged via
    # WorkoutTemplate.recommendation_tag) rather than hardcoded here, so a
    # coach/admin can retag or edit the plan without a code change. Falls
    # back to a built-in equivalent only if that row is ever missing.
    template = WorkoutTemplate.objects.filter(recommendation_tag=tag).order_by('order', 'id').first()
    if template:
        workout = {
            'name': template.title,
            'workout_type': template.workout_type,
            'duration_minutes': template.duration_minutes,
            'target_intensity': template.target_intensity,
            'notes': template.notes,
            'structure': structure_of(normalize_template(template)),
        }
    else:
        fallback = FALLBACK_WORKOUTS[tag]
        workout = {**fallback, 'structure': structure_of(normalize(
            name=fallback['name'], workout_type=fallback['workout_type'], notes=fallback['notes'],
            duration_minutes=fallback['duration_minutes']))}

    # Without notes of its own the calendar copy gets the reasons, which name the rider's FTP.
    workout['from_plan'] = athlete.has_health_consent and not workout['notes']
    if workout['from_plan']:
        from .health_withdrawal import consent_stamp
        workout['consent_stamp'] = consent_stamp(athlete)
    return {'workout': workout, 'reasons': reasons}
