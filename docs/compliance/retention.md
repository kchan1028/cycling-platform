# Data retention

| Data | Kept until | Mechanism |
|---|---|---|
| Account, profile (with its dated FTP, weight and heart-rate zone history), workouts, plans | Account deletion, or 24 months without sign-in (after a 30-day email warning) | `DELETE` via Profile → `account/delete/`; `manage.py purge_inactive_accounts --execute` |
| Strava tokens, zones, imported activities | Disconnect, Strava deauthorization, activity deleted on Strava, or consent withdrawn | `purge_strava_data` (views, webhook, consent endpoint). Strava doesn't sign webhook events, so a deauthorization or delete event is acted on once Strava confirms it with the rider's grant; if Strava can't be asked, the webhook answers 503 so Strava sends it again. |
| Activities (including imported recorder details and lap starts), readiness history and daily check-ins | Consent withdrawal (above) or account deletion | `account/health-consent/` |
| Coach feedback on rides | The coach deletes it, or the ride, the athlete's account or the coach's account is deleted | Author `DELETE`; database cascade from the ride and both accounts |
| A coach's private athlete profile (goals, limiters, injury history, notes) | The coach clears it, either side ends the coaching link, or either account is deleted | Coach `PUT` with empty fields; stored on the coach-athlete link, so removing the link or an account deletes it |
| Sessions | 2 weeks (Django default) | `clearsessions`, run by the purge command |
| Rate-limit counters | 15 minutes to 1 hour | `django_cache` table |
| Database backups | Supabase plan's backup window | Provider-managed |

## Scheduling
Run daily from the host's scheduler (not set up yet):

    python manage.py purge_inactive_accounts --execute
    python manage.py send_coach_email --execute

Without `--execute` each only prints counts (dry run). Both need working email settings. `send_coach_email` (run it early morning) emails each coach what needs attention across their athletes, only on days with something to act on. Each run checks the athlete days that ended since the last one (up to 3 back), so a missed run is caught up; a coach gets at most one email per day of theirs, and only at a verified address.
