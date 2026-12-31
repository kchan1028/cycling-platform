import hashlib
import secrets
import time
from datetime import datetime, timedelta, timezone

from django.conf import settings
from django.core.cache import cache
from django.db import transaction
from django.http import HttpResponse, HttpResponseRedirect, JsonResponse
from django.utils.http import content_disposition_header
from django.utils import timezone as django_timezone
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.fields import IntegerField
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.viewsets import ModelViewSet, ReadOnlyModelViewSet

from training.auth import current_athlete
from training.models import Activity, Athlete, CoachAthlete, DailyState, RideFeedback, SavedWorkout, Workout
from training.serializers import (
    ActivitySerializer,
    AthleteSerializer,
    DailyStateSerializer,
    RideCarbsInput,
    RideRouteInput,
    RideWorkoutMatchInput,
    SessionFeelInput,
    WorkoutSerializer,
    apply_structure_summary,
)
from training.serializers.events import EventSerializer
from training.serializers.workout_templates import SavedWorkoutSerializer
from training.services.health_withdrawal import on_create, on_edit
from training.services.workout_block import written_by_plan
from training.services import (
    duplicate_rides, garmin as garmin_service, interval_results, ride_data_status, saved_recordings,
)
from training.services.correction_refresh import save_corrected_analysis
from training.services.best_efforts import (
    DURABILITY_DENIED,
    DENIED, NO_DURABILITY, UNAVAILABLE, has_efforts, lacks_durability, merge_efforts, strava_efforts,
)
from training.services.coaching.types import RIDE_SPORTS
from training.services.analysis_queue import enqueue as enqueue_ride_analysis, refresh_after_match
from training.services.effort_backfill import STREAM_KEYS, ZONES_DENIED, ZONES_REFRESHED
from training.services.fueling import ride_fueling
from training.services.drag_results import analysis_id
from training.services.events import matched_announcements_for
from training.services.fit_import import ConsentRequired, FitImportError, import_activity
from training.services.gamification import training_progress
from training.services.interval_analysis import IntervalAnalysisError, compare_fit, compare_strava
from training.services.challenges import athlete_today, athlete_zone
from training.services.performance import COMPARISON_DAYS, period_comparison, power_profile
from training.services.fueling_fade import fueling_fade
from training.services.race_types import RACE_TYPE_KEYS, suggested_race_type
from training.services.trends import RIDE_TYPES, cycling_rides
from training.services import device_removal
from training.services.ride_comparison import ride_comparison
from training.services.ride_highlights import ride_highlights
from training.services.repeat_sessions import repeat_sessions
from training.services.repeatability import ride_thresholds
from training.services.ride_timeline import MAX_ELAPSED, build_timeline
from training.services.ride_zones import (
    heart_rate_zones, past_heart_rate_shares, past_zone_shares, power_zone_limits, save_timeline_records,
    w_prime_past, w_prime_record,
)
from training.services.sensor_corrections import canonical_recording
from training.services.strava import (
    StravaHistoryError,
    StravaStreamError,
    deauthorize,
    exchange_code_for_token,
    get_activity_streams,
    get_strava_auth_url,
    fetch_history_page,
    save_history_page,
    purge_strava_data,
    strava_activity_gone,
    strava_grant_revoked,
    sync_athlete_activities,
)
from training.services.training import compute_pmc_for_athlete, recommendation
from training.services.workout_structure import NO_DEVICE_WORKOUT_TYPES, normalize, structure_of
from training.views.climbs import climbs_pending, ride_climb_efforts, scan_imported_ride, scan_opened_ride
from training.views.device_export import export_response, own_workout
from training.views.garmin import state_matches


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


def timeline_response(ride, data=None, workout_start=None):
    """The ride's timeline from its Strava streams, or from FIT bytes when given."""
    workout = ride.planned_workouts.filter(athlete_id=ride.athlete_id, is_draft=False).order_by('pk').first()
    consent_at = ride.athlete.health_data_consent_at   # the consent the samples are fetched under
    analysis_started = django_timezone.now()   # orders saved interval results when requests overlap
    try:
        # None (not sent): a Strava ride's workout start is found from its power.
        start = None if workout_start in (None, '') else IntegerField(min_value=0, max_value=MAX_ELAPSED).run_validation(workout_start)
    except ValidationError as exc:
        raise ValidationError({'workout_start_seconds': exc.detail}) from exc
    try:
        timeline = build_timeline(ride, workout, data, start)
    except (FitImportError, IntervalAnalysisError) as exc:
        return Response({'detail': str(exc)}, status=422)
    except StravaStreamError as exc:
        return Response({'detail': str(exc)}, status=exc.status_code)
    power = timeline['time_in_zones']['power']
    record = power.pop('record')
    heart_rate = timeline['time_in_zones'].get('heart_rate')
    heart_record = heart_rate.pop('record', None) if heart_rate else None
    low = w_prime_record(timeline.get('w_prime_balance'))
    # Kept only from the ride's own data: its Strava streams, or the very file it was imported from.
    # Another uploaded file may be the wrong recording.
    zone_records = {'power_zones': record, 'heart_rate_zones': heart_record, 'w_prime_low': low,
                    'aerobic_decoupling': timeline.get('aerobic_decoupling'),
                    'repeatability': timeline.pop('_repeatability', None),
                    'power_at_heart_rate': timeline.pop('_power_at_heart_rate', None),
                    'ride_conditions': timeline.pop('_ride_conditions', None),
                    'pedalling': timeline.pop('_pedalling', None),
                    'drag_runs': timeline.pop('_drag_runs', None)}
    correction_analysis = timeline.pop('_correction_analysis', None)
    saved = False
    if correction_analysis:
        if not save_corrected_analysis(ride, correction_analysis, zone_records):
            return Response({'detail': 'The recording or sensor exclusions changed. Reload the timeline.'}, status=409)
        saved = canonical_recording(ride, correction_analysis[0])
    elif data is None or (ride.source_file_sha256 and hashlib.sha256(data).hexdigest() == ride.source_file_sha256):
        saved = save_timeline_records(ride, zone_records, consent_at)
    # The drag test read next carries the same id unless it comes from another analysis. None when this analysis wasn't
    # saved, as for another uploaded file.
    timeline['drag_analysis'] = analysis_id(zone_records['drag_runs'] or []) if saved else None
    own_recording = data is None or bool(ride.source_file_sha256 and hashlib.sha256(data).hexdigest() == ride.source_file_sha256)
    # Usable passes in the ride's own recording that couldn't be saved, usually because the ride is still queued for analysis.
    timeline['drag_waiting'] = own_recording and not saved and any(
        run['problem'] is None for run in zone_records['drag_runs'] or [])
    if workout is not None and own_recording:
        # The time in target the page shows, kept for the calendars' compliance (only from the ride's own recording).
        interval_results.save(workout, ride, timeline['intervals'], 'strava' if data is None else 'fit',
                              timeline['workout_start_seconds'], consent_at, analysis_started,
                              timeline['workout_start_source'])
    # The rider's usual share of time in each power zone, from their rides in the 90 days before this one.
    power['past'] = past_zone_shares(ride, record)
    if heart_rate:
        heart_rate['past'] = past_heart_rate_shares(ride, heart_record)
    if timeline.get('w_prime_balance'):
        timeline['w_prime_balance']['past'] = w_prime_past(ride, low)
    return Response(timeline)


