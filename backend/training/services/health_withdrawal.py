"""What withdrawing training data consent clears besides the rides and check-ins themselves
(views/account.py:health_consent): FTP and weight with their history, tested critical power, and the figures worked
out from rides or heart-rate zones that saved weeks and workouts keep. The workouts, dates and durations stay."""
import hashlib
import json
import re

from django.db import transaction
from rest_framework.exceptions import APIException, ValidationError

from training.models import Athlete
from training.services import garmin
from training.services.challenges import athlete_today
from training.services.coaching import planner, sessions as lib
from training.services.coaching.persist import athlete_state, refresh_targets, to_json
from training.services.workout_block import written_by_plan, written_by_plan_details
from training.services.workout_structure import STEP_KINDS, TARGET_RANGES, ZONE_RANGES

CONSENT_NEEDED = 'Turn on consent for training and heart-rate data in Privacy & data before adding your FTP or weight.'
FIGURES_NEED_CONSENT = ('These notes or steps have heart-rate or FTP figures like those in your plan. Turn on consent for training and '
                        'heart-rate data in Privacy & data to save them.')
SUMMARY_MAY_BE_OLD = ("The heart-rate range in these notes matches a step's target, like in a plan from before you withdrew consent. "
                      'Take it out of the notes and save again. The step keeps its target.')
DELETED = 'The riding data behind this plan was deleted when you withdrew consent.'
NOTES_DELETED = {'objective': DELETED, 'hardest': [], 'recovery': '', 'watch': [], 'change_triggers': []}
# Targets that hold a rider's own numbers. A share of FTP or a zone number says nothing about the rider.
OWN_NUMBERS = ('hr_bpm', 'power_watts')

# A session's guidance holding the rider's own numbers (coaching/sessions.py:guidance).
GUIDANCE_FIGURE = re.compile(r'\d (?:bpm|W)\b')
# What race pacing writes (views/events.py:race_pacing_workout).
PACING_SENTENCE = re.compile(r'Pacing plan for .*?: about \d+ min at [\d.]+ W average, from CP [\d.]+ W and W′ [\d.]+ kJ, '
                             r'keeping [\d.]+ kJ of W′ for the finish\.')

# A race pacing step (services/race_pacing.py:pacing_structure): its watts and the time they'd take.
PACING_STEP = re.compile(r'\d+ W on ([+-][\d.]+% for [\d.]+ km), about \d+ min')
# The only sentences with a number a step may keep: what the app writes about effort, cadence and the road.
BY_FEEL_SENTENCES = frozenset({*(f'RPE {rpe}.' for rpe in (*lib.RPE.values(), lib.TEST_RPE)), 'Spin 85–95 rpm, no efforts.',
                               'Your best even effort for 20 minutes: start a little conservative, finish strong.'})
ROAD = re.compile(r'[+-][\d.]+% for [\d.]+ km')
# A session's summary line by heart rate (coaching/sessions.py:build), such as '2 × 12 min @ 147–163 bpm' or 'Easy · <121 bpm'.
# A rider may write the same, so outside what a plan wrote it's never a reason to delete anything. Beside a step aiming
# for the same range it's a reason to refuse it while consent is off.
SUMMARY_FIGURE = re.compile(r'^(?:Easy · |\d+ × [\d.]+ (?:min|s) [@·] (?:\d+–\d+ rpm · )?)(?:<|(\d{1,3})–)(\d{1,3}) bpm\b', re.MULTILINE)
# In a workout a plan wrote, a range alone on its line too: an endurance ride's whole summary.
RANGE_ALONE = re.compile(r'^\s*(?:<|(\d{1,3})–)(\d{1,3}) bpm\s*$', re.MULTILINE)
PLAN_SUMMARY = re.compile(f'{SUMMARY_FIGURE.pattern}|{RANGE_ALONE.pattern}', re.MULTILINE)
# Why Today recommends a workout, which its calendar copy has as notes (services/training.py:recommendation). It comes
# from the load of recent rides.
LOAD_REASONS = ('Readiness and fatigue suggest reducing intensity today.',
                'Readiness is high and fatigue is controlled, making today suitable for quality intensity.',
                'Current load supports productive endurance without adding excessive fatigue.')
LOAD_REASON = re.compile('|'.join(r'\s+'.join(map(re.escape, reason.split())) for reason in LOAD_REASONS))   # however it's spaced or wrapped
# The rider's figures as the app words them in a session's or pacing plan's notes, and in a step's instruction.
NOTE_FIGURES = re.compile(r'bpm \(from your (?:heart-rate|Strava HR) zones\)|from your (?:Profile|This Week|Strava) FTP of \d+ W|'
                          r'Current FTP is \d+ W and weekly availability is about|'
                          + '|'.join(map(re.escape, LOAD_REASONS)) + r'|Pacing plan for .*?: about \d+ min at [\d.]+ W average')   # its opening is enough
