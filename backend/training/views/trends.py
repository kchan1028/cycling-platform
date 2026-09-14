from datetime import timedelta

from django.utils import timezone as django_timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.auth import current_athlete
from training.services.trends import compute_period_stats, season_bounds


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
