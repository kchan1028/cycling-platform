"""What each bike-computer path actually supports in this app. The UI renders
from this table instead of scattering platform conditionals, and a platform is
only offered when `available` is True.

Garmin Training API and Wahoo Cloud API both require developer-program
approval we don't have yet, so direct sync is off. Flip `available` (and add the
OAuth connection + adapter) once approved; the canonical workout from
training.services.workout_structure is the adapter input either way.
"""

PLATFORMS = {
    'fit': {
        'label': 'Download .FIT',
        'kind': 'download',
        'available': True,
        'structured_workout': True,
        'full_training_plan': True,     # as a .zip of one FIT file per workout
        'scheduled_date': False,        # FIT Workout files carry no calendar date
        'direct_sync': False,
        'help': ('Downloads a FIT Workout file to this device; nothing is sent to Garmin or Wahoo. '
                 'Garmin Edge: connect by USB and copy it into the Garmin/NewFiles folder.'),
    },
    'garmin': {
        'label': 'Send to Garmin Connect',
        'kind': 'sync',
        'available': False,
        'structured_workout': True,
        'full_training_plan': True,
        'scheduled_date': True,
        'direct_sync': True,
        'help': 'Requires Garmin Connect Developer Program (Training API) approval.',
    },
    'wahoo': {
        'label': 'Send to Wahoo',
        'kind': 'sync',
        'available': False,
        'structured_workout': True,
        'full_training_plan': False,
        'scheduled_date': True,
        'direct_sync': True,
        'help': 'Requires an approved Wahoo Cloud API production app and Wahoo\'s plan file specification.',
    },
}


def available_platforms():
    return [{'key': key, **spec} for key, spec in PLATFORMS.items() if spec['available']]
