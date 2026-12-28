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

# A session's guidance holding the rider's own numbers (coaching/sessions.py:guidance).
GUIDANCE_FIGURE = re.compile(r'\d (?:bpm|W)\b')
# What race pacing writes (views/events.py:race_pacing_workout).
PACING_SENTENCE = re.compile(r'Pacing plan for .*?: about \d+ min at \d+ W average, from CP \d+ W and W′ [\d.]+ kJ, '
                             r'keeping [\d.]+ kJ of W′ for the finish\.')

# A race pacing step (services/race_pacing.py:pacing_structure): its watts and the time they'd take.
PACING_STEP = re.compile(r'\d+ W on ([+-][\d.]+% for [\d.]+ km), about \d+ min')
# Any figure left in a step the rider since edited.
STEP_FIGURE = re.compile(r'(?:<\s*|\d+\s*[–-]\s*)?\d+\s*(?:W|watts?|bpm)\b', re.IGNORECASE)
# Words that show a copy came from a plan, as a library entry or a pacing copy keeps no link to it.
PLAN_STEP = re.compile('|'.join(rf'\bRPE {re.escape(rpe)}\.' for rpe in lib.RPE.values()))
PLAN_NOTE = re.compile(r'^(?=.*\d).*from your (?:heart-rate zones|(?:Profile |This Week |Strava )?FTP\b)', re.MULTILINE)
CLEANED = 'figures_removed'   # in a pacing workout's plan, so a later withdrawal doesn't take its notes for edited ones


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
    notes = {w.pk: _notes_without_figures(w.notes or '', w.plan or {}) for w in athlete.workouts.all()}
    refresh_targets(athlete)   # sessions still to ride go by feel, and their Garmin copies follow
    for week in athlete.training_weeks.all():
        _forget_week(athlete, week)
    _forget_sessions(athlete, notes)
    for saved in athlete.saved_workouts.all():
        if _from_a_plan(saved.notes, saved.structure):
            saved.notes, saved.structure = _copy_without_figures(saved.notes, saved.structure)
            saved.save(update_fields=['notes', 'structure'])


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
    race pacing workouts, whose watts come from critical power, and copies of either. Notes a rider or coach added
    stay, and workouts they built are left alone."""
    today, changed = athlete_today(athlete), []
    for workout in athlete.workouts.select_for_update():
        plan = dict(workout.plan or {})
        before = (workout.structure, workout.notes)
        if plan.get('session_type'):
            workout.notes, workout.structure = notes[workout.pk], _without_own_numbers(workout.structure)
            plan.update(why='', limiter='', limiter_how='', guidance=_guidance(plan))
            if plan.get('original'):
                plan['original'] = {**plan['original'], 'why': ''}
        elif plan.get('race_pacing_event'):
            workout.notes, workout.structure = notes[workout.pk], _without_own_numbers(workout.structure)
            plan[CLEANED] = True
        elif _from_a_plan(workout.notes, workout.structure):
            workout.notes, workout.structure = _copy_without_figures(workout.notes, workout.structure)
        else:
            continue
        if workout.plan is not None:
            workout.plan = plan
        if workout.assigned_snapshot:   # the session as a coach published it, with the same figures
            workout.assigned_snapshot = {**workout.assigned_snapshot, 'structure': workout.structure, 'notes': workout.notes}
        upcoming = workout.scheduled_date >= today
        if workout.wahoo_sent_snapshot is not None:
            # The copy as sent held the same figures. An empty one still marks an upcoming copy as out of date.
            workout.wahoo_sent_snapshot = {} if upcoming else None
        workout.save(update_fields=['structure', 'notes', 'plan', 'assigned_snapshot', 'wahoo_sent_snapshot'])
        if upcoming and before != (workout.structure, workout.notes):
            garmin.mark_needs_sync(workout.pk)
            changed.append(workout)
    transaction.on_commit(lambda: [garmin.sync_change(workout) for workout in changed])


def _from_a_plan(notes, structure):
    """Whether a workout without a plan's own details was copied from one, and still holds the rider's numbers."""
    text = '\n'.join(_instructions((structure or {}).get('steps') or []))
    written = PLAN_STEP.search(text) or PACING_STEP.search(text)
    return bool((written and _without_own_numbers(structure) != structure)
                or PLAN_NOTE.search(notes or '') or PACING_SENTENCE.search(notes or ''))


def _instructions(steps):
    for step in steps:
        yield step.get('instruction') or ''
        yield from _instructions(step.get('steps') or [])


def _copy_without_figures(notes, structure):
    # What the plan first wrote isn't kept with a copy, so its notes are treated as edited.
    cleaned, found = PACING_SENTENCE.subn('', notes or '')
    return (cleaned if found else _lines_without_numbers(cleaned)).strip(), _without_own_numbers(structure)


def _notes_without_figures(notes, plan):
    """The notes without the figures the plan wrote. Where its text stands as written, only that text changes. Once
    someone edited it, its figures can't be told from theirs, so every line with a number goes: a line without one
    can't hold a figure. The privacy policies say so."""
    if plan.get('race_pacing_event'):
        if plan.get(CLEANED):
            return notes
        cleaned, found = PACING_SENTENCE.subn('', notes)
        return (cleaned if found else _lines_without_numbers(notes)).strip()
    if not plan.get('session_type'):
        return notes
    old, by_feel = plan.get('guidance') or {}, _guidance(plan)
    edited = False
    for key in ('summary', 'hr', 'power'):
        written = old.get(key)
        if written and written != by_feel.get(key):
            edited = edited or (bool(GUIDANCE_FIGURE.search(written)) and written not in notes)
            notes = notes.replace(written, by_feel.get(key, ''))
    return _lines_without_numbers(notes) if edited else notes


def _lines_without_numbers(notes):
    return '\n'.join(line for line in notes.split('\n') if not re.search(r'\d', line))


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
        text = PACING_STEP.sub(r'\1', OWN_NUMBERS_TEXT.sub('', step.get('instruction') or ''))
        return {**step, 'instruction': STEP_FIGURE.sub('', text),
                'target': {'type': 'none'} if target['type'] in OWN_NUMBERS else target}
    return {**structure, 'steps': [clean(step) for step in structure.get('steps') or []]}
