import {GARMIN_ENABLED, WAHOO_ENABLED} from '../features';
import type {WorkoutDeviceInfo} from '../types/types';

// The services a workout can be sent to directly, and how the UI talks about each.
export type Provider = 'garmin' | 'wahoo';

// Whether this build offers connecting it (features.ts). The server must have its keys as well.
export const OFFERED: Record<Provider, boolean> = {garmin: GARMIN_ENABLED, wahoo: WAHOO_ENABLED};

export const PROVIDERS: Record<Provider, {
 name: string;
 color: string;
 pitch: string;          // dashboard line while not connected
 connectedNote: string;  // dashboard line once connected
 sent: string;           // after a successful send
 scheduledFor: string;   // "<scheduledFor> Sat 12 Dec"
 confirmDisconnect: string;
 outOfDate: string;      // when the copy there no longer matches this workout
}> = {
 garmin: {
  name: 'Garmin',
  color: '#007cc3',
  pitch: 'Connect Garmin to send planned workouts to your watch or Edge.',
  connectedNote: 'Garmin is connected. Open a workout in your calendar and choose Send to Garmin Connect.',
  sent: 'Sent. Your watch or Edge gets it on its next sync with Garmin Connect.',
  scheduledFor: 'On your Garmin Connect calendar for',
  confirmDisconnect: 'Disconnect Garmin? Workouts already on your Garmin calendar stay there.',
  outOfDate: 'Garmin Connect may not match this workout: the last update didn’t reach Garmin. Send it again.',
 },
 wahoo: {
  name: 'Wahoo',
  color: '#1f6feb',
  pitch: 'Connect Wahoo to send planned workouts to your ELEMNT.',
  connectedNote: 'Wahoo is connected. Open a workout in your calendar and choose Send to Wahoo.',
  sent: 'Sent. Your ELEMNT shows it from its date to six days ahead, once it syncs.',
  scheduledFor: 'Scheduled in your Wahoo account for',
  confirmDisconnect: 'Disconnect Wahoo? Imported Wahoo rides will be removed from SurgeIQ Lab. Workouts already in your Wahoo account stay there.',
  outOfDate: 'This workout changed after it was sent to Wahoo. Send it again to update your ELEMNT.',
 },
};

export const isProvider = (key: string): key is Provider => key === 'garmin' || key === 'wahoo';

// What to do about a copy that no longer matches: send it again, or change it there when this build has no sending.
export function resendAdvice(provider: Provider, sendAgain: string, offered: Record<Provider, boolean> = OFFERED): string {
 return offered[provider] ? sendAgain
  : `Sending to ${PROVIDERS[provider].name} isn’t available at the moment, so make the change in your ${PROVIDERS[provider].name} account.`;
}

// Calendar badges: where each workout's copy is, and which ones need sending again. For a service this build doesn't
// offer, only a copy that no longer matches is worth a badge.
export function deviceBadges(status: Partial<Record<Provider, 'sent' | 'out_of_date' | null>> | undefined, offered: Record<Provider, boolean> = OFFERED) {
 return (Object.keys(PROVIDERS) as Provider[])
  .filter(provider => status?.[provider] && (offered[provider] || status[provider] === 'out_of_date'))
  .map(provider => status![provider] === 'out_of_date'
   ? {provider, warning: true, text: `${PROVIDERS[provider].name}: ${offered[provider] ? 'send again' : 'old copy'}`}
   : {provider, warning: false, text: `On ${PROVIDERS[provider].name}`});
}

// A service this build doesn't offer is listed as not available yet, whatever the server has keys for. A copy already
// there that no longer matches is still reported.
export function withOffered(info: WorkoutDeviceInfo, offered: Record<Provider, boolean> = OFFERED): WorkoutDeviceInfo {
 const off = (info.platforms ?? []).filter(platform => isProvider(platform.key) && !offered[platform.key]);
 if (!off.length) return info;
 return {...info, platforms: info.platforms.filter(platform => !off.includes(platform)),
  unavailable: [...info.unavailable, ...off.map(({key, label, help, out_of_date}) => ({key, label, help, ...(out_of_date ? {out_of_date} : {})}))]};
}
