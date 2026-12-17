"""Invite-only sign-up: who may create an account, the owner's invite list and riders' requests for an invite.

While settings.ACCOUNTS_INVITE_ONLY is on, sign-up (training.auth.session, the only place accounts are made)
needs an unused AccountInvite for the email. Existing accounts sign in as before."""
from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.mail import send_mail
from django.db import IntegrityError, transaction
from django.utils import timezone

from training.models import AccountInvite, InviteRequest

NOTE_MAX = InviteRequest._meta.get_field('note').max_length


def may_sign_up(email):
    """Whether this (normalised) email may create an account now."""
    return not settings.ACCOUNTS_INVITE_ONLY or AccountInvite.objects.filter(email=email, used_at=None).exists()


def claim(email, user, now):
    """Marks the email's unused invite used by `user`; call inside the sign-up transaction. False when invites are
    required and none was left (another sign-up took it first), so the caller rolls back."""
    used = AccountInvite.objects.filter(email=email, used_at=None).update(used_at=now, user=user)
    return bool(used) or not settings.ACCOUNTS_INVITE_ONLY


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
    if has_account(email) or AccountInvite.objects.filter(email=email).exists():
        return
    InviteRequest.objects.get_or_create(email=email, defaults={'note': note[:NOTE_MAX]})


def send_invite_email(account_invite):
    """The owner's explicit choice: emails the invited rider a link to sign up."""
    link = f'{settings.FRONTEND_URL}/signup'
    send_mail(
        'Your SurgeIQ Lab invite',
        'You’re invited to create a SurgeIQ Lab account. Sign up with this email address here:\n\n'
        f'{link}\n\nIf you didn’t ask for an invite, ignore this email and nothing happens.',
        None, [account_invite.email], fail_silently=False,
    )
    account_invite.emailed_at = timezone.now()
    account_invite.save(update_fields=['emailed_at'])
