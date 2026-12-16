from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('training', '0082_power_profile_goals'),
    ]

    operations = [
        migrations.AddField(
            model_name='athlete',
            name='message_push',
            field=models.BooleanField(default=True),
        ),
        migrations.AddField(
            model_name='athlete',
            name='all_emails_off',
            field=models.BooleanField(default=False),
        ),
    ]
