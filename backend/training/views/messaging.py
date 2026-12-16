"""An inbox shared only by the people in an accepted coaching relationship."""
from base64 import urlsafe_b64decode
from binascii import Error as EncodingError

from cryptography.hazmat.primitives.asymmetric import ec
from django.db import IntegrityError, transaction
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.decorators import api_view
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response

from training.auth import current_athlete
from training.models import Athlete, MessagePushSubscription
from training.services.messaging import announcements_for, announcements_unread, links_for, mark_read, thread_unread_counts
from training.services.message_push import fingerprint, public_key, queue_push, valid_endpoint
from training.views.coach import athlete_labels

PAGE_SIZE = 40
MAX_BROWSERS = 10


class MessageInput(serializers.Serializer):
    body = serializers.CharField(max_length=2000)
    client_id = serializers.UUIDField()


class PushKeys(serializers.Serializer):
    p256dh = serializers.RegexField(r'\A[A-Za-z0-9_-]{87}\Z')
    auth = serializers.RegexField(r'\A[A-Za-z0-9_-]{22}\Z')

    def validate_p256dh(self, value):
        try:
            ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), urlsafe_b64decode(value + '='))
        except (ValueError, EncodingError) as error:
            raise serializers.ValidationError('The browser’s push key was unreadable.') from error
        return value


class SubscriptionInput(serializers.Serializer):
    endpoint = serializers.CharField(max_length=2048)
    keys = PushKeys()

    def validate_endpoint(self, endpoint):
        if not valid_endpoint(endpoint):
            raise serializers.ValidationError('This browser’s push service is unsupported.')
        return endpoint


def _thread_json(link, viewer, labels=None, unread=0):
    own = link.coach_id == viewer.pk
    other = link.athlete if own else link.coach
    return {'id': link.pk, 'name': (labels or {}).get(other.pk, other.name) if own else other.name,
            'athlete_id': other.pk, 'viewer_is_coach': own, 'unread': unread}


def _note_json(note, link, viewer):
    sender = link.coach if note.from_coach else link.athlete
    return {'id': note.pk, 'body': note.body, 'created_at': note.created_at,
            'sender': sender.name, 'mine': sender.pk == viewer.pk}


def _announcement_json(announcement, viewer):
    return {'id': announcement.pk, 'body': announcement.body, 'created_at': announcement.created_at,
            'sender': announcement.coach.name, 'mine': announcement.coach_id == viewer.pk}


def _page(queryset, request):
    before = request.query_params.get('before')
    if before is not None:
        try:
            value = serializers.IntegerField(min_value=1, max_value=2**63-1).run_validation(before)
        except ValidationError as error:
            raise ValidationError({'before': error.detail}) from error
        queryset = queryset.filter(pk__lt=value)
    rows = list(queryset.order_by('-pk')[:PAGE_SIZE + 1])
    return rows[:PAGE_SIZE], rows[PAGE_SIZE - 1].pk if len(rows) > PAGE_SIZE else None


@api_view(['GET'])
def inbox(request):
    viewer = current_athlete(request)
    rows = list(links_for(viewer).select_related('coach', 'athlete'))
    counts = thread_unread_counts(viewer, rows)
    rows.sort(key=lambda link: (counts[link.pk] == 0, link.pk))
    labels = athlete_labels(viewer) if viewer.role == 'coach' else {}
    return Response({'threads': [_thread_json(link, viewer, labels, counts[link.pk]) for link in rows],
                     'announcements_unread': announcements_unread(viewer),
                     'can_announce': any(link.coach_id == viewer.pk for link in rows),
                     'message_daily_email': viewer.message_daily_email, 'push_public_key': public_key()})


@api_view(['GET', 'POST'])
def thread(request, link_id):
    viewer = current_athlete(request)
    rows = links_for(viewer)
    if request.method == 'GET':
        link = get_object_or_404(rows.select_related('coach', 'athlete'), pk=link_id)
        page, before = _page(link.messages.all(), request)
        return Response({'items': [_note_json(note, link, viewer) for note in page], 'before': before})

    form = MessageInput(data=request.data)
    form.is_valid(raise_exception=True)
    with transaction.atomic():
        link = get_object_or_404(rows.select_for_update(of=('self',)), pk=link_id)
        from_coach = link.coach_id == viewer.pk
        note, created = link.messages.get_or_create(from_coach=from_coach, client_id=form.validated_data['client_id'],
                                                   defaults={'body': form.validated_data['body']})
        if created:
            queue_push([(link.pk, link.athlete_id if from_coach else link.coach_id)])
    return Response(_note_json(note, link, viewer), status=201 if created else 200)


