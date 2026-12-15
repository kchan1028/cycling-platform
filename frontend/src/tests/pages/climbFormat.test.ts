import {test} from 'node:test';
import assert from 'node:assert/strict';
import {changeText, climbFacts, effortFacts} from '../../utils/climbFormat';

test('a climb reads as length, gain and grade in the rider’s units', () => {
 assert.equal(climbFacts({distance_m: 2400, gain_m: 180.4, avg_grade: 7.5}, 'km'), '2.4 km · 180 m · 7.5%');
 assert.equal(climbFacts({distance_m: 1609.344, gain_m: 100, avg_grade: 6.2}, 'mi'), '1 mi · 328 ft · 6.2%');
});

test('an effort leaves out power it did not measure', () => {
 assert.equal(effortFacts({avg_power: 250.4, watts_per_kg: 3.9, vam: 1050}), '250 W · 3.9 W/kg · 1,050 m/h VAM');
 assert.equal(effortFacts({avg_power: null, watts_per_kg: null, vam: 900}), '900 m/h VAM');
});

test('the change compares the latest effort with the one before', () => {
 assert.equal(changeText({seconds: -32, avg_power: 12}), '0:32 faster, 12 W more than the time before');
 assert.equal(changeText({seconds: 65, avg_power: null}), '1:05 slower than the time before');
 assert.equal(changeText({seconds: 0, avg_power: -5}), 'Same time, 5 W less than the time before');
});
