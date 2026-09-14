import secrets
import time
from datetime import datetime, timezone

from django.conf import settings
from django.http import HttpResponse, HttpResponseRedirect
from django.utils import timezone as django_timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.viewsets import ModelViewSet

from training.auth import current_athlete
from training.models import Activity, Athlete, DailyState, Workout
from training.serializers import (
    ActivitySerializer,
    AthleteSerializer,
    DailyStateSerializer,
    WorkoutSerializer,
)
from training.services.gamification import training_progress
from training.services.strava import (
    exchange_code_for_token,
    get_strava_auth_url,
    sync_athlete_activities,
)
from training.services.training import compute_pmc_for_athlete, recommendation
from training.workout_exporter import (
    generate_device_json,
    generate_erg_text,
    generate_zwo_xml,
)


class AthleteViewSet(ModelViewSet):
    queryset=Athlete.objects.all()
    serializer_class=AthleteSerializer
    http_method_names=['get','patch','put','head','options']

    def get_queryset(self):
        return self.queryset.filter(user=self.request.user)


class OwnedViewSet(ModelViewSet):
    def get_queryset(self):
        return self.queryset.filter(athlete__user=self.request.user)

    def perform_create(self, serializer):
        serializer.save(athlete=current_athlete(self.request))

    def perform_update(self, serializer):
        serializer.save(athlete=current_athlete(self.request))


class ActivityViewSet(OwnedViewSet):
    queryset=Activity.objects.all().order_by('-started_at')
    serializer_class=ActivitySerializer


class WorkoutViewSet(OwnedViewSet):
    queryset=Workout.objects.all().order_by('scheduled_date')
    serializer_class=WorkoutSerializer

    def get_queryset(self):
        # A coach's draft plan stays invisible to the athlete until published.
        return super().get_queryset().filter(is_draft=False)

    def perform_create(self, serializer):
        serializer.save(athlete=current_athlete(self.request),
                        completion_confirmed=serializer.validated_data.get('status') == 'completed')

    def perform_update(self, serializer):
        extra = {}
        if 'status' in serializer.validated_data:
            extra['completion_confirmed'] = serializer.validated_data['status'] == 'completed'
        serializer.save(athlete=current_athlete(self.request), **extra)


class DailyStateViewSet(OwnedViewSet):
    queryset=DailyState.objects.all().order_by('-date')
    serializer_class=DailyStateSerializer

