import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
 isPedalQuadrants, pedallingTime, quadrantChart, quadrantFinding, quadrantLeftOut, quadrantNeeds, thresholdCurve, withoutSensors, type PedalQuadrants, type ShownQuadrants,
} from '../../utils/pedalQuadrants';

const base = {weeks: 4, rides: 5, considered: 7, left_out: [], rules: {cadence_days: 90, cadence_min_rides: 5, confirmed: false}};
const shown: ShownQuadrants = {
 ...base, status: 'shown', ftp: 250, usual_cadence: 88, threshold_torque: 27.1, seconds: 36_000, cadence_step: 5, torque_step: 4,
 cells: [[85, 16, 20_000], [60, 40, 10_000], [175, 0, 5]],
 quadrants: [{key: 'high_torque_high_cadence', seconds: 1800, pct: 5}, {key: 'high_torque_low_cadence', seconds: 9000, pct: 25},
  {key: 'low_torque_low_cadence', seconds: 10_800, pct: 30}, {key: 'low_torque_high_cadence', seconds: 14_400, pct: 40}],
};
const without = (status: 'no_pedalling' | 'no_ftp' | 'no_usual_cadence', weeks: number | null = 4): PedalQuadrants => ({...base, status, weeks});

test('the heading names the quadrant with the most time, or what is missing', () => {
 assert.equal(quadrantFinding(shown), '40% of pedalling time was at low torque and high cadence');
 assert.equal(quadrantFinding(without('no_pedalling')), 'No pedalling with power and cadence to show yet');
 assert.match(quadrantNeeds(without('no_ftp'), false), /Confirm your FTP in your profile/);
 assert.match(quadrantNeeds(without('no_ftp'), true), /the athlete needs to confirm their FTP/);
 assert.match(quadrantNeeds(without('no_usual_cadence', null), false), /at least 5 rides .* in the 90 days up to this ride\./);
});

test('a recording that could not be read says why, not to buy sensors', () => {
 const missing = (reason: 'never_pedalled' | 'waiting' | 'denied' | 'sensor_excluded' | 'unavailable' | 'no_power_or_cadence', weeks: number | null = null): PedalQuadrants =>
  ({...base, status: 'no_pedalling', weeks, left_out: [{reason, count: 1}]});
 assert.equal(quadrantFinding(missing('waiting')), 'Torque and cadence can’t be shown');
 assert.match(quadrantNeeds(missing('waiting'), false), /^This ride’s recording hasn’t been read/);
 assert.match(quadrantNeeds(missing('denied'), false), /Reconnect Strava in your profile\.$/);
 assert.match(quadrantNeeds(missing('denied', 4), true), /some of these rides’ recordings\. The athlete can reconnect/);
 assert.match(quadrantNeeds(missing('unavailable'), false), /is no longer available/);
 assert.equal(quadrantFinding(missing('never_pedalled')), 'No pedalling was recorded');
 assert.match(quadrantNeeds(missing('never_pedalled'), false), /no pedalling on this ride/);
 assert.equal(withoutSensors(missing('never_pedalled')), false);
 // The backend lists never_pedalled first; a ride that can still be read matters more.
 const mixed = (...reasons: ('never_pedalled' | 'waiting' | 'denied' | 'no_power_or_cadence')[]): PedalQuadrants =>
  ({...base, status: 'no_pedalling', left_out: reasons.map(reason => ({reason, count: 1}))});
 assert.equal(quadrantFinding(mixed('never_pedalled', 'waiting')), 'Torque and cadence can’t be shown');
 assert.match(quadrantNeeds(mixed('never_pedalled', 'waiting'), false), /haven’t been read/);
 assert.match(quadrantNeeds(mixed('never_pedalled', 'denied'), false), /Reconnect Strava/);
 assert.match(quadrantNeeds(mixed('no_power_or_cadence', 'never_pedalled'), false), /both a power meter and a cadence sensor/);
 assert.match(quadrantNeeds(missing('sensor_excluded'), false), /^Power or cadence was excluded from this ride in Sensor corrections/);
 assert.match(quadrantNeeds(missing('no_power_or_cadence', 4), false), /both a power meter and a cadence sensor/);
 assert.deepEqual([withoutSensors(missing('waiting')), withoutSensors(missing('no_power_or_cadence')), withoutSensors(shown)], [false, true, false]);
});

test('left-out rides and times read in plain words', () => {
 assert.equal(quadrantLeftOut(shown), '');
 assert.equal(quadrantLeftOut({...shown, left_out: [{reason: 'waiting', count: 2}]}), 'Left out: not worked out yet (2).');
 assert.deepEqual([0, 20, 90, 3600, 7500].map(pedallingTime), ['0 min', 'under 1 min', '2 min', '1 h 0 min', '2 h 5 min']);
});

test('the chart holds every drawn cell and both lines, and a stray second does not stretch it', () => {
 const chart = quadrantChart(shown);
 assert.equal(chart.cells.length, 2);
 assert.deepEqual([chart.cadence, chart.torque, chart.most], [{low: 60, high: 110}, {low: 0, high: 50}, 20_000]);
});

test('the threshold curve gives the threshold torque at the usual cadence', () => {
 const curve = thresholdCurve(250, 88, 112);
 assert.equal(curve[0][1].toFixed(1), '27.1');
 assert.ok(curve.at(-1)![1] < curve[0][1]);
 assert.ok(thresholdCurve(250, 0, 100).every(([rpm, torque]) => rpm > 0 && Number.isFinite(torque)));
});

test('an unexpected reply is not drawn', () => {
 assert.equal(isPedalQuadrants(shown), true);
 assert.equal(isPedalQuadrants({detail: 'no'}), false);
 assert.equal(isPedalQuadrants([]), false);
 assert.equal(isPedalQuadrants({...base, status: 'shown'}), false);
 assert.equal(isPedalQuadrants({...shown, quadrants: []}), false);
 assert.equal(isPedalQuadrants({...shown, quadrants: shown.quadrants.slice(1)}), false);
});
