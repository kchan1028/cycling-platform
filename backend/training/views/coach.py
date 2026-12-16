"""Endpoints for a coach to manage a roster of athletes, author training plan
templates, and assign those plans onto an athlete's calendar."""
import unicodedata
import uuid
from collections import Counter
from datetime import date, datetime, time, timedelta

from django.db import transaction
from django.db.models import CharField, Q
from django.db.models.functions import Cast
from django.db.models.fields.json import KeyTextTransform
from django.utils import timezone
from django.utils.text import slugify
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.auth import current_athlete, normalize_email
from training.models import Athlete, CoachAthlete, RideFeedback, Workout, WorkoutTemplateGroup, WorkoutTemplateGroupItem
from training.serializers import AthleteSerializer, WorkoutSerializer, visible_to_coach
from training.serializers.coach import WorkoutTemplateGroupInput
from training.serializers.events import EventSerializer
from training.serializers.workout_templates import WorkoutTemplateGroupSerializer
from training.services import account
from training.services.coaching import adjustments
from training.services.coaching.persist import refresh_targets, week_start_for, zones_for
from training.views.training_week import availability_json, pending_ftp_proposal
from training.services.coaching.season_plan import season_plan
from training.services.coaching.types import RIDE_SPORTS
from training.services.season_analysis import rider_zone
from training.services.team_report import team_report

# Activities a coach can open on the ride page: the same cycling rides the
# feedback list and roster show.
RIDE_PAGE_SPORTS = RIDE_SPORTS
from training.services.workout_structure import normalize_plan_item, structure_of
from training.services.challenges import athlete_today
from training.services.check_in_flags import check_in_flags
from training.services.season_analysis import rider_zone

COACH_INVITES_PER_HOUR = 30
RECENT_RIDES = 20
FEEDBACK_MAX_CHARS = 2000


def _coach_or_none(request):
    athlete = current_athlete(request)
    return athlete if athlete.role == 'coach' else None


def _snapshot(workout):
    return {'date': workout.scheduled_date.isoformat(), 'name': workout.name,
            'duration_minutes': workout.duration_minutes, 'structure': workout.structure,
            'workout_type': workout.workout_type, 'target_intensity': workout.target_intensity,
            'notes': workout.notes}


def athlete_changes(workout):
    """How the athlete changed a coach-published workout, in plain words."""
    before = workout.assigned_snapshot
    if not before:
        return []
    now, changes = _snapshot(workout), []
    if now['date'] != before['date']:
        changes.append(f"moved from {date.fromisoformat(before['date']).strftime('%a %-d %b')}")
    if now['name'] != before['name']:
        changes.append(f"renamed from “{before['name']}”")
    if now['duration_minutes'] != before['duration_minutes']:
        changes.append(f"{before['duration_minutes']} → {now['duration_minutes']} min")
    if now['workout_type'] != before.get('workout_type', now['workout_type']):
        changes.append(f"type changed from {before['workout_type']}")
    if now['target_intensity'] != before.get('target_intensity', now['target_intensity']):
        changes.append('intensity changed')
    # Older workouts keep their steps in notes, so a notes edit can be a steps edit.
    if now['structure'] != before['structure'] or now['notes'] != before.get('notes', now['notes']):
        changes.append('steps or notes edited')
    return changes


def _roster_status(workout, today):
    if workout.is_draft:
        return 'draft'
    if workout.completed_activity_id or workout.status == 'completed':
        return 'completed'
    if workout.workout_type == 'Rest':
        return 'rest'
    return 'missed' if workout.scheduled_date < today else 'planned'


