from django.db import migrations, models


def keep_bike_reminder_channels(apps, schema_editor):
    # Bike service reminders used the coaching message email and browser switches until now; each rider keeps
    # what they had, so nothing they turned off is turned back on.
    Athlete = apps.get_model('training', 'Athlete')
    Athlete.objects.filter(message_daily_email=True).update(bike_service_email=True)


class Migration(migrations.Migration):

    dependencies = [
        ('training', '0084_bike_service_reminders'),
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
        migrations.AddField(
            model_name='athlete',
            name='bike_service_email',
            field=models.BooleanField(default=False),
        ),
        migrations.AddField(
            model_name='athlete',
            name='bike_service_push',
            field=models.BooleanField(default=True),
        ),
        migrations.RunPython(keep_bike_reminder_channels, migrations.RunPython.noop),
    ]
