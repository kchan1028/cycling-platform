import json
import sys
from datetime import date

from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from training.models import Athlete
from training.services.coaching.persist import analysis_json, generate, to_json, week_start_for
from training.services.coaching.state import fmt_hours

DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']


def day_list(text):
    if not text:
        return []
    try:
        return sorted({DAYS.index(part.strip().lower()[:3]) for part in text.split(',') if part.strip()})
    except ValueError:
        raise CommandError(f'Use day names like mon,tue,wed (got {text!r}).')


class Command(BaseCommand):
    help = ("Builds a week's training plan from the athlete's stored Strava data. --dry-run prints it without "
            "saving; --review applies a coach's adjustments (JSON) before saving.")

    def add_arguments(self, parser):
        parser.add_argument('--email', required=True)
        parser.add_argument('--week-start', help='Any date in the week (default: this week).')
        parser.add_argument('--rest-days', help='e.g. mon')
        parser.add_argument('--ride-days', help='e.g. tue,wed,thu,fri,sat,sun')
        parser.add_argument('--strength', type=int, help='Strength sessions per week (0-4).')
        parser.add_argument('--review', help="Review JSON path, or '-' for stdin.")
        parser.add_argument('--dry-run', action='store_true')
        parser.add_argument('--json', dest='as_json', action='store_true', help='Print the full plan and analysis as JSON.')

    def handle(self, *args, email, week_start, rest_days, ride_days, strength, review, dry_run, as_json, **options):
        athlete = Athlete.objects.filter(user__email__iexact=email.strip()).first()
        if not athlete:
            raise CommandError(f'No athlete account uses {email}.')
        try:
            start = week_start_for(date.fromisoformat(week_start) if week_start else timezone.localdate())
        except ValueError:
            raise CommandError('--week-start must be YYYY-MM-DD.')
        prefs = None
        if rest_days is not None or ride_days is not None or strength is not None:
            prefs = {'rest_days': day_list(rest_days), 'ride_days': day_list(ride_days), 'strength_per_week': strength or 0}
            if set(prefs['rest_days']) & set(prefs['ride_days']):
                raise CommandError('A day cannot be both a rest day and a riding day.')
            if not 0 <= prefs['strength_per_week'] <= 4:
                raise CommandError('--strength must be 0-4.')
        review_data = None
        if review:
            try:
                review_data = _load(review)
            except (OSError, ValueError) as exc:
                raise CommandError(f'Could not read the review: {exc}')
        plan, week = generate(athlete, start, prefs, review_data, save=not dry_run)
        if as_json:
            self.stdout.write(_dumps({'week_start': plan.week_start, 'objective': plan.objective,
                                      'sessions': plan.sessions, 'coach_notes': plan.coach_notes,
                                      'analysis': analysis_json(plan, prefs or {})}))
            return
        self._summary(plan)
        if week:
            self.stdout.write(self.style.SUCCESS(f'Saved week of {start:%b %-d} (id {week.id}). Open /plan in the app.'))
        else:
            self.stdout.write(self.style.WARNING('Dry run: nothing saved.'))

    def _summary(self, plan):
        out = self.stdout.write
        out(f'Week of {plan.week_start:%a %b %-d}: {plan.objective_label}')
        out(f'  {plan.objective_reason}')
        for s in plan.sessions:
            out(f'  {s.day:%a %b %-d}  {s.title:<40} {fmt_hours(s.duration_minutes / 60) if s.duration_minutes else "":>12}  '
                f"{s.guidance.get('summary', '')}")
        for check in plan.load_checks:
            out(f'  [{check.status}] {check.label}: {check.planned} ({check.change}) {check.note}')


def _load(path):
    return json.load(sys.stdin if path == '-' else open(path, encoding='utf-8'))


def _dumps(value):
    return json.dumps(to_json(value), indent=1, ensure_ascii=False)