@api_view(['GET'])
def coach_roster(request):
    """Each active athlete's week: completed, missed, still planned, and coach
    sessions the athlete changed. ?start=YYYY-MM-DD picks the week (Monday)."""
    coach = _coach_or_none(request)
    if not coach:
        return Response({'detail': 'Only coach accounts can view a roster.'}, status=403)
    today = timezone.localdate()
    try:
        day = date.fromisoformat(request.GET['start']) if request.GET.get('start') else today
    except ValueError:
        return Response({'detail': 'start must be an ISO date (YYYY-MM-DD).'}, status=400)
    start = day - timedelta(days=day.weekday())
    if start > date.max - timedelta(days=6):
        return Response({'detail': 'start must be an ISO date (YYYY-MM-DD).'}, status=400)
    end = start + timedelta(days=6)
    links = CoachAthlete.objects.filter(coach=coach, status='active').select_related('athlete').order_by('athlete__name')
    labels = athlete_labels(coach)
    roster = []
    for link in links:
        athlete = link.athlete
        sessions = []
        # Also coach sessions published for this week that the athlete moved to
        # another week: they count as changed here, not toward adherence.
        published_here = Q(assigned_by=coach, published_date__gte=start.isoformat(), published_date__lte=end.isoformat())
        workouts = athlete.workouts.alias(published_date=Cast(KeyTextTransform('date', 'assigned_snapshot'), CharField())) \
            .filter(Q(scheduled_date__range=(start, end)) | published_here).filter(visible_to(coach)) \
            .select_related('completed_activity') \
            .order_by('scheduled_date', 'id')
        for w in workouts:
            changes = athlete_changes(w) if w.assigned_by_id == coach.id else []
            in_week = start <= w.scheduled_date <= end
            sessions.append({'id': w.id, 'date': w.scheduled_date.isoformat(), 'name': w.name,
                             'workout_type': w.workout_type, 'duration_minutes': w.duration_minutes,
                             'status': _roster_status(w, today) if in_week else 'moved_out',
                             'from_coach': w.assigned_by_id == coach.id, 'changes': changes,
                             # A ride page needs the athlete's consent, so no link without it.
                             'ride_id': w.completed_activity_id if athlete.has_health_consent and w.completed_activity
                             and w.completed_activity.sport_type in RIDE_PAGE_SPORTS else None,
                             # How the athlete said it felt, with their consent, as for the ride page.
                             'feel': _feel(w.completed_activity) if athlete.has_health_consent else None})
        count = lambda status: sum(1 for s in sessions if s['status'] == status)
        roster.append({'athlete': {'id': athlete.id, 'name': athlete.name, 'label': labels.get(athlete.id, athlete.name)},
                       'sessions': sessions,
                       'other_rated': _other_rated(athlete, start, end) if athlete.has_health_consent else [],
                       # Sustained changes in the athlete's daily check-ins (health data: only with their consent).
                       'check_in_flags': check_in_flags(athlete, athlete_today(athlete)) if athlete.has_health_consent else [],
                       # An FTP from a ridden test the athlete sent for approval, beside the FTP the plan uses now.
                       'ftp_proposal': _proposal_row(athlete, coach),
                       'totals': {'completed': count('completed'), 'missed': count('missed'), 'planned': count('planned'),
                                  'drafts': count('draft'), 'changed': sum(1 for s in sessions if s['changes'])}})
    return Response({'week_start': start.isoformat(), 'week_end': end.isoformat(), 'athletes': roster})



TEAM_WEEKS = (1, 12)


@api_view(['GET'])
def coach_team(request):
    """The coach's team side by side: plan compliance over the last ?weeks=N
    (1-12, default 4), the next A race, and, with each athlete's health-data
    consent, ride hours, fitness, fatigue, form and best 20-minute power."""
    coach = _coach_or_none(request)
    if not coach:
        return Response({'detail': 'Only coach accounts can view a team report.'}, status=403)
    try:
        weeks = int(request.GET.get('weeks', 4))
    except ValueError:
        weeks = 0
    if not TEAM_WEEKS[0] <= weeks <= TEAM_WEEKS[1]:
        return Response({'detail': f'weeks must be a whole number from {TEAM_WEEKS[0]} to {TEAM_WEEKS[1]}.'}, status=400)
    return Response({'weeks': weeks, 'athletes': team_report(coach, weeks, athlete_labels(coach))})



def _other_rated(athlete, start, end):
    """Sessions this week the athlete rated that aren't linked to a planned one,
    so a rating on an unplanned ride or gym session still reaches the coach."""
    zone = rider_zone(athlete)
    # Linked to any planned session, in this week or another, it shows there instead.
    rated = athlete.activities.filter(duplicate_of__isnull=True).filter(
        started_at__gte=datetime.combine(start, time.min, zone), started_at__lt=datetime.combine(end + timedelta(days=1), time.min, zone),
        planned_workouts__isnull=True,
    ).filter(Q(rpe__isnull=False) | ~Q(rider_comment='')).order_by('started_at', 'id')
    return [{'id': a.id, 'date': a.started_at.astimezone(zone).date().isoformat(), 'name': a.name, 'sport_type': a.sport_type,
             'ride_id': a.id if a.sport_type in RIDE_PAGE_SPORTS else None, 'feel': _feel(a)} for a in rated]

