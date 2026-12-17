from django.db import transaction
from rest_framework.decorators import api_view
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from training.auth import current_athlete
from training.models import Athlete
from training.services import setup_steps
from training.services.message_push import public_key

# Every notification switch (services/notifications.py), by the name the Profile section sends.
FIELDS = {
    'workout_morning': 'workout_reminder_morning', 'workout_evening': 'workout_reminder_evening',
    'workout_email': 'workout_reminder_email', 'workout_push': 'workout_reminder_push',
    'summary_today': 'weekly_summary_today', 'summary_email': 'weekly_summary_email',
    'message_email': 'message_daily_email', 'message_push': 'message_push',
    'bike_email': 'bike_service_email', 'bike_push': 'bike_service_push',
    'goal_email': 'goal_notice_email', 'goal_push': 'goal_notice_push',
    'coach_email': 'coach_daily_email', 'athlete_goal_email': 'coach_goal_email', 'athlete_goal_push': 'coach_goal_push',
    'all_emails_off': 'all_emails_off',
}
COACH_ONLY = {'coach_email', 'athlete_goal_email', 'athlete_goal_push'}


def _fields(viewer):
    return {key: field for key, field in FIELDS.items() if viewer.role == 'coach' or key not in COACH_ONLY}


@api_view(['GET', 'PATCH', 'POST'])
def notification_settings(request):
    """The rider's notification switches; PATCH any of them as true or false. Only the switches sent change, so
    turning all emails off and on again leaves each email's own switch as it was. POST keeps them as they are;
    either finishes the Guides step "Choose your notifications" (`confirmed`)."""
    viewer = current_athlete(request)
    fields = _fields(viewer)
    if request.method == 'POST':
        setup_steps.mark_done(viewer, ['notifications'])
    if request.method == 'PATCH':
        if not isinstance(request.data, dict) or not request.data or set(request.data) - set(fields) \
                or not all(isinstance(value, bool) for value in request.data.values()):
            raise ValidationError(f"Send any of {', '.join(fields)} as true or false.")
        # One transaction, so a saved setting always finishes the Guides step too.
        with transaction.atomic():
            Athlete.objects.filter(pk=viewer.pk).update(**{fields[key]: value for key, value in request.data.items()})
            setup_steps.mark_done(viewer, ['notifications'])
        viewer.refresh_from_db(fields=list(fields.values()))
    return Response({**{key: getattr(viewer, field) for key, field in fields.items()},
                     'email_verified': bool(viewer.email_verified_at and viewer.user and viewer.user.email),
                     'health_consent': viewer.has_health_consent,
                     'push_public_key': public_key(),
                     'confirmed': 'notifications' in (viewer.setup_done or [])})