def _effort_result(efforts):
    return {'has_efforts': has_efforts(efforts), 'unavailable': efforts == UNAVAILABLE, 'denied': efforts == DENIED}


# Earlier rides offered for a timeline comparison: this many days back, at most this many.
PAST_RIDE_DAYS = 90
PAST_RIDE_LIMIT = 30


class ActivityViewSet(ReadOnlyModelViewSet):
    """Rides arrive only through Strava, Wahoo or a FIT upload, which check
    training data consent; the actions below change only what they name.
    So there is no create, edit or delete of the ride itself here."""
    queryset=Activity.objects.prefetch_related('feedback__coach', 'planned_workouts').order_by('-started_at')

    def get_queryset(self):
        rides = self.queryset.filter(athlete__user=self.request.user)
        # The list shows each ride once: a record the rider confirmed as a duplicate is reached through the
        # duplicate review (and still opens by its id), so totals worked out from the list count it once.
        return rides.filter(duplicate_of__isnull=True) if self.action == 'list' else rides

    serializer_class=ActivitySerializer

    def _duplicate_decision(self, decide):
        try:
            decide()
        except duplicate_rides.DuplicateError as exc:
            return Response({'detail': str(exc)}, status=400)
        return Response(duplicate_rides.review(current_athlete(self.request)))

    @action(detail=False, methods=['get'], url_path='duplicates')
    def duplicates(self, request):
        """Probable duplicates to review, side by side, and the decisions already made (each can be undone)."""
        return Response(duplicate_rides.review(current_athlete(request)))

    @action(detail=False, methods=['get'], url_path='data-status')
    def data_status(self, request):
        """Each of the rider's cycling rides: waiting for analysis, can be retried, needs its FIT file, or which
        recording streams are missing (services/ride_data_status.py). The rider's own rides only."""
        athlete = current_athlete(request)
        if not athlete.has_health_consent:
            return Response({'rides': {}, 'waiting_to_import': 0})
        return Response(ride_data_status.ride_statuses(athlete))

    @action(detail=True, methods=['put', 'delete'], url_path='duplicate-of')
    def duplicate_of(self, request, pk=None):
        """PUT {kept}: this record is the same ride as `kept`, which represents it; it's counted once, through
        `kept`, and keeps its own match, notes and intervals. DELETE: undo, so it counts as its own ride."""
        athlete, ride = current_athlete(request), self.get_object()
        if request.method == 'DELETE':
            return self._duplicate_decision(lambda: duplicate_rides.undo_duplicate(athlete, ride.id))
        kept = request.data.get('kept') if isinstance(request.data, dict) else None
        if not isinstance(kept, int) or isinstance(kept, bool):
            return Response({'detail': 'Send {kept}: the id of the ride that represents it.'}, status=400)
        return self._duplicate_decision(lambda: duplicate_rides.confirm(athlete, ride.id, kept))

    @action(detail=True, methods=['put', 'delete'], url_path='separate-from')
    def separate_from(self, request, pk=None):
        """PUT {other}: these are different rides, so they're not offered as a duplicate again.
        DELETE {other}: undo that."""
        athlete, ride = current_athlete(request), self.get_object()
        other = request.data.get('other') if isinstance(request.data, dict) else None
        if not isinstance(other, int) or isinstance(other, bool):
            return Response({'detail': 'Send {other}: the id of the other ride.'}, status=400)
        return self._duplicate_decision(
            lambda: duplicate_rides.mark_separate(athlete, ride.id, other, separate=request.method == 'PUT'))

    def retrieve(self, request, *args, **kwargs):
        ride = self.get_object()
        details = self.get_serializer(ride).data
        # A race with no type set: the type the app can tell from the race that day or the Strava ride type.
        details['race_type_suggestion'] = suggested_race_type(ride)
        if ride.athlete.has_health_consent and ride.sport_type in RIDE_SPORTS | {'EBikeRide'}:
            details['highlights'] = ride_highlights(ride)
            details['comparison'] = ride_comparison(ride)
            details['repeat_sessions'] = repeat_sessions(ride)
            if ride.import_context:
                details['import_context'] = ride.import_context
            details['saved_recording'] = saved_recordings.summary(ride)
            # The page then asks for a scan (`climbs` below), so its climbs show without waiting for the backfill.
            # Read before the efforts, so a scan saved in between can't leave none shown with nothing pending.
            details['climbs_pending'] = climbs_pending(ride)
            details['climb_efforts'] = ride_climb_efforts(ride)
            # Whether the ride can be shared publicly, and why not (Strava data can't be shown to others).
            from training.services.share_links import why_not
            details['share'] = {'can_share': not why_not(ride), 'reason': why_not(ride)}
        return Response(details)

    @action(detail=True, methods=['get', 'put', 'delete'], url_path='recording')
    def recording(self, request, pk=None):
        """The ride's original FIT file kept privately. GET downloads it; PUT (multipart `file`) keeps that file,
        which must be a recording of this ride; DELETE removes it. Analysis reopens from it on later visits."""
        ride = self.get_object()
        if request.method in ('GET', 'HEAD'):
            kept = saved_recordings.load(ride)
            if kept is None:
                return Response({'detail': 'No FIT file is kept for this ride.'}, status=404)
            data, name = kept
            response = HttpResponse(data, content_type='application/vnd.ant.fit')
            response['Content-Disposition'] = content_disposition_header(True, name)
            return response
        if request.method == 'DELETE':
            saved_recordings.remove(ride)
            return Response({'saved_recording': None})
        if request.method != 'PUT':
            return Response({'detail': 'Method not allowed.'}, status=405)
        upload = checked_fit_file(request)
        try:
            saved_recordings.keep(ride, upload.read(), upload.name)
        except saved_recordings.RecordingError as exc:
            return Response({'detail': str(exc)}, status=400)
        return Response({'saved_recording': saved_recordings.summary(ride)})

    @action(detail=True, methods=['post'], url_path='climbs')
    def climbs(self, request, pk=None):
        """Scan the ride for climbs if it hasn't been yet (the first time its page opens)."""
        return scan_opened_ride(self.get_object())

    @action(detail=True, methods=['put'], url_path='comparison-route')
    def comparison_route(self, request, pk=None):
        ride = self.get_object()
        if not ride.athlete.has_health_consent:
            return Response({'detail': 'Turn on training data consent in My profile to group your rides.'}, status=403)
        if ride.sport_type not in RIDE_SPORTS | {'EBikeRide'}:
            raise ValidationError({'detail': 'Choose a cycling activity.'})
        route = RideRouteInput(data=request.data)
        route.is_valid(raise_exception=True)
        ride.route_label = route.validated_data['route_label']
        ride.save(update_fields=['route_label'])
        return Response(repeat_sessions(ride))

    @action(detail=True, methods=['get'], url_path='past-rides')
    def past_rides(self, request, pk=None):
        """Recent Strava rides, or earlier rides with this ride's saved route name."""
        ride = self.get_object()
        if ride.sport_type not in RIDE_SPORTS | {'EBikeRide'}:
            raise ValidationError({'detail': 'Choose a cycling activity.'})
        rides = self.get_queryset().filter(sport_type__in=RIDE_SPORTS | {'EBikeRide'}, started_at__lt=ride.started_at)
        same_route = request.query_params.get('same_route') == '1'
        if same_route:
            if not ride.athlete.has_health_consent:
                return Response({'detail': 'Turn on training data consent in My profile to compare routes.'}, status=403)
            if not ride.route_label:
                return Response([])
            labels = rides.exclude(route_label='').order_by('route_label').values_list('route_label', flat=True).distinct()
            matches = [label for label in labels if label.casefold() == ride.route_label.casefold()]
            rides = rides.filter(route_label__in=matches)
        else:
            rides = rides.filter(strava_id__isnull=False, started_at__gte=ride.started_at - timedelta(days=PAST_RIDE_DAYS))
        zone = athlete_zone(ride.athlete)
        return Response([{'id': past.id, 'name': past.name, 'date': past.started_at.astimezone(zone).date().isoformat(),
                          'duration_seconds': past.duration_seconds, 'is_indoor': past.is_indoor,
                          **({'has_strava': bool(past.strava_id)} if same_route else {})}
                         for past in rides.order_by('-started_at', '-pk')[:PAST_RIDE_LIMIT]])

    @action(detail=True, methods=['post'], url_path='timeline')
    def timeline(self, request, pk=None):
        ride = self.get_object()
        if not ride.athlete.has_health_consent:
            return Response({'detail': 'Turn on training data consent in My profile before loading ride timelines.'}, status=403)
        if ride.sport_type not in RIDE_SPORTS | {'EBikeRide'}:
            raise ValidationError({'detail': 'Choose a cycling activity.'})
        if request.data.get('source') == 'strava':
            if not ride.strava_id:  # A Strava ride, or an uploaded FIT ride linked to one.
                raise ValidationError({'detail': 'Choose an imported Strava ride.'})
            data = None
        else:
            data = fit_data(request, ride)
        return timeline_response(ride, data, request.data.get('workout_start_seconds'))

    @action(detail=True, methods=['post'], url_path='interval-analysis')
    def interval_analysis(self, request, pk=None):
        ride = self.get_object()
        if not ride.athlete.has_health_consent:
            return Response({'detail': 'Turn on consent for training and heart-rate data in Profile before analyzing rides.'}, status=403)
        workout = ride.planned_workouts.filter(athlete_id=ride.athlete_id, is_draft=False).order_by('pk').first()
        if workout is None:
            raise ValidationError({'detail': 'Link a cycling workout to the ride first.'})
        try:
            if request.data.get('source') == 'strava':
                if not ride.strava_id:  # A Strava ride, or an uploaded FIT ride linked to one.
                    raise ValidationError({'detail': 'Choose an imported Strava ride.'})
                intervals = compare_strava(ride, workout)
            else:
                intervals = compare_fit(ride, workout, fit_data(request, ride))
        except (FitImportError, IntervalAnalysisError) as exc:
            return Response({'detail': str(exc)}, status=422)
        except StravaStreamError as exc:
            return Response({'detail': str(exc)}, status=exc.status_code)
        return Response({'workout_id': workout.pk, 'intervals': intervals})

    @action(detail=True, methods=['post'], url_path='best-efforts')
    def best_efforts(self, request, pk=None):
        ride = self.get_object()
        if not ride.athlete.has_health_consent:
            return Response({'detail': 'Turn on training data consent in My profile first.'}, status=403)
        if ride.sport_type not in RIDE_SPORTS | {'EBikeRide'} or ride.source != 'strava' or not ride.strava_id:
            raise ValidationError({'detail': 'Choose an imported Strava cycling activity.'})
        # Efforts saved before durability existed are analysed again, but kept until a
        # new analysis succeeds, so a ride Strava no longer serves keeps its records.
        previous = ride.best_efforts
        if (previous or {}).get('sensor_refresh_pending'):
            response = timeline_response(ride)
            if response.status_code != 200:
                return response
            ride.refresh_from_db(fields=['best_efforts'])
            return Response(_effort_result(ride.best_efforts))
        if previous is not None and not lacks_durability(previous):
            return Response(_effort_result(previous))

        grant = ride.athlete.strava_refresh_token
        consent_at = ride.athlete.health_data_consent_at   # the consent the streams are fetched under
        try:
            streams = get_activity_streams(ride.athlete, ride.strava_id, keys=STREAM_KEYS)
            ftp, model = ride_thresholds(ride.athlete, ride.started_at)
            efforts = strava_efforts(streams, zone_ftp=ftp, hr_zones=heart_rate_zones(ride.athlete, ride.started_at),
                                     power_model=model)
            # Its zone records are current, so the backfill's zone refresh never fetches it again.
            efforts[ZONES_REFRESHED] = True
        except StravaStreamError as exc:
            if previous is not None and exc.denied:
                # Kept, and left out of the queue until the rider reconnects Strava.
                efforts = {**previous, DURABILITY_DENIED: True}
            elif previous is not None and not exc.unavailable:
                # Kept and retried later; the status (such as a rate limit) tells the caller to stop.
                return Response({'detail': str(exc)}, status=exc.status_code)
            elif previous is not None:
                efforts = {}
            elif exc.unavailable:
                efforts = UNAVAILABLE
            elif exc.denied:
                efforts = DENIED
            else:
                return Response({'detail': str(exc)}, status=exc.status_code)
        except ValueError:
            # A ride without a usable time stream cannot produce continuous efforts.
            efforts = {}
        denied = efforts == DENIED or bool(efforts.get(DURABILITY_DENIED))
        analysed = efforts if efforts.get('power') and not denied else None
        if previous is not None and not denied:
            # Add the new analysis to the saved records, or, when the ride's samples are gone or
            # have no power, mark it so it isn't queued again. Saved records are never dropped.
            # A heart-rate zone record is kept either way: it doesn't depend on power.
            heart = {'heart_rate_zones': efforts['heart_rate_zones']} if efforts.get('heart_rate_zones') else {}
            efforts = merge_efforts(previous, efforts) if efforts.get('power') else {**previous, NO_DURABILITY: True, **heart}

        with transaction.atomic():
            athlete = Athlete.objects.select_for_update().filter(pk=ride.athlete_id).first()
            if athlete is None:
                raise NotFound('This ride has been removed.')
            if not athlete.has_health_consent or athlete.health_data_consent_at != consent_at:
                # Withdrawn, or withdrawn and given again, while Strava answered: the data was fetched
                # under the old consent, so none of it is kept.
                return Response({'detail': 'Training data consent is required to save best efforts.'}, status=403)
            if denied and athlete.strava_refresh_token != grant:
                # Strava was reconnected during the request; the new grant may share this ride.
                return Response(_effort_result(efforts))
            match = athlete.activities.filter(pk=ride.pk, source='strava', strava_id=ride.strava_id)
            if previous is not None:
                # The athlete row is locked, so this read and update can't interleave with another analysis.
                if not match.exists():
                    raise NotFound('This ride has been removed.')
                current = match.values_list('best_efforts', flat=True).first()
                if current is None or current == previous:
                    match.update(best_efforts=efforts)
                elif analysed and isinstance(current, dict) and 'after_kj' not in current:
                    # Another request saved first without durability (such as the no-power marker);
                    # this successful analysis still applies on top of what it saved.
                    efforts = merge_efforts(current, analysed)
                    match.update(best_efforts=efforts)
                else:
                    efforts = current
            elif not match.filter(best_efforts__isnull=True).update(best_efforts=efforts):
                cached = match.values_list('best_efforts', flat=True).first()
                if cached is None:
                    raise NotFound('This ride has been removed.')
                efforts = cached
        return Response(_effort_result(efforts))

    @action(detail=True, methods=['put'], url_path='feel')
    def feel(self, request, pk=None):
        """The rider records how hard the session felt (RPE 1-10) and a comment for the coach."""
        ride = self.get_object()
        if not isinstance(request.data, dict):
            return Response({'detail': 'Send RPE and comment as an object.'}, status=400)
        unknown = sorted(set(request.data) - set(SessionFeelInput().fields))
        if unknown:
            return Response({'detail': f"Unknown field: {', '.join(unknown)}."}, status=400)
        feel = SessionFeelInput(data=request.data)
        feel.is_valid(raise_exception=True)
        ride.rpe = feel.validated_data['rpe']
        ride.rider_comment = feel.validated_data['comment']
        ride.save(update_fields=['rpe', 'rider_comment'])
        return Response({'rpe': ride.rpe, 'rider_comment': ride.rider_comment})

    @action(detail=True, methods=['put'], url_path='carbs')
    def carbs(self, request, pk=None):
        """The rider records the carbohydrate they took on a ride, or clears it with null."""
        ride = self.get_object()
        if ride.sport_type not in RIDE_SPORTS | {'EBikeRide'}:
            return Response({'detail': 'Carbohydrate is logged on rides only.'}, status=400)
        if not isinstance(request.data, dict) or set(request.data) != {'carbs_g'}:
            return Response({'detail': 'Send carbs_g in grams, or null to clear it.'}, status=400)
        entry = RideCarbsInput(data=request.data)
        entry.is_valid(raise_exception=True)
        carbs_g = entry.validated_data['carbs_g']
        # A short ride without a planned target takes no new log; clearing an old one always works.
        if carbs_g is not None and ride_fueling(ride, logged=carbs_g) is None:
            return Response({'detail': 'Carbohydrate is logged on rides of an hour or more, or with a planned target.'},
                            status=400)
        ride.carbs_g = carbs_g
        ride.save(update_fields=['carbs_g'])
        # Null once a cleared ride no longer takes a log, as when the ride is read.
        return JsonResponse(ride_fueling(ride), safe=False)

    @action(detail=True, methods=['put'], url_path='race')
    def race(self, request, pk=None):
        """The rider says whether a ride was a race. Strava says it for the rides imported from there, and each sync
        would overwrite the rider's answer, so those are refused. Unmarking a race clears its race type."""
        ride = self.get_object()
        if ride.sport_type not in RIDE_SPORTS | {'EBikeRide'}:
            return Response({'detail': 'Only rides can be marked as a race.'}, status=400)
        if not isinstance(request.data, dict) or set(request.data) != {'is_race'} \
                or not isinstance(request.data['is_race'], bool):
            return Response({'detail': 'Send is_race as true or false.'}, status=400)
        is_race = request.data['is_race']
        # Only what changes is written, so marking a race can't undo a race type saved at the same moment. The source is
        # checked as it saves, so a sync that has just replaced a Wahoo ride isn't overwritten.
        if not Activity.objects.filter(pk=ride.pk).exclude(source='strava').update(
                is_race=is_race, **({} if is_race else {'race_type': ''})):
            return Response({'detail': 'This ride came from Strava. Mark it as a race there and it updates here.'},
                            status=400)
        ride = self.get_object()
        return Response({'is_race': ride.is_race, 'race_type': ride.race_type,
                         'race_type_suggestion': suggested_race_type(ride)})

    @action(detail=True, methods=['put'], url_path='race-type')
    def race_type(self, request, pk=None):
        """The rider sets the kind of race a ride marked as a race was, or clears it with an empty string."""
        ride = self.get_object()
        if not ride.is_race:
            return Response({'detail': 'Only a ride marked as a race takes a race type.'}, status=400)
        if not isinstance(request.data, dict) or set(request.data) != {'race_type'} \
                or request.data['race_type'] not in ('', *RACE_TYPE_KEYS):
            return Response({'detail': f"Send race_type: one of {', '.join(RACE_TYPE_KEYS)}, or '' to clear it."},
                            status=400)
        # Checked again as it saves: the ride may have been unmarked meanwhile.
        if not Activity.objects.filter(pk=ride.pk, is_race=True).update(race_type=request.data['race_type']):
            return Response({'detail': 'Only a ride marked as a race takes a race type.'}, status=400)
        ride.race_type = request.data['race_type']
        return Response({'race_type': ride.race_type, 'race_type_suggestion': suggested_race_type(ride)})

    @action(detail=True, methods=['post'], url_path='replies')
    def replies(self, request, pk=None):
        """The athlete replies in one active coach's thread on this ride."""
        from training.views.coach import _feedback_body, feedback_json
        coach_id = request.data.get('coach_id') if isinstance(request.data, dict) else None
        if type(coach_id) is not int:
            return Response({'detail': 'Say which coach the reply is for.'}, status=400)
        body, error = _feedback_body(request)
        if error:
            return error
        athlete = current_athlete(request)
        with transaction.atomic():
            # Link first, then ride, as coach feedback does: locked, so revoking the coach
            # can't land between this check and the reply.
            link = CoachAthlete.objects.select_for_update().filter(coach_id=coach_id, athlete=athlete, status='active') \
                .select_related('coach').first()
            if not link:
                return Response({'detail': 'You can reply only to a coach you have now.'}, status=404)
            ride = self.get_queryset().select_for_update().filter(pk=pk, sport_type__in=RIDE_SPORTS).first()
            if not ride:
                raise NotFound('Ride not found.')
            note = RideFeedback.objects.create(activity=ride, coach=link.coach, from_rider=True, body=body)
        return Response(feedback_json(note), status=201)

    @action(detail=True, methods=['delete'], url_path=r'replies/(?P<reply_id>[0-9]+)')
    def reply_detail(self, request, pk=None, reply_id=None):
        """The athlete deletes one of their own replies (never a coach's note)."""
        deleted, _ = RideFeedback.objects.filter(pk=reply_id, activity_id=pk, from_rider=True,
                                                 activity__athlete__user=request.user).delete()
        if not deleted:
            raise NotFound('Reply not found.')
        return Response(status=204)

    @action(detail=True, methods=['put'], url_path='workout-match')
    @transaction.atomic
    def workout_match(self, request, pk=None):
        match = RideWorkoutMatchInput(data=request.data)
        match.is_valid(raise_exception=True)
        workout_id = match.validated_data['workout_id']
        athlete = current_athlete(request)
        # Automatic matching and device operations take the same athlete lock.
        Athlete.objects.select_for_update().get(pk=athlete.pk)
        ride = self.get_object()
        if ride.sport_type not in RIDE_SPORTS:
            raise ValidationError({'detail': 'Choose a cycling activity.'})
        workouts = Workout.objects.select_for_update().filter(athlete=athlete, is_draft=False)
        target = None
        if workout_id is not None:
            target = workouts.exclude(workout_type__in=NO_DEVICE_WORKOUT_TYPES).filter(pk=workout_id).first()
            if target is None:
                raise NotFound('Cycling workout not found.')
            if target.completed_activity_id not in (None, ride.pk):
                raise ValidationError({'detail': 'This workout is already linked to another ride.'})

        previous = workouts.filter(completed_activity=ride).exclude(pk=workout_id)
        changed = list(previous)
        for workout in changed:
            workout.completed_activity = None
            workout.status = 'completed' if workout.completion_confirmed else 'planned'
            workout.save(update_fields=['completed_activity', 'status'])
        if target is not None:
            target.completed_activity = ride
            target.status = 'completed'
            target.save(update_fields=['completed_activity', 'status'])
            changed.append(target)
        if not ride.workout_match_manual:
            ride.workout_match_manual = True
            ride.save(update_fields=['workout_match_manual'])
        if target is not None:
            # The new workout's time in target, without waiting for the ride page to be opened.
            transaction.on_commit(lambda: refresh_after_match(ride))
        return Response(WorkoutSerializer(changed, many=True).data)


