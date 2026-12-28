import {OFFERED, resendAdvice} from '../components/providers';
import type {BlockMode, BlockPlacement, BlockPreview, BlockResult} from '../api/workoutBlocks';
import {parseDateKey} from './calendarDates';

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "Tue 8 Dec": the same in every browser and locale.
export function blockDay(key: string): string {
 const day = parseDateKey(key);
 return `${WEEKDAYS[day.getDay()]} ${day.getDate()} ${MONTHS[day.getMonth()]}`;
}

export function blockConflictText(conflict: NonNullable<BlockPlacement['conflict']>): string {
 return conflict.reason === 'blocked'
  ? 'No riding on this date.'
  : `Over the time available: ${conflict.day_minutes ?? 0} of ${conflict.limit_minutes ?? 0} min.`;
}

export const SKIP_REASON: Record<string, string> = {completed: 'done', ride_linked: 'linked to a ride'};

export function blockActionLabel(mode: BlockMode, count: number): string {
 return `${mode === 'move' ? 'Move' : 'Copy'} ${plural(count, 'workout')}`;
}

export function blockPreviewSummary(preview: Pick<BlockPreview, 'mode' | 'placements' | 'shift_days'>): string {
 const count = preview.placements.length;
 if (!count) return 'No planned workouts to change in these dates.';
 const days = Math.abs(preview.shift_days);
 const verb = preview.mode === 'move' ? (count === 1 ? 'moves' : 'move') : (count === 1 ? 'is copied' : 'are copied');
 return `${plural(count, 'workout')} ${verb} ${plural(days, 'day')} ${preview.shift_days > 0 ? 'later' : 'earlier'}.`;
}

// What happened, answer first: the block, then what stayed, then the bike computers.
export function blockResultMessage(result: BlockResult, offered = OFFERED): string {
 const count = result.workouts.length;
 const parts = [`${result.mode === 'move' ? 'Moved' : 'Copied'} ${plural(count, 'workout')}.`];
 if (result.skipped.length) parts.push(`Left ${plural(result.skipped.length, 'done or ride-linked workout')} in place.`);
 const outcomes = Object.values(result.garmin_sync);
 const updated = outcomes.filter(o => o === 'updated' || o === 'superseded').length;
 const removed = outcomes.filter(o => o === 'removed').length;
 const removing = outcomes.filter(o => o === 'removal_pending').length;
 const notUpdated = outcomes.filter(o => o === 'failed' || o === 'disconnected').length;
 if (updated) parts.push(`Updated ${updated} on Garmin Connect.`);
 if (removed) parts.push(`Removed ${removed} from Garmin Connect, because ${removed === 1 ? 'it' : 'they'} can no longer be sent there.`);
 if (removing) parts.push(`${removing} can no longer be sent to Garmin Connect, and ${removing === 1 ? 'its copy' : 'their copies'} there couldn’t be removed yet. We’ll keep trying.`);
 if (notUpdated) parts.push(`Couldn’t update ${notUpdated} on Garmin Connect. ${resendAdvice('garmin', `Open ${notUpdated === 1 ? 'it' : 'each one'} and send again.`, offered)}`);
 if (result.wahoo_resend) parts.push(`${plural(result.wahoo_resend, 'workout')} on Wahoo still ${result.wahoo_resend === 1 ? 'has' : 'have'} the old date. ${resendAdvice('wahoo', `Send ${result.wahoo_resend === 1 ? 'it' : 'them'} again.`, offered)}`);
 return parts.join(' ');
}
