import {apiFetch, API_BASE} from './index';

// A date or date range the rider can't ride (hours null) or has fewer hours on. It wins over their
// standing weekday settings when a week is generated and in session swaps.
export interface DateException {id: string; start: string; end: string; hours: number | null; note: string}

// An upcoming workout on a date an exception blocks or shortens, for the rider to review.
export interface AvailabilityConflict {
 workout_id: number; date: string; title: string; minutes: number; generated: boolean;
 exception_id: string; reason: 'blocked' | 'too_long'; limit_minutes?: number;
}

export interface Availability {exceptions: DateException[]; conflicts: AvailabilityConflict[]}

export interface NewDateException {start: string; end: string; hours: number | null; note: string}

const URL = `${API_BASE}/training-week/availability/`;

// A reply without both lists is refused, so the panel never shows a list made of missing values.
function asAvailability(reply: unknown): Availability {
 const data = reply as Availability | null;
 if (!data || !Array.isArray(data.exceptions) || !Array.isArray(data.conflicts)
  || !data.exceptions.every(e => e && typeof e.id === 'string' && typeof e.start === 'string' && typeof e.end === 'string')) {
  throw new Error('The server sent an unexpected reply.');
 }
 return data;
}

export function getAvailability(): Promise<Availability> {
 return apiFetch(URL).then(r => r.json()).then(asAvailability);
}

export function addDateException(exception: NewDateException): Promise<Availability> {
 return apiFetch(URL, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(exception)})
  .then(r => r.json()).then(asAvailability);
}

export function removeDateException(id: string): Promise<Availability> {
 return apiFetch(`${URL}${encodeURIComponent(id)}/`, {method: 'DELETE'}).then(r => r.json()).then(asAvailability);
}

// An athlete's exceptions for their active coach (read only).
export function getCoachedAvailability(athleteId: number | string): Promise<Availability> {
 return apiFetch(`${API_BASE}/coach/athletes/${athleteId}/availability/`).then(r => r.json()).then(asAvailability);
}

// The exception that sets a date (YYYY-MM-DD), as the server decides it: no riding wins over fewer
// hours, and the fewest hours win.
export function exceptionOn(exceptions: DateException[], day: string): DateException | null {
 const found = exceptions.filter(e => e.start <= day && day <= e.end);
 if (!found.length) return null;
 return found.reduce((best, e) => (e.hours === null || (best.hours !== null && e.hours < best.hours) ? e : best));
}

const hoursText = (hours: number) => {
 const minutes = Math.round(hours * 60);
 return minutes % 60 ? `${Math.floor(minutes / 60) ? `${Math.floor(minutes / 60)} h ` : ''}${minutes % 60} min` : `${minutes / 60} h`;
};

// "No riding" or "Up to 1 h 30 min", with the rider's note.
export function availabilityLabel(exception: Pick<DateException, 'hours' | 'note'>): string {
 const what = exception.hours === null ? 'No riding' : `Up to ${hoursText(exception.hours)}`;
 return exception.note ? `${what} · ${exception.note}` : what;
}

export function conflictText(conflict: Pick<AvailabilityConflict, 'reason' | 'limit_minutes'>): string {
 return conflict.reason === 'blocked'
  ? 'You marked this date as no riding.'
  : `You have up to ${hoursText((conflict.limit_minutes || 0) / 60)} this date.`;
}
