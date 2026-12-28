import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {parseRuleSections} from '../../utils/analysisRulesDoc';

const doc = readFileSync(new URL('../../../../docs/analysis-rules.md', import.meta.url), 'utf8');

test('every rule section of the doc is read with its title and values in plain words', () => {
 const sections = parseRuleSections(doc);
 assert.deepEqual(Object.keys(sections), ['power_profile', 'ramp_band', 'limiter_sessions', 'suggested_goal', 'heart_rate_zones', 'polarization',
  'rpe_drift', 'aerobic_progress', 'variability', 'block_response', 'durability_retention', 'repeatability', 'power_at_heart_rate', 'fueling_fade', 'pedal_quadrants', 'ride_environment', 'drag_test', 'interval_execution']);
 assert.equal(sections.ramp_band.title, 'Fitness ramp band');
 assert.deepEqual(sections.ramp_band.rows[0], {name: 'RAMP_BAND_LOW', label: 'RAMP_BAND_LOW', current: '+3 a week',
  what: 'The bottom of the sustainable band: a week that raises fitness (the 42-day load average) by less is shown below the band, which suits recovery weeks.'});
 for (const [key, section] of Object.entries(sections)) {
  assert.ok(section.rows.length > 0, key);
  for (const row of section.rows) assert.ok(row.current && row.what, `${key} ${row.label}`);
 }
 assert.ok(sections.interval_execution.rows.some(row => row.name === 'interval_results.MIN_WORK_COVERAGE'));
});

test('a row that is not a value in code is kept without a name', () => {
 const formula = parseRuleSections(doc).polarization.rows.find(row => row.label === 'Formula');
 assert.equal(formula?.name, null);
 assert.match(formula?.current ?? '', /^log10/);
});