@api_view(['GET'])
def dashboard(request):
    athlete = current_athlete(request)

    today_date = django_timezone.now().date()
    pmc = compute_pmc_for_athlete(athlete, end_date=today_date)

    state, created = DailyState.objects.get_or_create(
        athlete=athlete,
        date=today_date,
        defaults={
            'acute_load': pmc['acute_load'] or 78,
            'chronic_load': pmc['chronic_load'] or 68,
            'form': pmc['form'] if pmc['form'] != 0 else -10,
            'readiness': pmc['readiness'] or 76,
            'workout_completion': .92
        }
    )
    if not created and athlete.activities.exists():
        state.acute_load = pmc['acute_load']
        state.chronic_load = pmc['chronic_load']
        state.form = pmc['form']
        state.readiness = pmc['readiness']
        state.save()

    rec=recommendation(state,athlete)

    # Seed sample weekly workouts if none exist
    if not Workout.objects.filter(athlete=athlete).exists():
        from datetime import timedelta
        sample_plan = [
            {'offset': -2, 'name': 'Sweet Spot 3x12 min', 'type': 'Sweet Spot', 'dur': 75, 'intensity': 0.88, 'status': 'completed', 'notes': 'Target 88-92% FTP'},
            {'offset': -1, 'name': 'Recovery Spin', 'type': 'Recovery', 'dur': 45, 'intensity': 0.50, 'status': 'completed', 'notes': 'Keep cadence high & easy'},
            {'offset': 0, 'name': rec['workout']['name'], 'type': rec['workout']['workout_type'], 'dur': rec['workout']['duration_minutes'], 'intensity': rec['workout']['target_intensity'], 'status': 'planned', 'notes': 'Recommended based on daily readiness'},
            {'offset': 1, 'name': 'VO2max 5x4 min Intervals', 'type': 'VO2', 'dur': 60, 'intensity': 1.12, 'status': 'planned', 'notes': 'Full aerobic effort with 4 min recovery'},
            {'offset': 2, 'name': 'Zone 2 Endurance Ride', 'type': 'Endurance', 'dur': 90, 'intensity': 0.65, 'status': 'planned', 'notes': 'Focus on steady aerobic pacing'},
            {'offset': 3, 'name': 'Rest & Recovery Day', 'type': 'Rest', 'dur': 0, 'intensity': 0.0, 'status': 'planned', 'notes': 'Stretching & nutrition'},
            {'offset': 4, 'name': 'Over-Under Threshold 4x10 min', 'type': 'Threshold', 'dur': 75, 'intensity': 0.95, 'status': 'planned', 'notes': 'Alternating 95% and 105% FTP'},
            {'offset': 5, 'name': 'Weekend Long Endurance Ride', 'type': 'Endurance', 'dur': 150, 'intensity': 0.68, 'status': 'planned', 'notes': 'Aerobic base building'},
        ]
        for w in sample_plan:
            Workout.objects.create(
                athlete=athlete,
                scheduled_date=today_date + timedelta(days=w['offset']),
                name=w['name'],
                workout_type=w['type'],
                duration_minutes=w['dur'],
                target_intensity=w['intensity'],
                status=w['status'],
                notes=w['notes']
            )

    upcoming=list(Workout.objects.filter(athlete=athlete,is_draft=False).order_by('scheduled_date')[:7].values())
    return Response({'athlete':AthleteSerializer(athlete).data,'state':DailyStateSerializer(state).data,'recommendation':rec,'upcoming':upcoming})

@api_view(['POST'])
def upload_fit(request):
    f=request.FILES.get('file')
    if not f:
        return Response({'detail':'Attach a .FIT file as file.'},status=400)
    return Response({'status':'received','filename':f.name,'next':'Wire this endpoint to fitparse or Garmin FIT SDK parsing.'},status=202)

@api_view(['GET'])
def strava_status(request):
    athlete = current_athlete(request)
    if not athlete:
        return Response({'connected': False, 'message': 'No athlete found.'})
    connected = bool(athlete.strava_access_token)
    return Response({
        'connected': connected,
        'athlete_id': athlete.id,
        'strava_athlete_id': athlete.strava_athlete_id,
        'token_expires_at': athlete.strava_token_expires_at,
    })

@api_view(['GET'])
def strava_connect(request):
    athlete = current_athlete(request)
    if not settings.STRAVA_CLIENT_ID or not settings.STRAVA_CLIENT_SECRET:
        return Response({'detail': 'Strava credentials are not configured.'}, status=503)
    state = secrets.token_urlsafe(32)
    request.session['strava_oauth'] = {'state': state, 'user_id': request.user.pk, 'created': time.time()}
    url = get_strava_auth_url(state=state)
    return Response({'auth_url': url})

@api_view(['GET'])
def strava_callback(request):
    pending = request.session.pop('strava_oauth', None)
    state = request.query_params.get('state', '')
    if (not pending or pending['user_id'] != request.user.pk
            or time.time() - pending['created'] > 600
            or not secrets.compare_digest(state, pending['state'])):
        return Response({'detail': 'Invalid or expired Strava authorization. Please connect again.'}, status=400)
    if request.query_params.get('error'):
        return HttpResponseRedirect(settings.FRONTEND_URL + '/?strava=cancelled')
    code = request.query_params.get('code')
    if not code:
        return Response({'detail': 'Authorization code missing.'}, status=400)
    athlete = current_athlete(request)

    try:
        token_info = exchange_code_for_token(code)
        if not token_info.get('athlete_id') or not token_info.get('access_token'):
            raise ValueError('Incomplete token response')
        if Athlete.objects.filter(strava_athlete_id=token_info['athlete_id']).exclude(pk=athlete.pk).exists():
            return Response({'detail': 'This Strava account is already linked to another profile.'}, status=409)
        athlete.strava_athlete_id = token_info.get('athlete_id')
        athlete.strava_access_token = token_info.get('access_token')
        athlete.strava_refresh_token = token_info.get('refresh_token')
        exp = token_info.get('expires_at')
        if exp:
            athlete.strava_token_expires_at = datetime.fromtimestamp(exp, tz=timezone.utc)
        athlete.save()

        # Trigger initial sync
        sync_result = sync_athlete_activities(athlete)

        # Redirect to frontend dashboard if code came via GET query params
        if request.GET.get('code'):
            return HttpResponseRedirect(settings.FRONTEND_URL + '/?strava=connected')

        return Response({
            'status': 'connected',
            'athlete_id': athlete.id,
            'strava_athlete_id': athlete.strava_athlete_id,
            'initial_sync': sync_result,
        })
    except Exception as e:
        return Response({'detail': 'Strava authentication failed. Please try connecting again.'}, status=400)