# How the planner says to ride a step, which comes before the effort and the figure (coaching/sessions.py:build). A rider
# may write those two alone.
STEP_CUES = ('Even pacing.', 'Steady; flat or rolling terrain.', 'Hard but controlled; opens the legs.', 'Spin 85–95 rpm, no efforts.',
             'Sit in on climbs; stay under the top of the range except brief efforts and skip the final surge.',
             'Smooth, relaxed upper body; same effort, faster legs.', *lib.INTERVAL_HOW.values())
STEP_FIGURES = re.compile(f"(?:{'|'.join(map(re.escape, STEP_CUES))}) RPE (?:{'|'.join(map(re.escape, lib.RPE.values()))})"
                          r'\. (?:HR (?:<|\d+–)\d+ bpm\.|Power (?:<|\d+–)\d+ W \([^)]*% FTP\))|' + PACING_STEP.pattern)
PERIOD = re.compile(r'\b\d+-week\b|\blast \d+ (?:days|weeks)\b')   # in a load check's comparison with recent riding
# The first and last step the planner gives its rides, as (kind, label, instruction) (coaching/sessions.py).
PLANNER_ENDS = [('warmup', 'Warm-up', lib.WARMUP_TEXT), ('cooldown', 'Cool-down', lib.COOLDOWN_TEXT)]
# Why a week is planned as it is when there are no rides to say so (coaching/planner.py:choose_objective), and what only
# rides or heart-rate zones add to its coach notes. Their objective compares with last week: '(n/a)' without rides.
RIDELESS_REASON = re.compile(r'There are no rides in the last 8 weeks|Your target race is in \d+ days|Your B race, ')
RIDDEN_NOTE = re.compile(r'\bbpm\b|heart rate for a given power|\d% vs last week')
# The reasons the planner gives a session when there are no rides to go by (coaching/planner.py:why, strength_why;
# coaching/persist.py:_why_after). Any other may tell of them.
RIDELESS_WHY = re.compile('|'.join((
    r'', r'Rest day(?: you asked for)?\.',
    rf"(?:The FTP test you asked for, in place of this week's hard session|You swapped this day for an FTP test)\. {re.escape(lib.TEST_HOW)}",
    r'You swapped this day for [^.]*\.',
    r'Longest ride of the week at [^,]*, no longer than (?:your longest ride in the last 14 days \(0 min\)|'
    r'the longest ride you said you could do now \([^)]*\)), kept aerobic\.',
    r'Aerobic only, the day after the hard ride, so the weekend adds volume without a second hard day\.',
    r'A short, very easy spin the day before the hard ride\. \D*',
    r"Very easy riding between the endurance days[^.]*, close to last week's 0 min\.",
    r'[^.]* of steady aerobic riding keeps your weekday routine going \(0 weekday riding days in the last 4 weeks\) without adding a hard day\.',
    r"Intensity exposure: unknown — No rides in the last 14 days\. This is the week's structured session\.",
    r'Strava shows no strength sessions in the last 8 weeks, so this starts light\.\D*')))
# In a step's name. A bare W after a road's number means west, as in "Route 101 W".
RANGE_TO = r'\s*(?i:bpm|watts?|w)?\s*(?:[-‐-―−~/]|(?i:to|and|or)\b)\s*'   # between a range's two numbers: any dash, or a word
LABEL_FIGURE = re.compile(rf'(?<!\d)(?<!\d[.,])(?:\d[\d.,]*{RANGE_TO})?\d[\d.,]*\s*(?i:bpm|watts?)\b')
LABEL_WATTS = re.compile(r'(\b(?i:route|rte?|road|rd|highway|hwy|interstate|freeway|exit|street|st|avenue|ave|us|sr|cr|i)\b\.?[\s#-]*)?'
                         r'(?<!\d)(?<!\d[.,])(?:\d{1,4}(?:[.,]\d+)?' + RANGE_TO + r')?\d{1,4}(?:[.,]\d+)?\s*[Ww]\b')
