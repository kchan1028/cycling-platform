from django.db import migrations, models

# New, purpose-built templates for the three recommendation scenarios that
# didn't already have a close match in the catalog seeded by
# 0009_seed_workout_templates. "Recovery Spin & Flush" from that migration is
# reused as-is for the 'recovery' tag instead of being duplicated here.
NEW_TAGGED_TEMPLATES = [
    {
        'title': 'Endurance Reset',
        'workout_type': 'Endurance',
        'duration_minutes': 60,
        'target_intensity': 0.62,
        'notes': '10 min Z2 55-62% FTP\n45 min Z2 60-65% FTP\n5 min cooldown 50%',
        'steps': [
            {'id': 1, 'type': 'steady', 'durationVal': 10, 'durationUnit': 'min', 'label': 'Z2 Warmup', 'pwrLow': 55, 'pwrHigh': 62, 'cadence': ''},
            {'id': 2, 'type': 'steady', 'durationVal': 45, 'durationUnit': 'min', 'label': 'Endurance', 'pwrLow': 60, 'pwrHigh': 65, 'cadence': ''},
            {'id': 3, 'type': 'steady', 'durationVal': 5, 'durationUnit': 'min', 'label': 'Cooldown', 'pwrLow': 50, 'pwrHigh': 50, 'cadence': ''},
        ],
        'recommendation_tag': 'low_completion',
    },
    {
        'title': 'VO2 5 x 4 min',
        'workout_type': 'VO2',
        'duration_minutes': 75,
        'target_intensity': 1.15,
        'notes': '15 min Z2 55-70% FTP\n5x: 4 min 110-120% / 4 min easy\n20 min cooldown 50%',
        'steps': [
            {'id': 1, 'type': 'steady', 'durationVal': 15, 'durationUnit': 'min', 'label': 'Z2 Warmup', 'pwrLow': 55, 'pwrHigh': 70, 'cadence': ''},
            {'id': 2, 'type': 'repeat', 'reps': 5, 'onDurationVal': 4, 'onDurationUnit': 'min', 'onLabel': 'VO2max', 'onPwr': 115, 'cadence': '', 'offDurationVal': 4, 'offDurationUnit': 'min', 'offLabel': 'Easy Spin', 'offPwr': 55},
            {'id': 3, 'type': 'steady', 'durationVal': 20, 'durationUnit': 'min', 'label': 'Cooldown', 'pwrLow': 50, 'pwrHigh': 50, 'cadence': ''},
        ],
        'recommendation_tag': 'high_readiness',
    },
    {
        'title': 'Aerobic Endurance',
        'workout_type': 'Endurance',
        'duration_minutes': 75,
        'target_intensity': 0.68,
        'notes': '10 min Z2 55-65% FTP\n55 min Z2 65-72% FTP\n10 min cooldown 50%',
        'steps': [
            {'id': 1, 'type': 'steady', 'durationVal': 10, 'durationUnit': 'min', 'label': 'Z2 Warmup', 'pwrLow': 55, 'pwrHigh': 65, 'cadence': ''},
            {'id': 2, 'type': 'steady', 'durationVal': 55, 'durationUnit': 'min', 'label': 'Endurance', 'pwrLow': 65, 'pwrHigh': 72, 'cadence': ''},
            {'id': 3, 'type': 'steady', 'durationVal': 10, 'durationUnit': 'min', 'label': 'Cooldown', 'pwrLow': 50, 'pwrHigh': 50, 'cadence': ''},
        ],
        'recommendation_tag': 'default',
    },
]


def tag_and_seed_recommendation_templates(apps, schema_editor):
    WorkoutTemplate = apps.get_model('training', 'WorkoutTemplate')

    WorkoutTemplate.objects.filter(title='Recovery Spin & Flush').update(recommendation_tag='recovery')

    start_order = WorkoutTemplate.objects.count()
    for offset, tmpl in enumerate(NEW_TAGGED_TEMPLATES):
        WorkoutTemplate.objects.create(order=start_order + offset, **tmpl)


def unseed_recommendation_templates(apps, schema_editor):
    WorkoutTemplate = apps.get_model('training', 'WorkoutTemplate')
    WorkoutTemplate.objects.filter(title__in=[t['title'] for t in NEW_TAGGED_TEMPLATES]).delete()
    WorkoutTemplate.objects.filter(title='Recovery Spin & Flush').update(recommendation_tag='')


class Migration(migrations.Migration):

    dependencies = [
        ('training', '0012_workout_is_draft'),
    ]

    operations = [
        migrations.AddField(
            model_name='workouttemplate',
            name='recommendation_tag',
            field=models.CharField(blank=True, choices=[('recovery', 'Recovery: low readiness or high fatigue'), ('low_completion', 'Recent completion below target'), ('high_readiness', 'High readiness: quality intensity'), ('default', 'Default steady-state recommendation')], default='', max_length=32),
        ),
        migrations.RunPython(tag_and_seed_recommendation_templates, unseed_recommendation_templates),
    ]
