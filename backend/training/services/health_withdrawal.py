"""What withdrawing training data consent clears besides the rides and check-ins themselves
(views/account.py:health_consent): FTP and weight with their history, tested critical power, and the figures worked
out from rides or heart-rate zones that saved weeks and workouts keep. The workouts, dates and durations stay."""
import re

from django.db import transaction

from training.models import Athlete
from training.services import garmin
from training.services.challenges import athlete_today
from training.services.coaching import planner, sessions as lib
from training.services.coaching.persist import athlete_state, refresh_targets, to_json

CONSENT_NEEDED = 'Turn on consent for training and heart-rate data in Privacy & data before adding your FTP or weight.'
DELETED = 'The riding data behind this plan was deleted when you withdrew consent.'
# Targets that hold a rider's own numbers. A share of FTP or a zone number says nothing about the rider.
OWN_NUMBERS = ('hr_bpm', 'power_watts')

# The same numbers as an interval's instruction words them (coaching/sessions.py:_instruction).
OWN_NUMBERS_TEXT = re.compile(r'\s*(?:HR [^ ]+ bpm|Power [^ ]+ W \([^)]*\)(?: if it agrees with HR)?)\.')

# The same in a session's guidance (coaching/sessions.py:guidance), each with the words around it.
GUIDANCE_FIGURE = re.compile(r' \((?:<|\d+–)\d+ W\)| from your [\w ]*?FTP of \d+ W|(?:<|\d+–)\d+ bpm(?: \(from your heart-rate zones\))?')
BARE_FIGURE = re.compile(r'(?:<|\d+–)?\d+ (?:bpm|W)$')
# Where each part of a session's notes starts (coaching/persist.py:_notes): the summary first, then a line each.
NOTE_LABEL = re.compile(r'^(?:HR|Power|RPE|Talk test|Camp):', re.MULTILINE)
# What race pacing writes (views/events.py:race_pacing_workout): one sentence, holding power and energy figures only.
PACING_SENTENCE = re.compile(r'Pacing plan for .*?: about \d+ min at \d+ W average, from CP \d+ W and W′ [\d.]+ kJ, '
                             r'keeping [\d.]+ kJ of W′ for the finish\.')
PACING_FIGURE = re.compile(r'\s*\b\d+(?:\.\d+)?\s*(?:W|kJ)\b')
# Words only that sentence has. Notes with none of them were written by someone else and are left alone.
PACING_WORDS = re.compile(r'Pacing plan for|\d+\s*W average, from CP|from CP \d+\s*W and W′|kJ of W′ for the finish')
# Where that sentence ends once edited: its last words, else the line of the last figure still recognisable.
PACING_ENDS = [re.compile(pattern) for pattern in (r'for the finish', r'W′\s+[\d.]+ kJ.*', r'CP\s+\d+ W.*', r'.*')]


def forget_performance(athlete):
    """Clears all of it. Call in the withdrawal's transaction, with the athlete row locked and the rides, check-ins
    and heart-rate zones already deleted, so what is worked out again here comes from nothing."""
    for field in ('ftp', 'weight_kg', 'performance_data_confirmed'):   # back to a new account's placeholders
        setattr(athlete, field, Athlete._meta.get_field(field).default)
    for field in ('plan_ftp', 'ftp_proposal', 'tested_power_model', 'power_model_proposal'):
        setattr(athlete, field, None)
    athlete.save(update_fields=['ftp', 'weight_kg', 'performance_data_confirmed', 'plan_ftp', 'ftp_proposal',
                                'tested_power_model', 'power_model_proposal'])
    athlete.settings_history.all().delete()   # after the save, which records what it changed
    athlete.past_goals.update(last_value=None)
    athlete.workouts.update(interval_result=None, race_pacing_snapshot=None)
    # Read before the targets are rebuilt, which writes a session's notes afresh.
    notes = {w.pk: _notes_without_figures(w.notes or '', w.plan) for w in athlete.workouts.filter(plan__isnull=False)}
    refresh_targets(athlete)   # sessions still to ride go by feel, and their Garmin copies follow
    for week in athlete.training_weeks.all():
        _forget_week(athlete, week)
    _forget_sessions(athlete, notes)


def _forget_week(athlete, week):
    state = athlete_state(athlete, week.week_start)
    facts = {k: v for k, v in state.facts.items() if isinstance(v, (int, float, str, type(None)))}
    week.analysis = {**week.analysis, **to_json({
        'objective_reason': DELETED, 'review_note': '', 'ftp_status': state.ftp_status, 'target_mode': state.target_mode,
        'zones': state.zones, 'assessments': state.assessments, 'snapshot': state.snapshot,
        'observations': state.observations, 'data_gaps': state.data_gaps, 'load_checks': [],
        'targets': planner.targets_context(state), 'facts': facts})}
    week.coach_notes = {'objective': DELETED, 'hardest': [], 'recovery': '', 'watch': [], 'change_triggers': []}
    week.save(update_fields=['analysis', 'coach_notes'])