# What's left of a name's numbers goes too, except those that can't be a person's figure: a road, a count of repeats, a
# length, a place on the course ("km 1.2–3.4"), a share, a cadence, an effort out of 10 and a single digit.
_UP_TO = r'\d+(?:[.,]\d+)?'
LABEL_NUMBER = re.compile(
    r'(?P<kept>\b(?i:route|rte?|road|rd|highway|hwy|interstate|freeway|exit|street|avenue|ave|us|sr|cr)\b\.?[\s#-]*\d+'
    r'|\b(?i:km|miles?|mi)\s+' + _UP_TO + r'(?:\s*[–-]\s*' + _UP_TO + r')?'
    r'|\b(?i:lap|set|rep|round|zone|stage|day|week|interval|part|block)s?\s+\d{1,2}(?![\d.,]*\d)'
    r'|(?<!\d)(?<!\d[.,])\d{1,2}\s*[x×]\s*\d{1,2}(?![\d.,]*\d)'
    r'|(?<!\d)(?<!\d[.,])(?:\d{1,2}(?:[.,]\d)?[–/-])?' + _UP_TO + r'(?:[\s-]*(?i:minutes?|mins?|seconds?|secs?|s|hours?|hrs?|h|km|m|met(?:er|re)s?|miles?|mi|ft|rpm|k)\b|\s*%)'
    r'|(?<!\d)(?<!\d[.,])\d(?:\s*[–-]\s*\d{1,2})?/10(?!\d)'
    r'|(?<!\d)(?<!\d[.,])\d(?![.,]?\d))'
    r'|\d+(?:[.,]\d+)*')
STEP_FIELDS = ('structure', 'workout_type', 'duration_minutes', 'target_intensity')   # what rebuilding a session's steps sets


def forget_performance(athlete, withdrawn=False):
    """Clears all of it. `withdrawn` says that the rider is withdrawing consent now, so what was typed into a workout
    cleaned before goes too. Call in the withdrawal's transaction, with the athlete row locked and the rides, check-ins
    and heart-rate zones already deleted, so what is worked out again here comes from nothing."""
    for field in ('ftp', 'weight_kg', 'performance_data_confirmed'):   # back to a new account's placeholders
        setattr(athlete, field, Athlete._meta.get_field(field).default)
    for field in ('plan_ftp', 'ftp_proposal', 'tested_power_model', 'power_model_proposal'):
        setattr(athlete, field, None)
    athlete.figure_deletions += 1   # what is saved from now on names its consent (check_consent)
    athlete.save(update_fields=['ftp', 'weight_kg', 'performance_data_confirmed', 'plan_ftp', 'ftp_proposal',
                                'tested_power_model', 'power_model_proposal', 'figure_deletions'])
    athlete.settings_history.all().delete()   # after the save, which records what it changed
    athlete.past_goals.update(last_value=None)
    athlete.workouts.update(interval_result=None, race_pacing_snapshot=None)
    # Read before the targets are rebuilt, which writes a session's notes and steps afresh.
    held = {w.pk: (w, _notes_without_figures(w.notes or '', w.plan or {}), _workout_holds_any(w) or (withdrawn and _numbers_left(w))) for w in athlete.workouts.all()}
    weeks = [week.pk for week in athlete.training_weeks.all() if _week_holds_any(athlete, week)]
    refresh_targets(athlete)   # sessions still to ride go by feel, and their Garmin copies follow
    for week in athlete.training_weeks.filter(pk__in=weeks):
        _forget_week(athlete, week)
    _forget_sessions(athlete, held)
    for saved in athlete.saved_workouts.filter(from_plan=True):
        _clean_copy(saved)
        saved.save(update_fields=['notes', 'structure'])   # still marked: figures typed into a copy go at the next withdrawal


def holds_performance(athlete):
    """Whether forget_performance has anything to clear."""
    if any(getattr(athlete, field) != Athlete._meta.get_field(field).default
           for field in ('ftp', 'weight_kg', 'performance_data_confirmed')):
        return True
    if any((athlete.plan_ftp, athlete.ftp_proposal, athlete.tested_power_model, athlete.power_model_proposal)):
        return True
    if (athlete.settings_history.exists() or athlete.past_goals.filter(last_value__isnull=False).exists()
            or any(_numbers_in(saved.notes, saved.structure, saved) for saved in athlete.saved_workouts.filter(from_plan=True))):
        return True
    if any(workout.interval_result or workout.race_pacing_snapshot or _workout_holds_any(workout) for workout in athlete.workouts.all()):
        return True
    return any(_week_holds_any(athlete, week) for week in athlete.training_weeks.all())


def _workout_holds_any(workout):
    """Whether a workout, as it is now, as a coach published it or as it went to Wahoo, has anything to clear."""
    return _workout_holds_figures(workout) or (not workout.figures_removed and _reasons_from_rides(workout.plan or {})) or any(
        any(_held_by_version(workout, version)) for version in (workout.assigned_snapshot, workout.wahoo_sent_snapshot))


