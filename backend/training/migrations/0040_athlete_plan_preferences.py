from django.db import migrations, models

STANDING = ('ride_days', 'rest_days', 'long_day', 'strength_per_week')


def copy_from_latest_week(apps, schema_editor):
    # Until now the most recently generated week held the standing choices.
    Athlete = apps.get_model('training', 'Athlete')
    TrainingWeek = apps.get_model('training', 'TrainingWeek')
    for athlete in Athlete.objects.filter(training_weeks__isnull=False).distinct():
        week = TrainingWeek.objects.filter(athlete=athlete).order_by('-updated_at', '-week_start').first()
        prefs = (week.analysis or {}).get('preferences') or {}
        standing = {key: prefs[key] for key in STANDING if key in prefs}
        if standing:
            Athlete.objects.filter(pk=athlete.pk).update(plan_preferences=standing)


class Migration(migrations.Migration):

    dependencies = [
        ('training', '0039_athlete_timezone'),
    ]

    operations = [
        migrations.AddField(
            model_name='athlete',
            name='plan_preferences',
            field=models.JSONField(blank=True, default=dict),
        ),
        migrations.RunPython(copy_from_latest_week, migrations.RunPython.noop),
    ]