def _feel(activity):
    if not activity or (activity.rpe is None and not activity.rider_comment):
        return None
    return {'rpe': activity.rpe, 'comment': activity.rider_comment}



def _proposal_row(athlete, coach):
    """The FTP proposal waiting for this coach, beside the FTP the plan uses now; looked up once."""
    proposal = pending_ftp_proposal(athlete, coach)
    return {**proposal, 'current_ftp': zones_for(athlete).ftp} if proposal else None

@api_view(['POST'])
def decide_ftp_proposal(request, athlete_id):
    """The coach approves (the FTP becomes the athlete's plan FTP, and their
    zones follow) or declines an FTP the athlete sent (from a test or typed in).
    `proposal_id` must match the proposal the coach saw, so a newer one isn't approved unseen."""
    coach, athlete, error = _coach_and_athlete(request, athlete_id)
    if error:
        return error
    data = request.data if isinstance(request.data, dict) else {}
    approve, proposal_id = data.get('approve'), data.get('proposal_id')
    if type(approve) is not bool or not isinstance(proposal_id, str):
        return Response({'detail': 'Send approve (true or false) and the proposal_id you saw.'}, status=400)
    with transaction.atomic():
        if not _link_still_active(coach, athlete):
            return Response({'detail': 'You do not coach this athlete.'}, status=404)
        athlete = Athlete.objects.select_for_update().get(pk=athlete.pk)
        # Only a proposal sent to this coach, while they still coach the athlete.
        proposal = pending_ftp_proposal(athlete, coach)
        if not proposal:
            return Response({'detail': 'There is no FTP waiting for your approval.'}, status=404)
        if proposal.get('id') != proposal_id:
            return Response({'detail': 'The athlete sent a different FTP since; reload to see it.'}, status=409)
        fields = ['ftp_proposal']
        if approve:
            athlete.plan_ftp = proposal['watts']
            fields.append('plan_ftp')
        athlete.ftp_proposal = None
        athlete.save(update_fields=fields)
        if approve:
            refresh_targets(athlete)
    return Response({'approved': approve, 'ftp': zones_for(athlete).ftp})

def plan_workout_fields(group, week_start):
    """The workouts a plan places from week_start, as model field values."""
    return [{'scheduled_date': week_start + timedelta(days=item.day_offset), 'name': item.title,
             'workout_type': item.workout_type, 'duration_minutes': item.duration_minutes,
             'target_intensity': item.target_intensity, 'status': 'planned', 'notes': item.notes,
             'structure': structure_of(normalize_plan_item(item))}
            for item in group.items.all()]


def athlete_labels(coach):
    """How this coach's active athletes are shown: the name, or when two share a
    name, the name with the date this coach invited them, which the coach already
    knows and which reveals nothing about the athlete's account. Same-day invites
    get the id too."""
    links = list(CoachAthlete.objects.filter(coach=coach, status='active').select_related('athlete'))
    # Same name whatever the spacing, case or Unicode spelling (é as one character or e + accent).
    key = lambda text: unicodedata.normalize('NFKC', ' '.join(unicodedata.normalize('NFKC', text).split()).casefold())
    shared = Counter(key(link.athlete.name) for link in links)
    labels = {link.athlete_id: link.athlete.name if shared[key(link.athlete.name)] == 1
              else f"{link.athlete.name} (invited {link.created_at.strftime('%-d %b %Y')})" for link in links}
    # Still alike (a name equal to another athlete's label): add the id until none
    # are. Each pass lengthens only the clashing labels, so it always ends.
    while True:
        alike = Counter(key(label) for label in labels.values())
        if all(count == 1 for count in alike.values()):
            return labels
        labels = {athlete_id: label if alike[key(label)] == 1 else f'{label} #{athlete_id}' for athlete_id, label in labels.items()}


