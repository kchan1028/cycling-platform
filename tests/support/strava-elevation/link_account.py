"""Attach a non-mock Strava token to the rider the spec just registered.

There is no API for that short of the OAuth callback. The token is not the
mock token, so sync uses the real save path and the spec's activity stand-in.
"""
import os
from datetime import timedelta

from django.utils import timezone

from training.models import Athlete

athlete = Athlete.objects.get(user__email=os.environ['STRAVA_LINK_EMAIL'])
athlete.strava_access_token = 'e2e-strava-token'
athlete.strava_refresh_token = 'e2e-refresh'
athlete.strava_athlete_id = int(os.environ['STRAVA_LINK_ATHLETE_ID'])
athlete.strava_token_expires_at = timezone.now() + timedelta(days=1)
athlete.save(update_fields=[
    'strava_access_token', 'strava_refresh_token', 'strava_athlete_id', 'strava_token_expires_at',
])
