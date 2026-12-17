"""Invite-only accounts: the public request-an-invite form and the owner's invite list (services/invites.py)."""
from django.conf import settings
from django.core.exceptions import ValidationError
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from training.auth import clean_login_email, current_athlete
from training.models import AccountInvite, InviteRequest
from training.services import account, invites

REQUESTS_PER_IP_PER_HOUR = 5
# One answer whether or not the email was already listed, invited or signed up.
REQUEST_RECEIVED = {'detail': 'Thanks, your request is in. If we invite you, we’ll email this address.'}
ADMIN_ONLY = {'detail': 'Only admin accounts can manage invites.'}


def _storable(value):
    """Whether Postgres can store this text: no NUL and no unpaired surrogate (both pass the JSON parser)."""
    if not isinstance(value, str):
        return True
    try:
        value.encode('utf-8')
    except UnicodeEncodeError:
        return False
    return '\x00' not in value


@api_view(['POST'])
@authentication_classes([])      # public form: no session, so nothing ties a request to an account
@permission_classes([AllowAny])
def invite_request(request):
    if account.hit('invite-request', account.client_ip(request), REQUESTS_PER_IP_PER_HOUR, window=3600):
        return Response({'detail': 'Too many requests. Try again in an hour.'}, status=429)
    # A hidden field people never see; a bot filling it gets the usual answer and nothing is kept.
    if request.data.get('website'):
        return Response(REQUEST_RECEIVED)
    # Turned away before any lookup, so the answer can't depend on whether the email is listed.
    if not (_storable(request.data.get('email')) and _storable(request.data.get('note'))):
        return Response({'detail': 'The form has a character we can’t store. Remove it and try again.'}, status=400)
    try:
        email = clean_login_email(request.data.get('email'))
    except ValidationError as exc:
        return Response({'detail': ' '.join(exc.messages)}, status=400)
    note = request.data.get('note', '')
    note = note.strip() if isinstance(note, str) else ''
    if len(note) > invites.NOTE_MAX:
        return Response({'detail': f'Keep the note under {invites.NOTE_MAX} characters.'}, status=400)
    invites.request_invite(email, note)
    return Response(REQUEST_RECEIVED)


def _is_admin(request):
    return current_athlete(request).role == 'admin'


def _invite_row(item):
    return {'id': item.id, 'email': item.email, 'created_at': item.created_at, 'emailed_at': item.emailed_at,
            'asked_again_at': item.asked_again_at, 'used_at': item.used_at, 'status': 'used' if item.used_at else 'unused'}


@api_view(['GET', 'POST'])
def admin_invites(request):
    """GET: the invite list and waiting requests. POST {email} or {request_id}: invite a rider."""
    if not _is_admin(request):
        return Response(ADMIN_ONLY, status=403)
    if request.method == 'GET':
        return Response({
            'invite_only': settings.ACCOUNTS_INVITE_ONLY,
            'invites': [_invite_row(item) for item in AccountInvite.objects.all()],
            'requests': list(InviteRequest.objects.values('id', 'email', 'note', 'created_at')),
        })
    if request.data.get('request_id') is not None:
        waiting = InviteRequest.objects.filter(pk=request.data['request_id']).first() \
            if str(request.data['request_id']).isdigit() else None
        if not waiting:
            return Response({'detail': 'That request is no longer waiting.'}, status=404)
        email = waiting.email
    else:
        try:
            email = clean_login_email(request.data.get('email'))
        except ValidationError as exc:
            return Response({'detail': ' '.join(exc.messages)}, status=400)
    created = invites.invite(email, request.user)
    if not created:
        detail = 'That email already has an account.' if invites.has_account(email) else 'That email is already invited.'
        return Response({'detail': detail}, status=400)
    return Response(_invite_row(created), status=201)


@api_view(['DELETE'])
def admin_invite_detail(request, invite_id):
    """Removes an unused invite. A used one belongs to its account and goes when that account is deleted."""
    if not _is_admin(request):
        return Response(ADMIN_ONLY, status=403)
    # One conditional delete, so a sign-up claiming the invite at the same moment can't lose its link.
    deleted, _ = AccountInvite.objects.filter(pk=invite_id, used_at=None).delete()
    if deleted:
        return Response(status=204)
    if AccountInvite.objects.filter(pk=invite_id).exists():
        return Response({'detail': 'This invite was used to create an account, so it stays.'}, status=400)
    return Response({'detail': 'That invite no longer exists.'}, status=404)


@api_view(['POST'])
def admin_invite_email(request, invite_id):
    """Emails an unused invite's rider the sign-up link, only when the owner chooses to."""
    if not _is_admin(request):
        return Response(ADMIN_ONLY, status=403)
    item = AccountInvite.objects.filter(pk=invite_id, used_at=None).first()
    if not item:
        return Response({'detail': 'That invite is used or no longer exists.'}, status=404)
    try:
        invites.send_invite_email(item)
    except Exception:  # the mail server's error isn't the owner's to read
        return Response({'detail': 'The email could not be sent. Check the email settings and try again.'}, status=502)
    return Response(_invite_row(item))


@api_view(['DELETE'])
def admin_invite_request_detail(request, request_id):
    """Dismisses a waiting request, deleting the email it held."""
    if not _is_admin(request):
        return Response(ADMIN_ONLY, status=403)
    deleted, _ = InviteRequest.objects.filter(pk=request_id).delete()
    return Response(status=204 if deleted else 404)
