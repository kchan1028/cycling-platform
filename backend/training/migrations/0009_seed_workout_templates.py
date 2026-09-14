from django.db import migrations

# Individual "quick load" workout presets, moved out of the frontend's
# hardcoded bikeWorkoutTemplates array and into structured DB rows. `steps`
# mirrors the frontend's WorkoutStep shape so the step builder UI can load
# a preset directly instead of only its freeform notes text.
TEMPLATES = [
    {
        'title': 'High Cadence Build & Sprints',
        'workout_type': 'VO2',
        'duration_minutes': 20,
        'target_intensity': 0.78,
        'notes': '10 min Z2 55-70% FTP\n3 min build 70 -> 85%\n3x: 30 sec high cadence 105 rpm / 60 sec easy\n2 min easy',
        'steps': [
            {'id': 1, 'type': 'steady', 'durationVal': 10, 'durationUnit': 'min', 'label': 'Z2 Warmup', 'pwrLow': 55, 'pwrHigh': 70, 'cadence': ''},
            {'id': 2, 'type': 'ramp', 'durationVal': 3, 'durationUnit': 'min', 'label': 'Ramp Build', 'pwrLow': 70, 'pwrHigh': 85, 'cadence': ''},
            {'id': 3, 'type': 'repeat', 'reps': 3, 'onDurationVal': 30, 'onDurationUnit': 'sec', 'onLabel': 'High Cadence', 'onPwr': 110, 'cadence': 105, 'offDurationVal': 60, 'offDurationUnit': 'sec', 'offLabel': 'Easy Recover', 'offPwr': 55},
            {'id': 4, 'type': 'steady', 'durationVal': 2, 'durationUnit': 'min', 'label': 'Easy Cooldown', 'pwrLow': 50, 'pwrHigh': 55, 'cadence': ''},
        ],
    },
    {
        'title': 'Sweet Spot Base (3x15 min)',
        'workout_type': 'Sweet Spot',
        'duration_minutes': 75,
        'target_intensity': 0.88,
        'notes': '15 min Z2 55-70% FTP\n3x: 15 min 88-92% / 5 min easy\n15 min cooldown 50%',
        'steps': [
            {'id': 1, 'type': 'steady', 'durationVal': 15, 'durationUnit': 'min', 'label': 'Z2 Warmup', 'pwrLow': 55, 'pwrHigh': 70, 'cadence': ''},
            {'id': 2, 'type': 'repeat', 'reps': 3, 'onDurationVal': 15, 'onDurationUnit': 'min', 'onLabel': 'Sweet Spot', 'onPwr': 90, 'cadence': '', 'offDurationVal': 5, 'offDurationUnit': 'min', 'offLabel': 'Easy Spin', 'offPwr': 55},
            {'id': 3, 'type': 'steady', 'durationVal': 15, 'durationUnit': 'min', 'label': 'Cooldown', 'pwrLow': 50, 'pwrHigh': 50, 'cadence': ''},
        ],
    },
    {
        'title': 'VO2max Crits (5x4 min)',
        'workout_type': 'VO2',
        'duration_minutes': 60,
        'target_intensity': 1.12,
        'notes': '15 min Z2 55-70% FTP\n5x: 4 min 110-115% / 4 min easy\n15 min cooldown 50%',
        'steps': [
            {'id': 1, 'type': 'steady', 'durationVal': 15, 'durationUnit': 'min', 'label': 'Z2 Warmup', 'pwrLow': 55, 'pwrHigh': 70, 'cadence': ''},
            {'id': 2, 'type': 'repeat', 'reps': 5, 'onDurationVal': 4, 'onDurationUnit': 'min', 'onLabel': 'VO2max', 'onPwr': 112, 'cadence': '', 'offDurationVal': 4, 'offDurationUnit': 'min', 'offLabel': 'Easy Spin', 'offPwr': 55},
            {'id': 3, 'type': 'steady', 'durationVal': 15, 'durationUnit': 'min', 'label': 'Cooldown', 'pwrLow': 50, 'pwrHigh': 50, 'cadence': ''},
        ],
    },
    {
        'title': 'Over-Under Threshold (4x10 min)',
        'workout_type': 'Threshold',
        'duration_minutes': 75,
        'target_intensity': 0.95,
        'notes': '15 min Z2 55-70% FTP\n4x: 10 min 95-105% / 3 min easy\n15 min cooldown 50%',
        'steps': [
            {'id': 1, 'type': 'steady', 'durationVal': 15, 'durationUnit': 'min', 'label': 'Z2 Warmup', 'pwrLow': 55, 'pwrHigh': 70, 'cadence': ''},
            {'id': 2, 'type': 'repeat', 'reps': 4, 'onDurationVal': 10, 'onDurationUnit': 'min', 'onLabel': 'Over-Under', 'onPwr': 100, 'cadence': '', 'offDurationVal': 3, 'offDurationUnit': 'min', 'offLabel': 'Easy Spin', 'offPwr': 55},
            {'id': 3, 'type': 'steady', 'durationVal': 15, 'durationUnit': 'min', 'label': 'Cooldown', 'pwrLow': 50, 'pwrHigh': 50, 'cadence': ''},
        ],
    },
    {
        'title': 'Micro-burst Sprints (30/15 Sets)',
        'workout_type': 'VO2',
        'duration_minutes': 60,
        'target_intensity': 1.25,
        'notes': '15 min Z2 55-70% FTP\n10x: 30 sec high cadence 110 rpm / 15 sec easy\n15 min cooldown 50%',
        'steps': [
            {'id': 1, 'type': 'steady', 'durationVal': 15, 'durationUnit': 'min', 'label': 'Z2 Warmup', 'pwrLow': 55, 'pwrHigh': 70, 'cadence': ''},
            {'id': 2, 'type': 'repeat', 'reps': 10, 'onDurationVal': 30, 'onDurationUnit': 'sec', 'onLabel': 'Micro-burst', 'onPwr': 125, 'cadence': 110, 'offDurationVal': 15, 'offDurationUnit': 'sec', 'offLabel': 'Easy', 'offPwr': 55},
            {'id': 3, 'type': 'steady', 'durationVal': 15, 'durationUnit': 'min', 'label': 'Cooldown', 'pwrLow': 50, 'pwrHigh': 50, 'cadence': ''},
        ],
    },
    {
        'title': 'Gran Fondo Endurance Ride',
        'workout_type': 'Endurance',
        'duration_minutes': 150,
        'target_intensity': 0.68,
        'notes': '15 min Z2 55-70% FTP\n120 min Z2 65-72% FTP\n15 min cooldown 50%',
        'steps': [
            {'id': 1, 'type': 'steady', 'durationVal': 15, 'durationUnit': 'min', 'label': 'Z2 Warmup', 'pwrLow': 55, 'pwrHigh': 70, 'cadence': ''},
            {'id': 2, 'type': 'steady', 'durationVal': 120, 'durationUnit': 'min', 'label': 'Endurance', 'pwrLow': 65, 'pwrHigh': 72, 'cadence': ''},
            {'id': 3, 'type': 'steady', 'durationVal': 15, 'durationUnit': 'min', 'label': 'Cooldown', 'pwrLow': 50, 'pwrHigh': 50, 'cadence': ''},
        ],
    },
    {
        'title': 'Recovery Spin & Flush',
        'workout_type': 'Recovery',
        'duration_minutes': 45,
        'target_intensity': 0.50,
        'notes': '45 min easy spin 50% FTP',
        'steps': [
            {'id': 1, 'type': 'steady', 'durationVal': 45, 'durationUnit': 'min', 'label': 'Recovery Spin', 'pwrLow': 50, 'pwrHigh': 50, 'cadence': ''},
        ],
    },
]

