from django.contrib import admin

from .models import Athlete, Event


@admin.register(Athlete)
class AthleteAdmin(admin.ModelAdmin):
    # role is the reason this is registered at all: 'admin' can only be
    # granted here (self-registration explicitly rejects it), so a
    # superuser sets it by editing an existing athlete's role to Admin.
    list_display = ('name', 'login', 'role', 'home_location')
    list_filter = ('role',)
    search_fields = ('name', 'user__email', 'user__username', 'home_location')
    # Only the athlete gives or withdraws these, so staff see them but can't set them, and
    # saving a form opened earlier can't restore a choice the athlete has since withdrawn.
    readonly_fields = ('health_data_consent_at', 'health_data_consent_version', 'coach_route_sharing_at')

    @admin.display(description='Login', ordering='user__email')
    def login(self, athlete):
        # The email is the login; accounts that predate email sign-in and
        # haven't added one still show their username.
        return (athlete.user.email or athlete.user.username) if athlete.user else ''


@admin.register(Event)
class EventAdmin(admin.ModelAdmin):
    list_display = ('title', 'event_type', 'event_date', 'visibility', 'location', 'athlete', 'created_by')
    list_filter = ('visibility', 'event_type')
    search_fields = ('title', 'location')
