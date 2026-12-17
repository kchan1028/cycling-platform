"""Whether the same effort is starting to feel harder: each ride's session RPE against its Intensity Factor.

Intensity Factor is normalized power over the FTP in force on the ride's day, so it needs measured power and a
confirmed FTP. Rides are grouped into Intensity Factor bands, and the average RPE of a band's rides in the last few
weeks is compared with the weeks before. A clear rise at the same intensity can be fatigue building up or stress
outside training, often before power drops. Every value comes from analysis_rules, for the owner to confirm.
"""
from datetime import timedelta
from statistics import mean

from training.models import Activity

from .analysis_rules import (
    RPE_DRIFT_BASELINE_DAYS, RPE_DRIFT_IF_EDGES, RPE_DRIFT_IF_TOLERANCE, RPE_DRIFT_MIN_RIDES, RPE_DRIFT_RISE,
    RPE_DRIFT_WINDOW_DAYS, confirmed,
)
from .trends import cycling_rides

# How far back the chart goes (26 weeks); the comparison itself uses only the two windows.
CHART_DAYS = 182
BAND_NAMES = ('easy', 'steady', 'hard', 'very_hard')
BAND_LABELS = {'easy': 'Easy', 'steady': 'Steady', 'hard': 'Hard', 'very_hard': 'Very hard'}


def bands():
    """[{key, label, low, high}] with low inclusive and high exclusive; the first has no low, the last no high."""
    edges = (None, *RPE_DRIFT_IF_EDGES, None)
    return [{'key': key, 'label': BAND_LABELS[key], 'low': edges[index], 'high': edges[index + 1]}
            for index, key in enumerate(BAND_NAMES)]


def band_of(intensity_factor):
    return BAND_NAMES[sum(intensity_factor >= edge for edge in RPE_DRIFT_IF_EDGES)]


def _left_out_reason(rpe, normalized, power_source, ftp):
    if not rpe:
        return 'no_rpe'
    if not normalized or normalized <= 0:
        return 'no_power'
    if power_source == Activity.PowerSource.ESTIMATED:
        return 'estimated_power'
    if not ftp or ftp <= 0:
        return 'no_ftp'
    return None


def _compare(rides, today):
    """Each band's recent window against the window before it."""
    recent_start = today - timedelta(days=RPE_DRIFT_WINDOW_DAYS - 1)
    baseline_start = recent_start - timedelta(days=RPE_DRIFT_BASELINE_DAYS)
    comparisons = []
    for band in BAND_NAMES:
        own = [ride for ride in rides if ride['band'] == band]
        recent = [ride for ride in own if ride['day'] >= recent_start]
        before = [ride for ride in own if baseline_start <= ride['day'] < recent_start]
        result = {'band': band, 'recent_rides': len(recent), 'baseline_rides': len(before),
                  'recent_rpe': None, 'baseline_rpe': None, 'recent_if': None, 'baseline_if': None, 'change': None}
        if len(recent) < RPE_DRIFT_MIN_RIDES or len(before) < RPE_DRIFT_MIN_RIDES:
            comparisons.append({**result, 'status': 'too_few'})
            continue
        recent_rpe, baseline_rpe = mean(r['rpe'] for r in recent), mean(r['rpe'] for r in before)
        recent_if, baseline_if = mean(r['if'] for r in recent), mean(r['if'] for r in before)
        # Compared unrounded (rounding only for display), with float noise taken out of the exact boundaries.
        change = round(recent_rpe - baseline_rpe, 9)
        if round(recent_if - baseline_if, 9) > RPE_DRIFT_IF_TOLERANCE:
            status = 'harder_rides'
        elif change >= RPE_DRIFT_RISE:
            status = 'harder'
        elif change <= -RPE_DRIFT_RISE:
            status = 'easier'
        else:
            status = 'same'
        comparisons.append({**result, 'status': status, 'change': round(change, 1),
                            'recent_rpe': round(recent_rpe, 1), 'baseline_rpe': round(baseline_rpe, 1),
                            'recent_if': round(recent_if, 2), 'baseline_if': round(baseline_if, 2)})
    return comparisons


