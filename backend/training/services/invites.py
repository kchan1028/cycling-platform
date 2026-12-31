"""Invite-only sign-up: who may create an account, the owner's invite list and riders' requests for an invite.

While settings.ACCOUNTS_INVITE_ONLY is on, sign-up (training.auth.session, the only place accounts are made)
needs an unused AccountInvite for the email and the signed token from the sign-up link the owner emailed, so
knowing an invited address isn't enough to take its invite. Existing accounts sign in as before."""
from datetime import timedelta

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core import signing
from django.core.mail import send_mail
from django.db import IntegrityError, transaction
from django.utils import timezone

from training.models import AccountInvite, InviteRequest

NOTE_MAX = InviteRequest._meta.get_field('note').max_length
TOKEN_SALT = 'training.account-invite'
TOKEN_MAX_AGE = 30 * 24 * 3600   # the owner can email a fresh link from the invite list
REQUEST_KEPT_DAYS = 90   # an unanswered request is deleted after this; the privacy policy states it


def invite_token(account_invite):
    return signing.dumps({'i': account_invite.pk, 'e': account_invite.email}, salt=TOKEN_SALT)


# signup_invite's answer when the gate is off and no invite is needed.
OPEN = 'open'


def signup_invite(email, token):
    """Which invite lets this (normalised) email create an account now: its id, OPEN when the gate is off, or None
    when sign-up is refused. With the gate on, `token` must come from the link emailed for this email's unused
    invite, which proves the rider reads that inbox."""
    if not settings.ACCOUNTS_INVITE_ONLY:
        return OPEN
    try:
        data = signing.loads(token, salt=TOKEN_SALT, max_age=TOKEN_MAX_AGE) if isinstance(token, str) and token else None
    except signing.BadSignature:
        data = None
    if not data or data.get('e') != email:
        return None
    return AccountInvite.objects.filter(pk=data.get('i'), email=email, used_at=None).values_list('pk', flat=True).first()


def claim(email, invite_id, user, now):
    """Marks the invite used by `user`; call inside the sign-up transaction. The update names the invite the token
    was for, so a token for a removed invite can't use a newer one for the same email. False when that invite was
    taken or removed meanwhile, so the caller rolls back. With the gate off, any unused invite for the email is
    marked used."""
    # A request has done its job once the email has an account, whichever way sign-up was allowed.
    InviteRequest.objects.filter(email=email).delete()
    unused = AccountInvite.objects.filter(email=email, used_at=None)
    if invite_id == OPEN:
        unused.update(used_at=now, user=user)
        return True
    return unused.filter(pk=invite_id).update(used_at=now, user=user) == 1


def has_account(email):
    return get_user_model()._default_manager.filter(email__iexact=email).exists()


def invite(email, by):
    """Adds `email` to the invite list and removes its request, if any. Returns the invite, or None if the email
    already has an account or an invite."""
    if has_account(email):
        return None
    try:
        with transaction.atomic():
            created = AccountInvite.objects.create(email=email, invited_by=by)
            InviteRequest.objects.filter(email=email).delete()
    except IntegrityError:
        return None
    return created


def request_invite(email, note):
    """Keeps a rider's request unless the email is already listed, invited or has an account. The caller answers
    the same way either way, so the form never reveals which."""
    if has_account(email):
        return
    # An invited rider asking again has lost the link or let it expire: flag it so the owner sends a fresh one.
    if AccountInvite.objects.filter(email=email).exists():
        AccountInvite.objects.filter(email=email, used_at=None).update(asked_again_at=timezone.now())
        return
    InviteRequest.objects.get_or_create(email=email, defaults={'note': note[:NOTE_MAX]})


def expired_requests(now):
    """Requests the owner hasn't answered in REQUEST_KEPT_DAYS. Asking again doesn't restart the time."""
    return InviteRequest.objects.filter(created_at__lte=now - timedelta(days=REQUEST_KEPT_DAYS))


def send_invite_email(account_invite):
    """The owner's explicit choice: emails the invited rider the sign-up link, which carries the invite token."""
    link = f'{settings.FRONTEND_URL}/signup?invite={invite_token(account_invite)}'
    send_mail(
        'Your SurgeIQ Lab invite',
        'You’re invited to create a SurgeIQ Lab account. Sign up with this email address using this link:\n\n'
        f'{link}\n\nThe link works for 30 days. If you didn’t ask for an invite, ignore this email and nothing happens.',
        None, [account_invite.email], fail_silently=False,
    )
    account_invite.emailed_at = timezone.now()
    account_invite.asked_again_at = None
    account_invite.save(update_fields=['emailed_at', 'asked_again_at'])