class WorkoutViewSet(OwnedViewSet):
    # The ride and athlete come with each workout: its compliance colour reads both.
    queryset=Workout.objects.select_related('completed_activity', 'athlete').order_by('scheduled_date')
    serializer_class=WorkoutSerializer

    def get_queryset(self):
        # A coach's draft plan stays invisible to the athlete until published.
        return super().get_queryset().filter(is_draft=False)

    @action(detail=True, methods=['post'], url_path='save-to-library')
    @transaction.atomic
    def save_to_library(self, request, pk=None):
        # Locked before the workout is read, so a withdrawal at the same moment can't leave its old figures here.
        athlete = Athlete.objects.select_for_update().get(pk=current_athlete(request).pk)
        workout = self.get_object()
        normalized = normalize(
            name=workout.name,
            workout_type=workout.workout_type,
            notes=workout.notes,
            structure=workout.structure,
        )
        fields = apply_structure_summary({
            'name': workout.name,
            'workout_type': workout.workout_type,
            'duration_minutes': workout.duration_minutes,
            'target_intensity': workout.target_intensity,
            'notes': workout.notes,
            'structure': structure_of(normalized),
        })
        saved = SavedWorkout.objects.create(athlete=athlete, from_plan=written_by_plan(workout), **fields)
        return Response(SavedWorkoutSerializer(saved).data, status=201)

    def perform_create(self, serializer):
        athlete = current_athlete(self.request)
        with transaction.atomic():
            # Athlete row first, like every calendar change, so a coach publishing
            # a plan to this athlete sees the calendar either before or after this.
            athlete = Athlete.objects.select_for_update().filter(pk=athlete.pk).first() or athlete
            serializer.save(athlete=athlete, **on_create(athlete, serializer.validated_data, self.request.data),
                            completion_confirmed=serializer.validated_data.get('status') == 'completed')

    def perform_update(self, serializer):
        extra = {}
        if 'status' in serializer.validated_data:
            extra['completion_confirmed'] = serializer.validated_data['status'] == 'completed'
        with transaction.atomic():
            # Athlete row, then the workout: the order Garmin, Wahoo and coach plan
            # publishing lock in. The edit is applied to the freshly locked row, so it
            # can't write a stale copy of other fields (another edit's date, a send's Garmin ids).
            athlete = Athlete.objects.select_for_update().filter(pk=serializer.instance.athlete_id).first()
            locked = Workout.objects.select_for_update().filter(pk=serializer.instance.pk).first()
            if locked is None:
                raise NotFound('Workout not found')   # deleted while this edit was on its way
            before = garmin_service.garmin_snapshot(locked)
            serializer.instance = locked
            extra.update(on_edit(athlete, locked, serializer.validated_data, self.request.data))
            workout = serializer.save(athlete=athlete, **extra)
            if garmin_service.garmin_snapshot(workout) != before:
                garmin_service.mark_needs_sync(workout.pk)   # same transaction as the edit
        try:
            workout.refresh_from_db(fields=garmin_service.GARMIN_FIELDS)
        except Workout.DoesNotExist:
            raise NotFound('Workout not found')   # deleted right after this edit
        # A copy on Garmin is replaced (or removed) when it's marked as needing it,
        # by this edit or by an earlier one whose sync didn't finish.
        self.garmin_sync = garmin_service.sync_change(workout) if workout.garmin_out_of_date else 'unchanged'

    def update(self, request, *args, **kwargs):
        response = super().update(request, *args, **kwargs)
        response.data['garmin_sync'] = getattr(self, 'garmin_sync', 'unchanged')
        return response

    def destroy(self, request, *args, **kwargs):
        # 200 with what happened on Garmin, so the calendar can say so truthfully.
        # The calendar tells the rider if Wahoo had to be disconnected.
        outcome = device_removal.delete_workout(self.get_object(), disconnect_if_refused=True)
        if outcome is None:
            raise NotFound('Workout not found')
        garmin_sync, wahoo_sync = outcome
        return Response({'garmin_sync': garmin_sync, 'wahoo_sync': wahoo_sync})