# Multi-day "group templates" - the weekly bundles previously hardcoded in
# the frontend's handleApplyTrainingPlan planTemplates object.
GROUPS = [
    {
        'key': 'crit',
        'name': 'Criterium Prep Week',
        'description': 'A week of race-specific intensity for criterium and short-course prep.',
        'items': [
            {
                'day_offset': 0, 'title': 'Sweet Spot 3x12 min', 'workout_type': 'Sweet Spot',
                'duration_minutes': 75, 'target_intensity': 0.88, 'notes': 'Target 88-92% FTP',
                'steps': [
                    {'id': 1, 'type': 'steady', 'durationVal': 15, 'durationUnit': 'min', 'label': 'Warmup', 'pwrLow': 55, 'pwrHigh': 70, 'cadence': ''},
                    {'id': 2, 'type': 'repeat', 'reps': 3, 'onDurationVal': 12, 'onDurationUnit': 'min', 'onLabel': 'Sweet Spot', 'onPwr': 90, 'cadence': '', 'offDurationVal': 5, 'offDurationUnit': 'min', 'offLabel': 'Easy Spin', 'offPwr': 55},
                    {'id': 3, 'type': 'steady', 'durationVal': 9, 'durationUnit': 'min', 'label': 'Cooldown', 'pwrLow': 50, 'pwrHigh': 50, 'cadence': ''},
                ],
            },
            {
                'day_offset': 1, 'title': 'Recovery Spin', 'workout_type': 'Recovery',
                'duration_minutes': 45, 'target_intensity': 0.50, 'notes': 'Spin easy cadence > 90 rpm',
                'steps': [
                    {'id': 1, 'type': 'steady', 'durationVal': 45, 'durationUnit': 'min', 'label': 'Recovery Spin', 'pwrLow': 50, 'pwrHigh': 50, 'cadence': 90},
                ],
            },
            {
                'day_offset': 2, 'title': 'VO2max 5x4 min Intervals', 'workout_type': 'VO2',
                'duration_minutes': 60, 'target_intensity': 1.12, 'notes': 'Crits preparation, 4 min rest',
                'steps': [
                    {'id': 1, 'type': 'steady', 'durationVal': 10, 'durationUnit': 'min', 'label': 'Warmup', 'pwrLow': 55, 'pwrHigh': 70, 'cadence': ''},
                    {'id': 2, 'type': 'repeat', 'reps': 5, 'onDurationVal': 4, 'onDurationUnit': 'min', 'onLabel': 'VO2max', 'onPwr': 112, 'cadence': '', 'offDurationVal': 4, 'offDurationUnit': 'min', 'offLabel': 'Easy Spin', 'offPwr': 55},
                    {'id': 3, 'type': 'steady', 'durationVal': 10, 'durationUnit': 'min', 'label': 'Cooldown', 'pwrLow': 50, 'pwrHigh': 50, 'cadence': ''},
                ],
            },
            {
                'day_offset': 3, 'title': 'Zone 2 Endurance Ride', 'workout_type': 'Endurance',
                'duration_minutes': 90, 'target_intensity': 0.65, 'notes': 'Aerobic base maintenance',
                'steps': [
                    {'id': 1, 'type': 'steady', 'durationVal': 90, 'durationUnit': 'min', 'label': 'Zone 2 Endurance', 'pwrLow': 65, 'pwrHigh': 75, 'cadence': ''},
                ],
            },
            {
                'day_offset': 4, 'title': 'Rest & Stretch', 'workout_type': 'Rest',
                'duration_minutes': 0, 'target_intensity': 0.0, 'notes': 'Complete rest day',
                'steps': [],
            },
            {
                'day_offset': 5, 'title': 'Micro-burst Sprints 30/15', 'workout_type': 'VO2',
                'duration_minutes': 60, 'target_intensity': 1.25, 'notes': '2 sets of 10x [30s @ 125% / 15s rest]',
                'steps': [
                    {'id': 1, 'type': 'steady', 'durationVal': 10, 'durationUnit': 'min', 'label': 'Warmup', 'pwrLow': 55, 'pwrHigh': 70, 'cadence': ''},
                    {'id': 2, 'type': 'repeat', 'reps': 10, 'onDurationVal': 30, 'onDurationUnit': 'sec', 'onLabel': 'Micro-burst Set 1', 'onPwr': 125, 'cadence': '', 'offDurationVal': 15, 'offDurationUnit': 'sec', 'offLabel': 'Easy', 'offPwr': 55},
                    {'id': 3, 'type': 'steady', 'durationVal': 5, 'durationUnit': 'min', 'label': 'Between Sets', 'pwrLow': 50, 'pwrHigh': 50, 'cadence': ''},
                    {'id': 4, 'type': 'repeat', 'reps': 10, 'onDurationVal': 30, 'onDurationUnit': 'sec', 'onLabel': 'Micro-burst Set 2', 'onPwr': 125, 'cadence': '', 'offDurationVal': 15, 'offDurationUnit': 'sec', 'offLabel': 'Easy', 'offPwr': 55},
                    {'id': 5, 'type': 'steady', 'durationVal': 7, 'durationUnit': 'min', 'label': 'Cooldown', 'pwrLow': 50, 'pwrHigh': 50, 'cadence': ''},
                ],
            },
            {
                'day_offset': 6, 'title': 'Long Sunday Endurance', 'workout_type': 'Endurance',
                'duration_minutes': 120, 'target_intensity': 0.68, 'notes': 'Group or solo aerobic ride',
                'steps': [
                    {'id': 1, 'type': 'steady', 'durationVal': 120, 'durationUnit': 'min', 'label': 'Endurance', 'pwrLow': 65, 'pwrHigh': 72, 'cadence': ''},
                ],
            },
        ],
    },
    {
        'key': 'base',
        'name': 'Base Building Week',
        'description': 'A week of aerobic base building with light tempo and sweet spot stimulus.',
        'items': [
            {
                'day_offset': 0, 'title': 'Zone 2 Endurance 90m', 'workout_type': 'Endurance',
                'duration_minutes': 90, 'target_intensity': 0.65, 'notes': 'Aerobic base building',
                'steps': [
                    {'id': 1, 'type': 'steady', 'durationVal': 90, 'durationUnit': 'min', 'label': 'Zone 2 Endurance', 'pwrLow': 65, 'pwrHigh': 75, 'cadence': ''},
                ],
            },
            {
                'day_offset': 1, 'title': 'Sweet Spot 2x20 min', 'workout_type': 'Sweet Spot',
                'duration_minutes': 75, 'target_intensity': 0.88, 'notes': '20m @ 88-90% FTP (5m rest)',
                'steps': [
                    {'id': 1, 'type': 'steady', 'durationVal': 15, 'durationUnit': 'min', 'label': 'Warmup', 'pwrLow': 55, 'pwrHigh': 70, 'cadence': ''},
                    {'id': 2, 'type': 'repeat', 'reps': 2, 'onDurationVal': 20, 'onDurationUnit': 'min', 'onLabel': 'Sweet Spot', 'onPwr': 89, 'cadence': '', 'offDurationVal': 5, 'offDurationUnit': 'min', 'offLabel': 'Easy Spin', 'offPwr': 55},
                    {'id': 3, 'type': 'steady', 'durationVal': 10, 'durationUnit': 'min', 'label': 'Cooldown', 'pwrLow': 50, 'pwrHigh': 50, 'cadence': ''},
                ],
            },
            {
                'day_offset': 2, 'title': 'Recovery Spin 45m', 'workout_type': 'Recovery',
                'duration_minutes': 45, 'target_intensity': 0.50, 'notes': 'Flush legs, light spinning',
                'steps': [
                    {'id': 1, 'type': 'steady', 'durationVal': 45, 'durationUnit': 'min', 'label': 'Recovery Spin', 'pwrLow': 50, 'pwrHigh': 50, 'cadence': ''},
                ],
            },
            {
                'day_offset': 3, 'title': 'Zone 2 Tempo Blends 2h', 'workout_type': 'Tempo',
                'duration_minutes': 120, 'target_intensity': 0.76, 'notes': 'Include 3x10m tempo efforts',
                'steps': [
                    {'id': 1, 'type': 'steady', 'durationVal': 20, 'durationUnit': 'min', 'label': 'Warmup', 'pwrLow': 55, 'pwrHigh': 70, 'cadence': ''},
                    {'id': 2, 'type': 'repeat', 'reps': 3, 'onDurationVal': 10, 'onDurationUnit': 'min', 'onLabel': 'Tempo', 'onPwr': 78, 'cadence': '', 'offDurationVal': 10, 'offDurationUnit': 'min', 'offLabel': 'Zone 2', 'offPwr': 65},
                    {'id': 3, 'type': 'steady', 'durationVal': 10, 'durationUnit': 'min', 'label': 'Cooldown', 'pwrLow': 50, 'pwrHigh': 50, 'cadence': ''},
                ],
            },
            {
                'day_offset': 4, 'title': 'Rest Day', 'workout_type': 'Rest',
                'duration_minutes': 0, 'target_intensity': 0.0, 'notes': 'Rest & foam rolling',
                'steps': [],
            },
            {
                'day_offset': 5, 'title': 'Weekend Long Base Ride', 'workout_type': 'Endurance',
                'duration_minutes': 180, 'target_intensity': 0.68, 'notes': '3 hour steady aerobic ride',
                'steps': [
                    {'id': 1, 'type': 'steady', 'durationVal': 180, 'durationUnit': 'min', 'label': 'Endurance', 'pwrLow': 65, 'pwrHigh': 72, 'cadence': ''},
                ],
            },
            {
                'day_offset': 6, 'title': 'Recovery Spin 30m', 'workout_type': 'Recovery',
                'duration_minutes': 30, 'target_intensity': 0.48, 'notes': 'Easy recovery',
                'steps': [
                    {'id': 1, 'type': 'steady', 'durationVal': 30, 'durationUnit': 'min', 'label': 'Recovery Spin', 'pwrLow': 48, 'pwrHigh': 48, 'cadence': ''},
                ],
            },
        ],
    },
]


