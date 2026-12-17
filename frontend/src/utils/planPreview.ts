import type {AppliedChange, PlanEdit, PreviewChange, PreviewSession} from '../api/planPreview';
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

// Saved in a fixed order, removals last: shortened sessions, then moves, then skips.
const ORDER = {shorten: 0, move: 1, skip: 2} as const;
export function applyOrder(changes: PreviewChange[]): PreviewChange[] {
 return [...changes].sort((a, b) => ORDER[a.action] - ORDER[b.action]);
}

// The edits as the preview asks for them, in a fixed order, so the same choices send the same request.
export function editList(edits: Record<number, PlanEdit>): PlanEdit[] {
 return Object.values(edits).sort((a, b) => a.workout_id - b.workout_id);
}

// What the confirmation says will happen on the bike computers and the calendar.
export function confirmNotes(changes: PreviewChange[]): string[] {
 const notes = [];
 const skips = changes.filter(c => c.action === 'skip').length;
 if (skips) notes.push(`Skipping removes ${skips === 1 ? 'the session' : 'those sessions'} from your calendar.`);
 if (changes.some(c => c.devices.garmin)) notes.push('Sessions sent to Garmin Connect are updated or removed there too.');
 const wahoo = changes.filter(c => c.devices.wahoo && c.action !== 'skip').length;
 if (wahoo) notes.push(`${plural(wahoo, 'session')} sent to Wahoo will need sending again.`);
 return notes;
}

// What happened, answer first: how many changes were saved, then anything the rider needs to do.
export function appliedMessage(applied: {change: PreviewChange; result: AppliedChange}[], failed?: {change: PreviewChange; error: string}): string {
 const parts = [`Saved ${plural(applied.length, 'change')}.`];
 const garminFailed = applied.filter(a => a.result.garmin_sync === 'failed' || a.result.garmin_sync === 'disconnected').length;
 if (garminFailed) parts.push(`Couldn’t update ${garminFailed} on Garmin Connect. Open ${garminFailed === 1 ? 'it' : 'each one'} and send again.`);
 const wahooLeft = applied.filter(a => a.result.wahoo_sync === 'failed').length;
 if (wahooLeft) parts.push(`Couldn’t remove ${wahooLeft} from Wahoo yet. We’ll keep trying.`);
 const wahooResend = applied.filter(a => a.change.devices.wahoo && a.change.action !== 'skip').length;
 if (wahooResend) parts.push(`${plural(wahooResend, 'session')} on Wahoo still ${wahooResend === 1 ? 'has' : 'have'} the old version. Send ${wahooResend === 1 ? 'it' : 'them'} again.`);
 if (failed) parts.push(`Stopped at “${changeText(failed.change)}”: ${failed.error}`);
 return parts.join(' ');
}