@api_view(['GET'])
def dashboard(request):
    athlete = current_athlete(request)

    with transaction.atomic():
        # Worked out and saved under the athlete row's lock and from that row, so a slow request can't save older numbers,
        # or ones counted in an earlier time zone, over newer ones.
        athlete = Athlete.objects.select_for_update().filter(pk=athlete.pk).first() or athlete
        today = athlete_today(athlete)   # read once, so a request over midnight can't save one day's numbers under the next
        pmc = compute_pmc_for_athlete(athlete, end_date=today)
        metrics = {key: pmc[key] for key in ('acute_load', 'chronic_load', 'form', 'readiness')}
        if athlete.timezone:
            # Worked out again on every visit, so a day's row never keeps numbers from before a ride was added or removed.
            state, _ = DailyState.objects.update_or_create(athlete=athlete, date=today, defaults=metrics)
        else:
            # Which day it is for the rider isn't known yet, so nothing is saved under a day that may be wrong.
            state = DailyState(athlete=athlete, date=today, **metrics)
    has_load = pmc['has_load']   # from the same rides as the numbers, so the two can't disagree
    rec = recommendation(state, athlete, has_load=has_load)

    upcoming_fields = [field.attname for field in Workout._meta.concrete_fields if field.name != 'race_pacing_snapshot']
    upcoming = list(Workout.objects.filter(athlete=athlete, is_draft=False).order_by('scheduled_date')[:7]
                    .values(*upcoming_fields))
    announcements=EventSerializer(matched_announcements_for(athlete), many=True, context={'athlete': athlete}).data
    # With the request, so that a workout written on the page can say which consent it was written under (on_create).
    return Response({'athlete':AthleteSerializer(athlete, context={'request': request}).data,'state':{**DailyStateSerializer(state).data,'has_load':has_load},'recommendation':rec,'upcoming':upcoming,'announcements':announcements})

