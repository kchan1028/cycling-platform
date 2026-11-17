import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pageMeta} from '../../public/site';
import {seasonDays, seasonWeeks} from '../../public/trainingLoad';

test('the season periodization guide is an indexable article with search-length metadata', () => {
 const meta = pageMeta('/guides/season-periodization/');
 assert.equal(meta.kind, 'article');
 assert.ok(meta.title.length <= 60, `title is ${meta.title.length} characters`);
 assert.ok(meta.description.length <= 160, `description is ${meta.description.length} characters`);
});

test('the example season has 16 weeks and a 40% then 60% taper', () => {
 const weeks = seasonWeeks();
 assert.equal(weeks.length, 16);
 assert.deepEqual(weeks.map(w => w.phase).filter((p, i, a) => a.indexOf(p) === i), ['Base', 'Build', 'Taper']);
 const top = Math.max(...weeks.filter(w => w.phase === 'Build').map(w => w.hours));
 assert.equal(Math.round(top * 10) / 10, 9.2);
 assert.deepEqual(weeks.slice(14).map(w => Math.round(w.hours * 100) / 100), [5.52, 3.68]);
});

test('the taper turns form positive while fitness holds', () => {
 const days = seasonDays();
 const wk14 = days[14 * 7 - 1], wk16 = days[16 * 7 - 1];
 assert.ok(wk14.form < 0, 'form is negative at the end of the build');
 assert.ok(wk16.form > 0, 'form is positive on race week');
 assert.ok(wk16.fitness > wk14.fitness * 0.8, 'fitness falls only slightly in the taper');
});
