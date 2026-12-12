from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ('training', '0034_workout_wahoo_sent_snapshot'),
    ]

    operations = [
        migrations.AddField(
            model_name='activity',
            name='best_efforts',
            field=models.JSONField(blank=True, null=True),
        ),
    ]
