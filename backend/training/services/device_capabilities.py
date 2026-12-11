"""What each bike-computer path actually supports in this app. The UI renders
from this table instead of scattering platform conditionals, and a platform is
only offered when `available` is True.

Garmin (Training API) and Wahoo (Cloud API) are each offered once their
credentials are configured; see training.services.garmin / .wahoo. The canonical workout from
training.services.workout_structure is every adapter's input.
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
        'available': None,              # when GARMIN_CLIENT_ID/SECRET are set
        'structured_workout': True,
        'full_training_plan': True,
        'scheduled_date': True,
        'direct_sync': True,
        'help': ('Adds the workout to your Garmin Connect calendar on its date. Your watch or Edge gets it '
                 'on its next sync.'),
    },
    'wahoo': {
        'label': 'Send to Wahoo',
        'kind': 'sync',
        'available': None,              # when WAHOO_CLIENT_ID/SECRET are set
        'structured_workout': True,
        'full_training_plan': False,
        'scheduled_date': True,
        'direct_sync': True,
        'help': ('Adds the workout to your Wahoo account on its date. Your ELEMNT shows it from that day '
                 'to six days ahead, once it syncs.'),
    },
}


def _is_available(key, spec):
    if spec['available'] is None:
        if key == 'wahoo':
            from training.services.wahoo import is_configured
        else:
            from training.services.garmin import is_configured
        return is_configured()
    return spec['available']


def available_platforms():
    return [{'key': key, **spec, 'available': True} for key, spec in PLATFORMS.items() if _is_available(key, spec)]


def unavailable_platforms():
    return [{'key': key, **spec, 'available': False} for key, spec in PLATFORMS.items() if not _is_available(key, spec)]
