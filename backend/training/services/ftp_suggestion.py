"""An FTP suggestion from the rider's own rides: when the critical power fitted to their best efforts
in the last 90 days has moved away from the FTP the plan uses, suggest it, with the efforts (and the
rides they came from, indoor and outdoor alike) behind it. Nothing changes until the rider accepts
it, and a coached rider's acceptance goes to their coach for approval like any other FTP change."""
import hashlib
import json

from training.models import Activity
from training.services.coaching.persist import zones_for
from training.services.season_analysis import FIT_PERIOD, fit_power_model, measured_efforts, rider_zone

# A change smaller than this isn't worth asking about: 3% of the FTP, and never under 5 W.
MIN_CHANGE_SHARE = 0.03
MIN_CHANGE_W = 5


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
    # Changes with anything the rider sees (the FTP, the one in use, every effort and ride), so
    # accepting can require the exact suggestion the rider was shown.
    suggestion['revision'] = hashlib.sha256(json.dumps(suggestion, sort_keys=True).encode()).hexdigest()[:16]
    return suggestion