def _week_holds_any(athlete, week):
    targets, zones, facts = (week.analysis.get(key) or {} for key in ('targets', 'zones', 'facts'))
    return bool(any(kept.get('ftp') or kept.get('hr_zones') for kept in (targets, zones)) or facts.get('last7_hours') or facts.get('avg8_hours')
                or not _planned_without_rides(athlete, week))


def _workout_holds_figures(workout):
    """Whether a workout the app wrote, or a copy of one, may hold the rider's figures now. A number someone typed may
    be one. A session planned without zones or an FTP holds none, so it needn't have been through a withdrawal."""
    return not workout.figures_removed and written_by_plan(workout) and bool(
        GUIDANCE_FIGURE.search(json.dumps((workout.plan or {}).get('guidance') or {})) or _numbers_in(workout.notes, workout.structure, workout))


def _reasons_from_rides(plan):
    """Whether the reasons kept with a planned session may come from the rider's rides or power."""
    reasons = (plan.get('why'), (plan.get('original') or {}).get('why'))
    return bool(plan.get('session_type')) and (bool(plan.get('limiter') or plan.get('limiter_how')) or any(
        not RIDELESS_WHY.fullmatch(planner.CAMP_WHY.sub('', reason or '')) for reason in reasons))


def _held_by_version(workout, version):
    """Whether the notes and the steps of a plan workout, as published or as sent to Wahoo, hold figures, as a pair.
    What is the same as in the workout now is judged there. A workout cleaned before was cleaned with its versions, and
    any later one is taken from what was typed since: putting figures back clears figures_removed."""
    if not version or workout.figures_removed or not written_by_plan(workout):
        return False, False
    notes, structure = version.get('notes') or '', version.get('structure')
    return (notes != (workout.notes or '') and _clean_notes(notes, workout) != notes,
            structure != workout.structure and _without_own_numbers(structure) != structure)


def _planned_without_rides(athlete, week):
    """Whether nothing in a week's analysis or notes can come from rides: it was cleared, or it reads as a plan made
    with none does. Anything else counts as taken from them. For an athlete whose rides are gone."""
    analysis = week.analysis or {}
    if not (analysis or week.coach_notes):
        return True
    cleared = analysis.get('objective_reason') == DELETED   # by _forget_week, but a review may have added to it since
    state = athlete_state(athlete, week.week_start)
    evidence = to_json({'assessments': state.assessments, 'snapshot': state.snapshot, 'observations': state.observations})
    ridden = any(re.search(r'[1-9]', PERIOD.sub('', check.get('recent') or '')) for check in analysis.get('load_checks') or [])
    notes, reason = week.coach_notes or {}, analysis.get('objective_reason')
    told = (bool(reason) and not cleared and not RIDELESS_REASON.search(reason)) or bool(analysis.get('review_note')) or (
        any(notes.values()) and notes != NOTES_DELETED and '(n/a)' not in (notes.get('objective') or '')) or bool(
        RIDDEN_NOTE.search(json.dumps(notes, ensure_ascii=False)))
    return not (ridden or told or (week.reviewed and not cleared) or any(analysis.get(key) != value for key, value in evidence.items()))


def _forget_week(athlete, week):
    state = athlete_state(athlete, week.week_start)
    facts = {k: v for k, v in state.facts.items() if isinstance(v, (int, float, str, type(None)))}
    week.analysis = {**week.analysis, **to_json({
        'objective_reason': DELETED, 'review_note': '', 'ftp_status': state.ftp_status, 'target_mode': state.target_mode,
        'zones': state.zones, 'assessments': state.assessments, 'snapshot': state.snapshot,
        'observations': state.observations, 'data_gaps': state.data_gaps, 'load_checks': [],
        'targets': planner.targets_context(state), 'facts': facts})}
    week.coach_notes = NOTES_DELETED
    week.save(update_fields=['analysis', 'coach_notes'])


