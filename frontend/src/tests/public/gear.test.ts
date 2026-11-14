import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pageMeta} from '../../public/site';
import {cadenceFor, circumferenceMm, development, gearInches, parseTeeth, speedKmh, stepPct, wheelDiameterMm} from '../../public/gear';

test('the gear calculator is an indexable tool with search-length metadata', () => {
 const meta = pageMeta('/tools/gear-calculator/');
 assert.equal(meta.kind, 'tool');
 assert.ok(meta.title.length <= 60, `title is ${meta.title.length} characters`);
 assert.ok(meta.description.length <= 160, `description is ${meta.description.length} characters`);
});

test('gearing maths for 50 × 11 on a 700 × 28 wheel at 90 rpm', () => {
 const circ = circumferenceMm(622, 28);          // π × 678 ≈ 2130 mm
 assert.equal(Math.round(circ), 2130);
 assert.equal(development(50, 11, circ).toFixed(2), '9.68');
 assert.equal(speedKmh(50, 11, circ, 90).toFixed(1), '52.3');
 assert.equal(gearInches(50, 11, wheelDiameterMm(622, 28)).toFixed(1), '121.3');
 assert.equal(Math.round(cadenceFor(speedKmh(34, 28, circ, 80), 34, 28, circ)), 80);
});

test('tooth lists parse and steps are relative', () => {
 assert.deepEqual(parseTeeth('50, 34', 20, 60), [50, 34]);
 assert.deepEqual(parseTeeth('11-12-12-13', 9, 52), [11, 12, 13]);
 assert.equal(parseTeeth('50, 70', 20, 60), null);
 assert.equal(Math.round(stepPct(11, 12)), 9);
});
