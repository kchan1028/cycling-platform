import {test} from 'node:test';
import assert from 'node:assert/strict';
import {durabilityTrendFinding, meanByLevel, trendPoints} from '../../utils/durabilityTrend';

const point = (ride_id: number, kj: number, watts: number, seconds = 300, kj_per_kg: number | null = kj / 75) =>
 ({ride_id, ride: `Ride ${ride_id}`, date: '2026-12-01', seconds, kj, kj_per_kg, watts});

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
