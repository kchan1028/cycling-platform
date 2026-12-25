"""Stand-in for Strava ride streams during the season-zone backfill spec.

The spec puts this directory on PYTHONPATH for the backfill command only, so
Python loads it before Django. Each streams request is appended to
STRAVA_STREAM_LOG. Any other call to strava.com fails here instead of using
the network.
"""
import json
import os
import re

import requests

_get = requests.get
_STREAM = re.compile(r'https://www\.strava\.com/api/v3/activities/(\d+)/streams')
# Four steady seconds at 130 W. Long enough for a one-second power best, so the
# refresh saves endurance zone time and leaves the ride's stored efforts in place.
_PAYLOAD = {
    'time': {'data': [0, 2, 4]},
    'watts': {'data': [130, 130, 130]},
    'heartrate': {'data': [135, 135, 135]},
}


class _Response:
    def __init__(self, payload):
        self.status_code = 200
        self._payload = payload
        self.text = json.dumps(payload)

    def json(self):
        return self._payload

    def raise_for_status(self):
        return None


def _stub_get(url, *args, **kwargs):
    if isinstance(url, str) and 'strava.com' in url:
        match = _STREAM.search(url)
        if not match:
            raise RuntimeError(f'Unexpected Strava request: {url}')
        path = os.environ.get('STRAVA_STREAM_LOG', '')
        if path:
            with open(path, 'a', encoding='utf-8') as handle:
                handle.write(match.group(1) + '\n')
        return _Response(_PAYLOAD)
    return _get(url, *args, **kwargs)


requests.get = _stub_get
