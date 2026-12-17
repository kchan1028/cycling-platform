from django.db import migrations, models
from django.db.models import Q


def rescan_climbed_rides(apps, schema_editor):
    """Rides with climb efforts saved before heart rate was read are scanned again (on open or by the backfill),
    when they can be read again: from Strava, or a kept FIT file. Their efforts are updated in place."""
    Activity = apps.get_model('training', 'Activity')
    ClimbEffort = apps.get_model('training', 'ClimbEffort')
    Activity.objects.filter(pk__in=ClimbEffort.objects.values('activity_id')).filter(
        Q(saved_recording__isnull=False) | Q(source='strava', strava_id__isnull=False, climbs_denied=False),
    ).update(climbs_checked=False)


class Migration(migrations.Migration):

    dependencies = [
        ('training', '0088_athlete_setup_done'),
    ]

    operations = [
        migrations.AddField(
            model_name='climbeffort',
            name='avg_hr',
            field=models.FloatField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='climbeffort',
            name='heart_rate_read',
            field=models.BooleanField(default=False),
        ),
        migrations.RunPython(rescan_climbed_rides, migrations.RunPython.noop),
    ]