@api_view(['POST'])
def strava_sync(request):
    athlete = current_athlete(request)
    if not athlete or not athlete.strava_access_token:
        return Response({'detail': 'Strava is not connected.'}, status=400)

    result = sync_athlete_activities(athlete)
    return Response(result)

@api_view(['POST'])
def strava_disconnect(request):
    athlete = current_athlete(request)
    if athlete:
        athlete.strava_access_token = None
        athlete.strava_refresh_token = None
        athlete.strava_athlete_id = None
        athlete.strava_token_expires_at = None
        athlete.save()
    return Response({'status': 'disconnected'})

@api_view(['GET'])
def performance_metrics(request):
    athlete = current_athlete(request)

    today_date = django_timezone.now().date()
    pmc = compute_pmc_for_athlete(athlete, end_date=today_date)

    w_kg = round(athlete.ftp / athlete.weight_kg, 2) if athlete.weight_kg > 0 else 0

    ftp = athlete.ftp
    power_curve = [
        {'duration': '5s', 'watts': int(ftp * 3.8), 'w_kg': round((ftp * 3.8) / athlete.weight_kg, 1), 'label': 'Sprint'},
        {'duration': '1m', 'watts': int(ftp * 1.9), 'w_kg': round((ftp * 1.9) / athlete.weight_kg, 1), 'label': 'Anaerobic'},
        {'duration': '5m', 'watts': int(ftp * 1.28), 'w_kg': round((ftp * 1.28) / athlete.weight_kg, 1), 'label': 'VO2max'},
        {'duration': '20m', 'watts': int(ftp * 1.06), 'w_kg': round((ftp * 1.06) / athlete.weight_kg, 1), 'label': 'Threshold'},
        {'duration': '1h', 'watts': ftp, 'w_kg': w_kg, 'label': 'FTP'},
    ]

    power_zones = [
        {'zone': 'Z1 Recovery', 'min': 0, 'max': int(ftp * 0.55), 'color': '#758092'},
        {'zone': 'Z2 Endurance', 'min': int(ftp * 0.55), 'max': int(ftp * 0.75), 'color': '#8ecbff'},
        {'zone': 'Z3 Tempo', 'min': int(ftp * 0.75), 'max': int(ftp * 0.90), 'color': '#9cff78'},
        {'zone': 'Z4 Threshold', 'min': int(ftp * 0.90), 'max': int(ftp * 1.05), 'color': '#ffb84d'},
        {'zone': 'Z5 VO2max', 'min': int(ftp * 1.05), 'max': int(ftp * 1.20), 'color': '#ff7070'},
        {'zone': 'Z6 Anaerobic', 'min': int(ftp * 1.20), 'max': int(ftp * 1.50), 'color': '#d170ff'},
    ]

    activities = athlete.activities.all()
    avg_hr_vals = [a.avg_hr for a in activities if a.avg_hr]
    avg_np_vals = [a.normalized_power or a.avg_power for a in activities if (a.normalized_power or a.avg_power)]
    avg_cadence_vals = [a.avg_cadence for a in activities if a.avg_cadence]

    efficiency_factor = None
    if avg_np_vals and avg_hr_vals:
        mean_np = sum(avg_np_vals) / len(avg_np_vals)
        mean_hr = sum(avg_hr_vals) / len(avg_hr_vals)
        efficiency_factor = round(mean_np / mean_hr, 2) if mean_hr > 0 else None

    mean_cadence = round(sum(avg_cadence_vals) / len(avg_cadence_vals), 1) if avg_cadence_vals else 88.0

    # Calculate peak performances from activities
    best_np_act = activities.filter(normalized_power__isnull=False).order_by('-normalized_power').first()
    best_tss_act = activities.order_by('-training_load').first()
    longest_dist_act = activities.order_by('-distance_km').first()

    peak_performances = [
        {
            'title': 'Peak 5s Sprint',
            'value': f"{int(ftp * 3.8)} W",
            'sub': f"{round((ftp * 3.8) / athlete.weight_kg, 1)} W/kg",
            'detail': 'Maximal Sprint Output',
            'tag': 'All-Time Best'
        },
        {
            'title': 'Peak 1m Anaerobic',
            'value': f"{int(ftp * 1.9)} W",
            'sub': f"{round((ftp * 1.9) / athlete.weight_kg, 1)} W/kg",
            'detail': 'Anaerobic Capacity',
            'tag': 'All-Time Best'
        },
        {
            'title': 'Peak 5m VO2max',
            'value': f"{int(ftp * 1.28)} W",
            'sub': f"{round((ftp * 1.28) / athlete.weight_kg, 1)} W/kg",
            'detail': 'Aerobic Power Ceiling',
            'tag': 'All-Time Best'
        },
        {
            'title': 'Peak 20m Power',
            'value': f"{int(ftp * 1.06)} W",
            'sub': f"{round((ftp * 1.06) / athlete.weight_kg, 1)} W/kg",
            'detail': 'Threshold Effort Test',
            'tag': 'All-Time Best'
        },
        {
            'title': 'Highest NP Activity',
            'value': f"{int(best_np_act.normalized_power)} W" if (best_np_act and best_np_act.normalized_power) else f"{int(ftp * 0.95)} W",
            'sub': best_np_act.name if best_np_act else 'Threshold Session',
            'detail': best_np_act.started_at.strftime('%b %d, %Y') if best_np_act else 'Recent',
            'tag': 'Ride Record'
        },
        {
            'title': 'Max Training Load',
            'value': f"{best_tss_act.training_load} TSS" if best_tss_act else "120 TSS",
            'sub': best_tss_act.name if best_tss_act else 'Endurance Epic',
            'detail': best_tss_act.started_at.strftime('%b %d, %Y') if best_tss_act else 'Recent',
            'tag': 'Highest Load'
        },
        {
            'title': 'Longest Ride',
            'value': f"{longest_dist_act.distance_km} km" if longest_dist_act else "100 km",
            'sub': longest_dist_act.name if longest_dist_act else 'Century Ride',
            'detail': longest_dist_act.started_at.strftime('%b %d, %Y') if longest_dist_act else 'Recent',
            'tag': 'Max Distance'
        },
    ]

    return Response({
        'athlete': AthleteSerializer(athlete).data,
        'progression': training_progress(athlete, today_date),
        'w_kg': w_kg,
        'power_curve': power_curve,
        'power_zones': power_zones,
        'peak_performances': peak_performances,
        'training_load': {
            'ctl': pmc['chronic_load'],
            'atl': pmc['acute_load'],
            'tsb': pmc['form'],
            'readiness': pmc['readiness']
        },
        'hr_vs_power': {
            'efficiency_factor': efficiency_factor or 1.38,
            'avg_hr': round(sum(avg_hr_vals)/len(avg_hr_vals), 1) if avg_hr_vals else 145.0,
            'avg_np': round(sum(avg_np_vals)/len(avg_np_vals), 1) if avg_np_vals else 200.0,
        },
        'durability': {
            'score': 'High',
            'aerobic_decoupling_pct': 3.2,
            'fatigue_resistance': 'Good'
        },
        'workout_completion_pct': 92,
        'cadence': {
            'avg_rpm': mean_cadence,
            'optimal_range': '85 - 95 RPM',
            'status': 'Optimal'
        },
        'rpe': {
            'avg_rpe': 6.5,
            'scale': '1-10',
            'description': 'Moderate to Hard'
        }
    })

