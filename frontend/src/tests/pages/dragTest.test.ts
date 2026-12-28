import assert from 'node:assert/strict';
import {test} from 'node:test';
import {comparisonText, dragFinding, windText} from '../../utils/dragTest';
import type {DragComparison, DragPosition} from '../../api/dragTest';

const position = (name: string, cda: number): DragPosition => ({name, pairs: 2, cda, low: cda, high: cda});
const compared = (status: DragComparison['status'], higher = 'Hoods', pct = 9.5): DragComparison => ({lower: 'Aero', higher, cda: 0.03, pct, status});

test('wind is worded for the way out, in the rider’s unit', () => {
 assert.equal(windText(2, 'km'), 'Wind 7 km/h against you on the way out');
 assert.equal(windText(-2, 'mi'), 'Wind 4 mph behind you on the way out');
 assert.equal(windText(-0.1, 'km'), 'No wind along the road');
});

test('a position is called lower only when the comparison is clear', () => {
 assert.equal(comparisonText(compared('lower')), 'Aero had 9.5% less drag than Hoods');
 assert.equal(comparisonText(compared('unclear')), 'No clear difference between Aero and Hoods');
 assert.equal(comparisonText(compared('too_few'), 3), 'Too few pairs to compare Aero with Hoods: each needs 3');
 assert.equal(comparisonText(compared('too_few')), 'Too few pairs to compare Aero with Hoods');
});

test('the finding is the largest clear difference, else what is known so far', () => {
 const both = [position('Aero', 0.3), position('Hoods', 0.33)];
 assert.equal(dragFinding(both, [compared('lower', 'Drops', 4), compared('lower')]), 'Aero had 9.5% less drag than Hoods');
 assert.equal(dragFinding(both, [compared('unclear'), compared('too_few')]), 'No clear difference between your positions');
 assert.equal(dragFinding(both, [compared('too_few')]), 'Too few pairs to compare your positions yet');
 assert.equal(dragFinding([position('Aero', 0.3)], []), 'Aero: CdA about 0.300 m²');
 assert.equal(dragFinding([], []), undefined);
});
