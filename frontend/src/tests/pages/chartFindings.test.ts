import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bestEffortsFinding, formFinding, highlightsFinding, loadFinding, powerCurveFinding, sensorFinding, weekRidesFinding,
 wPrimeFinding, zonesFinding} from '../../utils/chartFindings';

const effort = (value: number) => ({value, offset_seconds: null, ride_name: 'Ride', ride_date: '2026-11-01'});

test('the power curve heading says how the effort changed on the previous 90 days', () => {
 assert.equal(powerCurveFinding(300, effort(320), effort(308)), 'Your 5 min power is up 12 W on the previous 90 days');
 assert.equal(powerCurveFinding(300, effort(300), effort(308)), 'Your 5 min power is down 8 W on the previous 90 days');
 assert.equal(powerCurveFinding(300, effort(300), effort(300)), 'Your 5 min power matches the previous 90 days at 300 W');
 assert.equal(powerCurveFinding(1200, effort(250)), 'Your 20 min power is 250 W in the last 90 days');
 assert.equal(powerCurveFinding(1200, undefined, effort(250)), 'No 20 min effort in the last 90 days');
 assert.equal(powerCurveFinding(1200), 'No 20 min power saved yet');
});

const zones = (seconds: number[], recorded: number) => ({
 zones: seconds.map((value, index) => ({zone: `Z${index + 1}`, min: index * 100, max: null, seconds: value})),
 recorded_seconds: recorded, outside_seconds: 0, basis: null,
});

test('time in zones names the zone with the most time, power before heart rate', () => {
 assert.equal(zonesFinding(zones([600, 1800, 600], 3000), zones([3000], 3000)), 'Most of this ride was in Z2 (60% of power time)');
 assert.equal(zonesFinding(zones([], 0), zones([500, 2500], 3000)), 'Most of this ride was in Z2 (83.3% of heart rate time)');
 assert.equal(zonesFinding(zones([1200, 1050, 750], 3000), zones([], 0)), 'Z1 took the largest share of this ride (40% of power time)');
 assert.equal(zonesFinding({...zones([600], 3000), outside_seconds: 2400}, zones([], 0)),
  'Most of this ride was outside your zones (80% of power time)');
 assert.equal(zonesFinding(zones([], 0), {...zones([], 3000), outside_seconds: 3000}), 'No zone time to show for this ride');
 assert.equal(zonesFinding(zones([], 0), zones([], 0)), 'No zone time to show for this ride');
});

test('ride highlights lead with the best effort', () => {
 const highlight = {metric: 'power', seconds: 3600, value: 251.5, previous_value: 240, start_seconds: null} as const;
 assert.equal(highlightsFinding([{...highlight, kind: 'best', scope: 'all_time'}]), 'New all-time best: 1 h power, 251.5 W');
 assert.equal(highlightsFinding([{...highlight, kind: 'near', scope: 'recent'}]), 'Close to your 90-day best: 1 h power, 251.5 W');
 assert.equal(highlightsFinding([{...highlight, kind: 'tied', scope: 'all_time', metric: 'cadence'}]), 'Matched your all-time best: 1 h cadence, 251.5 rpm');
 assert.equal(highlightsFinding([]), 'No efforts near your bests on this ride');
 // While older rides with power aren't analysed, an all-time best is only a best since the first analysed ride.
 const since = new Intl.DateTimeFormat(undefined, {month: 'short', day: 'numeric', year: 'numeric'}).format(new Date('2026-10-24T14:32:52Z'));
 assert.equal(highlightsFinding([{...highlight, kind: 'best', scope: 'all_time', partial: true, since: '2026-10-24T14:32:52+00:00', unanalysed_rides: 1400}]),
  `New best since ${since}: 1 h power, 251.5 W`);
 assert.equal(highlightsFinding([{...highlight, kind: 'near', scope: 'recent', partial: true, since: '2026-10-24T14:32:52+00:00', unanalysed_rides: 1400}]),
  `Close to your best since ${since}: 1 h power, 251.5 W`);
 assert.equal(highlightsFinding([{...highlight, kind: 'best', scope: 'all_time', partial: true, unanalysed_rides: 3}]),
  'New best of analysed rides: 1 h power, 251.5 W');
 // Unanalysed rides older than 90 days leave a 90-day best whole.
 assert.equal(highlightsFinding([{...highlight, kind: 'best', scope: 'recent', unanalysed_rides: 3}]),
  'New 90-day best: 1 h power, 251.5 W');
});

