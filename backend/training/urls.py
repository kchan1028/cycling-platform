from django.urls import include, path
from rest_framework.routers import DefaultRouter

from training.auth import session
from training.views import account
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
    upload_fit,
)
from training.views.garmin import garmin_callback, garmin_connect, garmin_disconnect, garmin_status, send_workout_to_garmin
from training.views.wahoo import send_workout_to_wahoo, wahoo_callback, wahoo_connect, wahoo_disconnect, wahoo_status, wahoo_sync
from training.views.device_export import export_training_plan_fit, export_workouts_fit, workout_device
from training.views.public_tools import public_fit_workout
from training.views.challenges import challenges, leaderboard, registration
from training.views.trends import performance_trends
from training.views.training_week import adjust_training_session, apply_suggestions, generate_training_week, training_week
from training.views.workout_templates import (
    WorkoutTemplateGroupViewSet,
    WorkoutTemplateViewSet,
    delete_my_template,
    my_templates,
)
from training.views.coach_plans import apply_plan_assignment, preview_plan_assignment
from training.views.coach import (
    coach_roster,
    coached_athlete_rides,
    add_ride_feedback,
    ride_feedback_detail,
    assign_training_plan,
    coach_templates,
    coached_athlete_workouts,
    coach_invitations,
    coached_athletes,
    my_coach_link,
    my_coaches,
    delete_coach_draft_workout,
    delete_coach_template,
    publish_draft_workouts,
    remove_coached_athlete,
)
from training.views.events import (
    announcement_detail,
    announcements,
    assign_event,
    discover_events,
    event_detail,
    event_join,
    events,
)

r=DefaultRouter(); r.register('athletes',AthleteViewSet); r.register('activities',ActivityViewSet); r.register('workouts',WorkoutViewSet); r.register('states',DailyStateViewSet)
r.register('workout-templates',WorkoutTemplateViewSet); r.register('workout-template-groups',WorkoutTemplateGroupViewSet)
urlpatterns=[
    path('challenges/', challenges),
    path('challenges/<int:challenge_id>/registration/', registration),
    path('challenges/<int:challenge_id>/leaderboard/', leaderboard),
    path('auth/session/', session),
    path('auth/password-reset/', account.password_reset_request),
    path('auth/password-reset/confirm/', account.password_reset_confirm),
    path('auth/verify-email/', account.verify_email),
    path('auth/verify-email/resend/', account.resend_verification),
    path('account/export/', account.export_data),
    path('account/delete/', account.delete_account),
    path('account/health-consent/', account.health_consent),
    path('export-workout/<int:workout_id>/',export_workout),
    path('workouts/export-fit/',export_workouts_fit),
    path('public/fit-workout/',public_fit_workout),
    path('workouts/<int:workout_id>/device/',workout_device),
    path('workouts/<int:workout_id>/garmin/',send_workout_to_garmin),
    path('workouts/<int:workout_id>/wahoo/',send_workout_to_wahoo),
    path('training-plans/<int:group_id>/export-fit/',export_training_plan_fit),
    path('',include(r.urls)),
    path('dashboard/',dashboard),
    path('performance/',performance_metrics),
    path('performance/trends/',performance_trends),
    path('training-week/',training_week),
    path('training-week/generate/',generate_training_week),
    path('training-week/sessions/<int:workout_id>/',adjust_training_session),
    path('training-week/suggestions/apply/',apply_suggestions),
    path('fit/upload/',upload_fit),
    path('strava/status/',strava_status),
    path('strava/connect/',strava_connect),
    path('strava/callback/',strava_callback),
    path('strava/sync/',strava_sync),
    path('strava/disconnect/',strava_disconnect),
    path('strava/webhook/',strava_webhook),
    path('garmin/status/',garmin_status),
    path('garmin/connect/',garmin_connect),
    path('garmin/callback/',garmin_callback),
    path('garmin/disconnect/',garmin_disconnect),
    path('wahoo/status/',wahoo_status),
    path('wahoo/sync/',wahoo_sync),
    path('wahoo/connect/',wahoo_connect),
    path('wahoo/callback/',wahoo_callback),
    path('wahoo/disconnect/',wahoo_disconnect),
    path('coach/athletes/',coached_athletes),
    path('coach/roster/',coach_roster),
    path('coach/plan-assignments/preview/',preview_plan_assignment),
    path('coach/plan-assignments/',apply_plan_assignment),
    path('coach/athletes/<int:athlete_id>/rides/',coached_athlete_rides),
    path('coach/athletes/<int:athlete_id>/rides/<int:activity_id>/feedback/',add_ride_feedback),
    path('coach/athletes/<int:athlete_id>/rides/<int:activity_id>/feedback/<int:feedback_id>/',ride_feedback_detail),
    path('coach/invitations/',coach_invitations),
    path('my-coaches/',my_coaches),
    path('my-coaches/<int:link_id>/',my_coach_link),
    path('coach/athletes/<int:athlete_id>/',remove_coached_athlete),
    path('coach/athletes/<int:athlete_id>/workouts/',coached_athlete_workouts),
    path('coach/athletes/<int:athlete_id>/workouts/<int:workout_id>/',delete_coach_draft_workout),
    path('coach/athletes/<int:athlete_id>/assign-plan/',assign_training_plan),
    path('coach/athletes/<int:athlete_id>/publish-drafts/',publish_draft_workouts),
    path('coach/templates/',coach_templates),
    path('coach/templates/<int:group_id>/',delete_coach_template),
    path('training-plans/',my_templates),
    path('training-plans/<int:group_id>/',delete_my_template),
    path('events/',events),
    path('events/discover/',discover_events),
    path('events/<int:event_id>/',event_detail),
    path('events/<int:event_id>/join/',event_join),
    path('coach/athletes/<int:athlete_id>/events/',assign_event),
    path('admin/announcements/',announcements),
    path('admin/announcements/<int:event_id>/',announcement_detail),
]
