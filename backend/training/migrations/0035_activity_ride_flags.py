from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ('training', '0034_workout_wahoo_sent_snapshot'),
    ]

    operations = [
        migrations.AddField(
            model_name='activity', name='is_indoor',
            field=models.BooleanField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='activity', name='is_race',
            field=models.BooleanField(default=False),
        ),
    ]