FIT_UPLOAD_MAX_BYTES=10*1024*1024
HEALTH_CONSENT_REQUIRED={'detail': 'Turn on consent for training and heart-rate data in Profile before connecting Strava.'}


def fit_data(request, ride):
    """The FIT recording to analyse: the file sent with the request, else the one the rider kept for this ride."""
    if not request.FILES.get('file'):
        kept = saved_recordings.data_for(ride)
        if kept is not None:
            return kept
    return checked_fit_file(request).read()


def checked_fit_file(request):
    fit_file = request.FILES.get('file')
    if not fit_file:
        raise ValidationError({'detail': 'Attach a .FIT file as file.'})
    if not fit_file.name.lower().endswith('.fit'):
        raise ValidationError({'detail': 'Only .FIT files are accepted.'})
    if fit_file.size > FIT_UPLOAD_MAX_BYTES:
        raise ValidationError({'detail': 'That file is larger than 10 MB.'})
    return fit_file


@api_view(['POST'])
def upload_fit(request):
    f = checked_fit_file(request)
    athlete=current_athlete(request)
    if not athlete.has_health_consent:
        return Response({'detail':'Turn on consent for training and heart-rate data in Profile before importing rides.'},status=403)
    try:
        force=str(request.data.get('force','')).lower() in ('1','true')
        data=f.read()
        activity,outcome=import_activity(athlete,data,f.name,force=force)
    except ConsentRequired as e:
        return Response({'detail':str(e)},status=403)
    except FitImportError as e:
        return Response({'detail':str(e)},status=422)
    # keep_file: the rider asked to keep the original file with the ride (not with a probable duplicate it matched).
    kept = {}
    if str(request.data.get('keep_file','')).lower() in ('1','true') and outcome in ('imported','same_file'):
        try:
            saved_recordings.keep(activity,data,f.name)
            kept = {'saved_recording':saved_recordings.summary(activity)}
        except saved_recordings.RecordingError as e:
            kept = {'keep_error':str(e)}   # the ride is imported; only the copy wasn't kept
    if outcome=='imported':
        # Found from the uploaded file itself, so a ride whose file isn't kept still gets its climbs.
        scan_imported_ride(activity,data)
        return Response({'status':'imported','activity':ActivitySerializer(activity).data,**kept},status=201)
    # reason: 'same_file' can't be overridden; 'probable' can be, with force.
    return Response({'status':'duplicate','reason':outcome,'activity':ActivitySerializer(activity).data,**kept},status=200)

