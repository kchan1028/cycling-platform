import {test} from 'node:test';
import assert from 'node:assert/strict';
import {usualZoneDifference} from '../../utils/chartFindings';

const zones = (seconds: number[]) => seconds.map((value, index) => ({zone: `Z${index + 1}`, min: index * 50, max: null, seconds: value}));
const past = (pct: number[], rides = 4, ride: (number | null)[] = []) =>
 ({days: 90, rides, zones: pct.map((value, index) => ({zone: `Z${index + 1}`, pct: value, this_ride_pct: ride[index] ?? null}))});

test('names the zone that differs most from the usual mix', () => {
 const power = {zones: zones([0, 300, 0, 700]), recorded_seconds: 1000, outside_seconds: 0, basis: null, past: past([5, 70, 15, 10], 4, [0, 30, 0, 70])};
 assert.equal(usualZoneDifference(power), 'Biggest difference from your usual mix: Z4, 70% of this ride against 10% usually');
});

test('a ride within 5 points of usual in every zone is close to the usual mix', () => {
 const power = {zones: zones([50, 700, 150, 100]), recorded_seconds: 1000, outside_seconds: 0, basis: null, past: past([5, 70, 15, 10], 4, [5, 70, 15, 10])};
 assert.equal(usualZoneDifference(power), 'This ride’s power zones were close to your usual mix');
});

test('no comparison without past rides or zoned time', () => {
 assert.equal(usualZoneDifference({zones: zones([0, 100]), recorded_seconds: 100, outside_seconds: 0, basis: null, past: past([50, 50], 0)}), null);
 assert.equal(usualZoneDifference({zones: [], recorded_seconds: 100, outside_seconds: 0, basis: null, past: past([50, 50])}), null);
 // No banded share for this ride (no bands saved): no comparison rather than mixing methods.
 assert.equal(usualZoneDifference({zones: zones([0, 100]), recorded_seconds: 100, outside_seconds: 0, basis: null, past: past([50, 50])}), null);
});

test('heart-rate zones are named as such', () => {
 const power = {zones: zones([500, 500]), recorded_seconds: 1000, outside_seconds: 0, basis: null, past: past([50, 50], 4, [52, 48])};
 assert.equal(usualZoneDifference(power, 'heart-rate'), 'This ride’s heart-rate zones were close to your usual mix');
});

test('no comparison when none of the ride falls in a zone', () => {
 const heart = {zones: zones([0, 0]), recorded_seconds: 120, outside_seconds: 120, basis: null, past: past([50, 50], 4, [null as unknown as number, null as unknown as number])};
 assert.equal(usualZoneDifference(heart, 'heart-rate'), null);
});