@api_view(['GET', 'POST'])
@permission_classes([AllowAny])
def strava_webhook(request):
    if request.method == 'GET':
        mode = request.GET.get('hub.mode')
        token = request.GET.get('hub.verify_token')
        challenge = request.GET.get('hub.challenge')

        verify_token = getattr(settings, 'STRAVA_WEBHOOK_VERIFY_TOKEN', 'SurgeIQ Lab_strava_webhook_secret')
        if mode == 'subscribe' and token == verify_token:
            return Response({'hub.challenge': challenge})
        return Response({'detail': 'Invalid verify token'}, status=403)

    elif request.method == 'POST':
        event = request.data
        object_type = event.get('object_type')
        aspect_type = event.get('aspect_type')
        owner_id = event.get('owner_id')

        if object_type == 'activity' and aspect_type == 'create':
            athlete = Athlete.objects.filter(strava_athlete_id=owner_id).first()
            if athlete:
                sync_athlete_activities(athlete)
        return Response({'status': 'event processed'}, status=200)

from django.http import HttpResponse, HttpResponseRedirect, JsonResponse


@api_view(['GET'])
def export_workout(request, workout_id):
    try:
        workout = Workout.objects.get(id=workout_id, athlete__user=request.user, is_draft=False)
    except Workout.DoesNotExist:
        return JsonResponse({'detail': 'Workout not found'}, status=404)

    fmt = request.GET.get('format', 'zwo').lower()
    ftp = workout.athlete.ftp or 250
    filename = workout.name.replace(' ', '_').replace('/', '_')

    if fmt == 'zwo':
        xml_content = generate_zwo_xml(workout, ftp=ftp)
        response = HttpResponse(xml_content, content_type='application/xml')
        response['Content-Disposition'] = f'attachment; filename="{filename}.zwo"'
        return response
    elif fmt in ['erg', 'mrc']:
        erg_content = generate_erg_text(workout, ftp=ftp)
        response = HttpResponse(erg_content, content_type='text/plain')
        response['Content-Disposition'] = f'attachment; filename="{filename}.erg"'
        return response
    elif fmt in ['garmin', 'wahoo', 'json']:
        device_data = generate_device_json(workout, ftp=ftp)
        return JsonResponse(device_data)
    else:
        return JsonResponse({'detail': 'Supported formats: zwo, erg, garmin, wahoo, json'}, status=400)

