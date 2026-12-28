import {test} from 'node:test';
import assert from 'node:assert/strict';
import {stravaEnabled} from '../../features';

test('a deployed build leaves Strava off unless it is asked for', () => {
 assert.equal(stravaEnabled({DEV: false}), false);
 assert.equal(stravaEnabled({DEV: false, VITE_STRAVA_ENABLED: ''}), false);
 assert.equal(stravaEnabled({DEV: false, VITE_STRAVA_ENABLED: 'false'}), false);
 assert.equal(stravaEnabled({DEV: false, VITE_STRAVA_ENABLED: 'True '}), false);  // only 'true' counts
 assert.equal(stravaEnabled({DEV: false, VITE_STRAVA_ENABLED: 'true'}), true);
});

test('local development keeps Strava on unless it is turned off', () => {
 assert.equal(stravaEnabled({DEV: true}), true);
 assert.equal(stravaEnabled({DEV: true, VITE_STRAVA_ENABLED: 'false'}), false);
});
