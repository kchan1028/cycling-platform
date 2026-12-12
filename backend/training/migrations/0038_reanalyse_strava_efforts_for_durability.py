from django.db import migrations


def clear_strava_efforts_without_durability(apps, schema_editor):
    """Strava rides analysed before durability was added have power efforts but no
    'after_kj'. Clearing them puts them back in the queue: they are analysed again
    from Strava when the rider opens or compares them. FIT uploads keep their
    efforts, since the file isn't stored and can't be read again."""
    Activity = apps.get_model('training', 'Activity')
    stale = [
        pk for pk, efforts in Activity.objects.filter(source='strava', best_efforts__isnull=False)
        .values_list('pk', 'best_efforts').iterator()
        if isinstance(efforts, dict) and efforts.get('power') and 'after_kj' not in efforts
    ]
    for start in range(0, len(stale), 500):
        Activity.objects.filter(pk__in=stale[start:start + 500]).update(best_efforts=None)


class Migration(migrations.Migration):
    dependencies = [('training', '0037_athlete_weight_unit')]

    operations = [migrations.RunPython(clear_strava_efforts_without_durability, migrations.RunPython.noop)]
