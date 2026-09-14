from django.urls import include, path
from rest_framework.routers import DefaultRouter

from training.auth import session
from training.views import (
    ActivityViewSet,
    AthleteViewSet,
    DailyStateViewSet,
    WorkoutViewSet,
    dashboard,
    export_workout,
    performance_metrics,
    strava_callback,
    strava_connect,
    strava_disconnect,
    strava_status,
    strava_sync,
    strava_webhook,
    sync_bike_computer,
    upload_fit,
)
from training.views.challenges import challenges, leaderboard, registration

r=DefaultRouter(); r.register('athletes',AthleteViewSet); r.register('activities',ActivityViewSet); r.register('workouts',WorkoutViewSet); r.register('states',DailyStateViewSet)
urlpatterns=[
    path('challenges/', challenges),
    path('challenges/<int:challenge_id>/registration/', registration),
    path('challenges/<int:challenge_id>/leaderboard/', leaderboard),
    path('auth/session/', session),
    path('export-workout/<int:workout_id>/',export_workout),
    path('sync-bike-computer/',sync_bike_computer),
    path('',include(r.urls)),
    path('dashboard/',dashboard),
    path('performance/',performance_metrics),
    path('fit/upload/',upload_fit),
    path('strava/status/',strava_status),
    path('strava/connect/',strava_connect),
    path('strava/callback/',strava_callback),
    path('strava/sync/',strava_sync),
    path('strava/disconnect/',strava_disconnect),
    path('strava/webhook/',strava_webhook),
]