@api_view(['GET', 'POST'])
def announcements(request):
    viewer = current_athlete(request)
    if request.method == 'GET':
        page, before = _page(announcements_for(viewer).select_related('coach'), request)
        return Response({'items': [_announcement_json(item, viewer) for item in page], 'before': before})
    if viewer.role != 'coach':
        raise PermissionDenied('Only coaches can post team announcements.')
    form = MessageInput(data=request.data)
    form.is_valid(raise_exception=True)
    with transaction.atomic():
        coach = get_object_or_404(Athlete.objects.select_for_update(), pk=viewer.pk, role='coach')
        item = coach.team_announcements.filter(client_id=form.validated_data['client_id']).first()
        if item:
            return Response(_announcement_json(item, viewer))
        links = list(links_for(coach).filter(coach=coach).select_for_update(of=('self',)).order_by('pk'))
        if not links:
            raise ValidationError('Add an active athlete to your roster first.')
        item = coach.team_announcements.create(**form.validated_data)
        item.recipients.add(*links)
        queue_push([(link.pk, link.athlete_id) for link in links])
    return Response(_announcement_json(item, viewer), status=201)


def _displayed_id(request):
    """The newest id the page showed. A later row must not be marked read with it."""
    value = request.data.get('last_read_id') if isinstance(request.data, dict) else None
    if isinstance(value, bool) or not isinstance(value, int) or value < 1:
        raise ValidationError('Send the newest message id on screen.')
    return value


@api_view(['POST'])
def thread_read(request, link_id):
    """Move the cursor to the newest id on screen, when that message is in this conversation."""
    viewer = current_athlete(request)
    link = get_object_or_404(links_for(viewer), pk=link_id)
    latest_id = _displayed_id(request)
    if not link.messages.filter(pk=latest_id).exists():
        raise ValidationError('That message is not in this conversation.')
    mark_read(viewer, link, latest_id)
    return Response(status=204)


@api_view(['POST'])
def announcements_read(request):
    viewer = current_athlete(request)
    latest_id = _displayed_id(request)
    if not announcements_for(viewer).filter(pk=latest_id).exists():
        raise ValidationError('That announcement is not available.')
    mark_read(viewer, None, latest_id)
    return Response(status=204)


@api_view(['POST'])
def email_preference(request):
    enabled = request.data.get('enabled')
    if not isinstance(enabled, bool):
        raise ValidationError('Send enabled as true or false.')
    viewer = current_athlete(request)
    Athlete.objects.filter(pk=viewer.pk).update(message_daily_email=enabled)
    return Response({'message_daily_email': enabled})


REMINDER_FIELDS = {'morning': 'workout_reminder_morning', 'evening': 'workout_reminder_evening',
                   'email': 'workout_reminder_email', 'push': 'workout_reminder_push'}


@api_view(['GET', 'PATCH'])
def workout_reminders(request):
    """The rider's workout reminder settings (services/workout_reminders.py); PATCH any of them as true or false."""
    viewer = current_athlete(request)
    if request.method == 'PATCH':
        if not isinstance(request.data, dict) or not request.data or set(request.data) - set(REMINDER_FIELDS) \
                or not all(isinstance(value, bool) for value in request.data.values()):
            raise ValidationError(f"Send any of {', '.join(REMINDER_FIELDS)} as true or false.")
        changes = {REMINDER_FIELDS[key]: value for key, value in request.data.items()}
        Athlete.objects.filter(pk=viewer.pk).update(**changes)
        viewer.refresh_from_db(fields=list(REMINDER_FIELDS.values()))
    return Response({**{key: getattr(viewer, field) for key, field in REMINDER_FIELDS.items()},
                     'email_verified': bool(viewer.email_verified_at and viewer.user and viewer.user.email),
                     'push_public_key': public_key()})


@api_view(['POST'])
def push_subscription_status(request):
    """Whether a browser's subscription is registered to the signed-in account."""
    endpoint = request.data.get('endpoint')
    if not isinstance(endpoint, str) or len(endpoint) > 2048:
        raise ValidationError('Choose a browser subscription.')
    viewer = current_athlete(request)
    return Response({'mine': viewer.message_push_subscriptions.filter(fingerprint=fingerprint(endpoint)).exists()})


@api_view(['POST', 'DELETE'])
def push_subscription(request):
    viewer = current_athlete(request)
    if request.method == 'DELETE':
        endpoint = request.data.get('endpoint')
        if not isinstance(endpoint, str) or len(endpoint) > 2048:
            raise ValidationError('Choose a browser subscription.')
        viewer.message_push_subscriptions.filter(fingerprint=fingerprint(endpoint)).delete()
        return Response(status=204)
    if not public_key():
        raise ValidationError('Browser notifications are unavailable on this server.')
    form = SubscriptionInput(data=request.data)
    form.is_valid(raise_exception=True)
    endpoint = form.validated_data['endpoint']
    key = fingerprint(endpoint)
    keys = form.validated_data['keys']
    try:
        with transaction.atomic():
            locked = Athlete.objects.select_for_update().get(pk=viewer.pk)
            previous = MessagePushSubscription.objects.filter(fingerprint=key).first()
            if previous and previous.athlete_id != viewer.pk:
                raise ValidationError('This browser already receives notifications for another account. Reset its subscription first.')
            if not previous and locked.message_push_subscriptions.count() >= MAX_BROWSERS:
                raise ValidationError('Disable notifications on another browser first.')
            locked.message_push_subscriptions.update_or_create(fingerprint=key,
                                                              defaults={'endpoint': endpoint, **keys})
    except IntegrityError as error:
        raise ValidationError('This browser already has an active notification subscription.') from error
    return Response(status=204)