def _forget_sessions(athlete, held):
    """Generated sessions lose the reasons, guidance and targets taken from the rider's rides, zones and FTP; so do
    race pacing workouts, whose watts come from critical power, and copies of either. Workouts a rider or
    coach built are left alone."""
    today, changed = athlete_today(athlete), []
    for workout in athlete.workouts.select_for_update():
        plan = dict(workout.plan or {})
        before = (workout.structure, workout.notes)
        old, cleaned_notes, holds = held[workout.pk]
        renamed, workout.name = workout.name != old.name, old.name   # the rebuild gave it the planner's name again
        # Without anything to delete, it stays as it was.
        if not holds:
            if renamed or any(getattr(workout, field) != getattr(old, field) for field in (*STEP_FIELDS, 'notes', 'plan', 'figures_removed')):   # rebuilt above
                for field in (*STEP_FIELDS, 'notes', 'plan'):
                    setattr(workout, field, getattr(old, field))
                workout.figures_removed = old.figures_removed
                workout.save(update_fields=['name', *STEP_FIELDS, 'notes', 'plan', 'figures_removed'])
            continue
        if plan.get('session_type'):
            # What someone changed stays theirs; the rebuild wrote over it. The rest holds no figures, so it can stay too.
            for field in STEP_FIELDS:
                if field != 'structure' or not _steps_as_planned(old):
                    setattr(workout, field, getattr(old, field))
            workout.notes, workout.structure = cleaned_notes, _without_own_numbers(workout.structure)
            plan.update(why='', limiter='', limiter_how='', guidance=_guidance(plan))
            if plan.get('original'):
                plan['original'] = {**plan['original'], 'why': ''}
            workout.figures_removed = True
        elif plan.get('race_pacing_event'):
            workout.notes, workout.structure = cleaned_notes, _without_own_numbers(workout.structure)
            workout.figures_removed = True
        elif workout.from_plan:
            _clean_copy(workout)
            workout.figures_removed = True
        else:
            continue
        if workout.plan is not None:
            workout.plan = plan
        if workout.assigned_snapshot:   # the session as a coach published it, with figures of its own
            workout.assigned_snapshot = _clean_snapshot(workout, old.structure, old.notes)
        upcoming = workout.scheduled_date >= today
        if workout.wahoo_sent_snapshot is not None:
            # The copy as sent held the same figures. An empty one still marks an upcoming copy as out of date.
            workout.wahoo_sent_snapshot = {} if upcoming else None
        workout.save(update_fields=['name', *STEP_FIELDS, 'notes', 'plan', 'figures_removed', 'assigned_snapshot', 'wahoo_sent_snapshot'])
        if upcoming and before != (workout.structure, workout.notes):
            garmin.mark_needs_sync(workout.pk)
            changed.append(workout)
    transaction.on_commit(lambda: [garmin.sync_change(workout) for workout in changed])


def _steps_as_planned(workout):
    """Whether a session still has the steps the planner gave it, whatever heart rate or watts they aimed for."""
    plan, steps = workout.plan, _without_own_numbers(workout.structure)
    return any(steps == _without_own_numbers(lib.build(plan['session_type'], dict(plan.get('params') or {}), {'mode': mode})[0])
               for mode in ('power', 'rpe'))


def _clean_snapshot(workout, structure, notes):
    """What the coach published, kept apart from what the workout says now, so the coach still sees what the rider
    changed. Where the two were the same they stay the same."""
    old = workout.assigned_snapshot
    return {**old,
            'structure': workout.structure if old.get('structure') == structure else _without_own_numbers(old.get('structure')),
            'notes': workout.notes if old.get('notes') == notes else _clean_notes(old.get('notes') or '', workout)}


def _clean_copy(copy):
    """A calendar or library copy without a plan's own details."""
    copy.notes = _lines_without_numbers(copy.notes or '')
    copy.structure = _without_own_numbers(copy.structure)


def consent_stamp(athlete):
    """Which giving of consent it is now, or after which withdrawal; null for a rider who did neither. A plan's copy
    waiting in a form carries it (views that offer such copies)."""
    if athlete.has_health_consent:
        return athlete.health_data_consent_at.isoformat()
    return f'withdrawn-{athlete.figure_deletions}' if athlete.figure_deletions else None


def check_consent(athlete, request_data, required=False):
    """Refuses a new FTP, weight or threshold heart rate from a page opened before a withdrawal, which would put the
    deleted one back, also once consent is given again; and a late change of the consent itself. `athlete` is locked. A rider who never withdrew needs no
    stamp unless it's `required`, but one that is sent has to match."""
    stamp = request_data.get('consent_stamp')
    if (required or stamp is not None or athlete.figure_deletions) and stamp != consent_stamp(athlete):
        raise StalePage


class StalePage(APIException):
    status_code = 409
    default_detail = 'Your consent for training data changed since you opened this page. Reload it and make your change again.'