def _strava_history_record(athlete):
    record = athlete.strava_history
    return record if record and record.get('strava_id') == athlete.strava_athlete_id else None


def _strava_history_checkpoint(athlete):
    # An import still in progress. A finished one is kept only to answer late requests.
    record = _strava_history_record(athlete)
    return None if record is None or record.get('done') else record


def _next_history_checkpoint(checkpoint, starts, new):
    seen = set(checkpoint['boundary_ids'])
    oldest = min(starts.values())
    progress = {
        'scanned': checkpoint['scanned'] + sum(ride not in seen for ride in starts),
        'imported': checkpoint['imported'] + new,
    }
    if oldest + 1 < checkpoint['before']:
        # Resume one second after the oldest start so rides sharing it are read again, not skipped.
        boundary = [ride for ride, start in starts.items() if start == oldest]
        return {**checkpoint, **progress, 'before': oldest + 1, 'page': 1, 'boundary_ids': boundary}
    # Every ride on the page shares the last second before the cursor: page through
    # that second before moving past it.
    return {**checkpoint, **progress, 'page': checkpoint.get('page', 1) + 1,
            'boundary_ids': sorted(seen | set(starts))}


@api_view(['GET'])
def strava_status(request):
    athlete = current_athlete(request)
    if not athlete:
        return Response({'connected': False, 'message': 'No athlete found.'})
    connected = bool(athlete.strava_access_token)
    return Response({
        'connected': connected,
        'history_pending': connected and _strava_history_checkpoint(athlete) is not None,
        'athlete_id': athlete.id,
        'strava_athlete_id': athlete.strava_athlete_id,
        'token_expires_at': athlete.strava_token_expires_at,
    })

@api_view(['GET'])
def strava_connect(request):
    athlete = current_athlete(request)
    if not athlete.has_health_consent:
        return Response(HEALTH_CONSENT_REQUIRED, status=403)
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
            or not state_matches(state, pending['state'])):
        return Response({'detail': 'Invalid or expired Strava authorization. Please connect again.'}, status=400)
    if request.query_params.get('error'):
        return HttpResponseRedirect(settings.FRONTEND_URL + '/activities?strava=cancelled')
    code = request.query_params.get('code')
    if not code:
        return Response({'detail': 'Authorization code missing.'}, status=400)
    athlete = current_athlete(request)
    if not athlete.has_health_consent:
        return Response(HEALTH_CONSENT_REQUIRED, status=403)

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
        # Only the connection: a history page saved meanwhile keeps its progress.
        athlete.save(update_fields=['strava_athlete_id', 'strava_access_token', 'strava_refresh_token',
                                    'strava_token_expires_at'])
        # The new grant may share rides Strava refused before, so queue them again.
        athlete.activities.filter(best_efforts=DENIED).update(best_efforts=None)
        athlete.activities.filter(climbs_denied=True).update(climbs_denied=False)
        with transaction.atomic():
            # The backfill saves under the same athlete lock, so its results can't be overwritten here.
            Athlete.objects.select_for_update().filter(pk=athlete.pk).first()
            for ride_id, efforts in athlete.activities.filter(
                    best_efforts__has_any_keys=[DURABILITY_DENIED, ZONES_DENIED]).values_list('pk', 'best_efforts'):
                efforts.pop(DURABILITY_DENIED, None)
                efforts.pop(ZONES_DENIED, None)
                athlete.activities.filter(pk=ride_id).update(best_efforts=efforts)

        # Trigger initial sync
        sync_result = sync_athlete_activities(athlete)

        # Redirect to frontend dashboard if code came via GET query params
        if request.GET.get('code'):
            return HttpResponseRedirect(settings.FRONTEND_URL + '/activities?strava=connected')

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
    if not athlete.has_health_consent:
        return Response(HEALTH_CONSENT_REQUIRED, status=403)

    result = sync_athlete_activities(athlete)
    if result.get('status') == 'error':
        return Response({'detail': result['message']}, status=result.get('status_code', 409))
    return Response(result)

