# Incident response runbook

For any suspected unauthorised access to, or disclosure of, personal data, including leaked
secrets, a lost token, a misconfigured bucket, or data shown to the wrong user. Not legal
advice: get legal review before sending notices.

## 1. Contain (first hours)
- Rotate whatever leaked: `DJANGO_SECRET_KEY` (signs everyone out), `FIELD_ENCRYPTION_KEY`, the
  Strava client secret (strava.com/settings/api), database password, email credentials.
- Revoke affected Strava grants; disable affected accounts if needed.
- Preserve evidence: logs, git history, timestamps. Don't delete before recording.

## 2. Assess (within 24 hours)
Record in an incident log (date found, what, whose data, how many, which countries/states):
- Data types: email, password hashes, Strava tokens, **health data** (heart rate, power, weight,
  readiness), age, coach links.
- Whether data was actually accessed or disclosed, and whether it was encrypted.
- Residence of affected people (drives the deadlines below).

## 3. Notify: shortest deadlines first
| Regime | Who | Deadline |
|---|---|---|
| GDPR / UK GDPR | Supervisory authority (lead EU DPA / ICO) | **72 hours** from awareness, unless unlikely to risk rights |
| GDPR / UK GDPR | Individuals | Without undue delay if high risk |
| US states | Residents (and some AGs) | Without unreasonable delay; plan for **30 days** (shortest state deadlines) |
| FTC Health Breach Notification Rule (if a PHR vendor) | Individuals + FTC | **60 days**; FTC at same time if 500+ people, else annual log within 60 days of year end; media if 500+ in one state |
| Canada (PIPEDA) | OPC + individuals | As soon as feasible if real risk of significant harm; keep a breach record for 24 months |
| Quebec Law 25 | CAI + individuals | Promptly if risk of serious injury; keep a register |

Unauthorised *sharing* of health data (e.g. with a third party without consent) counts as a
breach under the FTC rule, not only hacks.

## 4. Recover and review
- Fix the root cause, add a test or check that would have caught it.
- Update the privacy policy if practices changed.
- Keep the incident log entry (all regimes require records).
