import type {AvailabilityConflict, DateException} from '../api/availability';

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
