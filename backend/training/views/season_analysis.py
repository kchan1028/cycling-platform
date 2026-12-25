from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.auth import current_athlete
from training.services.aerobic_progress import aerobic_progress
from training.services.block_response import block_response
from training.services.pedal_quadrants import BLOCK_WEEKS, pedal_quadrants
from training.services.power_at_heart_rate import power_at_heart_rate_months
from training.services.trends import RIDE_TYPES
from training.services.season_analysis import estimates, rider_zone, season_load
from training.services.season_comparison import season_comparison
from training.services.threshold_trend import threshold_trend
from training.services.training_consistency import training_consistency
from training.services.variability import variability
from training.views.coach import _coach_or_none, _coached_athlete_or_none


def _analysed(request, athlete_id):
    """(athlete, ride_type, None) for the signed-in rider or a coached athlete who consented, else (.., error)."""
    if athlete_id is None:
        athlete = current_athlete(request)
    else:
        coach = _coach_or_none(request)
        if not coach:
            return None, None, Response({'detail': 'Only coaches can view an athlete’s training analysis.'}, status=403)
        athlete = _coached_athlete_or_none(coach, athlete_id)
        if not athlete:
            return None, None, Response({'detail': 'You do not coach this athlete.'}, status=404)

    if not athlete.has_health_consent:
        return None, None, Response({'detail': 'Training data consent is required to view this analysis.'}, status=403)

    ride_type = request.query_params.get('ride_type', 'all')
    if ride_type not in RIDE_TYPES:
        return None, None, Response({'detail': 'Unknown ride type.'}, status=400)
    return athlete, ride_type, None


@api_view(['GET'])
def training_analysis(request, athlete_id=None):
    athlete, ride_type, error = _analysed(request, athlete_id)
    if error:
        return error

    now = timezone.now()
    zone = rider_zone(athlete)
    today = now.astimezone(zone).date()
    history = estimates(athlete, today, now, zone, ride_type)
    return Response({
        'athlete_name': athlete.name, 'today': today.isoformat(), 'power_model': history[-1],
        'power_history': history, 'load': season_load(athlete, today, now, zone, ride_type=ride_type),
        'threshold_trend': threshold_trend(athlete, today, now, zone, ride_type),
        'consistency': training_consistency(athlete, today, now, zone, ride_type),
        'aerobic_progress': aerobic_progress(athlete, now, zone, ride_type),
    })


@api_view(['GET'])
def block_response_view(request, athlete_id=None):
    """Weekly training dose against rolling best power and Efficiency Factor, with the plan's blocks."""
    athlete, ride_type, error = _analysed(request, athlete_id)
    if error:
        return error
    now = timezone.now()
    zone = rider_zone(athlete)
    return Response(block_response(athlete, now.astimezone(zone).date(), now, zone, ride_type))


@api_view(['GET'])
def season_comparison_view(request, athlete_id=None):
    """This season's weekly fitness, hours, best power and Efficiency Factor over the same weeks last season."""
    athlete, ride_type, error = _analysed(request, athlete_id)
    if error:
        return error
    now = timezone.now()
    zone = rider_zone(athlete)
    return Response(season_comparison(athlete, now.astimezone(zone).date(), now, zone, ride_type))


@api_view(['GET'])
def variability_view(request, athlete_id=None):
    """Each endurance ride's Variability Index over the last year, races apart."""
    athlete, ride_type, error = _analysed(request, athlete_id)
    if error:
        return error
    now = timezone.now()
    zone = rider_zone(athlete)
    return Response(variability(athlete, now.astimezone(zone).date(), now, zone, ride_type))


@api_view(['GET'])
def power_at_heart_rate_view(request, athlete_id=None):
    """Average watts in each heart-rate band, month by month, indoor and outdoor apart."""
    athlete, ride_type, error = _analysed(request, athlete_id)
    if error:
        return error
    return Response(power_at_heart_rate_months(athlete, timezone.now(), rider_zone(athlete), ride_type))


@api_view(['GET'])
def pedal_quadrants_view(request, athlete_id=None):
    """Pedalling time by torque and cadence, for one ride (?activity=) or the last weeks (?weeks=)."""
    athlete, ride_type, error = _analysed(request, athlete_id)
    if error:
        return error
    now, zone = timezone.now(), rider_zone(athlete)
    if 'activity' in request.query_params:
        number = request.query_params['activity']
        # Longer than any id: a huge number can't be converted.
        valid = number.isascii() and number.isdigit() and len(number) <= 18
        ride = athlete.activities.filter(pk=number).first() if valid else None
        if ride is None:
            return Response({'detail': 'Ride not found.'}, status=404)
        return Response(pedal_quadrants(athlete, now, zone, activity=ride))
    weeks = request.query_params.get('weeks', str(BLOCK_WEEKS[0]))
    if weeks not in {str(choice) for choice in BLOCK_WEEKS}:
        return Response({'detail': 'Unknown number of weeks.'}, status=400)
    return Response(pedal_quadrants(athlete, now, zone, weeks=int(weeks), ride_type=ride_type))
