import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dataStatusText, matchesDataStatus, type RideDataStatus} from '../../utils/rideDataStatus';

const noPowerOrGps: RideDataStatus = {state: 'missing', missing: ['power', 'gps'], unknown: []};

test('the filter matches a state, or one missing stream', () => {
 assert.equal(matchesDataStatus(noPowerOrGps, ''), true);
 assert.equal(matchesDataStatus(noPowerOrGps, 'missing:power'), true);
 assert.equal(matchesDataStatus(noPowerOrGps, 'missing:gps'), true);
 assert.equal(matchesDataStatus(noPowerOrGps, 'missing:cadence'), false);
 assert.equal(matchesDataStatus({state: 'queued', attempts: 0}, 'queued'), true);
 assert.equal(matchesDataStatus({state: 'queued', attempts: 0}, 'retry'), false);
 // A ride with no status (not a cycling ride) matches only "Any status".
 assert.equal(matchesDataStatus(undefined, 'complete'), false);
 assert.equal(matchesDataStatus(undefined, ''), true);
});

test('each status says why data is missing', () => {
 assert.equal(dataStatusText(noPowerOrGps), 'No power or GPS recorded.');
 assert.equal(dataStatusText({state: 'missing', missing: ['power', 'heart_rate', 'cadence'], unknown: ['gps']}),
  'No power, heart rate or cadence recorded. Not known whether GPS was recorded.');
 assert.equal(dataStatusText({state: 'unknown', missing: [], unknown: ['gps']}), 'Not known whether GPS was recorded.');
 assert.equal(dataStatusText({state: 'queued', attempts: 2}), 'Waiting for analysis. Tried 2 times, trying again soon.');
 assert.equal(dataStatusText({state: 'needs_fit', reason: 'strava_unavailable'}),
  'Strava has no recording for this ride. Add its original FIT file.');
 assert.equal(dataStatusText({state: 'complete', missing: [], unknown: []}), null);
});