def visible_to(coach):
    """Another coach's unpublished drafts are theirs alone: not shown, not touched. Drafts
    from before assigned_by existed have no owner, so any of the athlete's coaches sees them."""
    return Q(is_draft=False) | Q(assigned_by=coach) | Q(assigned_by__isnull=True)


def own_drafts(coach):
    """The drafts this coach may publish or remove: exactly the drafts they can see."""
    return Q(is_draft=True) & visible_to(coach)


def _coached_athlete_or_none(coach, athlete_id):
    # Only an accepted (active) link grants a coach any access to the athlete.
    link = CoachAthlete.objects.filter(coach=coach, athlete_id=athlete_id, status='active').select_related('athlete').first()
    return link.athlete if link else None


@api_view(['GET', 'POST'])
def coached_athletes(request):
    coach = _coach_or_none(request)
    if not coach:
        return Response({'detail': 'Only coach accounts can manage a roster of athletes.'}, status=403)

    if request.method == 'POST':
        identifier = request.data.get('email', request.data.get('username'))
        identifier = identifier.strip() if isinstance(identifier, str) else ''
        if not identifier:
            return Response({'detail': 'Enter the athlete’s email address.'}, status=400)
        # By login email; an exact old-style username still finds an athlete
        # who signed up before email sign-in and hasn't added an email.
        target = (Athlete.objects.filter(user__email__iexact=normalize_email(identifier)).first() if '@' in identifier else None) \
            or Athlete.objects.filter(user__username=identifier).first()
        # One answer for "no account" and "not an athlete", and a cap on
        # lookups, so invites can't be used to probe which emails are registered.
        if account.hit('coach-invite', coach.pk, COACH_INVITES_PER_HOUR, window=3600):
            return Response({'detail': 'Too many invitations. Try again later.'}, status=429)
        if not target or target.role != 'athlete':
            return Response({'detail': 'No athlete account uses that email address.'}, status=404)
        if target.id == coach.id:
            return Response({'detail': 'You cannot coach yourself.'}, status=400)
        link, created = CoachAthlete.objects.get_or_create(coach=coach, athlete=target, defaults={'status': 'pending'})
        if not created:
            detail = 'You already coach this athlete.' if link.status == 'active' else 'An invitation is already waiting for this athlete.'
            return Response({'detail': detail}, status=400)
        # Nothing about the athlete beyond their name is shared until they accept.
        return Response({'id': link.id, 'athlete_id': target.id, 'name': target.name, 'status': 'pending'}, status=201)

    athletes = Athlete.objects.filter(coaches__coach=coach, coaches__status='active').order_by('name')
    labels = athlete_labels(coach)
    return Response([{**row, 'label': labels.get(row['id'], row['name'])}
                     for row in AthleteSerializer(athletes, many=True).data])


@api_view(['GET'])
def coach_invitations(request):
    """A coach's invitations that athletes haven't accepted yet (name only)."""
    coach = _coach_or_none(request)
    if not coach:
        return Response({'detail': 'Only coach accounts have invitations.'}, status=403)
    links = CoachAthlete.objects.filter(coach=coach, status='pending').select_related('athlete').order_by('created_at')
    return Response([{'id': link.id, 'athlete_id': link.athlete_id, 'name': link.athlete.name} for link in links])


@api_view(['GET'])
def my_coaches(request):
    """The signed-in athlete's pending coach invitations and active coaches."""
    athlete = current_athlete(request)
    links = CoachAthlete.objects.filter(athlete=athlete).select_related('coach').order_by('created_at')
    # Display name only: a coach's username is now their login email.
    def row(link):
        return {'id': link.id, 'coach_name': link.coach.name}
    return Response({
        'invitations': [row(link) for link in links if link.status == 'pending'],
        'coaches': [row(link) for link in links if link.status == 'active'],
    })


@api_view(['POST', 'DELETE'])
def my_coach_link(request, link_id):
    """POST accepts a pending invitation; DELETE declines it or removes a coach.
    Only the athlete the link belongs to can change it."""
    athlete = current_athlete(request)
    link = CoachAthlete.objects.filter(id=link_id, athlete=athlete).first()
    if not link:
        return Response({'detail': 'Invitation not found.'}, status=404)
    if request.method == 'DELETE':
        link.delete()
        return Response(status=204)
    if link.status != 'pending':
        return Response({'detail': 'This coach is already on your account.'}, status=400)
    link.status = 'active'
    link.save(update_fields=['status'])
    return Response({'id': link.id, 'coach_name': link.coach.name, 'status': 'active'})


