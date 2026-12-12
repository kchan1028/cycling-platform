import type {ComparisonPeriod, PeriodSelection} from '../api/trends';
import {dateKey, shiftDays, weekDays} from './calendarDates';

export type ComparisonPreset = 'rolling' | 'power-90' | 'week' | 'month' | 'custom';
export const POWER_CURVE_PATH = '/performance/trends?period=power-90';

function period(label: string, start: Date, end: Date): ComparisonPeriod {
 return {label, start: dateKey(start), end: dateKey(end)};
}

export function quickPeriods(preset: Exclude<ComparisonPreset, 'custom'>, today: Date): [ComparisonPeriod, ComparisonPeriod] {
 if (preset === 'power-90') {
  return [period('Last 90 days', shiftDays(today, -89), today),
   period('Previous 90 days', shiftDays(today, -179), shiftDays(today, -90))];
 }
 if (preset === 'rolling') {
  return [period('Last 30 days', shiftDays(today, -29), today),
   period('Previous 30 days', shiftDays(today, -59), shiftDays(today, -30))];
 }
 if (preset === 'week') {
  const thisMonday = weekDays(today)[0];
  return [period('This week to date', thisMonday, today),
   period('Last week through the same weekday', shiftDays(thisMonday, -7), shiftDays(today, -7))];
 }
 const year = today.getFullYear();
 const month = today.getMonth();
 const sameDay = Math.min(today.getDate(), new Date(year, month, 0).getDate());
 return [period('This month to date', new Date(year, month, 1), today),
  period('Last month through the same date', new Date(year, month - 1, 1), new Date(year, month - 1, sameDay))];
}

export function calendarPeriod({year, month}: PeriodSelection, scale: 'month' | 'year'): ComparisonPeriod {
 if (scale === 'year') return period(String(year), new Date(year, 0, 1), new Date(year, 11, 31));
 const start = new Date(year, month, 1);
 const label = start.toLocaleDateString(undefined, {month: 'long', year: 'numeric'});
 return period(label, start, new Date(year, month + 1, 0));
}