def _how():
    low, steady, hard = (f'{edge:.2f}' for edge in RPE_DRIFT_IF_EDGES)
    return (f'Intensity Factor is a ride’s normalized power divided by the FTP you had confirmed on that day. Rides are '
            f'grouped by it: easy under {low}, steady {low} to {steady}, hard {steady} to {hard} and very hard {hard} '
            f'or more. For each group, the average RPE of the last {RPE_DRIFT_WINDOW_DAYS} days is compared with the '
            f'{RPE_DRIFT_BASELINE_DAYS} days before, once each period has at least {RPE_DRIFT_MIN_RIDES} rated rides. '
            f'A rise of {RPE_DRIFT_RISE:g} point or more counts as clearly harder, unless the recent rides were also '
            f'more than {RPE_DRIFT_IF_TOLERANCE:.2f} higher in Intensity Factor. The line is the average RPE of the '
            f'group’s rides in the {RPE_DRIFT_WINDOW_DAYS} days up to each ride. Only rides with an RPE, measured '
            f'power and a confirmed FTP count.')


def rpe_drift(athlete, today, now, zone, ride_type='all'):
    """{'rides': [{id, name, date, rpe, intensity_factor, band, rolling_rpe}], 'comparisons', 'left_out': [{reason,
    count}], 'considered', 'bands', the rule's values, 'how', 'rule_confirmed'} for the last CHART_DAYS days."""
    start = today - timedelta(days=CHART_DAYS - 1)
    # The first rides on the chart need the window before it for their rolling line; those earlier rides are read
    # for the line only, not shown or counted.
    read_from = start - timedelta(days=RPE_DRIFT_WINDOW_DAYS - 1)
    ftp_at = athlete.setting_lookup('ftp') if athlete.performance_data_confirmed else (lambda moment: (None, None))
    rows = cycling_rides(athlete, ride_type).filter(
        started_at__gte=now - timedelta(days=CHART_DAYS + RPE_DRIFT_WINDOW_DAYS), started_at__lte=now,
    ).order_by('started_at', 'id').values_list('id', 'name', 'started_at', 'rpe', 'normalized_power', 'avg_power_source')
    rides, left_out, considered = [], {}, 0
    for ride_id, name, started, rpe, normalized, power_source in rows.iterator():
        day = started.astimezone(zone).date()
        if not read_from <= day <= today:
            continue
        shown = day >= start
        considered += shown
        ftp = ftp_at(started)[0]
        reason = _left_out_reason(rpe, normalized, power_source, ftp)
        if reason:
            if shown:
                left_out[reason] = left_out.get(reason, 0) + 1
            continue
        intensity = normalized / ftp
        # Banded on the Intensity Factor as shown (two places), so a ride never shows a value outside its band.
        rides.append({'id': ride_id, 'name': name, 'day': day, 'rpe': rpe, 'if': intensity,
                      'band': band_of(round(intensity, 2))})
    # Rides are in start order, so each ride's line takes only the rides up to and including it: a later ride on
    # the same day doesn't change an earlier one's point.
    for index, ride in enumerate(rides):
        window_start = ride['day'] - timedelta(days=RPE_DRIFT_WINDOW_DAYS - 1)
        same = [other['rpe'] for other in rides[:index + 1]
                if other['band'] == ride['band'] and other['day'] >= window_start]
        ride['rolling_rpe'] = round(mean(same), 1)
    return {
        'rides': [{'id': r['id'], 'name': r['name'], 'date': r['day'].isoformat(), 'rpe': r['rpe'],
                   'intensity_factor': round(r['if'], 2), 'band': r['band'], 'rolling_rpe': r['rolling_rpe']}
                  for r in rides if r['day'] >= start],
        'comparisons': _compare(rides, today),
        'left_out': [{'reason': reason, 'count': left_out[reason]}
                     for reason in ('no_rpe', 'no_power', 'estimated_power', 'no_ftp') if reason in left_out],
        'considered': considered, 'bands': bands(), 'chart_days': CHART_DAYS,
        'window_days': RPE_DRIFT_WINDOW_DAYS, 'baseline_days': RPE_DRIFT_BASELINE_DAYS, 'rise': RPE_DRIFT_RISE,
        'min_rides': RPE_DRIFT_MIN_RIDES, 'if_tolerance': RPE_DRIFT_IF_TOLERANCE,
        'how': _how(), 'rule_confirmed': confirmed('rpe_drift'),
    }