def on_create(athlete, data, request_data):
    """What a new workout or library entry needs besides what it was sent with, `athlete` being locked. A plan's copy
    from a form opened before a withdrawal would bring the figures back, so it's refused, also once consent is given
    again. Nothing is taken out of what was sent.
    `consent_stamp` is the one a plan's copy was offered with. `page_stamp` is the one in force when the form was opened,
    whatever is in it: when it still is, the text was written or pasted since the last withdrawal."""
    notes, structure = data.get('notes') or '', data.get('structure')
    stamp = request_data.get('consent_stamp')
    plans = bool(data.get('from_plan') or stamp is not None)   # as on_edit knows by the workout
    written = _holds_figures(notes, structure) or bool(plans and _holds_summary(notes, structure))
    beside = _summary_beside_its_target(notes, structure)
    holds = written or bool(beside and beside - _in_own_library(athlete))
    # Without the mark, what is sent may be typed, but not when it comes with the stamp of an earlier consent, however
    # it reads now, nor in the app's own words with no stamp once a withdrawal deleted them (an older page sends neither).
    fresh = 'page_stamp' in request_data
    if fresh and request_data['page_stamp'] != consent_stamp(athlete):
        raise StaleCopy
    unknown = not fresh and athlete.figure_deletions and athlete.has_health_consent
    copied = plans or (written and unknown)
    # For a rider who never gave consent the stamp offered is null, which has to be sent too.
    if copied and ('consent_stamp' not in request_data or stamp != consent_stamp(athlete)):
        raise StaleCopy
    if holds and stamp is None and unknown:
        raise StaleCopy(SUMMARY_MAY_BE_OLD)   # typed or not can't be told, and the steps say the same without it
    if holds and not athlete.has_health_consent:
        raise ValidationError({'detail': FIGURES_NEED_CONSENT})
    # Even if the request doesn't say so: a stamp is only ever offered with a plan's copy.
    return {'from_plan': True} if written or stamp is not None else {}


def _in_own_library(athlete):
    """The summaries beside their targets in library entries the rider made. A copy of one brings back nothing deleted:
    a withdrawal cleans a plan's entries, and leaves the rider's own."""
    return {found for saved in athlete.saved_workouts.filter(from_plan=False)
            for found in _summary_beside_its_target(saved.notes or '', saved.structure)}


class StaleCopy(APIException):
    status_code = 409
    default_detail = 'This copy of a workout is out of date. Reload the page and add it again.'


class StaleEdit(APIException):
    status_code = 409
    default_detail = 'This workout changed since you opened it. Reload the page and make your change again.'


def on_edit(athlete, workout, data, request_data):
    """As on_create, for an edit of `workout`. Once a rider has withdrawn, new notes or steps must name the version
    they were written from (content_version), for good and for any workout: a form opened before the withdrawal can't,
    and is refused rather than guessed at from its text. A rider who never withdrew needs no version, but one that is
    sent has to match."""
    version = request_data.get('content_version')
    # Together, since each may be sent on its own.
    notes, structure = data.get('notes', workout.notes) or '', data.get('structure', workout.structure)
    changed = any(field in data and data[field] != getattr(workout, field) for field in ('notes', 'structure'))
    if changed and (version is not None or athlete.figure_deletions) and version != content_version(workout, athlete):
        raise StaleEdit
    written = changed and (_holds_figures(notes, structure) or bool(written_by_plan(workout) and _holds_summary(notes, structure)))
    # It would put deleted figures back.
    # A rider's own summary that already stood beside its target was left there, so it doesn't stop another edit.
    added = changed and _summary_beside_its_target(notes, structure) - _summary_beside_its_target(workout.notes or '', workout.structure)
    if changed and not athlete.has_health_consent and (written or added):
        raise ValidationError({'detail': FIGURES_NEED_CONSENT})
    # With the plan's own text pasted in, a workout someone built counts as a copy from then on, as the policies say:
    # which of its numbers are the plan's can't be told.
    return {'from_plan': True, 'figures_removed': False} if written else {}


def content_version(workout, athlete):
    """Identifies a workout's notes and steps as they are now, and the consent they are read under: a withdrawal can
    leave them unchanged, and a form opened before it is out of date all the same."""
    read = [workout.notes, workout.structure, consent_stamp(athlete)]
    return hashlib.sha256(json.dumps(read, sort_keys=True).encode()).hexdigest()[:16]


def _objects(value):
    """The objects in a list. Steps saved before they were checked can be anything."""
    return [item for item in value if isinstance(item, dict)] if isinstance(value, list) else []


def _object(value):
    return value if isinstance(value, dict) else {}


def _only(item, *keys):
    """These fields of an object, where they hold what they should: a number, or for the ones in words a text."""
    return {key: item[key] for key in keys if key in item and (
        item[key] is None or isinstance(item[key], str if key in ('kind', 'label', 'type') else (int, float)))}


def _plain(text):
    """The text to look for a summary's line in: one kind of line ending, single spaces, and lines without the
    indent or list mark someone may have put before them."""
    return '\n'.join(re.sub(r'^[^\w<]+', '', ' '.join(line.split())) for line in re.split(r'\r\n?|\n', text))


