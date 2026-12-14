"""Freeze Django's clock for the week-boundary spec.

The spec puts this directory on PYTHONPATH, so Python loads it before Django.
E2E_FROZEN_UTC is an aware instant. django.utils.timezone.now is replaced once
that module loads; localdate() reads that now(), so the server's TIME_ZONE and
a rider's zone can fall in different weeks without waiting for Sunday night.
"""
import importlib.abc
import importlib.machinery
import os
import sys
from datetime import datetime, timezone

_raw = os.environ.get('E2E_FROZEN_UTC', '')
if _raw:
    _frozen = datetime.fromisoformat(_raw)
    if _frozen.tzinfo is None:
        _frozen = _frozen.replace(tzinfo=timezone.utc)

    class _Patch(importlib.abc.Loader):
        def __init__(self, real):
            self._real = real

        def create_module(self, spec):
            create = getattr(self._real, 'create_module', None)
            return create(spec) if create else None

        def exec_module(self, module):
            self._real.exec_module(module)
            frozen = _frozen

            def now():
                return frozen

            module.now = now

    class _Finder(importlib.abc.MetaPathFinder):
        def find_spec(self, fullname, path, target=None):
            if fullname != 'django.utils.timezone':
                return None
            sys.meta_path.remove(self)
            spec = importlib.machinery.PathFinder.find_spec(fullname, path)
            if spec is None or spec.loader is None:
                return None
            spec.loader = _Patch(spec.loader)
            return spec

    sys.meta_path.insert(0, _Finder())
