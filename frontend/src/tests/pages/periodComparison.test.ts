import {test} from 'node:test';
import assert from 'node:assert/strict';
import {comparisonFindings} from '../../utils/performanceFindings';

const period = (current: number | null, previous: number | null) =>
 ({current: {value: current, rides: current === null ? 0 : 3}, previous: {value: previous, rides: previous === null ? 0 : 2}});

test('tiles say how the last 28 days moved against the 28 before', () => {
 const findings = comparisonFindings({days: 28, efficiency: period(1.59, 1.43), cadence: period(86, 88.5), form: {current: 3.2, previous: -12}});
 assert.equal(findings.efficiency, 'Your efficiency factor is 1.59, up 0.16 on the previous 28 days');
 assert.equal(findings.cadence, 'You averaged 86 RPM, down 2.5 on the previous 28 days');
 assert.equal(findings.form, 'Form is up 15.2 on 28 days ago');
});

test('an empty earlier period gives the recent value alone, an empty recent one gives nothing', () => {
 const findings = comparisonFindings({days: 28, efficiency: period(1.5, null), cadence: period(null, 90), form: {current: 0, previous: 0}});
 assert.equal(findings.efficiency, 'Your efficiency factor is 1.5 over the last 28 days');
 assert.equal(findings.cadence, null);
 assert.equal(findings.form, 'Form is level with 28 days ago');
});

test('an older backend without the comparison changes nothing', () => {
 assert.deepEqual(comparisonFindings(undefined), {efficiency: null, cadence: null, form: null});
});