def _holds_figures(notes, structure):
    """Whether notes or steps have the rider's figures in the app's own words, or the planner's steps with targets
    in the rider's own numbers."""
    steps = _objects(_object(structure).get('steps'))
    planned = [(step.get('kind'), step.get('label'), step.get('instruction')) for step in steps[:1] + steps[-1:]] == PLANNER_ENDS
    own = any(target.get('type') in OWN_NUMBERS for target in _targets(structure))
    text = f'{notes}\n{json.dumps(structure, ensure_ascii=False)}'   # a step's text may be pasted into the notes, and the other way round
    text = ' '.join(re.sub(r'\\[nrt]', ' ', text).split())   # however it's spaced or wrapped, also in the JSON
    return bool(NOTE_FIGURES.search(text) or STEP_FIGURES.search(text) or (planned and own))


def _holds_summary(notes, structure):
    """Whether notes, or a step's name or instruction, have a line like a session's summary by heart rate."""
    words = [step.get(key) for step in _steps(structure) for key in ('label', 'instruction')]
    return any(PLAN_SUMMARY.search(_plain(text)) for text in (notes, *words) if isinstance(text, str))


def _summary_beside_its_target(notes, structure):
    """The ranges that a summary by heart rate shares with a step beside it. Likely the plan's, but a rider may write
    both."""
    ranges = {(target.get('low'), target.get('high')) for target in _targets(structure) if target.get('type') == 'hr_bpm'
              and isinstance(target.get('low'), (int, float, type(None))) and isinstance(target.get('high'), (int, float))}
    notes = _plain(notes)
    return ranges & {(int(low or 0), int(high)) for low, high in SUMMARY_FIGURE.findall(notes) + RANGE_ALONE.findall(notes)}


def _steps(structure):
    """Every step, also those in a repeat. Before steps were checked, any of them could hold others."""
    steps, left = [], _objects(_object(structure).get('steps'))
    while left:
        steps.append(left.pop())
        left += _objects(steps[-1].get('steps'))
    return steps


def _targets(structure):
    return [_object(step.get('target')) for step in _steps(structure)]


def _clean_notes(notes, workout):
    """The notes of a workout the app wrote, or of a copy of one, without the lines that have a number in them."""
    plan = getattr(workout, 'plan', None) or {}   # a library entry has none
    if written_by_plan_details(plan):
        return _notes_without_figures(notes, plan)
    return _lines_without_numbers(notes) if workout.from_plan else notes


def _numbers_left(workout):
    """Whether a workout the app wrote, or a version of it, has anything in its notes or steps that a withdrawal
    deletes, whoever typed it and whenever."""
    if not written_by_plan(workout):
        return False
    versions = (vars(workout), workout.assigned_snapshot or {}, workout.wahoo_sent_snapshot or {})
    return any(_numbers_in(version.get('notes'), version.get('structure'), workout) for version in versions)


def _numbers_in(notes, structure, workout):
    """Whether cleaning these notes and steps, of this workout or library entry, takes anything out."""
    return _clean_notes(notes or '', workout) != (notes or '') or _without_own_numbers(structure) != structure


def _notes_without_figures(notes, plan):
    """The notes without any line that has a number in it, since the plan's figures can't be told from what someone
    typed. The privacy policies and the withdrawal's confirmation say so. The plan's own text by feel stays, and takes
    the place of its text with figures. So do its strength exercises."""
    if not written_by_plan_details(plan):
        return notes
    session_type, texts = plan.get('session_type'), {}
    if session_type == 'strength':
        params = plan.get('params') or {}
        texts = {line: line for notes_of in (params.get('notes') or '', lib.strength_session(params)['notes']) for line in notes_of.splitlines() if line}
    elif session_type and session_type != 'rest':
        by_feel = {key: text for key, text in _guidance(plan).items() if isinstance(text, str) and text}
        texts = {text: text for text in by_feel.values()}
        texts.update({text: by_feel.get(key, '') for key, text in (plan.get('guidance') or {}).items()
                      if key in ('summary', 'hr', 'power') and text})
    kept = []
    for text in sorted(texts, key=len, reverse=True):   # the longest first: a summary can be part of the heart-rate line
        notes = notes.replace(text, chr(0xE000 + len(kept)))   # a private-use character, which is no number
        kept.append(texts[text])
    notes = _lines_without_numbers(notes)
    for place, text in enumerate(kept):
        notes = notes.replace(chr(0xE000 + place), text)
    return notes