def _forget_sessions(athlete, notes):
    """Generated sessions lose the reasons, guidance and targets taken from the rider's rides, zones and FTP; so do
    race pacing workouts, whose watts come from critical power. Notes a rider or coach added stay, and their own
    workouts are left alone."""
    today, changed = athlete_today(athlete), []
    for workout in athlete.workouts.select_for_update().filter(plan__isnull=False):
        plan = dict(workout.plan)
        pacing = bool(plan.get('race_pacing_event'))
        if not pacing and not plan.get('session_type'):
            continue
        before = (workout.structure, workout.notes)
        workout.structure = _without_own_numbers(workout.structure)
        workout.notes = notes[workout.pk]
        if not pacing:
            plan.update(why='', limiter='', limiter_how='', guidance=_guidance(plan))
            if plan.get('original'):
                plan['original'] = {**plan['original'], 'why': ''}
        workout.plan = plan
        upcoming = workout.scheduled_date >= today
        if workout.wahoo_sent_snapshot is not None:
            # The copy as sent held the same figures. An empty one still marks an upcoming copy as out of date.
            workout.wahoo_sent_snapshot = {} if upcoming else None
        workout.save(update_fields=['structure', 'notes', 'plan', 'wahoo_sent_snapshot'])
        if upcoming and before != (workout.structure, workout.notes):
            garmin.mark_needs_sync(workout.pk)
            changed.append(workout)
    transaction.on_commit(lambda: [garmin.sync_change(workout) for workout in changed])


def _notes_without_figures(notes, plan):
    """The notes with what the plan wrote put by feel. Its text is replaced as a whole where it stands unedited;
    where it was edited, each of its figures goes once, from the part it was written in. What the rider or a coach
    typed stays, even the same number elsewhere."""
    if plan.get('race_pacing_event'):
        return _pacing_without_figures(notes).strip()
    if not plan.get('session_type'):
        return notes
    old, by_feel = plan.get('guidance') or {}, _guidance(plan)
    for key, label in (('summary', None), ('hr', 'HR:'), ('power', 'Power:')):
        if not old.get(key) or old[key] == by_feel.get(key):
            continue
        start, end = _part(notes, label)
        part = notes[start:end]
        if old[key] in part:
            part = part.replace(old[key], by_feel.get(key, ''), 1)
        else:
            for figure in GUIDANCE_FIGURE.findall(old[key]):
                bare = BARE_FIGURE.search(figure.split(' (from')[0].strip(' ()'))[0]
                found = re.search(rf'(?<![\d–.,]){re.escape(figure)}(?!\w)', part) or _retyped(bare).search(part)
                if found:
                    part = part[:found.start()] + part[found.end():]
        notes = notes[:start] + part + notes[end:]
    return notes


def _retyped(figure):
    """Finds a figure whatever its spacing, dash or unit now is ('147–163 bpm' as '147-163bpm', '293 W' as '293'),
    but only the whole number: 293 W isn't in 1293 W."""
    numbers = r'\s*(?:-|–|—|to)\s*'.join(re.findall(r'\d+', figure))
    less = r'<\s*' if figure.startswith('<') else ''
    return re.compile(rf'(?<![\d–—.,-]){less}{numbers}(?![\d–—-]|[.,]\d)(?:\s*(?:bpm|watts?|W)\b)?', re.IGNORECASE)


def _part(notes, label):
    """Where a part of a session's notes runs: from its label (the summary: the top) to the next one. All of the
    notes when the label was edited away."""
    labels = list(NOTE_LABEL.finditer(notes))
    if label is None:
        return 0, labels[0].start() if labels else len(notes)
    at = next((i for i, found in enumerate(labels) if found[0] == label), None)
    if at is None:
        return 0, len(notes)
    return labels[at].start(), labels[at + 1].start() if at + 1 < len(labels) else len(notes)


def _pacing_without_figures(notes):
    whole, count = PACING_SENTENCE.subn('', notes, count=1)
    if count:
        return whole
    words = PACING_WORDS.search(notes)
    if words is None:
        return notes
    start = notes.rfind('\n', 0, words.start()) + 1
    end = next(found.end() for pattern in PACING_ENDS if (found := pattern.search(notes, start)))
    return notes[:start] + PACING_FIGURE.sub('', notes[start:end]) + notes[end:]


def _guidance(plan):
    """The session's guidance by feel, keeping a camp's note."""
    old, session_type = plan.get('guidance') or {}, plan['session_type']
    if session_type in ('rest', 'strength') or not old:
        return old
    by_feel = {'mode': 'rpe'}
    summary = lib.build(session_type, dict(plan.get('params') or {}), by_feel)[3]
    guidance = {**lib.guidance(session_type, by_feel), 'summary': summary}
    return planner.camp_guidance(guidance, old['camp']) if old.get('camp') else guidance


def _without_own_numbers(structure):
    if not structure:
        return structure

    def clean(step):
        if step.get('kind') == 'repeat':
            return {**step, 'steps': [clean(child) for child in step['steps']]}
        target = step.get('target') or {'type': 'none'}
        return {**step, 'instruction': OWN_NUMBERS_TEXT.sub('', step.get('instruction') or ''),
                'target': {'type': 'none'} if target['type'] in OWN_NUMBERS else target}
    return {**structure, 'steps': [clean(step) for step in structure.get('steps') or []]}
