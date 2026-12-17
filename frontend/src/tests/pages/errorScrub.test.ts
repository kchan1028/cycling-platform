import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pagePath, redact, scrubEvent} from '../../utils/errorScrub';

const event = () => ({
 event_id: 'abc', level: 'error', platform: 'javascript', environment: 'production',
 request: {url: 'https://app.example.com/shared/Q3x9pK2mL7vN4bR8tY6wZ1aC?code=oauth-123#token=abc',
  headers: {'User-Agent': 'Firefox', Referer: 'https://app.example.com/rides/9?access_token=zz'}},
 user: {id: 7, email: 'rider@example.com', ip_address: '203.0.113.9'},
 breadcrumbs: [{category: 'fetch', data: {url: '/api/check-ins/?note=knee+pain'}}, {category: 'console', message: 'See you at the race'}],
 extra: {ride: {power: [210, 215]}},
 contexts: {browser: {name: 'Firefox'}, state: {athlete: 'rider@example.com'}},
 tags: {page: 'https://app.example.com/x?refresh_token=r9s8'},
 exception: {values: [{type: 'TypeError',
  value: 'Failed for rider@example.com at https://www.strava.com/api/v3/athlete?access_token=a1b2c3 with Bearer zyxw98765432 and session_id=s3cr3t',
  stacktrace: {frames: [{function: 'RideAnalysis', lineno: 40, context_line: 'const note = "knee pain"', vars: {ride: 'stream'}}]}}]},
});

test('keeps what finds the cause', () => {
 const clean = scrubEvent(event());
 assert.equal(clean.exception.values[0].type, 'TypeError');
 assert.equal(clean.exception.values[0].stacktrace.frames[0].function, 'RideAnalysis');
 assert.equal('value' in clean.exception.values[0], false);   // a message can quote anything the code held
 assert.deepEqual(clean.request, {url: 'https://app.example.com/shared/[Filtered]'});
 assert.deepEqual(clean.contexts, {browser: {name: 'Firefox'}});
 assert.equal(clean.environment, 'production');
});

test('drops users, headers, breadcrumbs, extra data, tokens, emails and query strings', () => {
 const clean = scrubEvent(event());
 for (const field of ['user', 'breadcrumbs', 'extra']) assert.equal(field in clean, false);
 const text = JSON.stringify(clean);
 for (const secret of ['rider@example.com', 'oauth-123', 'access_token=', 'a1b2c3', 'zyxw98765432', 's3cr3t',
  'r9s8', 'knee', 'See you', 'power', 'stream', 'Q3x9pK2mL7vN4bR8tY6wZ1aC', '203.0.113.9']) {
  assert.equal(text.includes(secret), false, secret);
 }
});

test('frame files lose their query, and share links their slug whatever its characters', () => {
 const report = event();
 report.exception.values[0].stacktrace.frames[0] = {function: 'x', filename: 'https://app.example.com/strava?code=oauth-999', abs_path: 'https://app.example.com/strava?code=oauth-999'} as any;
 const frame = scrubEvent(report).exception.values[0].stacktrace.frames[0];
 assert.equal(frame.filename, 'https://app.example.com/strava?[Filtered]');
 assert.equal(frame.abs_path, 'https://app.example.com/strava?[Filtered]');
 assert.equal(pagePath('https://app.example.com/s/abcdefghijkl'), 'https://app.example.com/s/[Filtered]');
});

test('a captured message is dropped', () => {
 assert.equal('message' in scrubEvent({...event(), message: 'Check-in note: felt awful'}), false);
});

test('plain messages and paths are left alone', () => {
 assert.equal(redact('Request failed with status 500 for activity 123'), 'Request failed with status 500 for activity 123');
 assert.equal(pagePath('https://app.example.com/rides/123?tab=laps'), 'https://app.example.com/rides/123');
 assert.equal(pagePath('not a url'), '[Filtered]');
});
