"""Output adapters for the canonical workout (training.services.workout_structure).

Each exporter exposes key/extension/content_type, check(workout, athlete) ->
issues and render(workout, athlete, **opts) -> bytes. A future Garmin Training
API or Wahoo adapter takes the same canonical workout as input.
"""
from types import SimpleNamespace

from . import fit as _fit
from .trainer import Erg, Zwo

Fit = SimpleNamespace(key=_fit.KEY, extension=_fit.EXTENSION, content_type=_fit.CONTENT_TYPE,
                      check=_fit.check, render=_fit.render)

EXPORTERS = {exporter.key: exporter for exporter in (Fit, Zwo, Erg)}


def blocking(issues):
    return [issue for issue in issues if issue['severity'] == 'blocking']
