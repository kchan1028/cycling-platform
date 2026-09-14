import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dateKey, weekDays, calendarDays, navigateDate} from '../../utils/calendarDates';

test('month navigation clamps end dates and crosses years', () => {
 assert.equal(dateKey(navigateDate(new Date(2024, 0, 31), 'month', 1)), '2024-02-29');
 assert.equal(dateKey(navigateDate(new Date(2025, 0, 31), 'month', 1)), '2025-02-28');
 assert.equal(dateKey(navigateDate(new Date(2025, 11, 15), 'month', 1)), '2026-01-15');
});
test('month grids include every day and complete Monday-to-Sunday weeks', () => {
 for (let month = 0; month < 12; month++) {
  const days = calendarDays(new Date(2026, month, 15), 'month');
  assert.equal(days[0].getDay(), 1);
  assert.equal(days.at(-1).getDay(), 0);
  assert.equal(days.length % 7, 0);
  assert.equal(days.filter(day => day.getMonth() === month).length, new Date(2026, month + 1, 0).getDate());
 }
});
test('week and day navigation preserve local dates across DST', () => {
 assert.equal(dateKey(navigateDate(new Date(2026, 2, 8), 'day', 1)), '2026-03-09');
 assert.equal(dateKey(weekDays(new Date(2026, 8, 13))[0]), '2026-09-07');
 assert.equal(calendarDays(new Date(2026, 8, 13), 'day').length, 1);
 assert.equal(dateKey(new Date(2026, 8, 13, 23, 30)), '2026-09-13');
});
