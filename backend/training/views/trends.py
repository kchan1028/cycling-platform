from datetime import date, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.utils import timezone as django_timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.auth import current_athlete
from training.services.trends import compute_cycling_comparison, compute_period_stats, cycling_period_extremes, season_bounds


@api_view(['GET'])
def performance_trends(request):
    """Compare an athlete's key training stats across Last 30 Days, This Season,
    and Last Season, so they can see whether their training is trending up or down.
    """
    athlete = current_athlete(request)
    today = django_timezone.now().date()

    this_season_start, this_season_end = season_bounds(today, seasons_ago=0)
    last_season_start, last_season_end = season_bounds(today, seasons_ago=1)

    return Response({
        'last_30_days': compute_period_stats(athlete, today - timedelta(days=30), today),
        'this_season': compute_period_stats(athlete, this_season_start, this_season_end),
        'last_season': compute_period_stats(athlete, last_season_start, last_season_end),
    })


@api_view(['GET'])
def compare_cycling_periods(request):
    params = request.query_params
    try:
        first = (date.fromisoformat(params['first_start']), date.fromisoformat(params['first_end']))
        second = (date.fromisoformat(params['second_start']), date.fromisoformat(params['second_end']))
        zone = ZoneInfo(params.get('timezone', 'UTC'))
        for start, end in (first, second):
            if start > end or (end - start).days >= 366 or end == date.max:
                raise ValueError
    except (KeyError, ValueError, ZoneInfoNotFoundError):
        return Response({'detail': 'Choose valid dates within a year for each comparison period.'}, status=400)

    ride_type = params.get('ride_type', 'all')
    if ride_type not in ('all', 'indoor', 'outdoor'):
        return Response({'detail': 'Choose all rides, indoor rides, or outdoor rides.'}, status=400)
    return Response(compute_cycling_comparison(current_athlete(request), first, second, zone, ride_type))


@api_view(['GET'])
def cycling_history_extremes(request):
    params = request.query_params
    try:
        zone = ZoneInfo(params.get('timezone', 'UTC'))
    except (ValueError, ZoneInfoNotFoundError):
        return Response({'detail': 'Choose a valid time zone.'}, status=400)
    ride_type = params.get('ride_type', 'all')
    scale = params.get('scale', 'month')
    if ride_type not in ('all', 'indoor', 'outdoor') or scale not in ('month', 'year'):
        return Response({'detail': 'Choose a valid ride type and period.'}, status=400)
    # Wrap the result so clients can distinguish no eligible periods from a failed request.
    return Response({'periods': cycling_period_extremes(current_athlete(request), zone, ride_type, scale)})
