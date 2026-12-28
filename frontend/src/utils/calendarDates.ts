import type {CalendarView} from '../types/types';
export function dateKey(date: Date) {
 return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}
// The inverse of dateKey. Parses a plain "YYYY-MM-DD" string (e.g. from an
// <input type="date">) as a local-time date. Don't use `new Date(key)` for
// this: JS parses a date-only ISO string as UTC midnight, which reads back
// as the previous day in any timezone behind UTC.
export function parseDateKey(key: string) {
 const [year, month, day] = key.split('-').map(Number);
 return new Date(year, month - 1, day);
}
// The app's one way to write a full date ("Dec 16, 2026"), from a "YYYY-MM-DD" day or a timestamp.
export function formatDay(day: string) {
 const date = /^\d{4}-\d{2}-\d{2}$/.test(day) ? parseDateKey(day) : new Date(day);
 return date.toLocaleDateString(undefined, {month: 'short', day: 'numeric', year: 'numeric'});
}
export function shiftDays(date: Date, count: number) {
 return new Date(date.getFullYear(), date.getMonth(), date.getDate() + count);
}
export function weekDays(date: Date) {
 const monday = shiftDays(date, -((date.getDay() + 6) % 7));
 return Array.from({length: 7}, (_, index) => shiftDays(monday, index));
}
export function calendarDays(date: Date, view: CalendarView) {
 if (view === 'day') return [date];
 if (view === 'week') return weekDays(date);
 const first = new Date(date.getFullYear(), date.getMonth(), 1);
 const start = weekDays(first)[0];
 const last = new Date(date.getFullYear(), date.getMonth() + 1, 0);
 const count = Math.ceil((((first.getDay() + 6) % 7) + last.getDate()) / 7) * 7;
 return Array.from({length: count}, (_, index) => shiftDays(start, index));
}
export function navigateDate(date: Date, view: CalendarView, direction: number) {
 if (view !== 'month') return shiftDays(date, direction * (view === 'week' ? 7 : 1));
 const last = new Date(date.getFullYear(), date.getMonth() + direction + 1, 0);
 return new Date(last.getFullYear(), last.getMonth(), Math.min(date.getDate(), last.getDate()));
}