@api_view(['DELETE'])
def remove_coached_athlete(request, athlete_id):
    coach = _coach_or_none(request)
    if not coach:
        return Response({'detail': 'Only coach accounts can manage a roster of athletes.'}, status=403)
    deleted, _ = CoachAthlete.objects.filter(coach=coach, athlete_id=athlete_id).delete()
    if not deleted:
        return Response({'detail': 'You do not coach this athlete.'}, status=404)
    return Response(status=204)


def _adaptive_weeks(athlete, today):
    return athlete.training_weeks.filter(week_start__range=(week_start_for(today), week_start_for(today + timedelta(days=7))))


def _adaptive_suggestions(athlete, today):
    return [suggestion for week in _adaptive_weeks(athlete, today)
            for suggestion in adjustments.propose(week, today, adaptive_only=True)]


@api_view(['POST'])
def apply_coached_week_suggestions(request, athlete_id):
    coach, athlete, error = _coach_and_athlete(request, athlete_id)
    if error is not None:
        return error
    keys = request.data.get('keys')
    if not isinstance(keys, list) or not all(isinstance(key, str) for key in keys):
        return Response({'detail': 'Choose suggested changes to apply.'}, status=400)
    today = timezone.localdate()
    applied, ids = [], []
    remaining = set(keys)
    for week in _adaptive_weeks(athlete, today):
        suggestions = {s['key']: s['workout_id'] for s in adjustments.propose(week, today, adaptive_only=True)}
        accepted, _ = adjustments.apply(week, [key for key in dict.fromkeys(keys) if key in suggestions], today, coach=coach)
        applied.extend(accepted)
        ids.extend(suggestions[key] for key in accepted)
        remaining.difference_update(accepted)
    return Response({
        'applied': applied, 'skipped': sorted(remaining),
        'suggestions': _adaptive_suggestions(athlete, today),
        'workouts': WorkoutSerializer(athlete.workouts.filter(pk__in=ids).select_related('completed_activity', 'athlete'),
                                     many=True).data,
    })


@api_view(['GET'])
def coached_athlete_workouts(request, athlete_id):
    """Read-only view of a coached athlete's full training calendar."""
    coach = _coach_or_none(request)
    if not coach:
        return Response({'detail': 'Only coach accounts can view an athlete roster.'}, status=403)
    link = CoachAthlete.objects.filter(coach=coach, athlete_id=athlete_id, status='active').select_related('athlete').first()
    if not link:
        return Response({'detail': 'You do not coach this athlete.'}, status=404)
    athlete = link.athlete

    workouts = athlete.workouts.filter(visible_to(coach)).select_related('completed_activity', 'athlete').order_by('scheduled_date')
    return Response({
        'profile': link.profile(),   # this coach's private profile, shown beside the week
        'athlete': {**AthleteSerializer(athlete).data, 'label': athlete_labels(coach).get(athlete.id, athlete.name)},
        'workouts': WorkoutSerializer(workouts, many=True).data,
        'events': EventSerializer(athlete.events.all(), many=True).data,
        'suggestions': _adaptive_suggestions(athlete, timezone.localdate()),
    })


def _unique_template_key(name):
    base = slugify(name)[:24] or 'plan'
    return f'{base}-{uuid.uuid4().hex[:8]}'


