"""Stand-in for Strava's activity list during the elevation spec.

The spec puts this directory on PYTHONPATH, so Python loads it before Django.
The activity JSON is reread on every request from STRAVA_ACTIVITIES_FIXTURE,
which lets one test change the elevation Strava reports between syncs.
Any other call to strava.com fails here instead of using the network.
"""
import json
import os

import requests

_get = requests.get
_post = requests.post


class _Response:
    def __init__(self, payload):
        self.status_code = 200
        self._payload = payload
        self.text = json.dumps(payload, allow_nan=True)

    def json(self):
        return self._payload

    def raise_for_status(self):
        return None


def _activities():
    path = os.environ.get('STRAVA_ACTIVITIES_FIXTURE', '')
    if not path:
        return []
    with open(path, encoding='utf-8') as handle:
        # NaN and Infinity are not standard JSON; the spec writes them on purpose.
        return json.loads(handle.read(), parse_constant=lambda token: float(token))


def _stub_get(url, *args, **kwargs):
    if isinstance(url, str) and 'strava.com' in url:
        if '/api/v3/athlete/activities' not in url:
            raise RuntimeError(f'Unexpected Strava request: {url}')
        return _Response(_activities())
    return _get(url, *args, **kwargs)


def _stub_post(url, *args, **kwargs):
    if isinstance(url, str) and 'strava.com' in url:
        raise RuntimeError(f'Unexpected Strava request: {url}')
    return _post(url, *args, **kwargs)


requests.get = _stub_get
requests.post = _stub_post