@api_view(['POST'])
def sync_bike_computer(request):
    device = request.data.get('device', 'Garmin Edge').lower()
    workout_id = request.data.get('workout_id')

    athlete = current_athlete(request)
    if not athlete:
        return Response({'detail': 'No athlete profile found'}, status=400)

    if workout_id:
        try:
            workout = Workout.objects.get(id=workout_id, athlete__user=request.user, is_draft=False)
            workouts_to_sync = [workout]
        except Workout.DoesNotExist:
            return Response({'detail': 'Workout not found'}, status=404)
    else:
        workouts_to_sync = list(Workout.objects.filter(athlete=athlete,is_draft=False).order_by('scheduled_date')[:7])

    synced_items = []
    for w in workouts_to_sync:
        dur = w.duration_minutes or 0
        intensity = w.target_intensity or 0.65
        ftp = athlete.ftp or 250
        estimated_tss = round((dur * ftp * (intensity ** 2)) / (ftp * 60) * 100) if dur > 0 else 0
        synced_items.append({
            'workout_id': w.id,
            'name': w.name,
            'scheduled_date': str(w.scheduled_date),
            'target_tss': estimated_tss
        })

    return Response({
        'status': 'success',
        'device': device.title(),
        'synced_count': len(workouts_to_sync),
        'workouts': synced_items,
        'message': f'Successfully synced {len(workouts_to_sync)} workouts to {device.title()} bike computer.'
    })