@api_view(['GET', 'POST'])
def coach_templates(request):
    """A coach's training plan templates: the built-in plans plus any this coach has authored."""
    coach = _coach_or_none(request)
    if not coach:
        return Response({'detail': 'Only coach accounts can manage training plan templates.'}, status=403)

    if request.method == 'POST':
        serializer = WorkoutTemplateGroupInput(data=request.data)
        serializer.is_valid(raise_exception=True)
        validated = serializer.validated_data

        group = WorkoutTemplateGroup.objects.create(
            key=_unique_template_key(validated['name']),
            name=validated['name'],
            description=validated.get('description', ''),
            created_by=coach,
        )
        for order, item in enumerate(validated['items']):
            WorkoutTemplateGroupItem.objects.create(
                group=group,
                order=order,
                day_offset=item['day_offset'],
                title=item['title'],
                workout_type=item['workout_type'],
                duration_minutes=item['duration_minutes'],
                target_intensity=item['target_intensity'],
                notes=item.get('notes', ''),
                structure=item.get('structure'),
            )
        return Response(WorkoutTemplateGroupSerializer(group).data, status=201)

    groups = WorkoutTemplateGroup.objects.filter(
        Q(created_by__isnull=True) | Q(created_by=coach)
    ).prefetch_related('items').order_by('order', 'id')
    return Response(WorkoutTemplateGroupSerializer(groups, many=True).data)


@api_view(['DELETE'])
def delete_coach_template(request, group_id):
    coach = _coach_or_none(request)
    if not coach:
        return Response({'detail': 'Only coach accounts can manage training plan templates.'}, status=403)
    with transaction.atomic():
        # Plan row before its sessions, the order a bulk publish locks them in.
        group = WorkoutTemplateGroup.objects.select_for_update().filter(id=group_id, created_by=coach).first()
        deleted = group.delete()[0] if group else 0
    if not deleted:
        return Response({'detail': 'Template not found, or it is not one you created.'}, status=404)
    return Response(status=204)


@api_view(['POST'])
def assign_training_plan(request, athlete_id):
    """Apply a built-in or coach-authored WorkoutTemplateGroup plan onto a coached athlete's calendar."""
    coach = _coach_or_none(request)
    if not coach:
        return Response({'detail': 'Only coach accounts can assign training plans.'}, status=403)
    athlete = _coached_athlete_or_none(coach, athlete_id)
    if not athlete:
        return Response({'detail': 'You do not coach this athlete.'}, status=404)

    group_key = request.data.get('group_key')
    if not group_key:
        return Response({'detail': 'group_key is required.'}, status=400)
    group = WorkoutTemplateGroup.objects.filter(key=group_key).filter(
        Q(created_by__isnull=True) | Q(created_by=coach)
    ).prefetch_related('items').first()
    if not group:
        return Response({'detail': 'Unknown training plan.'}, status=404)

    week_start_str = request.data.get('week_start')
    if week_start_str:
        try:
            week_start = date.fromisoformat(week_start_str)
        except ValueError:
            return Response({'detail': 'week_start must be an ISO date (YYYY-MM-DD).'}, status=400)
    else:
        today = timezone.now().date()
        week_start = today - timedelta(days=today.weekday())

    with transaction.atomic():
        # All drafts in one step under the athlete lock, so a bulk publish never
        # sees (and replaces) half of this assignment.
        Athlete.objects.select_for_update().filter(pk=athlete.pk).first()
        created = [Workout.objects.create(athlete=athlete, is_draft=True, assigned_by=coach, **fields)
                   for fields in plan_workout_fields(group, week_start)]

    return Response(WorkoutSerializer(created, many=True).data, status=201)


@api_view(['POST'])
def publish_draft_workouts(request, athlete_id):
    """Make all of a coached athlete's currently-drafted workouts visible to them."""
    coach = _coach_or_none(request)
    if not coach:
        return Response({'detail': 'Only coach accounts can publish a training plan.'}, status=403)
    athlete = _coached_athlete_or_none(coach, athlete_id)
    if not athlete:
        return Response({'detail': 'You do not coach this athlete.'}, status=404)

    # Snapshot (what the coach published, so later athlete edits show on the
    # roster) and publish in one locked step, only for rows still drafts: a
    # second publish running at the same time can't take an athlete-edited
    # workout as the baseline.
    draft_ids = []
    with transaction.atomic():
        for workout in Workout.objects.select_for_update().filter(own_drafts(coach), athlete=athlete):
            workout.assigned_snapshot = _snapshot(workout)
            workout.is_draft = False
            # Drafts from before assigned_by existed: the publishing coach owns them.
            workout.assigned_by_id = workout.assigned_by_id or coach.id
            workout.save(update_fields=['assigned_snapshot', 'is_draft', 'assigned_by'])
            draft_ids.append(workout.id)
    # Re-fetch rather than reuse the pre-update queryset results, which would
    # still carry the stale in-memory is_draft=True from before the UPDATE.
    published = Workout.objects.filter(id__in=draft_ids).order_by('scheduled_date')
    return Response(WorkoutSerializer(published, many=True).data)


