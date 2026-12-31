from getpass import getpass

from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.contrib.contenttypes.models import ContentType
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from training.auth import clean_login_email
from training.models import Athlete
from training.services.invites import has_account


class Command(BaseCommand):
    help = ("Creates the first admin account, for a new database: sign-up needs an invite, and only an admin can "
            "invite. Asks for the password, so it never shows in the command or a log. Refuses once an admin exists.")

    def add_arguments(self, parser):
        parser.add_argument('--email', required=True, help='The address the admin signs in with.')
        parser.add_argument('--name', required=True, help='The name shown in the app.')

    def refuse_if_taken(self):
        if Athlete.objects.filter(role='admin').exists():
            raise CommandError('An admin account already exists. This command only creates the first one.')

    def refuse_if_registered(self, email):
        if has_account(email):
            raise CommandError('An account with this email address already exists.')

    def handle(self, *args, email, name, **options):
        self.refuse_if_taken()
        try:
            email = clean_login_email(email)
        except ValidationError as error:
            raise CommandError(' '.join(error.messages))
        name = name.strip()
        if not name or len(name) > Athlete._meta.get_field('name').max_length:
            raise CommandError('Give a name of 1 to 120 characters.')
        self.refuse_if_registered(email)
        user = get_user_model()(username=email, email=email)
        password = getpass('Password: ')
        try:
            validate_password(password, user=user)
        except ValidationError as error:
            raise CommandError(' '.join(error.messages))
        if getpass('Password (again): ') != password:
            raise CommandError('The passwords don\'t match. Nothing was created.')
        user.set_password(password)
        with transaction.atomic():
            # Both checks run again because the password prompts take time. Two runs at once would both have passed them:
            # this row exists in every migrated database, so locking it makes the second wait here and then see the
            # first one's admin.
            ContentType.objects.select_for_update().get(app_label='training', model='athlete')
            self.refuse_if_taken()
            self.refuse_if_registered(email)
            user.save()
            Athlete.objects.create(user=user, name=name, role='admin')
        self.stdout.write(self.style.SUCCESS(f'Admin account created for {email}.'))
        self.stdout.write('After signing in, confirm the email address in My profile, and agree there to the processing '
                          'of training data if you\'ll upload your own rides.')
