import django.db.models.deletion
from django.db import migrations, models


def seed_current_zones(apps, schema_editor):
    """Each account's current heart-rate zones, undated: when they were set isn't known."""
    Athlete = apps.get_model('training', 'Athlete')
    HeartRateZoneSetting = apps.get_model('training', 'HeartRateZoneSetting')
    rows = []
    for athlete_id, training_zones in Athlete.objects.values_list('id', 'training_zones').iterator():
        zones = training_zones.get('hr_zones') if isinstance(training_zones, dict) else None
        rows.append(HeartRateZoneSetting(athlete_id=athlete_id, zones=zones, effective_at=None))
    HeartRateZoneSetting.objects.bulk_create(rows, batch_size=500)


class Migration(migrations.Migration):

    dependencies = [
        ('training', '0058_athlete_coach_route_sharing'),
    ]

    operations = [
        migrations.CreateModel(
            name='HeartRateZoneSetting',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('zones', models.JSONField(blank=True, null=True)),
                ('effective_at', models.DateTimeField(blank=True, null=True)),
                ('recorded_at', models.DateTimeField(auto_now_add=True)),
                ('athlete', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE,
                                              related_name='heart_rate_zone_history', to='training.athlete')),
            ],
            options={
                'ordering': ['athlete', 'effective_at', 'id'],
                'indexes': [models.Index(fields=['athlete', 'effective_at'], name='training_he_athlete_fa6fc9_idx')],
                'constraints': [models.UniqueConstraint(condition=models.Q(('effective_at__isnull', True)),
                                                        fields=('athlete',), name='one_undated_heart_rate_zones')],
            },
        ),
        migrations.RunPython(seed_current_zones, migrations.RunPython.noop),
    ]
