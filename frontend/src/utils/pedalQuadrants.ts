// Pedalling time by torque and cadence (services/pedal_quadrants.py). The backend adds the rides up, finds the usual
// cadence and splits the time; this words and scales it. It says what the rider did, never what limits them.

export type QuadrantKey = 'high_torque_high_cadence' | 'high_torque_low_cadence' | 'low_torque_low_cadence' | 'low_torque_high_cadence';
type LeftOutReason = 'no_power_or_cadence' | 'never_pedalled' | 'waiting' | 'denied' | 'sensor_excluded' | 'unavailable';

interface Base {
 weeks: number | null;   // null for one ride
 rides: number;
 considered: number;
 left_out: {reason: LeftOutReason; count: number}[];
 rules: {cadence_days: number; cadence_min_rides: number; confirmed: boolean};
}

export interface ShownQuadrants extends Base {
 status: 'shown';
 ftp: number;
 usual_cadence: number;
 threshold_torque: number;
 seconds: number;
 cadence_step: number;
 torque_step: number;
 // [lowest rpm, lowest N·m, seconds]
 cells: [number, number, number][];
 quadrants: {key: QuadrantKey; seconds: number; pct: number}[];
}

export type PedalQuadrants = ShownQuadrants | (Base & {status: 'no_pedalling' | 'no_ftp' | 'no_usual_cadence'});

// The chart needs all four quadrants, so an answer without one is treated as a failed load.
export function isPedalQuadrants(value: unknown): value is PedalQuadrants {
 const data = value as PedalQuadrants | null;
 return Boolean(data && typeof data === 'object' && data.rules && Array.isArray(data.left_out)
  && (data.status === 'shown' ? Array.isArray(data.cells) && Array.isArray(data.quadrants)
    && Object.keys(QUADRANT).every(key => data.quadrants.some(quadrant => quadrant?.key === key))
   : ['no_pedalling', 'no_ftp', 'no_usual_cadence'].includes(data.status)));
}

export const QUADRANT: Record<QuadrantKey, {name: string; typical: string}> = {
 high_torque_high_cadence: {name: 'High torque, high cadence', typical: 'Sprints, attacks and hard accelerations'},
 high_torque_low_cadence: {name: 'High torque, low cadence', typical: 'Steep climbs, big gears and starts from slow'},
 low_torque_low_cadence: {name: 'Low torque, low cadence', typical: 'Easy riding and rolling along'},
 low_torque_high_cadence: {name: 'Low torque, high cadence', typical: 'Spinning a light gear, or sitting in a group'},
};

const NO_SPLIT = {
 no_pedalling: 'No pedalling with power and cadence to show yet',
 no_ftp: 'Confirm your FTP to split torque and cadence',
 no_usual_cadence: 'Too few rides to know the usual cadence yet',
};

// Why nothing can be shown when it isn't for want of a power meter or cadence sensor; undefined when it is.
// "Never pedalled" is only the answer when it is true of every ride: one that couldn't be read may have pedalling.
const unread = (data: PedalQuadrants) => data.left_out.find(({reason}) => reason !== 'no_power_or_cadence' && reason !== 'never_pedalled')?.reason
 ?? (data.left_out.length && data.left_out.every(({reason}) => reason === 'never_pedalled') ? 'never_pedalled' : undefined);

// A ride recorded without a power meter or cadence sensor: its page leaves the panel out.
export const withoutSensors = (data: PedalQuadrants) => data.status === 'no_pedalling' && !unread(data);

export function quadrantFinding(data: PedalQuadrants, isCoach = false): string {
 if (data.status === 'shown') {
  const top = data.quadrants.reduce((best, quadrant) => quadrant.seconds > best.seconds ? quadrant : best);
  return `${top.pct}% of pedalling time was at ${QUADRANT[top.key].name.toLowerCase().replace(', ', ' and ')}`;
 }
 if (data.status === 'no_pedalling' && unread(data) === 'never_pedalled') return 'No pedalling was recorded';
 if (data.status === 'no_pedalling' && unread(data)) return 'Torque and cadence can’t be shown';
 return isCoach && data.status === 'no_ftp' ? 'No confirmed FTP to split torque and cadence' : NO_SPLIT[data.status];
}

