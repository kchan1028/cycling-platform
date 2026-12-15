"""Probable duplicate rides: two records of one ride from different imports (a FIT upload and Strava or
Wahoo, or the same ride uploaded twice). The rider confirms which record represents the ride, and the
other is kept, with its workout match, notes and intervals, but counted once through it; or they mark
the records as separate rides. Either decision can be undone."""
from datetime import timedelta

from django.db import transaction

from training.models import Activity, Athlete

from .activity_matching import DUPLICATE_WINDOW, _sport_family

MIN_OVERLAP = 0.5        # records overlapping for half the shorter one are probably the same ride
MAX_PROBABLE = 50        # pairs listed at once, newest first
FIELDS = ('id', 'name', 'source', 'sport_type', 'started_at', 'duration_seconds', 'distance_km', 'avg_power',
          'training_load', 'duplicate_of_id')


class DuplicateError(ValueError):
    """A decision that can't be made, with a plain message."""


def _end(ride):
    return ride.started_at + timedelta(seconds=ride.duration_seconds or 0)


def probable(a, b):
    """Whether two records look like the same ride: the same kind of sport, starting within a couple of
    minutes of each other or overlapping for at least half the shorter one."""
    if a.pk == b.pk or _sport_family(a.sport_type) != _sport_family(b.sport_type):
        return False
    if abs(a.started_at - b.started_at) <= DUPLICATE_WINDOW:
        return True
    overlap = (min(_end(a), _end(b)) - max(a.started_at, b.started_at)).total_seconds()
    shorter = max(1, min(a.duration_seconds or 0, b.duration_seconds or 0))
    return overlap / shorter >= MIN_OVERLAP


def summary(ride):
    """What the rider compares side by side: where it came from, when, how long and how far."""
    return {'id': ride.id, 'name': ride.name, 'source': ride.source, 'started_at': ride.started_at.isoformat(),
            'duration_seconds': ride.duration_seconds, 'distance_km': ride.distance_km, 'avg_power': ride.avg_power,
            'training_load': ride.training_load}


def _separate_pairs(athlete):
    through = Activity.distinct_from.through.objects.filter(from_activity__athlete=athlete)
    return {tuple(sorted(pair)) for pair in through.values_list('from_activity_id', 'to_activity_id')}


def review(athlete):
    """{probable: [{rides: [a, b]}], confirmed: [{kept, duplicate}], separate: [{rides: [a, b]}]}: pairs to
    decide (newest first), and the decisions made, each of which can be undone."""
    rides = list(athlete.activities.only(*FIELDS).order_by('started_at', 'id'))
    by_id = {ride.id: ride for ride in rides}
    separate = _separate_pairs(athlete)
    # A separation holds for the rides the records now count as: the records that represent them.
    representative = {ride.id: ride.duplicate_of_id or ride.id for ride in rides}
    separate_rides = {tuple(sorted((representative[a], representative[b])))
                      for a, b in separate if a in representative and b in representative}
    counted = [ride for ride in rides if ride.duplicate_of_id is None]
    pairs = []
    # Sorted by start, so once a later record starts after this one ends (and past the start window),
    # no record after it can overlap this one.
    for i, a in enumerate(counted):
        horizon = max(_end(a), a.started_at + DUPLICATE_WINDOW)
        for b in counted[i + 1:]:
            if b.started_at > horizon:
                break
            if tuple(sorted((a.id, b.id))) not in separate_rides and probable(a, b):
                pairs.append((a, b))
    pairs.sort(key=lambda pair: (pair[1].started_at, pair[1].id), reverse=True)
    confirmed = sorted((ride for ride in rides if ride.duplicate_of_id in by_id), key=lambda r: r.started_at, reverse=True)
    return {
        'probable': [{'rides': [summary(a), summary(b)]} for a, b in pairs[:MAX_PROBABLE]],
        'confirmed': [{'kept': summary(by_id[ride.duplicate_of_id]), 'duplicate': summary(ride)} for ride in confirmed],
        'separate': [{'rides': [summary(by_id[a]), summary(by_id[b])]}
                     for a, b in sorted(separate, reverse=True) if a in by_id and b in by_id],
    }


def _group(ride):
    """The ids counted as one ride with this record: the record that represents it and its duplicates."""
    representative = ride.duplicate_of_id or ride.id
    return {representative, *Activity.objects.filter(duplicate_of_id=representative).values_list('id', flat=True)}


def _rides(athlete, *ids):
    """The athlete's records with those ids, locked, or DuplicateError."""
    found = {ride.id: ride for ride in Activity.objects.select_for_update().filter(athlete=athlete, id__in=ids)}
    if len(found) != len(set(ids)):
        raise DuplicateError('Ride not found.')
    return [found[i] for i in ids]


@transaction.atomic
def confirm(athlete, duplicate_id, kept_id):
    """Counts `duplicate_id` once, through `kept_id`, the record the rider chose to represent the ride. A record
    that already represents others can't be set aside (keep it instead, or undo those first), so every link
    is the rider's own decision and undoing one restores exactly what was there before."""
    Athlete.objects.select_for_update().get(pk=athlete.pk)   # one decision at a time for this rider
    if duplicate_id == kept_id:
        raise DuplicateError('Choose two different rides.')
    duplicate, kept = _rides(athlete, duplicate_id, kept_id)
    if duplicate.duplicate_of_id == kept.id:
        return   # already so (a repeated request)
    if duplicate.duplicate_of_id is not None:
        raise DuplicateError('That ride is already counted as a duplicate of another ride. Undo that first.')
    if duplicate.duplicates.exists():
        raise DuplicateError('Other records already count as that ride. Keep it instead, or undo those first.')
    if kept.duplicate_of_id is not None:
        raise DuplicateError('The ride you chose to keep is already counted as a duplicate. Undo that first.')
    if not probable(duplicate, kept):
        raise DuplicateError('These rides don’t overlap, so they can’t be the same ride.')
    # The two groups become one ride: refused if the rider said any record in one is a different ride
    # from any record in the other (the pair being confirmed itself is forgiven, as confirming replaces it).
    joined, kept_group = _group(duplicate), _group(kept)
    separate = _separate_pairs(athlete) - {tuple(sorted((duplicate.id, kept.id)))}
    if any(tuple(sorted((a, b))) in separate for a in joined for b in kept_group if a != b):
        raise DuplicateError('You marked some of these records as different rides. Undo that first.')
    duplicate.duplicate_of = kept
    duplicate.save(update_fields=['duplicate_of'])
    duplicate.distinct_from.remove(kept)


@transaction.atomic
def undo_duplicate(athlete, ride_id):
    """Counts the record as its own ride again."""
    Athlete.objects.select_for_update().get(pk=athlete.pk)
    [ride] = _rides(athlete, ride_id)
    if ride.duplicate_of_id is None:
        raise DuplicateError('That ride isn’t counted as a duplicate.')
    ride.duplicate_of = None
    ride.save(update_fields=['duplicate_of'])


@transaction.atomic
def mark_separate(athlete, ride_id, other_id, separate=True):
    """Records (or, with separate=False, forgets) that two records are different rides."""
    Athlete.objects.select_for_update().get(pk=athlete.pk)
    if ride_id == other_id:
        raise DuplicateError('Choose two different rides.')
    ride, other = _rides(athlete, ride_id, other_id)
    if separate:
        if (ride.duplicate_of_id or ride.id) == (other.duplicate_of_id or other.id):
            raise DuplicateError('These rides are counted as one. Undo that first.')
        ride.distinct_from.add(other)
    else:
        ride.distinct_from.remove(other)
