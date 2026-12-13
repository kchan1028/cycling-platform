from datetime import date, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.utils import timezone as django_timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.auth import current_athlete
from training.services.season_analysis import rider_zone
from training.services.trends import compute_cycling_comparison, compute_period_stats, cycling_period_extremes, season_bounds
from training.services.monthly_recap import monthly_recap
from training.services.weekly_intensity import weekly_intensity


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
def monthly_recap_view(request):
    """One calendar month (?month=YYYY-MM, default this month) to share."""
    athlete = current_athlete(request)
    if not athlete.has_health_consent:
        return Response({'detail': 'Turn on training data consent in My profile to see your monthly recap.'}, status=403)
    zone = rider_zone(athlete)
    today = django_timezone.now().astimezone(zone).date()
    try:
        start = date.fromisoformat(request.query_params['month'] + '-01') if 'month' in request.query_params else today.replace(day=1)
    except ValueError:
        return Response({'detail': 'Choose a month as YYYY-MM.'}, status=400)
    if start > today:
        return Response({'detail': 'That month hasn’t started yet.'}, status=400)
    if start.year < 2000:  # also keeps the month-before and fitness warm-up dates in range
        return Response({'detail': 'Choose a month from 2000 on.'}, status=400)
    return Response(monthly_recap(athlete, start, today, zone))


@api_view(['GET'])
def weekly_intensity_view(request):
    """Twelve weeks of easy, moderate and hard riding beside what was planned."""
    athlete = current_athlete(request)
    if not athlete.has_health_consent:
        return Response({'detail': 'Turn on training data consent in My profile to see riding by intensity.'}, status=403)
    zone = rider_zone(athlete)
    return Response(weekly_intensity(athlete, django_timezone.now().astimezone(zone).date(), zone))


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