@api_view(['DELETE'])
def delete_coach_draft_workout(request, athlete_id, workout_id):
    """Remove a single workout from a coached athlete's calendar, while it's still a draft."""
    coach = _coach_or_none(request)
    if not coach:
        return Response({'detail': 'Only coach accounts can manage a draft plan.'}, status=403)
    athlete = _coached_athlete_or_none(coach, athlete_id)
    if not athlete:
        return Response({'detail': 'You do not coach this athlete.'}, status=404)

    deleted, _ = Workout.objects.filter(own_drafts(coach), id=workout_id, athlete=athlete).delete()
    if not deleted:
        return Response({'detail': 'Draft workout not found. Published workouts cannot be removed this way.'}, status=404)
    return Response(status=204)


def feedback_json(note):
    """One message in a ride's coach-athlete thread; `coach_id` names the thread."""
    return {'id': note.id, 'coach_id': note.coach_id, 'coach_name': note.coach.name, 'from_rider': note.from_rider,
            'author_name': note.activity.athlete.name if note.from_rider else note.coach.name, 'body': note.body,
            'created_at': note.created_at.isoformat(), 'updated_at': note.updated_at.isoformat()}


def _feedback_body(request):
    body = request.data.get('body') if isinstance(request.data, dict) else None
    body = body.strip() if isinstance(body, str) else ''
    if not body:
        return None, Response({'detail': 'Write some feedback first.'}, status=400)
    if len(body) > FEEDBACK_MAX_CHARS:
        return None, Response({'detail': f'Keep feedback under {FEEDBACK_MAX_CHARS} characters.'}, status=400)
    # The database can't store a NUL byte or a lone surrogate half.
    if '\x00' in body or any('\ud800' <= ch <= '\udfff' for ch in body):
        return None, Response({'detail': 'Feedback contains characters that can’t be saved.'}, status=400)
    return body, None


def _link_still_active(coach, athlete):
    # Locks the link for the rest of the transaction, so the athlete can't
    # revoke it between this check and the feedback write.
    return CoachAthlete.objects.select_for_update().filter(coach=coach, athlete=athlete, status='active').exists()


def _coach_and_athlete(request, athlete_id):
    coach = _coach_or_none(request)
    if not coach:
        return None, None, Response({'detail': 'Only coach accounts can give ride feedback.'}, status=403)
    athlete = _coached_athlete_or_none(coach, athlete_id)
    if not athlete:
        return None, None, Response({'detail': 'You do not coach this athlete.'}, status=404)
    return coach, athlete, None


@api_view(['GET'])
def coached_athlete_rides(request, athlete_id):
    """The athlete's most recent rides with every coach's feedback on them."""
    coach, athlete, error = _coach_and_athlete(request, athlete_id)
    if error:
        return error
    rides = athlete.activities.filter(sport_type__in=RIDE_SPORTS, duplicate_of__isnull=True).order_by('-started_at', '-id').prefetch_related('feedback__coach')[:RECENT_RIDES]
    return Response([{'id': ride.id, 'name': ride.name, 'sport_type': ride.sport_type,
                      'started_at': ride.started_at.isoformat(), 'duration_seconds': ride.duration_seconds,
                      'distance_km': ride.distance_km, 'avg_power': ride.avg_power,
                      'normalized_power': ride.normalized_power, 'training_load': ride.training_load,
                      'feedback': [feedback_json(note) for note in ride.feedback.all() if visible_to_coach(note, coach.id)],
                      # The ride page needs the athlete's training data consent.
                      'has_page': athlete.has_health_consent} for ride in rides])


