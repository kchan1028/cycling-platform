"""The invite list that gates sign-up (settings.ACCOUNTS_INVITE_ONLY) and riders' requests to join it
(services/invites.py)."""
from django.conf import settings
from django.db import models


class AccountInvite(models.Model):
    """An email the owner invited to create an account. Signing up with it marks the invite used and links the
    account, so deleting the account deletes the invite too. An unused invite stays until the owner removes it."""
    email = models.EmailField(max_length=150, unique=True)   # stored as auth.normalize_email gives it
    created_at = models.DateTimeField(auto_now_add=True)
    invited_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL,
                                   related_name='+')
    emailed_at = models.DateTimeField(null=True, blank=True)  # when the owner last emailed the sign-up link
    # The rider asked for an invite again while this one was unused (a lost or expired link); cleared by a new email.
    asked_again_at = models.DateTimeField(null=True, blank=True)
    used_at = models.DateTimeField(null=True, blank=True)
    user = models.OneToOneField(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.CASCADE,
                                related_name='account_invite')

    class Meta:
        ordering = ['-created_at', '-id']


class InviteRequest(models.Model):
    """A rider asking for an invite from the public site. No account is made. Deleted when the owner invites the
    rider (the invite replaces it) or dismisses the request, or after invites.REQUEST_KEPT_DAYS."""
    email = models.EmailField(max_length=150, unique=True)   # normalised, as above
    note = models.CharField(max_length=500, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['created_at', 'id']
