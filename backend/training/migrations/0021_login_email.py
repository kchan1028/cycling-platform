"""Prepares auth_user for email sign-in. Usernames are never removed or renamed,
so every existing account keeps signing in with its username until it adds an
email from its profile.

1. Normalizes existing emails (trimmed, lower-cased). Stops with the user ids
   involved if two accounts end up sharing one, so an operator can fix them.
2. Copies a username that is a valid email into an empty email, unless
   another account already uses it; that account then signs in with either.
3. Adds a case-insensitive unique index on non-empty emails. auth.User belongs
   to Django, so the index is created here rather than declared on the model.

Uses the live normalizer (training.auth) so migrated and sign-in values match.
"""
from django.core.exceptions import ValidationError
from django.db import migrations
from django.db.models import Count, Q, UniqueConstraint
from django.db.models.functions import Lower

CONSTRAINT = UniqueConstraint(Lower('email'), condition=~Q(email=''), name='auth_user_email_ci_unique')


def normalize_emails(apps, schema_editor):
    from training.auth import clean_login_email, normalize_email

    User = apps.get_model('auth', 'User')
    for user in User.objects.exclude(email='').only('email').iterator():
        email = normalize_email(user.email)
        if email != user.email:
            user.email = email
            user.save(update_fields=['email'])

    shared = User.objects.exclude(email='').values('email').annotate(n=Count('id')).filter(n__gt=1).values_list('email', flat=True)
    if shared:
        ids = sorted(User.objects.filter(email__in=list(shared)).values_list('id', flat=True))
        raise RuntimeError(
            f'Users {ids} share an email address. Give each a distinct email (or clear all but one) '
            'and run migrate again.'
        )

    taken = set(User.objects.exclude(email='').values_list('email', flat=True))
    for user in User.objects.filter(email='', username__contains='@').order_by('id').iterator():
        try:
            email = clean_login_email(user.username)
        except ValidationError:
            continue
        if email not in taken:
            taken.add(email)
            user.email = email
            user.save(update_fields=['email'])


def add_constraint(apps, schema_editor):
    schema_editor.add_constraint(apps.get_model('auth', 'User'), CONSTRAINT)


def remove_constraint(apps, schema_editor):
    schema_editor.remove_constraint(apps.get_model('auth', 'User'), CONSTRAINT)


class Migration(migrations.Migration):

    dependencies = [
        ('auth', '0012_alter_user_first_name_max_length'),
        ('training', '0020_coachathlete_status'),
    ]

    operations = [
        migrations.RunPython(normalize_emails, migrations.RunPython.noop),
        migrations.RunPython(add_constraint, remove_constraint),
    ]