@api_view(['POST'])
def add_ride_feedback(request, athlete_id, activity_id):
    coach, athlete, error = _coach_and_athlete(request, athlete_id)
    if error:
        return error
    body, error = _feedback_body(request)
    if error:
        return error
    # Locking the ride keeps it from being deleted between the lookup and the insert.
    with transaction.atomic():
        if not _link_still_active(coach, athlete):
            return Response({'detail': 'You do not coach this athlete.'}, status=404)
        ride = athlete.activities.select_for_update().filter(pk=activity_id, sport_type__in=RIDE_SPORTS).first()
        if not ride:
            return Response({'detail': 'Ride not found.'}, status=404)
        note = RideFeedback.objects.create(activity=ride, coach=coach, body=body)
    return Response(feedback_json(note), status=201)


@api_view(['PATCH', 'DELETE'])
def ride_feedback_detail(request, athlete_id, activity_id, feedback_id):
    """A coach edits or deletes only their own feedback, never the athlete's replies."""
    coach, athlete, error = _coach_and_athlete(request, athlete_id)
    if error:
        return error
    body = None
    if request.method == 'PATCH':
        body, error = _feedback_body(request)
        if error:
            return error
    # Locked so a delete of the note or its ride elsewhere can't land between lookup and write.
    with transaction.atomic():
        if not _link_still_active(coach, athlete):
            return Response({'detail': 'You do not coach this athlete.'}, status=404)
        # Only the coach's own notes: the athlete's replies in the thread are theirs to change.
        note = RideFeedback.objects.select_for_update().filter(
            pk=feedback_id, coach=coach, from_rider=False, activity_id=activity_id, activity__athlete=athlete).first()
        if not note:
            return Response({'detail': 'Feedback not found.'}, status=404)
        if request.method == 'DELETE':
            note.delete()
            return Response(status=204)
        note.body = body
        note.save(update_fields=['body', 'updated_at'])
    return Response(feedback_json(note))


@api_view(['GET'])
def coached_availability(request, athlete_id):
    """The athlete's date exceptions (dates they can't ride or have less time on) and the upcoming
    workouts those dates block or shorten, for their active coach to plan around."""
    coach = _coach_or_none(request)
    if not coach:
        return Response({'detail': 'Coach access required.'}, status=403)
    athlete = _coached_athlete_or_none(coach, athlete_id)
    if not athlete:
        return Response({'detail': 'You do not coach this athlete.'}, status=404)
    return Response(availability_json(athlete))


@api_view(['GET', 'PATCH'])
def coached_season_plan(request, athlete_id):
    """An athlete's season plan for their coach; PATCH {week_start, hours} sets a
    week's target time (hours null clears it), used when that week is generated."""
    coach = _coach_or_none(request)
    if not coach:
        return Response({'detail': 'Coach access required.'}, status=403)
    athlete = _coached_athlete_or_none(coach, athlete_id)
    if not athlete:
        return Response({'detail': 'You do not coach this athlete.'}, status=404)
    today = timezone.now().astimezone(rider_zone(athlete)).date()
    if request.method == 'PATCH':
        if not isinstance(request.data, dict) or 'hours' not in request.data:
            return Response({'detail': 'Send {week_start, hours}; hours null clears the target.'}, status=400)
        try:
            week = week_start_for(date.fromisoformat(str(request.data.get('week_start'))))
        except ValueError:
            return Response({'detail': 'week_start must be a date (YYYY-MM-DD).'}, status=400)
        hours = request.data['hours']
        if hours is not None and (isinstance(hours, bool) or not isinstance(hours, (int, float)) or not 1 <= hours <= 40):
            return Response({'detail': 'hours must be a number from 1 to 40, or null to clear.'}, status=400)
        if week < week_start_for(today):
            return Response({'detail': 'Only this week and later weeks can be changed.'}, status=400)
        with transaction.atomic():
            # Athlete row first (the lock order every path uses), then the coach link,
            # checked under lock: access revoked meanwhile stops the change.
            athlete = Athlete.objects.select_for_update().get(pk=athlete.pk)
            if not CoachAthlete.objects.select_for_update().filter(coach=coach, athlete_id=athlete.pk, status='active').exists():
                return Response({'detail': 'You do not coach this athlete.'}, status=404)
            targets = dict(athlete.week_targets or {})
            if hours is None:
                targets.pop(week.isoformat(), None)
            else:
                targets[week.isoformat()] = round(hours * 60)
            athlete.week_targets = targets
            athlete.save(update_fields=['week_targets'])
    return Response(season_plan(athlete, today, with_riding=athlete.has_health_consent))
