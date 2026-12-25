import {test} from 'node:test';
import assert from 'node:assert/strict';
import {scaleWeight, weightInKilograms} from '../../utils/weight';

test('a weight is rounded once, to the 0.1 a scale shows', () => {
 assert.equal(scaleWeight(75, 'lb'), 165.3);   // 165.3467
 assert.equal(scaleWeight(68.17, 'kg'), 68.2);
});

test('every weight typed to 0.1 comes back unchanged after being saved to 0.01 kg', () => {
 for (const unit of ['kg', 'lb'] as const) {
  for (let tenths = 560; tenths <= 2490; tenths += 1) {
   const saved = Math.round(weightInKilograms(tenths / 10, unit) * 100) / 100;
   assert.equal(scaleWeight(saved, unit), tenths / 10, `${tenths / 10} ${unit}`);
  }
 }
});
