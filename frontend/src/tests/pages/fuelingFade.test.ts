import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {FuelingFade, FuelingFadeRide} from '../../types/types';
import {carbsRange, fuelingFinding, measureBasis, measureFinding, roomForSplit, spreadPoints, valueRange} from '../../utils/fuelingFade';

const ride: FuelingFadeRide = {id: 1, name: 'Long ride', date: '2026-06-01', carbs_per_hour: 60, decoupling: 4,
 decoupling_missing: null, retention_pct: 90, retention_missing: null};
const shown = {status: 'shown' as const, rides: 8, needed_per_side: 4, split_g_per_hour: 70, left_out: []};
const tooFew = {status: 'too_few' as const, rides: 3, needed_per_side: 4, left_out: []};
const fade = (overrides: Partial<FuelingFade> = {}): FuelingFade => ({
 min_minutes: 90, months: 12, kj: 2000, seconds: 1200, considered: 10, rides: [ride], left_out: [],
 decoupling: {...shown, more: {rides: 4, average: 3.2}, less: {rides: 4, average: 6.9}},
 retention: {...shown, more: {rides: 4, average: 93}, less: {rides: 4, average: 83}},
 confirmed: false, how: '', ...overrides,
});

test('each finding gives both sides of the split, without claiming a cause', () => {
 assert.equal(measureFinding(fade(), 'decoupling'), 'Decoupling: 3.2% at 70 g an hour or more, 6.9% below');
 assert.equal(measureFinding(fade(), 'retention'), '20-minute power after 2,000 kJ: 93% of fresh at 70 g an hour or more, 83% below');
 assert.equal(measureBasis(fade(), 'decoupling'), 'From 8 rides: 4 at 70 g an hour or more and 4 below. Lower means less heart-rate drift.');
});

test('the card heading leads with decoupling, then power, then says why there is nothing yet', () => {
 assert.equal(fuelingFinding(fade()), 'Decoupling: 3.2% at 70 g an hour or more, 6.9% below');
 assert.equal(fuelingFinding(fade({decoupling: tooFew})), '20-minute power after 2,000 kJ: 93% of fresh at 70 g an hour or more, 83% below');
 assert.equal(fuelingFinding(fade({decoupling: tooFew, retention: tooFew})), 'Too few fueled long rides to see a pattern yet');
 assert.equal(fuelingFinding(fade({rides: []})), 'No carbohydrate logged on rides of 90 minutes or more');
 assert.equal(fuelingFinding(fade({rides: [], considered: 0})), 'No rides of 90 minutes or more in the last 12 months');
 const unanalysed = {reason: 'not_analysed' as const, count: 1, rides: [{id: 2, name: 'Fondo', date: '2026-06-02'}]};
 assert.equal(fuelingFinding(fade({rides: [], left_out: [unanalysed]})), 'No fueled long rides with measured power to compare yet');
 const alike = {...tooFew, status: 'too_alike' as const, rides: 9};
 assert.equal(fuelingFinding(fade({decoupling: alike, retention: tooFew})), 'Your long rides were fueled too alike to compare');
});

test('too few or too alike rides say what a pattern needs', () => {
 assert.equal(measureFinding(fade({decoupling: tooFew}), 'decoupling'), 'Decoupling: too few rides to see a pattern yet');
 assert.equal(measureBasis(fade({decoupling: tooFew}), 'decoupling'), '3 rides have a value. A pattern needs at least 8: 4 with more carbohydrate an hour and 4 with less.');
 assert.equal(measureFinding(fade({decoupling: {...tooFew, status: 'too_alike', rides: 9}}), 'decoupling'),
  'Decoupling: your long rides were fueled too alike to compare');
});

test('axes keep round ends and the usual reference points in view', () => {
 assert.deepEqual(valueRange('decoupling', [2.4, 7.1]), {low: 0, high: 9});
 assert.deepEqual(valueRange('decoupling', [-1.5, 2]), {low: -2, high: 5});
 assert.deepEqual(valueRange('retention', [72, 96]), {low: 70, high: 100});
 assert.equal(carbsRange([45, 75]), 90);
 assert.equal(carbsRange([0]), 30);
});

test('points on either side of a split are never spread across it', () => {
 const bounds = {left: 50, right: 400, top: 20, bottom: 200};
 const sideOf = (x: number) => x >= 200 ? {left: 200, right: 400} : {left: 50, right: 195};
 const spread = spreadPoints([...Array(6).fill([200, 50]), ...Array(6).fill([194, 50])] as [number, number][], 10, bounds, sideOf);
 assert.ok(spread.slice(0, 6).every(([x]) => x >= 200));
 assert.ok(spread.slice(6).every(([x]) => x <= 195));
 spread.forEach(([x, y], index) => spread.forEach(([ox, oy], other) => assert.ok(index === other || Math.hypot(x - ox, y - oy) >= 10)));
});

test('a split at the end of an axis gets room beside it, and a full side never hides a ride', () => {
 assert.deepEqual(roomForSplit({low: 10, high: 20}, 20, 5), {low: 10, high: 25});
 assert.deepEqual(roomForSplit({low: 0, high: 60}, 30, 30), {low: 0, high: 60});
 assert.deepEqual(roomForSplit({low: 0, high: 60}, undefined, 30), {low: 0, high: 60});
 const bounds = {left: 50, right: 400, top: 20, bottom: 200};
 const spread = spreadPoints(Array(30).fill([400, 40]) as [number, number][], 10, bounds, () => ({left: 400, right: 400}));
 spread.forEach(([x, y], index) => spread.forEach(([ox, oy], other) => assert.ok(index === other || Math.hypot(x - ox, y - oy) >= 10)));
});

test('rides with the same values are spread apart inside the plot so each point stays visible and tappable', () => {
 const bounds = {left: 50, right: 400, top: 20, bottom: 200};
 const apart = (spread: [number, number][]) => spread.forEach(([x, y], index) => {
  assert.ok(x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom, `${index} outside the plot`);
  spread.forEach(([ox, oy], other) => assert.ok(other === index || Math.hypot(x - ox, y - oy) >= 10, `${index} and ${other} overlap`));
 });
 const spread = spreadPoints([[100, 50], [100, 50], [100, 50], [104, 50], [300, 80]], 10, bounds);
 apart(spread);
 assert.deepEqual(spread[4], [300, 80]);
 assert.deepEqual(spread.slice(0, 3), [[100, 50], [110, 50], [90, 50]]);
 // Four rides at the right edge (the most carbohydrate) stay inside it.
 apart(spreadPoints([[400, 100], [400, 100], [400, 100], [400, 100]], 10, bounds));
 // A dense cluster in a corner still finds room.
 apart(spreadPoints(Array.from({length: 12}, () => [400, 200] as [number, number]), 10, bounds));
});
