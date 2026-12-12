from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ('training', '0032_ride_feedback_db_cascade'),
    ]

    operations = [
        migrations.AddField(
            model_name='activity',
            name='best_efforts',
            field=models.JSONField(blank=True, null=True),
        ),
    ]
