from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ('training', '0033_challenge_registration_joined_on'),
    ]

    operations = [
        migrations.AddField(
            model_name='activity',
            name='best_efforts',
            field=models.JSONField(blank=True, null=True),
        ),
    ]