// What is missing when there is no split.
export function quadrantNeeds(data: PedalQuadrants, isCoach: boolean): string {
 const {cadence_days: days, cadence_min_rides: rides} = data.rules;
 if (data.status === 'no_ftp') {
  return isCoach ? 'The split is drawn around threshold power, so the athlete needs to confirm their FTP in their profile.'
   : 'The split is drawn around your threshold power. Confirm your FTP in your profile.';
 }
 if (data.status === 'no_usual_cadence') {
  return `The split is drawn around the usual cadence, which needs at least ${rides} rides with power and cadence in the ${days} days up to ${data.weeks === null ? 'this ride' : 'today'}.`;
 }
 const what = data.weeks === null ? 'This ride’s recording' : 'Some of these rides’ recordings';
 switch (unread(data)) {
  case 'never_pedalled': return `Power and cadence were recorded, but no pedalling${data.weeks === null ? ' on this ride' : ''}, so there is nothing to split.`;
  case 'waiting': return `${what} ${data.weeks === null ? 'hasn’t' : 'haven’t'} been read for torque and cadence yet. Opening a ride reads its recording.`;
  case 'denied': return `Strava refused access to ${data.weeks === null ? 'this ride’s recording' : 'some of these rides’ recordings'}. ${
   isCoach ? 'The athlete can reconnect Strava in their profile.' : 'Reconnect Strava in your profile.'}`;
  case 'sensor_excluded': return `Power or cadence was excluded from ${data.weeks === null ? 'this ride' : 'these rides'} in Sensor corrections, and torque and cadence needs both.`;
  case 'unavailable': return `${what} ${data.weeks === null ? 'is' : 'are'} no longer available, so torque and cadence can’t be worked out.`;
 }
 return 'This needs rides recorded with both a power meter and a cadence sensor.';
}

const LEFT_OUT: Record<LeftOutReason, string> = {
 no_power_or_cadence: 'no measured power with cadence',
 never_pedalled: 'no pedalling recorded',
 waiting: 'not worked out yet',
 denied: 'Strava refused access',
 sensor_excluded: 'power or cadence excluded in Sensor corrections',
 unavailable: 'recording no longer available',
};

export function quadrantLeftOut(data: PedalQuadrants): string {
 return data.left_out.length ? `Left out: ${data.left_out.map(({reason, count}) => `${LEFT_OUT[reason]} (${count})`).join(', ')}.` : '';
}

export function pedallingTime(seconds: number): string {
 const minutes = Math.round(seconds / 60);
 if (seconds > 0 && !minutes) return 'under 1 min';
 return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

// Cells under this share of the time aren't drawn: a stray second at 180 rpm would squash the rest of the chart.
export const DRAWN_SHARE = 0.0005;

// The cells to draw and axis ranges with round ends that hold them all and leave room on every side of both lines.
export function quadrantChart(data: ShownQuadrants) {
 const cells = data.cells.filter(([, , seconds]) => seconds >= data.seconds * DRAWN_SHARE);
 const rpm = cells.map(cell => cell[0]);
 const torque = cells.map(cell => cell[1]);
 return {
  cells, most: Math.max(1, ...cells.map(cell => cell[2])),
  cadence: {
   low: Math.floor(Math.min(data.usual_cadence - 20, ...rpm) / 10) * 10,
   high: Math.ceil(Math.max(data.usual_cadence + 20, ...rpm.map(value => value + data.cadence_step)) / 10) * 10,
  },
  torque: {low: 0, high: Math.ceil(Math.max(data.threshold_torque * 1.6, ...torque.map(value => value + data.torque_step)) / 10) * 10},
 };
}

// Points of the threshold power line: the torque each cadence needs for that power.
export function thresholdCurve(ftp: number, low: number, high: number): [number, number][] {
 const steps = 24;
 return Array.from({length: steps + 1}, (_, index) => low + (high - low) * index / steps).filter(rpm => rpm > 0)
  .map(rpm => [rpm, ftp * 60 / (2 * Math.PI * rpm)]);
}
