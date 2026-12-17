from django.db import migrations, models

RACE_TYPES = [
    ('road_race', 'Road race'), ('criterium', 'Criterium'), ('time_trial', 'Time trial'), ('gravel', 'Gravel'),
    ('mountain_bike', 'Mountain bike'), ('track', 'Track'), ('other', 'Other'),
]


class Migration(migrations.Migration):
    """A race type on rides marked as races and on events. Existing rows stay blank (not set)."""

    dependencies = [
        ('training', '0091_climb_effort_heart_rate'),
    ]

    operations = [
        migrations.AddField(
            model_name='activity',
            name='race_type',
            field=models.CharField(blank=True, choices=RACE_TYPES, default='', max_length=16),
        ),
        migrations.AddField(
            model_name='event',
            name='race_type',
            field=models.CharField(blank=True, choices=RACE_TYPES, default='', max_length=16),
        ),
    ]
