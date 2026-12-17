"""Reports backend errors to the owner's error service (Sentry) when SENTRY_DSN is set; does nothing otherwise
(README, "Monitoring").

What is sent is cut down to what finds the cause: the exception's type, the first line of its message with tokens,
emails, query strings and quoted database values taken out, the stack trace without local variables, the URL pattern that failed and the HTTP method.
Request bodies, headers, cookies, query strings, users, breadcrumbs (earlier log lines and SQL), log arguments and
any extra data are dropped, so no ride data, message, health check-in or Strava, Wahoo or Garmin token leaves.
"""
import re

FILTERED = '[Filtered]'
# Top-level event fields the SDK fills with nothing personal. Everything else (request, user, breadcrumbs, extra,
# spans) is dropped, and the request is rebuilt from its method alone.
KEPT_FIELDS = {'event_id', 'timestamp', 'level', 'platform', 'logger', 'transaction', 'transaction_info',
               'server_name', 'release', 'environment', 'dist', 'sdk', 'exception', 'threads', 'logentry',
               'fingerprint', 'modules', 'tags', 'contexts', 'type'}
# Contexts the SDK fills itself (runtime, OS, trace ids).
KEPT_CONTEXTS = {'runtime', 'os', 'trace', 'device', 'browser', 'app'}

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


# Longest exception message kept, and the modules whose errors quote the database's rows and values.
MESSAGE_LIMIT = 300
DATABASE_MODULES = ('psycopg', 'django.db', 'sqlite3')


def exception_message(value, module=''):
    """An exception's message as sent: its first line only (a database error's later lines quote the failing row),
    redacted and trimmed. A database error also loses what follows its first colon, where it quotes a value."""
    if not isinstance(value, str):
        return value
    line = value.strip().split('\n', 1)[0]
    if (module or '').startswith(DATABASE_MODULES) and ': ' in line:
        line = line.split(': ', 1)[0] + ': ' + FILTERED
    return redact(line)[:MESSAGE_LIMIT]


def _clean_exceptions(section):
    for value in (section or {}).get('values') or []:
        if 'value' in value:
            value['value'] = exception_message(value['value'], value.get('module'))
        for frame in (value.get('stacktrace') or {}).get('frames') or []:
            frame.pop('vars', None)


def scrub_event(event, hint=None):
    """Sentry's before_send: returns a copy of the event cut down to KEPT_FIELDS, with messages redacted."""
    clean = {key: value for key, value in event.items() if key in KEPT_FIELDS}
    method = (event.get('request') or {}).get('method')
    if method:
        clean['request'] = {'method': method}
    _clean_exceptions(clean.get('exception'))
    _clean_exceptions(clean.get('threads'))
    if 'logentry' in clean:
        # The log call's template only: its arguments and the formatted line can carry anything.
        clean['logentry'] = {'message': redact((clean['logentry'] or {}).get('message') or '')}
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
