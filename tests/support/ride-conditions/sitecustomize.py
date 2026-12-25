"""Stand-in for Strava ride streams during the ride-conditions spec.

The spec puts this directory on PYTHONPATH for the API process and the backfill
command, so Python loads it before Django. Each streams request is appended to
STRAVA_STREAM_LOG as JSON. An id listed in STRAVA_GONE_IDS (comma-separated,
read on every request) answers 404. Any other call to strava.com fails here
instead of using the network.
"""
import json
import os
import re

import requests

_get = requests.get
_STREAM = re.compile(r'https://www\.strava\.com/api/v3/activities/(\d+)/streams')
# 61 samples, one per second. The first 30 are riding at 28 °C and 1500 m;
# the rest are stopped at 40 °C and 2000 m, which must not enter the averages.
SECONDS = 61
MOVING = 30
_PAYLOAD = {
    'time': {'data': list(range(SECONDS))},
    'watts': {'data': [200] * SECONDS},
    'cadence': {'data': [90] * SECONDS},
    'heartrate': {'data': [145] * SECONDS},
    'temp': {'data': [28] * MOVING + [40] * (SECONDS - MOVING)},
    'altitude': {'data': [1500.0] * MOVING + [2000.0] * (SECONDS - MOVING)},
    'moving': {'data': [True] * MOVING + [False] * (SECONDS - MOVING)},
    'distance': {'data': [index * 8 for index in range(SECONDS)]},
    'velocity_smooth': {'data': [8.0] * SECONDS},
    'latlng': {'data': [[37.8, -122.27] for _ in range(SECONDS)]},
}


class _Response:
    def __init__(self, payload, status_code):
        self.status_code = status_code
        self._payload = payload
        self.text = json.dumps(payload)

    def json(self):
        return self._payload

    def raise_for_status(self):
        if self.status_code >= 400:
            raise requests.HTTPError(f'status {self.status_code}')


def _stub_get(url, *args, **kwargs):
    if isinstance(url, str) and 'strava.com' in url:
        match = _STREAM.search(url)
        if not match:
            raise RuntimeError(f'Unexpected Strava request: {url}')
        params = kwargs.get('params') or {}
        path = os.environ.get('STRAVA_STREAM_LOG', '')
        if path:
            with open(path, 'a', encoding='utf-8') as handle:
                handle.write(json.dumps({'id': match.group(1), 'keys': params.get('keys', '')}) + '\n')
        gone = {item.strip() for item in os.environ.get('STRAVA_GONE_IDS', '').split(',') if item.strip()}
        if match.group(1) in gone:
            return _Response({}, 404)
        return _Response(_PAYLOAD, 200)
    return _get(url, *args, **kwargs)


requests.get = _stub_get
