import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pageMeta} from '../../public/site';
import {exampleTrainingBlock} from '../../public/training-data';
import {planDays, planSummary, weeklyHours} from '../../public/trainingLoad';

const base = {weeks: 8, hours: 8, intensity: 0.7, rideDays: 4, growthPct: 10, easyEvery: 4, recentHours: 8};

test('the training load planner is an indexable tool with search-length metadata', () => {
 const meta = pageMeta('/tools/training-load-planner/');
 assert.equal(meta.kind, 'tool');
 assert.ok(meta.title.length <= 60, `title is ${meta.title.length} characters`);
 assert.ok(meta.description.length <= 160, `description is ${meta.description.length} characters`);
});

test('build weeks step up and easy weeks drop, like the guide example', () => {
 assert.deepEqual(weeklyHours(base).map(h => Math.round(h * 100) / 100), [8, 8.8, 9.6, 5.76, 8.8, 9.6, 10.4, 6.24]);
 assert.deepEqual(weeklyHours({...base, easyEvery: 0, growthPct: 0, weeks: 3}), [8, 8, 8]);
});

test('a steady plan at the recent level holds fitness steady', () => {
 const p = {...base, growthPct: 0, easyEvery: 0, rideDays: 7};
 const s = planSummary(p);
 assert.equal(Math.round(s.endFitness), Math.round(s.startFitness));
 assert.equal(planDays(p).length, 56);
});

test('the guide example still has twelve weeks', () => {
 assert.equal(exampleTrainingBlock().length, 84);
});