@api_view(['POST'])
def strava_history(request):
    athlete = current_athlete(request)
    if not athlete.strava_access_token:
        return Response({'detail': 'Connect Strava before importing history.'}, status=409)
    if not athlete.has_health_consent:
        return Response(HEALTH_CONSENT_REQUIRED, status=403)
    started_from = _strava_history_checkpoint(athlete)
    if started_from is None and request.data.get('resume') is True:
        # Nothing left to resume: another tab finished the import. Report it rather than start over.
        finished = _strava_history_record(athlete) or {'scanned': 0, 'imported': 0}
        return Response({'done': True, 'scanned': finished['scanned'], 'imported': finished['imported']})
    checkpoint = started_from or {
        'strava_id': athlete.strava_athlete_id, 'before': int(time.time()) + 1, 'page': 1,
        'boundary_ids': [], 'scanned': 0, 'imported': 0,
    }
    try:
        activities, starts = fetch_history_page(athlete, checkpoint['before'], checkpoint.get('page', 1))
        # Rides and progress are saved together, so another tab or a disconnect
        # can't separate a page's rides from the checkpoint that counts them.
        with transaction.atomic():
            locked = Athlete.objects.select_for_update().get(pk=athlete.pk)
            current = _strava_history_checkpoint(locked)
            if current != started_from:
                # Another tab moved the import on while this page loaded; its progress stands.
                progress = current or checkpoint
                return Response({'done': current is None, 'scanned': progress['scanned'], 'imported': progress['imported']})
            # The athlete as fetched: the saver refuses the page if the Strava account changed since.
            result = save_history_page(athlete, activities)
            done = not starts
            if done:
                checkpoint = {**checkpoint, 'imported': checkpoint['imported'] + result['new']}
            else:
                checkpoint = _next_history_checkpoint(checkpoint, starts, result['new'])
            locked.strava_history = {**checkpoint, 'done': True} if done else checkpoint
            locked.save(update_fields=['strava_history'])
    except StravaHistoryError as exc:
        return Response({'detail': str(exc)}, status=exc.status_code)

    return Response({'done': done, 'scanned': checkpoint['scanned'], 'imported': checkpoint['imported']})


@api_view(['POST'])
def strava_disconnect(request):
    # Revokes the grant on Strava's side too, and removes imported Strava data.
    athlete = current_athlete(request)
    deauthorize(athlete)
    purge_strava_data(athlete)
    return Response({'status': 'disconnected'})

def day_text(day):
    """A date as the app writes it, e.g. 'Dec 6, 2026' (frontend utils/calendarDates.ts:formatDay)."""
    return f'{day:%b} {day.day}, {day.year}'


@api_view(['GET'])
def performance_metrics(request):
    athlete = current_athlete(request)
    ride_type = request.query_params.get('ride_type', 'all')
    if ride_type not in RIDE_TYPES:
        return Response({'detail': 'Unknown ride type.'}, status=400)

    today_date = athlete_today(athlete)
    # Form now and COMPARISON_DAYS ago, from one pass over the rider's history.
    compared_day = today_date - timedelta(days=COMPARISON_DAYS)
    pmc = compute_pmc_for_athlete(athlete, end_date=today_date, also_on=(compared_day,))

    confirmed = athlete.performance_data_confirmed
    w_kg = round(athlete.ftp / athlete.weight_kg, 2) if confirmed and athlete.weight_kg > 0 else None
    ftp = athlete.ftp

    power_zones = power_zone_limits(ftp) if confirmed else []

    now = django_timezone.now()
    profile = power_profile(athlete, now, ride_type)
    zone = athlete_zone(athlete)
    activities = cycling_rides(athlete, ride_type).filter(started_at__lte=now)

    # Efficiency factor (NP / HR) only from rides with both normalized power and heart rate,
    # so the two averages describe the same rides.
    paired = [(a.normalized_power, a.avg_hr) for a in activities if a.avg_hr and a.normalized_power]
    hr_vs_power = {'efficiency_factor': None, 'avg_hr': None, 'avg_np': None, 'rides': len(paired)}
    if paired:
        mean_np = sum(p for p, _ in paired) / len(paired)
        mean_hr = sum(h for _, h in paired) / len(paired)
        hr_vs_power.update(efficiency_factor=round(mean_np / mean_hr, 2), avg_hr=round(mean_hr, 1),
                           avg_np=round(mean_np, 1))

    avg_cadence_vals = [a.avg_cadence for a in activities if a.avg_cadence]
    mean_cadence = round(sum(avg_cadence_vals) / len(avg_cadence_vals), 1) if avg_cadence_vals else None

    peak_performances = [
        {'title': f"Peak {peak['duration']} {peak['label']}", 'value': f"{peak['watts']} W",
         'sub': f"{peak['w_kg']} W/kg" if peak['w_kg'] else peak['ride'],
         'detail': f"{peak['ride']} · {day_text(datetime.fromisoformat(peak['date']))}", 'tag': 'All-Time Best'}
        for peak in profile['peaks']
    ]
    best_np_act = activities.filter(normalized_power__gt=0).order_by('-normalized_power').first()
    best_tss_act = activities.filter(training_load__gt=0).order_by('-training_load').first()
    longest_dist_act = activities.filter(distance_km__gt=0).order_by('-distance_km').first()
    if best_np_act:
        peak_performances.append({'title': 'Highest NP Activity', 'value': f"{int(best_np_act.normalized_power)} W",
                                  'sub': best_np_act.name, 'detail': day_text(best_np_act.started_at.astimezone(zone)),
                                  'tag': 'Ride Record'})
    if best_tss_act:
        peak_performances.append({'title': 'Max Training Load', 'value': f"{round(best_tss_act.training_load)} TSS",
                                  'sub': best_tss_act.name, 'detail': day_text(best_tss_act.started_at.astimezone(zone)),
                                  'tag': 'Highest Load'})
    if longest_dist_act:
        peak_performances.append({'title': 'Longest Ride', 'value': f"{longest_dist_act.distance_km} km",
                                  'sub': longest_dist_act.name,
                                  'detail': day_text(longest_dist_act.started_at.astimezone(zone)), 'tag': 'Max Distance'})

    return Response({
        'athlete': AthleteSerializer(athlete).data,
        'progression': training_progress(athlete, today_date, now),
        'w_kg': w_kg,
        'power_curve': profile['curve'],
        'power_curve_window_days': profile['window_days'],
        'power_curve_rides': {'in_window': profile['rides_in_window'], 'with_power': profile['rides_with_power']},
        'durability': profile['durability'],
        'durability_trend': profile['durability_trend'],
        'durability_retention': profile['durability_retention'],
        'fueling_fade': fueling_fade(athlete, now, ride_type),
        'power_zones': power_zones,
        'peak_performances': peak_performances,
        'training_load': {
            'ctl': pmc['chronic_load'],
            'atl': pmc['acute_load'],
            'tsb': pmc['form'],
        },
        'hr_vs_power': hr_vs_power,
        'cadence': {'avg_rpm': mean_cadence, 'rides': len(avg_cadence_vals)},
        'period_comparison': period_comparison(athlete, now, pmc['form'], pmc['form_on'][compared_day.isoformat()], ride_type),
    })

