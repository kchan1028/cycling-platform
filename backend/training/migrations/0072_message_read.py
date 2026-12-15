import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('training', '0071_workout_interval_result'),
    ]

    operations = [
        migrations.CreateModel(
            name='MessageRead',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('last_read_id', models.PositiveBigIntegerField()),
                ('link', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.CASCADE, related_name='message_reads', to='training.coachathlete')),
                ('viewer', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='message_reads', to='training.athlete')),
            ],
            options={
                'constraints': [
                    models.UniqueConstraint(fields=('viewer', 'link'), name='one_thread_read_per_viewer'),
                    models.UniqueConstraint(condition=models.Q(('link__isnull', True)), fields=('viewer',), name='one_announcement_read_per_viewer'),
                ],
            },
        ),
    ]
