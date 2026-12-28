"""Build the rider's account archive for browser and personal-token downloads."""
import json

from django.core.serializers.json import DjangoJSONEncoder
from django.db.models import DateTimeField, Q
from django.http import HttpResponse
from django.utils import timezone

from training.models import (BikePart, ChallengeRegistration, ClimbEffort, CoachNote, DragTest, PerformanceGoal, RaceCourse,
                             RecordedInterval, RideFeedback, SavedRecording)
from training.services.messaging import announcements_for, links_for

# Connection credentials are never part of an account archive.
PROFILE_SECRETS = {
    'strava_access_token', 'strava_refresh_token',
    'garmin_access_token', 'garmin_refresh_token',
    'wahoo_access_token', 'wahoo_refresh_token',
}


def _row(obj, exclude=()):
    return {field.name: field.value_from_object(obj) for field in obj._meta.concrete_fields
            if field.name not in exclude and (field.editable or field.primary_key or (
                isinstance(field, DateTimeField) and (field.auto_now or field.auto_now_add)
            ))}


def _rows(queryset):
    return [_row(obj) for obj in queryset]


def download_account_data(athlete):
    user = athlete.user
    events = athlete.events.all()
    plans = athlete.created_template_groups.prefetch_related('items')
    payload = {
        'exported_at': timezone.now(),
        'account': {'email': user.email, 'date_joined': user.date_joined, 'last_login': user.last_login},
        'profile': _row(athlete, PROFILE_SECRETS),
        'strava_connected': bool(athlete.strava_access_token),
        'garmin_connected': bool(athlete.garmin_access_token),
        'wahoo_connected': bool(athlete.wahoo_access_token),
        'activities': _rows(athlete.activities.all()),
        'recorded_intervals': _rows(RecordedInterval.objects.filter(activity__athlete=athlete)),
        'drag_tests': _rows(DragTest.objects.filter(activity__athlete=athlete)),
        # The kept FIT files' details; each file itself downloads from its ride.
        'climbs': _rows(athlete.climbs.all()),
        'climb_efforts': _rows(ClimbEffort.objects.filter(climb__athlete=athlete)),
        'bikes': _rows(athlete.bikes.all()),
        'bike_parts': _rows(BikePart.objects.filter(bike__athlete=athlete)),
        'fit_archive_imports': [{**_row(job), 'files': _rows(job.files.defer('data'))}
                                for job in athlete.fit_archive_imports.all()],
        'saved_recordings': _rows(SavedRecording.objects.filter(activity__athlete=athlete).defer('data')),
        'workouts': _rows(athlete.workouts.filter(is_draft=False)),
        'saved_workouts': _rows(athlete.saved_workouts.all()),
        'training_weeks': _rows(athlete.training_weeks.all()),
        'daily_states': _rows(athlete.daily_states.all()),
        'check_ins': _rows(athlete.check_ins.all()),
        'settings_history': _rows(athlete.settings_history.all()),
        'performance_goal': _rows(PerformanceGoal.objects.filter(athlete=athlete)),
        'past_goals': _rows(athlete.past_goals.all()),
        'coach_notes_on_goal_and_limiter': [
            {'topic': note.topic, 'body': note.body, 'coach': note.written_by.name if note.written_by else None,
             'updated_at': note.updated_at}
            for note in athlete.coach_explanations.select_related('written_by')
        ],
        'heart_rate_zone_history': _rows(athlete.heart_rate_zone_history.all()),
        'training_plans': [{**_row(plan), 'items': _rows(plan.items.all())} for plan in plans],
        'coaches': [{'coach': link.coach.name, 'status': link.status, 'created_at': link.created_at}
                    for link in athlete.coaches.select_related('coach')],
        'athletes_coached': [{'athlete': link.athlete.name, 'status': link.status, 'created_at': link.created_at}
                             for link in athlete.coached_athletes.select_related('athlete')],
        'events': _rows(events),
        'events_created': _rows(athlete.created_events.filter(Q(athlete=athlete) | Q(visibility='announcement'))),
        'events_joined': [{**_row(join), 'event_details': _row(join.event)}
                          for join in athlete.joined_events.select_related('event')],
        'race_courses': _rows(RaceCourse.objects.filter(event__in=events)),
        'challenge_registrations': [{**_row(join), 'challenge_details': _row(join.challenge)}
                                    for join in ChallengeRegistration.objects.filter(athlete=athlete).select_related('challenge')],
        'challenges_created': _rows(athlete.created_challenges.all()),
        'coach_messages': _rows(CoachNote.objects.filter(link__in=links_for(athlete))),
        'team_announcements': list(announcements_for(athlete).values('id', 'coach_id', 'body', 'created_at')),
        'ride_feedback_received': [
            {'ride': note.activity_id, 'coach': note.coach.name, 'body': note.body, 'from_rider': note.from_rider,
             'created_at': note.created_at, 'updated_at': note.updated_at}
            for note in RideFeedback.objects.filter(activity__athlete=athlete).select_related('coach')
        ],
        'ride_feedback_given': [
            {'ride': note.activity_id, 'body': note.body, 'created_at': note.created_at, 'updated_at': note.updated_at}
            for note in athlete.ride_feedback_given.filter(from_rider=False)
        ],
    }
    response = HttpResponse(json.dumps(payload, cls=DjangoJSONEncoder, indent=2), content_type='application/json')
    response['Content-Disposition'] = 'attachment; filename="surgeiq-lab-data.json"'
    return response
