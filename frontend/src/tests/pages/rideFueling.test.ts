import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fuelingVersusPlan} from '../../utils/rideFueling';

const target = {per_hour: 75, total: 225};

test('logged intake is compared with the planned rate', () => {
 assert.equal(fuelingVersusPlan({target, carbs_g: 180, per_hour: 60}), '15 g an hour under the plan');
 assert.equal(fuelingVersusPlan({target, carbs_g: 270, per_hour: 90}), '15 g an hour over the plan');
 assert.equal(fuelingVersusPlan({target, carbs_g: 0, per_hour: 0}), '75 g an hour under the plan');
});

test('within 5 g an hour of the plan is on plan', () => {
 assert.equal(fuelingVersusPlan({target, carbs_g: 216, per_hour: 72}), 'On plan');
 assert.equal(fuelingVersusPlan({target, carbs_g: 240, per_hour: 80}), 'On plan');
});

test('no comparison without a log or a planned target', () => {
 assert.equal(fuelingVersusPlan({target, carbs_g: null, per_hour: null}), null);
 assert.equal(fuelingVersusPlan({target: null, carbs_g: 150, per_hour: 50}), null);
});
