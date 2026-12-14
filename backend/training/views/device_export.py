import io
import re
import zipfile
from datetime import date, timedelta

from django.db.models import Q
from django.http import HttpResponse
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.auth import current_athlete
from training.models import Workout, WorkoutTemplateGroup
from training.services import garmin, wahoo
from training.services.device_capabilities import available_platforms, unavailable_platforms
from training.services.exporters import EXPORTERS, blocking
from training.services.workout_structure import normalize_plan_item, normalize_workout

# Readiness checks: every download format plus the direct-sync targets.
CHECKS = {**{key: exporter.check for key, exporter in EXPORTERS.items()}, 'garmin': garmin.check,
          'wahoo': wahoo.check}
MAX_RANGE_DAYS = 62
DAY_NAMES = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
TRAINER_FILES = {'zwo': 'Download .ZWO', 'erg': 'Download .ERG'}


def own_workout(request, workout_id):
    # Same rule as viewing a workout in the athlete's calendar: only the owner,
    # and never a coach's unpublished draft. The ID alone grants nothing.
    return Workout.objects.filter(id=workout_id, athlete__user=request.user, is_draft=False) \
        .select_related('athlete').first()


def _slug(text):
    return re.sub(r'[^A-Za-z0-9]+', '-', text).strip('-').lower()[:50] or 'workout'


def _format_issues(normalized, key, athlete):
    issues = list(normalized['issues'])
    if normalized['status'] == 'ready':
        issues += CHECKS[key](normalized['workout'], athlete)
    return issues


def _readiness(normalized, athlete):
    platforms = []
    for platform in available_platforms():
        issues = _format_issues(normalized, platform['key'], athlete)
        platforms.append({**platform, 'ready': normalized['status'] == 'ready' and not blocking(issues),
                          'issues': issues})
    trainer_files = []
    for key, label in TRAINER_FILES.items():
        issues = _format_issues(normalized, key, athlete)
        trainer_files.append({'key': key, 'label': label, 'issues': issues,
                              'ready': normalized['status'] == 'ready' and not blocking(issues)})
    return {**normalized, 'platforms': platforms, 'trainer_files': trainer_files,
            'unavailable': [{'key': p['key'], 'label': p['label'], 'help': p['help']} for p in unavailable_platforms()]}


@api_view(['GET'])
def workout_device(request, workout_id):
    workout = own_workout(request, workout_id)
    if not workout:
        return Response({'detail': 'Workout not found'}, status=404)
    athlete = workout.athlete
    ftp = athlete.ftp if athlete.performance_data_confirmed else None
    readiness = _readiness(normalize_workout(workout), athlete)
    for platform in readiness['platforms']:
        if platform['key'] == 'garmin':
            platform.update(connected=garmin.is_connected(athlete), sent=bool(workout.garmin_schedule_id),
                            out_of_date=workout.garmin_out_of_date,
                            scheduled_date=workout.scheduled_date.isoformat())
        elif platform['key'] == 'wahoo':
            sent_for = workout.wahoo_scheduled_date
            platform.update(connected=wahoo.is_connected(athlete), sent=bool(workout.wahoo_workout_id),
                            scheduled_date=sent_for.isoformat() if sent_for else None,
                            # Wahoo copies don't follow edits: edited or moved since sending means resend.
                            out_of_date=wahoo.out_of_date(workout))
    return Response({**readiness, 'ftp': ftp})


def export_response(workout, fmt):
    """Single-workout download in any registered format, or a 422 listing
    exactly why it can't be exported."""
    exporter = EXPORTERS.get(fmt)
    if not exporter:
        return Response({'detail': 'Supported formats: ' + ', '.join(EXPORTERS)}, status=400)
    normalized = normalize_workout(workout)
    issues = _format_issues(normalized, fmt, workout.athlete)
    if normalized['status'] != 'ready' or blocking(issues):
        return Response({'detail': ' '.join(i['message'] for i in blocking(issues)) or
                                   'This workout can’t be exported.', 'issues': issues}, status=422)
    data = exporter.render(normalized['workout'], workout.athlete, serial_number=workout.id)
    response = HttpResponse(data, content_type=exporter.content_type)
    response['Content-Disposition'] = f'attachment; filename="{_slug(workout.name)}.{exporter.extension}"'
    return response


