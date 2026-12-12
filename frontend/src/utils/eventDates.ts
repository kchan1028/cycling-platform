import type {CalendarEvent} from '../types/types';

export type RacePriority = '' | 'A' | 'B' | 'C';

export const PRIORITY_LABEL: Record<Exclude<RacePriority, ''>, string> = {A: 'A race', B: 'B race', C: 'C race'};

// Whether a calendar day (YYYY-MM-DD) falls on the event, including every day of a stage race.
export function eventOnDay(event: Pick<CalendarEvent, 'event_date' | 'end_date'>, day: string) {
 return event.event_date <= day && day <= (event.end_date || event.event_date);
}

// "2027-05-01" for a one-day event, "2027-05-01 – 2027-05-05" for one that spans several days.
export function eventDateRange(event: Pick<CalendarEvent, 'event_date' | 'end_date'>) {
 return event.end_date ? `${event.event_date} – ${event.end_date}` : event.event_date;
}

// Which day of a multi-day event a calendar day is, such as "Day 2 of 5"; empty for one-day events.
export function eventDayLabel(event: Pick<CalendarEvent, 'event_date' | 'end_date'>, day: string) {
 if (!event.end_date) return '';
 const dayMs = 86_400_000;
 const toTime = (value: string) => Date.UTC(+value.slice(0, 4), +value.slice(5, 7) - 1, +value.slice(8, 10));
 const index = Math.round((toTime(day) - toTime(event.event_date)) / dayMs) + 1;
 const total = Math.round((toTime(event.end_date) - toTime(event.event_date)) / dayMs) + 1;
 return `Day ${index} of ${total}`;
}
