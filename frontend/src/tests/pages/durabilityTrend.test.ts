import {test} from 'node:test';
import assert from 'node:assert/strict';
import {durabilityTrendFinding, meanByLevel, retentionFinding, retentionSeries, trendPoints} from '../../utils/durabilityTrend';

const point = (ride_id: number, kj: number, watts: number, seconds = 300, kj_per_kg: number | null = kj / 75) =>
 ({ride_id, ride: `Ride ${ride_id}`, date: '2026-12-01', seconds, kj, kj_per_kg, watts, recent: true});

test('the heading compares the same rides after the most work and the least', () => {
 const points = [point(1, 1000, 360), point(2, 1000, 340), point(1, 2000, 330)];
 assert.deepEqual(meanByLevel(points, 300), [{kj: 1000, watts: 350, rides: 2}, {kj: 2000, watts: 330, rides: 1}]);
 // Ride 2 never reached 2,000 kJ, so only ride 1's own drop counts.
 assert.equal(durabilityTrendFinding(points, 300, '5 min'), 'Your 5 min power was 30 W lower after 2,000 kJ than after 1,000 kJ on the same ride');
 assert.equal(durabilityTrendFinding([point(1, 1000, 300), point(1, 3000, 310), point(2, 1000, 320), point(2, 3000, 340)], 300, '5 min'),
  'Your 5 min power was 15 W higher after 3,000 kJ than after 1,000 kJ on the same 2 rides');
});

test('without a ride at two amounts of work, the heading gives the average', () => {
 assert.equal(durabilityTrendFinding([point(1, 1000, 360), point(2, 2000, 330)], 300, '5 min'),
  'Your 5 min power averages 360 W after 1,000 kJ');
});

test('one work level or none says so', () => {
 assert.equal(durabilityTrendFinding([point(1, 1000, 360)], 300, '5 min'), 'Your 5 min power averages 360 W after 1,000 kJ');
 assert.equal(durabilityTrendFinding([point(1, 1000, 360)], 1200, '20 min'), 'No 20 min efforts after 1,000 kJ of work yet');
});

test('kJ/kg leaves out efforts without a weight for their day', () => {
 const points = [point(1, 1000, 360, 300, 12.5), point(2, 1000, 350, 300, null), point(3, 1000, 300, 1200)];
 assert.deepEqual(trendPoints(points, 300, 'kj_per_kg').map(p => [p.ride_id, p.work]), [[1, 12.5]]);
 assert.deepEqual(trendPoints(points, 300, 'kj').map(p => [p.ride_id, p.work]), [[1, 1000], [2, 1000]]);
});

const retention = (pcts: (number | null)[]) => ({
 kj: 2000, min_rides: 2, confirmed: false,
 months: pcts.map((pct, index) => ({month: `2026-0${index + 1}`, durations: [
  {seconds: 1200, rides: pct === null ? 1 : 3, watts: pct, fresh_watts: pct === null ? null : 100, retention_pct: pct},
 ]})),
});

test('the retention title compares the first shown month with the latest', () => {
 assert.equal(retentionFinding(retentionSeries(retention([88, null, 90, 93]), 1200), 1200, 2000),
  '20-minute power after 2,000 kJ up from 88% to 93% of fresh');
 assert.equal(retentionFinding(retentionSeries(retention([null, 95, 91]), 1200), 1200, 2000),
  '20-minute power after 2,000 kJ down from 95% to 91% of fresh');
 assert.equal(retentionFinding(retentionSeries(retention([90, 90]), 1200), 1200, 2000),
  '20-minute power after 2,000 kJ held at 90% of fresh');
});

test('one shown month or none says so, and blank months keep their ride count', () => {
 assert.equal(retentionFinding(retentionSeries(retention([null, 92]), 1200), 1200, 2000),
  '20-minute power after 2,000 kJ was 92% of fresh in February');
 const series = retentionSeries(retention([null, null]), 1200);
 assert.equal(retentionFinding(series, 1200, 2000), 'Too few rides after 2,000 kJ yet to show 20-minute power by month');
 assert.deepEqual(series.map(month => [month.name, month.pct, month.rides]), [['Jan', null, 1], ['Feb', null, 1]]);
 // An effort length the backend didn't send counts no rides.
 assert.equal(retentionSeries(retention([90]), 300)[0].rides, 0);
});
