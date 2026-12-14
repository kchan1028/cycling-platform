import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('training', '0060_heart_rate_zone_history'),
    ]

    operations = [
        migrations.CreateModel(
            name='RaceCourse',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('name', models.CharField(blank=True, default='', max_length=120)),
                ('profile', models.JSONField()),
                ('distance_m', models.FloatField()),
                ('climbing_m', models.FloatField()),
                ('cda', models.FloatField(default=0.32)),
                ('crr', models.FloatField(default=0.005)),
                ('bike_kg', models.FloatField(default=9.0)),
                ('uploaded_at', models.DateTimeField(auto_now=True)),
                ('event', models.OneToOneField(on_delete=django.db.models.deletion.CASCADE, related_name='course',
                                               to='training.event')),
            ],
        ),
    ]