WEBHOOK_SYNC_COOLDOWN_SECONDS=60


# Unsigned webhook events are checked with Strava, so the checks are bounded: one per
# rider (or ride) a minute, and a ceiling for the whole app, as Strava's quota is shared.
WEBHOOK_CHECKS_PER_MINUTE = 60


def _strava_check_allowed(key):
    if not cache.add(key, 1, WEBHOOK_SYNC_COOLDOWN_SECONDS):
        return False
    window = f'strava-webhook-checks:{int(time.time() // 60)}'
    cache.add(window, 0, 120)
    try:
        used = cache.incr(window)
    except ValueError:  # the window expired between add and incr
        cache.add(window, 1, 120)
        used = 1
    if used > WEBHOOK_CHECKS_PER_MINUTE:
        cache.delete(key)  # not checked, so Strava's retry may be
        return False
    return True


@api_view(['GET', 'POST'])
@permission_classes([AllowAny])
def strava_webhook(request):
    if request.method == 'GET':
        mode = request.GET.get('hub.mode')
        token = request.GET.get('hub.verify_token') or ''
        challenge = request.GET.get('hub.challenge')

        verify_token = settings.STRAVA_WEBHOOK_VERIFY_TOKEN
        if mode == 'subscribe' and verify_token and secrets.compare_digest(token, verify_token):
            return Response({'hub.challenge': challenge})
        return Response({'detail': 'Invalid verify token'}, status=403)

    # Strava doesn't sign events, so they're treated only as hints: the event
    # must name our subscription and a linked athlete, and anything fetched
    # comes from Strava's API with that athlete's own token.
    event = request.data if isinstance(request.data, dict) else {}
    expected = settings.STRAVA_WEBHOOK_SUBSCRIPTION_ID
    # Until the id is set there is nothing to check an event against, so a deployed backend reads none of them.
    accepted = str(event.get('subscription_id')) == expected if expected else settings.DEBUG
    if not accepted:
        return Response({'status': 'ignored'}, status=200)
    athlete = Athlete.objects.filter(strava_athlete_id=event.get('owner_id')).first() if event.get('owner_id') else None
    if not athlete:
        return Response({'status': 'ignored'}, status=200)

    object_type = event.get('object_type')
    aspect_type = event.get('aspect_type')
    updates = event.get('updates') if isinstance(event.get('updates'), dict) else {}
    if object_type == 'athlete' and str(updates.get('authorized')).lower() == 'false':
        # The athlete revoked access on Strava. Purged only once Strava confirms it, as a
        # forged event naming a public athlete id must not wipe someone's rides.
        if not _strava_check_allowed(f'strava-grant-check:{athlete.pk}'):
            return Response({'status': 'retry'}, status=503)
        checked = {}
        revoked = strava_grant_revoked(athlete, checked)
        if revoked is None:
            cache.delete(f'strava-grant-check:{athlete.pk}')
            return Response({'status': 'retry'}, status=503)  # Strava delivers the event again.
        if revoked:
            with transaction.atomic():
                locked = Athlete.objects.select_for_update().get(pk=athlete.pk)
                # A rider who reconnected while Strava was asked keeps the new connection.
                if locked.strava_refresh_token == checked.get('grant'):
                    purge_strava_data(locked)
    elif object_type == 'activity' and aspect_type == 'delete':
        try:
            object_id = int(event.get('object_id'))
        except (TypeError, ValueError):
            return Response({'status': 'ignored'}, status=200)
        # Strava is asked only about a ride the app holds, and each ride at most once a minute,
        # so unsigned events can't spend the app's shared Strava quota.
        if not athlete.activities.filter(strava_id=object_id).exists():
            return Response({'status': 'ignored'}, status=200)
        check_key = f'strava-delete-check:{athlete.pk}:{object_id}'
        if not _strava_check_allowed(check_key):
            return Response({'status': 'retry'}, status=503)
        gone = strava_activity_gone(athlete, object_id)
        if gone is None:
            cache.delete(check_key)  # Strava couldn't answer, so its retry gets a real check.
            return Response({'status': 'retry'}, status=503)
        if gone:
            athlete.queued_strava_rides.filter(strava_id=object_id).delete()
            athlete.activities.filter(strava_id=object_id, source='strava').delete()
            athlete.activities.filter(strava_id=object_id).exclude(source='strava').update(strava_id=None)
    elif object_type == 'activity' and aspect_type in ('create', 'update') and athlete.has_health_consent:
        # At most one sync per athlete per minute, however many events arrive.
        if cache.add(f'strava-webhook-sync:{athlete.pk}', 1, WEBHOOK_SYNC_COOLDOWN_SECONDS):
            try:
                sync_athlete_activities(athlete)
            except Exception:
                pass
        # Its best efforts and climbs are found by analyse_new_rides, never here: Strava wants a reply at once.
        try:
            object_id = int(event.get('object_id'))
        except (TypeError, ValueError):
            object_id = 0
        if object_id > 0:
            enqueue_ride_analysis(athlete, object_id)
    return Response({'status': 'event processed'}, status=200)

from django.http import HttpResponse, HttpResponseRedirect, JsonResponse


@api_view(['GET'])
def export_workout(request, workout_id):
    workout = own_workout(request, workout_id)
    if not workout:
        return JsonResponse({'detail': 'Workout not found'}, status=404)
    # Not `format`: DRF reserves ?format= for renderer selection and 404s on unknown values.
    fmt = request.GET.get('file', 'fit').lower()
    return export_response(workout, 'erg' if fmt == 'mrc' else fmt)