def _zip_response(entries, skipped, zip_name):
    """entries: [(filename, canonical workout)], skipped: [(label, issues)].
    Skipped workouts are listed in SKIPPED.txt, never silently dropped."""
    fit = EXPORTERS['fit']
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, 'w', zipfile.ZIP_DEFLATED) as archive:
        for filename, workout in entries:
            archive.writestr(filename, fit.render(workout))
        if skipped:
            lines = ['These workouts were not exported:', '']
            lines += [f'- {label}: ' + ' '.join(i['message'] for i in issues) for label, issues in skipped]
            archive.writestr('SKIPPED.txt', '\n'.join(lines) + '\n')
    response = HttpResponse(buffer.getvalue(), content_type='application/zip')
    response['Content-Disposition'] = f'attachment; filename="{zip_name}.zip"'
    response['X-Exported-Count'] = str(len(entries))
    response['X-Skipped-Count'] = str(len(skipped))
    return response


def _collect(rows, normalize, filename, label):
    entries, skipped = [], []
    for row in rows:
        normalized = normalize(row)
        issues = _format_issues(normalized, 'fit', None)
        if normalized['status'] == 'ready' and not blocking(issues):
            entries.append((filename(row), normalized['workout']))
        elif normalized['status'] != 'not_applicable':
            skipped.append((label(row), issues))
    return entries, skipped


@api_view(['GET'])
def export_workouts_fit(request):
    """A calendar range as a zip of FIT Workout files named by date, since FIT
    Workout files can't carry a scheduled date."""
    athlete = current_athlete(request)
    try:
        start = date.fromisoformat(request.GET.get('start', ''))
        end = date.fromisoformat(request.GET.get('end', ''))
    except ValueError:
        return Response({'detail': 'start and end must be ISO dates (YYYY-MM-DD).'}, status=400)
    if end < start or end - start > timedelta(days=MAX_RANGE_DAYS):
        return Response({'detail': f'Choose a range of up to {MAX_RANGE_DAYS} days.'}, status=400)

    workouts = Workout.objects.filter(athlete=athlete, is_draft=False,
                                      scheduled_date__range=(start, end)).order_by('scheduled_date', 'id')
    entries, skipped = _collect(
        workouts, normalize_workout,
        filename=lambda w: f'{w.scheduled_date.isoformat()}-{_slug(w.name)}-{w.id}.fit',
        label=lambda w: f'{w.scheduled_date.isoformat()} {w.name}')
    if not entries:
        return Response({'detail': 'No workouts in this range are ready to export.',
                         'skipped': [{'workout': label, 'issues': issues} for label, issues in skipped]}, status=422)
    return _zip_response(entries, skipped, f'workouts-{start.isoformat()}-to-{end.isoformat()}')


@api_view(['GET'])
def export_training_plan_fit(request, group_id):
    """A training plan as a zip (week-01-mon-endurance.fit, ...). FIT has no
    single-file representation of a multi-workout plan, so none is invented."""
    athlete = current_athlete(request)
    group = WorkoutTemplateGroup.objects.filter(id=group_id).filter(
        Q(created_by__isnull=True) | Q(created_by=athlete)
    ).prefetch_related('items').first()
    if not group:
        return Response({'detail': 'Training plan not found'}, status=404)

    def position(item):
        return f'week-{item.day_offset // 7 + 1:02d}-{DAY_NAMES[item.day_offset % 7]}'

    entries, skipped = _collect(
        group.items.all(), normalize_plan_item,
        filename=lambda i: f'{position(i)}-{_slug(i.title)}-{i.id}.fit',
        label=lambda i: f'{position(i)} {i.title}')
    if not entries:
        return Response({'detail': 'No workouts in this plan are ready to export.'}, status=422)
    return _zip_response(entries, skipped, _slug(group.name))


@api_view(['GET'])
def workout_history(request, workout_id):
    """The rider's earlier sessions of this workout, with how hard they rated each and their form then."""
    from training.services.session_history import session_history
    workout = own_workout(request, workout_id)
    if not workout:
        return Response({'detail': 'Workout not found'}, status=404)
    return Response(session_history(workout))