def _lines_without_numbers(notes):
    """The lines a person's figures can't be in, whatever the line endings. What someone added on the line of a pacing
    plan's sentence stays, if it has none either."""
    cleaned = PACING_SENTENCE.sub('', _without_load_reasons(notes))
    lines = re.split(r'\r\n?|\n', cleaned)
    left = [line for line in lines if not re.search(r'\d', line)]
    return notes if cleaned == notes and left == lines else '\n'.join(left).strip()


def _without_load_reasons(notes):
    """The notes without the app's words about the load of recent rides, which have no number but come from them.
    What someone added on the same line stays."""
    if not LOAD_REASON.search(notes):
        return notes
    reason = f'(?:{LOAD_REASON.pattern})'
    alone = re.sub(rf'^[ \t]*{reason}[ \t]*(?:\r\n?|\n|\Z)', '', notes, flags=re.MULTILINE)
    return re.sub(rf'[ \t]*{reason}[ \t]*', ' ', alone).strip(' ')


def _guidance(plan):
    """The session's guidance by feel, keeping a camp's note."""
    old, session_type = plan.get('guidance') or {}, plan['session_type']
    if session_type in ('rest', 'strength'):
        return old
    by_feel = {'mode': 'rpe'}
    summary = lib.build(session_type, dict(plan.get('params') or {}), by_feel)[3]
    guidance = {**lib.guidance(session_type, by_feel), 'summary': summary}
    return planner.camp_guidance(guidance, old['camp']) if old.get('camp') else guidance


def _without_own_numbers(structure):
    """The steps without the rider's numbers. Only what steps are made of now stays (workout_structure.py:validate_structure):
    in old ones anything else can hold them."""
    if not structure:
        return structure
    if not isinstance(structure, dict):
        return None

    def clean(step):
        if step.get('kind') == 'repeat':
            return {**_only(step, 'kind', 'count'), 'steps': [clean(child) for child in _objects(step.get('steps'))]}
        instruction = step.get('instruction')
        nested = {key: _only(step[key], *fields) for key, fields in (('duration', ('type', 'seconds', 'meters')), ('cadence', ('low', 'high')))
                  if isinstance(step.get(key), dict)}
        if nested.get('duration', {}).get('type') not in ('time', 'distance', 'open', None):
            del nested['duration']['type']
        target = _shared_target(_object(step.get('target')))
        step = {**({'cadence': None} if 'cadence' in step else {}), **({'ramp': bool(step['ramp'])} if 'ramp' in step else {}),
                **({'kind': step['kind'] if step['kind'] in STEP_KINDS else 'work'} if 'kind' in step else {}), **_only(step, 'label'), **nested}
        if step.get('label'):
            label = PACING_STEP.sub(r'\1', _without_load_reasons(' '.join(step['label'].split())))
            by_letter = LABEL_WATTS.sub(lambda found: found[0] if found[1] else '', LABEL_FIGURE.sub('', label))
            step['label'] = ' '.join(LABEL_NUMBER.sub(lambda found: found['kept'] or '', by_letter).split())
        return {**step, 'instruction': _by_feel(instruction) if isinstance(instruction, str) else '',
                'target': target}
    return {**_only(structure, 'version'), 'steps': [clean(step) for step in _objects(structure.get('steps'))]}


def _shared_target(target):
    """A target that isn't the rider's own: a share of their FTP or highest heart rate, or a zone's number. Anything
    else goes, with whatever old steps have beside it."""
    kind, zone, low, high = (target.get(key) for key in ('type', 'zone', 'low', 'high'))
    if not isinstance(kind, str):
        return {'type': 'none'}
    number = lambda value: isinstance(value, (int, float)) and not isinstance(value, bool)
    if kind in ZONE_RANGES and number(zone) and ZONE_RANGES[kind][0] <= zone <= ZONE_RANGES[kind][1]:
        return {'type': kind, 'zone': zone}
    if kind in TARGET_RANGES and kind not in OWN_NUMBERS and number(high) and 0 < high <= TARGET_RANGES[kind][1]:
        return {'type': kind, 'low': low if number(low) and 0 <= low <= high else 0, 'high': high}
    return {'type': 'none'}


def _by_feel(instruction):
    """A step's instruction without the sentences that have a number in them, except the app's own by feel ones. As
    with notes, a figure someone reworded can't be told from any other number."""
    instruction = _without_load_reasons(instruction)
    road = PACING_STEP.fullmatch(instruction)
    if road:
        return road[1]
    if ROAD.fullmatch(instruction) or not re.search(r'\d', instruction):
        return instruction
    return ' '.join(part for part in re.split(r'(?<=[.!?])\s+|\r\n?|\n', instruction)
                    if part in BY_FEEL_SENTENCES or not re.search(r'\d', part))
