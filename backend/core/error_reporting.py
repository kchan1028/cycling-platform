"""Reports backend errors to the owner's error service (Sentry) when SENTRY_DSN is set; does nothing otherwise
(README, "Monitoring").

What is sent is cut down to what finds the cause: the exception's type, the stack trace (file, function and line,
without local variables or source lines), the logger's name, the URL pattern that failed and the HTTP method.
Exception and log messages, request bodies, headers, cookies, query strings, users, breadcrumbs (earlier log lines
and SQL) and any extra data are dropped, and tokens, emails and query strings are taken out of what is kept, so no ride data, message, health check-in or Strava, Wahoo or Garmin token leaves.
"""
import re

FILTERED = '[Filtered]'
# Top-level event fields the SDK fills with nothing personal. Everything else (request, user, breadcrumbs, extra,
# spans) is dropped, and the request is rebuilt from its method alone.
KEPT_FIELDS = {'event_id', 'timestamp', 'level', 'platform', 'logger', 'transaction', 'transaction_info',
               'server_name', 'release', 'environment', 'dist', 'sdk', 'exception', 'threads',
               'fingerprint', 'modules', 'tags', 'contexts', 'type'}
# Contexts the SDK fills itself (runtime, OS, trace ids).
KEPT_CONTEXTS = {'runtime', 'os', 'trace', 'device', 'browser', 'app'}
# Stack frame fields kept: where the code is, never what it held or its source lines.
KEPT_FRAME_FIELDS = {'function', 'module', 'lineno', 'colno', 'in_app', 'filename', 'abs_path', 'platform'}

_URL_QUERY = re.compile(r'(\b[a-z][a-z0-9+.-]*://[^\s?#\'"<>]*)[?#][^\s\'"<>]*', re.I)
_BEARER = re.compile(r'\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{8,}', re.I)
_SECRET_PAIR = re.compile(
    r'\b([a-z_]*(?:token|secret|password|passwd|key|signature|session|csrf|cookie)[a-z_]*)'
    r'(["\']?\s*[=:]\s*["\']?)[^\s"\'&,;}]+', re.I)
# Share links and calendar feeds carry their secret in the path, whatever its characters.
_SECRET_PATH = re.compile(r'(/(?:s|shared|calendar)/)[^/\s?#\'"<>]+')
_EMAIL = re.compile(r'[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}')
# Long random-looking strings (tokens, share slugs): letters and digits together, 24 characters or more.
_LONG_TOKEN = re.compile(r'\b(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{24,}\b')


def redact(text):
    """Take tokens, secrets, emails and URL query strings out of a message."""
    if not isinstance(text, str):
        return text
    text = _URL_QUERY.sub(r'\1?' + FILTERED, text)
    text = _SECRET_PATH.sub(r'\1' + FILTERED, text)
    text = _BEARER.sub(lambda match: f'{match.group(1)} {FILTERED}', text)
    text = _SECRET_PAIR.sub(lambda match: f'{match.group(1)}{match.group(2)}{FILTERED}', text)
    text = _EMAIL.sub(FILTERED, text)
    return _LONG_TOKEN.sub(FILTERED, text)


def _clean_exceptions(section):
    for value in (section or {}).get('values') or []:
        # The message itself can quote anything the code had in hand (a check-in note, a database row), so only
        # the exception's type and where it was raised are sent.
        value.pop('value', None)
        stacktrace = value.get('stacktrace') or {}
        if 'frames' in stacktrace:
            stacktrace['frames'] = [
                {key: redact(field) for key, field in frame.items() if key in KEPT_FRAME_FIELDS}
                for frame in stacktrace['frames'] or []]


def scrub_event(event, hint=None):
    """Sentry's before_send: returns a copy of the event cut down to KEPT_FIELDS, with messages redacted."""
    clean = {key: value for key, value in event.items() if key in KEPT_FIELDS}
    method = (event.get('request') or {}).get('method')
    if method:
        clean['request'] = {'method': method}
    _clean_exceptions(clean.get('exception'))
    _clean_exceptions(clean.get('threads'))
    if 'contexts' in clean:
        clean['contexts'] = {key: value for key, value in (clean['contexts'] or {}).items() if key in KEPT_CONTEXTS}
    if 'tags' in clean:
        tags = clean['tags'] or {}
        items = tags.items() if isinstance(tags, dict) else tags
        clean['tags'] = {key: redact(value) for key, value in items}
    if 'transaction' in clean:
        clean['transaction'] = redact(clean['transaction'])
    return clean


def start(dsn, environment=''):
    """Start error reporting when a DSN is set. Without one this imports nothing and changes nothing."""
    if not dsn:
        return False
    import sentry_sdk   # only needed where errors are reported

    sentry_sdk.init(
        dsn=dsn,
        environment=environment or None,
        send_default_pii=False,
        include_local_variables=False,
        max_request_body_size='never',
        max_breadcrumbs=0,
        traces_sample_rate=0,
        before_send=scrub_event,
    )
    return True
