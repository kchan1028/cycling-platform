"""The result of an out-and-back drag test: each pair's drag area, each position's average, and whether they differ.

Everything is worked out when it is read, from the passes saved with the ride (services/drag_test.py) and what the rider
entered, so a corrected weight, tyre or name shows at once."""
import hashlib
import json
from math import sqrt

from training.models.drag_test import DEFAULT_BIKE_KG, DEFAULT_CRR

from . import analysis_rules as rules
from .drag_test import can_test_drag, drag_area
from .performance import effort_weight

# Student's t, two-sided 95%, by degrees of freedom. More pairs than this use the last value, which is a little strict.
T_95 = {2: 4.303, 3: 3.182, 4: 2.776, 5: 2.571, 6: 2.447, 7: 2.365, 8: 2.306, 9: 2.262, 10: 2.228}

SAME_PAIR_SECONDS = 15   # a pair found again starts and ends within seconds of where it did; no pass is this short


def saved_runs(ride):
    """The out-and-back pairs saved with a ride; [] when none were found, its page was never opened, or the ride has since
    been corrected to one that can't be a test, such as an indoor ride."""
    if not can_test_drag(ride):
        return []
    return (ride.best_efforts or {}).get('drag_runs') or [] if isinstance(ride.best_efforts, dict) else []


def analysis_id(runs):
    """Names an analysis by everything it found in the passes, so the ride page can tell whether the drag test it reads
    belongs to the timeline it shows. Numbers are written one way, since a database may give 0.0 back for -0.0."""
    def plain(value):
        if isinstance(value, dict):
            return {key: plain(item) for key, item in value.items()}
        if isinstance(value, (list, tuple)):
            return [plain(item) for item in value]
        return float(value) + 0.0 if isinstance(value, (int, float)) and not isinstance(value, bool) else value
    return hashlib.sha256(json.dumps(plain(runs), sort_keys=True).encode()).hexdigest()[:16]


def _same_pair(run, setup):
    """Whether a named pair is this one. Both its start and its end must be where they were, give or take a few seconds,
    which only one pair can match, so a pair that a new analysis splits or joins, however unevenly, is another one."""
    return all(abs(run[end] - setup[end]) <= SAME_PAIR_SECONDS for end in ('start_seconds', 'end_seconds'))


def with_names(setups, sent):
    """The saved names with the ones sent put in: a blank clears its pair's name, and a pair that wasn't sent keeps its
    name, since a sensor correction may have left it out of the page the rider saved from. The latest names go last."""
    kept = [setup for setup in setups if not any(_same_pair(pair, setup) for pair in sent)]
    return kept + [dict(pair) for pair in sent if pair['name']]


def _name(run, setups):
    """The name of the saved pair ridden at the same time as this one. When new analyses moved a pair far enough to be named
    twice and then back between the two, both match, and the name the rider entered last is the one they meant."""
    return next((setup['name'] for setup in reversed(setups) if _same_pair(run, setup)), None)


def _positions(pairs):
    """The usable pairs grouped by name, lowest average drag area first. Capitals don't make a different position."""
    groups = {}
    for pair in pairs:
        if pair['setup'] and pair['cda'] is not None:
            groups.setdefault(pair['setup'].casefold(), (pair['setup'], []))[1].append(pair['cda'])
    return sorted(({'name': name, 'values': values, 'cda': sum(values) / len(values)} for name, values in groups.values()),
                  key=lambda position: position['cda'])


def _compare(positions):
    """The lowest position with enough pairs against each other one. A difference is 'lower' only when chance would seldom make one as large
    with this spread between pairs, and it is large enough to matter; otherwise 'unclear', or 'too_few' pairs to tell."""
    if len(positions) < 2:
        return []
    # One lucky pair mustn't keep the well-measured positions from being compared with each other.
    base = next((position for position in positions if len(position['values']) >= rules.DRAG_MIN_PAIRS), positions[0])
    comparisons = []
    for position in positions:
        if position is base:
            continue
        lowest, other = sorted((base, position), key=lambda item: item['cda'])
        first, second = lowest['values'], other['values']
        difference = other['cda'] - lowest['cda']
        pct = 100 * difference / other['cda']
        status = 'too_few'
        if min(len(first), len(second)) >= rules.DRAG_MIN_PAIRS:
            freedom = len(first) + len(second) - 2
            spread = sum((value - item['cda']) ** 2 for item in (lowest, other) for value in item['values'])
            error = sqrt(spread / freedom * (1 / len(first) + 1 / len(second)))
            clear = difference > T_95[min(freedom, max(T_95))] * error and pct >= rules.DRAG_CHANGE_PCT
            status = 'lower' if clear else 'unclear'
        comparisons.append({'lower': lowest['name'], 'higher': other['name'], 'cda': round(difference, 3),
                            'pct': round(pct, 1), 'status': status})
    return comparisons


