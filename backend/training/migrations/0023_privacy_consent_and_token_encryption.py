from django.db import migrations, models

import training.fields


def encrypt_existing_tokens(apps, schema_editor):
    # Plaintext tokens read back unchanged; saving writes them encrypted.
    Athlete = apps.get_model('training', 'Athlete')
    for athlete in Athlete.objects.exclude(strava_access_token__isnull=True).iterator():
        athlete.save(update_fields=['strava_access_token', 'strava_refresh_token'])


class Migration(migrations.Migration):

    dependencies = [
        ('training', '0022_training_week'),
    ]

    operations = [
        migrations.AlterField(
            model_name='athlete',
            name='strava_access_token',
            field=training.fields.EncryptedTextField(blank=True, null=True),
        ),
        migrations.AlterField(
            model_name='athlete',
            name='strava_refresh_token',
            field=training.fields.EncryptedTextField(blank=True, null=True),
        ),
        migrations.AddField(model_name='athlete', name='birth_year', field=models.PositiveSmallIntegerField(blank=True, null=True)),
        migrations.AddField(model_name='athlete', name='guardian_consent_at', field=models.DateTimeField(blank=True, null=True)),
        migrations.AddField(model_name='athlete', name='health_data_consent_at', field=models.DateTimeField(blank=True, null=True)),
        migrations.AddField(model_name='athlete', name='health_data_consent_version', field=models.CharField(blank=True, default='', max_length=16)),
        migrations.AddField(model_name='athlete', name='email_verified_at', field=models.DateTimeField(blank=True, null=True)),
        migrations.AddField(model_name='athlete', name='retention_notice_sent_at', field=models.DateTimeField(blank=True, null=True)),
        migrations.RunPython(encrypt_existing_tokens, migrations.RunPython.noop),
    ]
