"""An FTP suggestion from the rider's own rides: when the critical power fitted to their best efforts
in the last 90 days has moved away from the FTP the plan uses, suggest it, with the efforts (and the
rides they came from, indoor and outdoor alike) behind it. Nothing changes until the rider accepts
it, and a coached rider's acceptance goes to their coach for approval like any other FTP change."""
import hashlib
import json

from training.models import Activity
from training.services.interval_results import work_target
from training.services.coaching.persist import zones_for
from training.services.season_analysis import FIT_PERIOD, fit_power_model, measured_efforts, rider_zone

# A change smaller than this isn't worth asking about: 3% of the FTP, and never under 5 W.
MIN_CHANGE_SHARE = 0.03
MIN_CHANGE_W = 5


def _interval_evidence(athlete, now, zone):
    sessions = athlete.workouts.filter(
        completed_activity__started_at__range=(now - FIT_PERIOD, now), is_draft=False,
        interval_result__work_targets__power__isnull=False, plan__hard=True,
        plan__session_type__in=('sweet_spot', 'threshold'),
    ).select_related('completed_activity', 'athlete').order_by('-completed_activity__started_at', '-pk')
    evidence, dates = [], set()
    for session in sessions:
        ride = session.completed_activity
        day = ride.started_at.astimezone(zone).date()
        if day in dates:
            continue
        row = work_target(session, 'power')
        if not row or row['targeted_seconds'] < 600 or row['within_seconds'] < .80 * row['targeted_seconds']:
            continue
        dates.add(day)
        evidence.append({
            'ride_id': ride.id, 'ride': ride.name, 'date': day.isoformat(),
            'within_seconds': round(row['within_seconds']), 'targeted_seconds': round(row['targeted_seconds']),
        })
        if len(evidence) == 3:
            return evidence
    return []


def ftp_suggestion(athlete, now):
    """{'watts', 'current_ftp', 'efforts': [...], 'revision'} when the rider's fitted CP differs
    enough from the FTP in use, else None. CP is taken as FTP: both are the power a rider can hold
    for a long time, and CP is fitted to the rider's own efforts rather than one test."""
    if not athlete.has_health_consent:
        return None
    fit = fit_power_model(measured_efforts(athlete, now - FIT_PERIOD, now), now - FIT_PERIOD, now)
    if fit['status'] != 'estimated':
        return None
    watts = round(fit['cp_watts'])
    current = zones_for(athlete).ftp
    if current and abs(watts - current) < max(MIN_CHANGE_W, current * MIN_CHANGE_SHARE):
        return None
    rides = {ride.id: ride for ride in Activity.objects.filter(
        id__in={effort['ride_id'] for effort in fit['efforts']}).only('id', 'name', 'started_at', 'is_indoor')}
    zone = rider_zone(athlete)
    efforts = []
    for effort in fit['efforts']:
        ride = rides.get(effort['ride_id'])
        if ride:
            efforts.append({'seconds': effort['seconds'], 'watts': round(effort['watts']), 'ride_id': ride.id,
                            'ride': ride.name, 'date': ride.started_at.astimezone(zone).date().isoformat(), 'indoor': ride.is_indoor})
    suggestion = {'watts': watts, 'current_ftp': current, 'efforts': efforts}
    evidence = _interval_evidence(athlete, now, zone)
    if evidence:
        suggestion['interval_evidence'] = evidence
    # Changes with anything the rider sees (the FTP, the one in use, every effort and ride), so
    # accepting can require the exact suggestion the rider was shown.
    suggestion['revision'] = hashlib.sha256(json.dumps(suggestion, sort_keys=True).encode()).hexdigest()[:16]
    return suggestion
