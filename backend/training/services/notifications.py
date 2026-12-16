"""Every email and browser notification a rider can get is set in one place: Profile, Notifications. Each email
links there, and `Athlete.all_emails_off` stops every notification email without changing its own setting."""
from django.conf import settings

SETTINGS_PATH = '/profile#notifications'


def settings_link():
    return settings.FRONTEND_URL.rstrip('/') + SETTINGS_PATH
