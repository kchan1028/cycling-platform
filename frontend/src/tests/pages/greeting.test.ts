import {test} from 'node:test';
import assert from 'node:assert/strict';
import {greeting} from '../../utils/greeting';

const at = (hour: number) => new Date(2026, 11, 26, hour, 30);

test('greets the rider by first name for the time of day', () => {
 assert.equal(greeting('Sam Rider', at(4)), 'Good morning, Sam.');
 assert.equal(greeting('Sam Rider', at(11)), 'Good morning, Sam.');
 assert.equal(greeting('Sam Rider', at(12)), 'Good afternoon, Sam.');
 assert.equal(greeting('Sam Rider', at(17)), 'Good afternoon, Sam.');
 assert.equal(greeting('Sam Rider', at(18)), 'Good evening, Sam.');
 assert.equal(greeting('Sam Rider', at(3)), 'Good evening, Sam.');
});

test('leaves the name out when there is none', () => {
 assert.equal(greeting('  ', at(9)), 'Good morning.');
});