def previous_inputs(ride):
    """The bike weight and tyres of the rider's latest other test, as a starting point for this one."""
    from training.models import DragTest
    test = DragTest.objects.filter(activity__athlete_id=ride.athlete_id).exclude(activity=ride).order_by(
        '-activity__started_at', '-pk').first()
    return {'bike_kg': test.bike_kg if test else DEFAULT_BIKE_KG, 'crr': test.crr if test else DEFAULT_CRR}


def drag_result(ride, test, weight_on=None, confirmed=None):
    """A ride's drag test. `test`: what the rider entered (a DragTest), or None before they did. `weight_on` and
    `confirmed` are passed when many tests are read, so each isn't looked up again for every test."""
    rider_kg = (weight_on or effort_weight(ride.athlete))(ride.started_at)
    inputs = {'bike_kg': test.bike_kg, 'crr': test.crr} if test else previous_inputs(ride)
    pairs, runs = [], saved_runs(ride)
    for run in runs:
        answer = {'cda': None, 'wind_ms': None, 'problem': run['problem']}
        if run['problem'] is None and rider_kg:
            answer = drag_area(run, rider_kg + inputs['bike_kg'], inputs['crr'])
        pairs.append({'start_seconds': run['start_seconds'], 'end_seconds': run['end_seconds'],
                      'setup': _name(run, test.setups) if test else None, **answer})
    positions = _positions(pairs)

    def rounded(value, places):
        return None if value is None else round(value, places)
    return {
        'saved': test is not None,
        'analysis': analysis_id(runs),
        'inputs': {'rider_kg': rider_kg, **inputs},
        'pairs': [{**pair, 'cda': rounded(pair['cda'], 3), 'wind_ms': rounded(pair['wind_ms'], 1)} for pair in pairs],
        'positions': [{'name': position['name'], 'pairs': len(position['values']), 'cda': round(position['cda'], 3),
                       'low': round(min(position['values']), 3), 'high': round(max(position['values']), 3)}
                      for position in positions],
        'comparisons': _compare(positions),
        'rule_confirmed': rules.confirmed('drag_test') if confirmed is None else confirmed,
        'rule': {'min_pass_metres': rules.DRAG_MIN_PASS_METRES, 'min_speed_kmh': rules.DRAG_MIN_SPEED_KMH,
                 'max_wind_ms': rules.DRAG_MAX_WIND_MS, 'min_pairs': rules.DRAG_MIN_PAIRS,
                 'change_pct': rules.DRAG_CHANGE_PCT},
    }


def drag_tests(athlete):
    """The rider's tests with a named pair, newest first, including those with no drag area to show (no confirmed weight,
    or no usable pair), whose `positions` are empty. Each is judged on its own: another day's wind, road and
    clothes differ, so tests aren't compared with each other."""
    from training.models import DragTest
    weight_on, confirmed = effort_weight(athlete), rules.confirmed('drag_test')
    tests = DragTest.objects.filter(activity__athlete=athlete).select_related('activity__athlete').order_by(
        '-activity__started_at', '-pk')
    found = []
    for test in tests:
        result = drag_result(test.activity, test, weight_on, confirmed)
        if any(pair['setup'] for pair in result['pairs']):
            found.append({'ride': test.activity_id, 'name': test.activity.name, 'started_at': test.activity.started_at,
                          'positions': result['positions'], 'comparisons': result['comparisons']})
    return {'tests': found, 'rule_confirmed': confirmed}
