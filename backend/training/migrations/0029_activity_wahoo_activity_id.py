from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ('training', '0028_activity_workout_match_manual'),
    ]

    operations = [
        migrations.AddField(
            model_name='activity',
            name='wahoo_activity_id',
            field=models.BigIntegerField(blank=True, null=True, unique=True),
        ),
    ]
