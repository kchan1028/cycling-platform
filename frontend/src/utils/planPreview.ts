import {OFFERED, resendAdvice} from '../components/providers';
import type {PlanEdit, PreviewChange, PreviewSession, SavedChanges} from '../api/planPreview';
import {blockConflictText, blockDay} from './workoutBlock';

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

// One decimal, with a real minus sign; whole numbers for load.
export function signedChange(value: number, decimals = 1): string {
 const rounded = Number(value.toFixed(decimals));
 if (rounded === 0) return 'no change';
 return `${rounded > 0 ? '+' : '−'}${Math.abs(rounded).toFixed(decimals)}`;
}

export function difference(saved: number | null | undefined, proposed: number | null | undefined, decimals = 1): string {
 return saved == null || proposed == null ? '—' : signedChange(proposed - saved, decimals);
}

export function sessionLine(session: Pick<PreviewSession, 'minutes' | 'load'>): string {
 return `${session.minutes} min · ${session.load == null ? 'no load estimate' : `load ${Math.round(session.load)}`}`;
}

// The change in plain words, for the list and the confirmation.
export function changeText(change: PreviewChange): string {
 const day = blockDay(change.date);
 if (change.action === 'skip') return `Skip ${change.name} on ${day}`;
 if (change.action === 'shorten') return `Shorten ${change.name} on ${day} from ${change.minutes} to ${change.new_minutes} min`;
 return `Move ${change.name} from ${day} to ${blockDay(change.new_date ?? change.date)}`;
}

export function conflictText(change: PreviewChange): string {
 return change.conflict ? blockConflictText(change.conflict) : '';
}

// The edits as the preview asks for them, in a fixed order, so the same choices send the same request.
export function editList(edits: Record<number, PlanEdit>): PlanEdit[] {
 return Object.values(edits).sort((a, b) => a.workout_id - b.workout_id);
}

// What the confirmation says will happen on the bike computers and the calendar.
export function confirmNotes(changes: PreviewChange[], offered = OFFERED): string[] {
 const notes = [];
 const skips = changes.filter(c => c.action === 'skip').length;
 if (skips) notes.push(`Skipping removes ${skips === 1 ? 'the session' : 'those sessions'} from your calendar.`);
 if (changes.some(c => c.devices.garmin)) notes.push('Sessions sent to Garmin Connect are updated or removed there too.');
 const wahoo = changes.filter(c => c.devices.wahoo && c.action !== 'skip').length;
 if (wahoo) notes.push(offered.wahoo ? `${plural(wahoo, 'session')} sent to Wahoo will need sending again.`
  : `${plural(wahoo, 'session')} sent to Wahoo won’t change there. ${resendAdvice('wahoo', '', offered)}`);
 const wahooSkips = changes.filter(c => c.devices.wahoo && c.action === 'skip').length;
 if (wahooSkips) notes.push(`${plural(wahooSkips, 'skipped session')} ${wahooSkips === 1 ? 'is' : 'are'} removed from Wahoo too.`);
 return notes;
}

// What happened, answer first: how many changes were saved, then anything the rider needs to do.
export function savedMessage(result: SavedChanges, offered = OFFERED): string {
 const parts = [`Saved ${plural(result.saved, 'change')}.`];
 const outcomes = Object.values(result.garmin_sync);
 const notUpdated = outcomes.filter(o => o === 'failed' || o === 'disconnected').length;
 const removing = outcomes.filter(o => o === 'removal_pending').length;
 if (notUpdated) parts.push(`Couldn’t update ${notUpdated} on Garmin Connect. ${resendAdvice('garmin', `Open ${notUpdated === 1 ? 'it' : 'each one'} and send again.`, offered)}`);
 if (removing) parts.push(`${removing} can no longer be sent to Garmin Connect, and ${removing === 1 ? 'its copy' : 'their copies'} there couldn’t be removed yet. We’ll keep trying.`);
 if (result.garmin_removal === 'failed' || result.wahoo_removal === 'failed') parts.push('Couldn’t remove every skipped session from Garmin or Wahoo yet. We’ll keep trying.');
 if (result.garmin_removal === 'disconnected') parts.push('Garmin Connect rejected our access and was disconnected, so remove skipped sessions there by hand.');
 if (result.wahoo_resend) parts.push(`${plural(result.wahoo_resend, 'session')} on Wahoo still ${result.wahoo_resend === 1 ? 'has' : 'have'} the old version. ${resendAdvice('wahoo', `Send ${result.wahoo_resend === 1 ? 'it' : 'them'} again.`, offered)}`);
 return parts.join(' ');
}