test('sensor trends compare the first period with the second', () => {
 assert.equal(sensorFinding('Heart rate', 'bpm', 142, 146, 'Last 30 days', 'Previous 30 days'),
  'Average heart rate 142 bpm in Last 30 days, 4 bpm lower than Previous 30 days');
 assert.equal(sensorFinding('Power', 'W', 210.5, 200, 'A', 'B'), 'Average power 210.5 W in A, 10.5 W higher than B');
 assert.equal(sensorFinding('Power', 'W', 200, 200, 'A', 'B'), 'Average power 200 W in A, the same as B');
 assert.equal(sensorFinding('Power', 'W', 200.06, 200.04, 'A', 'B'), 'Average power 200.1 W in A, 0.1 W higher than B');
 assert.equal(sensorFinding('Cadence', 'rpm', null, 88, 'A', 'B'), 'Average cadence 88 rpm in B');
 assert.equal(sensorFinding('Cadence', 'rpm', null, null, 'A', 'B'), 'No cadence data in either period');
});

test('the season chart compares fitness with six weeks ago and gives race-day form', () => {
 const days = Array.from({length: 50}, (_, index) => ({fitness: 40 + index * 0.25}));
 assert.equal(loadFinding(days, 49, null), 'Fitness 52.25 today, up 10.5 on six weeks ago');
 assert.equal(loadFinding(days, 49, 8), 'Fitness 52.25 today, up 10.5 on six weeks ago; form +8 projected for race day');
 assert.equal(loadFinding(days, 10, -3), 'Fitness 42.5 today; form -3 projected for race day');
 assert.equal(loadFinding([], -1, null), 'No training load this season yet');
});

test('W′ balance says how much was used', () => {
 assert.equal(wPrimeFinding({minimum_kj: 5.8, capacity_kj: 20}), 'Used 14.2 of 20 kJ above critical power, down to 5.8 kJ');
 assert.equal(wPrimeFinding({minimum_kj: 20, capacity_kj: 20}), 'W′ balance held at 20 kJ: no drop recorded');
 assert.equal(wPrimeFinding({minimum_kj: 19.97, capacity_kj: 20}), 'Used 0.03 of 20 kJ above critical power, down to 19.97 kJ');
});

test('the Today load tile states form with fitness and fatigue', () => {
 assert.equal(formFinding(52, 64, -12), 'Form -12, with fitness 52 and fatigue 64');
 assert.equal(formFinding(42, 55, 4), 'Form +4, with fitness 42 and fatigue 55');
});

test('best efforts and the week count say what changed', () => {
 const r = (value: number) => ({value});
 assert.equal(bestEffortsFinding({5: r(900), 300: r(372), 1200: r(305)}, {5: r(880), 300: r(380), 3600: r(250)}, 'Last 30 days', 'Previous 30 days'),
  'Higher at 1 of 2 durations in Last 30 days than in Previous 30 days');
 assert.equal(bestEffortsFinding({5: r(900)}, {}, 'A', 'B'), 'No durations recorded in both A and B');
 assert.equal(weekRidesFinding(3, '4 h 20 min'), '3 rides, 4 h 20 min so far this week');
 assert.equal(weekRidesFinding(1, '45 min'), '1 ride, 45 min so far this week');
 assert.equal(weekRidesFinding(0, '0 min'), 'No rides yet this week');
});
