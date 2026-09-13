from datetime import date, timedelta

from django.utils import timezone


def compute_pmc_for_athlete(athlete, end_date=None):
    if end_date is None:
        end_date = timezone.now().date()

    activities = athlete.activities.order_by('started_at')
    if not activities.exists():
        return {
            'acute_load': 0.0,
            'chronic_load': 0.0,
            'form': 0.0,
            'readiness': 80,
        }

    first_activity_date = activities.first().started_at.date()
    start_date = min(first_activity_date, end_date - timedelta(days=90))

    # Map dates to total TSS for that day
    daily_tss = {}
    for act in activities:
        act_date = act.started_at.date()
        daily_tss[act_date] = daily_tss.get(act_date, 0.0) + (act.training_load or 0.0)

    ctl = 0.0
    atl = 0.0

    curr = start_date
    while curr <= end_date:
        tss = daily_tss.get(curr, 0.0)
        ctl = ctl + (tss - ctl) / 42.0
        atl = atl + (tss - atl) / 7.0
        curr += timedelta(days=1)

    form = ctl - atl
    # Readiness score from 0-100 based on form and acute load
    readiness = max(0, min(100, int(80 + form)))

    return {
        'acute_load': round(atl, 1),
        'chronic_load': round(ctl, 1),
        'form': round(form, 1),
        'readiness': readiness,
    }


def recommendation(state, athlete):
    reasons = []
    if state.readiness < 55 or state.form < -25:
        workout = {'name': 'Recovery Spin', 'workout_type': 'Recovery', 'duration_minutes': 45, 'target_intensity': 0.50}
        reasons.append('Readiness and fatigue suggest reducing intensity today.')
    elif state.workout_completion < .8:
        workout = {'name': 'Endurance Reset', 'workout_type': 'Endurance', 'duration_minutes': 60, 'target_intensity': 0.62}
        reasons.append('Recent workout completion was below 80%, so today prioritizes aerobic work.')
    elif state.readiness >= 80 and state.form > -10:
        workout = {'name': 'VO2 5 x 4 min', 'workout_type': 'VO2', 'duration_minutes': 75, 'target_intensity': 1.15}
        reasons.append('Readiness is high and fatigue is controlled, making today suitable for quality intensity.')
    else:
        workout = {'name': 'Aerobic Endurance', 'workout_type': 'Endurance', 'duration_minutes': 75, 'target_intensity': 0.68}
        reasons.append('Current load supports productive endurance without adding excessive fatigue.')
    reasons.append(f'Current FTP is {athlete.ftp} W and weekly availability is about {athlete.weekly_hours:g} hours.')
    return {'workout': workout, 'reasons': reasons}
