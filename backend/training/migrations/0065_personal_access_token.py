from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [('training', '0064_sensor_corrections')]

    operations = [
        migrations.CreateModel(
            name='PersonalAccessToken',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('digest', models.CharField(editable=False, max_length=64)),
                ('expires_at', models.DateTimeField()),
                ('athlete', models.OneToOneField(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='personal_access_token', to='training.athlete',
                )),
            ],
        ),
    ]
