import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bestEffortsFinding, cadenceFinding, weekRidesFinding, durabilityFinding, efficiencyFinding, formFinding, ftpZonesFinding, highlightsFinding, loadFinding, powerCurveFinding,
 powerProfileFinding, powerToWeightFinding, sensorFinding, wPrimeFinding, zonesFinding} from '../../utils/chartFindings';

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

const point = (seconds: number, watts: number, w_kg: number | null = null) =>
 ({duration: `${seconds}s`, seconds, label: '', watts, w_kg, ride: 'Ride', date: '2026-11-01'});

test('Performance and Lab tiles state their finding', () => {
 assert.equal(powerProfileFinding([point(300, 372), point(1200, 305, 4.2), point(3600, 248)], 90),
  'Your best 20 min power in the last 90 days is 305 W (4.2 W/kg)');
 assert.equal(powerProfileFinding([point(5, 900), point(300, 372)], 90), 'Your best 5 min power in the last 90 days is 372 W');
 assert.equal(powerProfileFinding([], 90), 'No power efforts saved in the last 90 days');
 assert.equal(ftpZonesFinding(280, true), 'Your power zones are set from an FTP of 280 W');
 assert.equal(ftpZonesFinding(250, false), 'Power zones need a confirmed FTP');
 assert.equal(powerToWeightFinding(3.89), '3.89 W/kg at threshold');
 assert.equal(powerToWeightFinding(null), 'Power-to-weight needs your FTP and weight');
 assert.equal(formFinding(52, 64, -12), 'Form -12, with fitness 52 and fatigue 64');
 assert.equal(formFinding(42, 55, 4), 'Form +4, with fitness 42 and fatigue 55');
 assert.equal(formFinding(0, 0, 0), 'Form 0, with fitness 0 and fatigue 0');
 assert.equal(efficiencyFinding(1.43, 12), 'Efficiency factor 1.43 across 12 rides');
 assert.equal(efficiencyFinding(null, 0), 'Efficiency needs rides with power and heart rate');
 assert.equal(cadenceFinding(88.4, 1), 'Average cadence 88.4 rpm across 1 ride');
 assert.equal(cadenceFinding(null, 0), 'No cadence recorded yet');
});

test('durability reports the most work after which a share of the fresh best was measured', () => {
 const effort = (seconds: number, retention_pct: number | null) =>
  ({duration: '', seconds, watts: 300, fresh_watts: 330, retention_pct, ride: 'Ride', date: '2026-11-01'});
 assert.equal(durabilityFinding({rides_analysed: 3, levels: [
  {kj: 1000, efforts: [effort(1200, 97)]},
  {kj: 2000, efforts: [effort(300, 95), effort(1200, 92)]},
  {kj: 3000, efforts: [effort(1200, null)]},
 ]}), `After ${(2000).toLocaleString()} kJ you held 92% of your best 20 min power`);
 assert.equal(durabilityFinding({rides_analysed: 2, levels: [{kj: 1000, efforts: [effort(1200, null)]}]}),
  `After ${(1000).toLocaleString()} kJ you held 300 W for 20 min`);
 assert.equal(durabilityFinding({rides_analysed: 0, levels: []}), 'No durability measured yet');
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