def seed_templates(apps, schema_editor):
    WorkoutTemplate = apps.get_model('training', 'WorkoutTemplate')
    WorkoutTemplateGroup = apps.get_model('training', 'WorkoutTemplateGroup')
    WorkoutTemplateGroupItem = apps.get_model('training', 'WorkoutTemplateGroupItem')

    for order, tmpl in enumerate(TEMPLATES):
        WorkoutTemplate.objects.create(
            title=tmpl['title'],
            workout_type=tmpl['workout_type'],
            duration_minutes=tmpl['duration_minutes'],
            target_intensity=tmpl['target_intensity'],
            notes=tmpl['notes'],
            steps=tmpl['steps'],
            order=order,
        )

    for group_order, group in enumerate(GROUPS):
        group_obj = WorkoutTemplateGroup.objects.create(
            key=group['key'],
            name=group['name'],
            description=group['description'],
            order=group_order,
        )
        for item_order, item in enumerate(group['items']):
            WorkoutTemplateGroupItem.objects.create(
                group=group_obj,
                day_offset=item['day_offset'],
                title=item['title'],
                workout_type=item['workout_type'],
                duration_minutes=item['duration_minutes'],
                target_intensity=item['target_intensity'],
                notes=item['notes'],
                steps=item['steps'],
                order=item_order,
            )


def unseed_templates(apps, schema_editor):
    WorkoutTemplate = apps.get_model('training', 'WorkoutTemplate')
    WorkoutTemplateGroup = apps.get_model('training', 'WorkoutTemplateGroup')
    WorkoutTemplate.objects.all().delete()
    WorkoutTemplateGroup.objects.all().delete()


class Migration(migrations.Migration):

    dependencies = [
        ('training', '0008_workouttemplate_workouttemplategroup_and_more'),
    ]

    operations = [
        migrations.RunPython(seed_templates, unseed_templates),
    ]
