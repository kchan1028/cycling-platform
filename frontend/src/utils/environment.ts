// Heat and altitude (Lab): the backend picks the rides, splits them and works out every average; this only words and
// scales them. The words describe a pattern in the rider's own rides and never claim a cause.
import type {
 EnvironmentCondition, EnvironmentData, EnvironmentMeasure, EnvironmentPattern,
} from '../api/performance';

export const CONDITIONS: EnvironmentCondition[] = ['temperature', 'altitude'];
export const MEASURES: EnvironmentMeasure[] = ['watts', 'efficiency'];

const count = (number: number, word: string) => `${number} ${word}${number === 1 ? '' : 's'}`;

export const conditionValue = (condition: EnvironmentCondition, value: number) =>
 condition === 'temperature' ? `${value} °C` : `${value.toLocaleString('en-US')} m`;

export const measureValue = (measure: EnvironmentMeasure, value: number) =>
 measure === 'watts' ? `${value} W` : value.toFixed(2);

export function measureName(data: EnvironmentData, measure: EnvironmentMeasure): string {
 if (measure === 'efficiency') return 'Efficiency Factor on steady rides';
 return data.band ? `Power at ${data.band.low}–${data.band.high} bpm` : 'Power at the same heart rate';
}

const LESS_WORD: Record<EnvironmentCondition, string> = {temperature: 'cooler', altitude: 'lower'};

const lopsided: Record<EnvironmentCondition, string> = {temperature: 'warmer or cooler', altitude: 'higher or lower'};

// The finding for one measure: both sides' averages when they differ, that they don't, or why there is no comparison.
export function patternFinding(data: EnvironmentData, condition: EnvironmentCondition, measure: EnvironmentMeasure): string {
 const pattern = data.patterns[condition][measure];
 const name = measureName(data, measure);
 if (pattern.status === 'too_few') return `${name}: too few rides to compare yet`;
 if (pattern.status === 'one_sided') return `${name}: too few ${lopsided[condition]} rides to compare yet`;
 if (pattern.status === 'too_alike') {
  return `${name}: ${condition === 'temperature' ? 'your rides were at much the same temperature' : 'your rides were at much the same altitude'}`;
 }
 const split = conditionValue(condition, pattern.split);
 if (pattern.status === 'same') {
  return `${name}: about the same at ${split} or more as on ${LESS_WORD[condition]} rides`;
 }
 return `${name}: ${measureValue(measure, pattern.more.average)} at ${split} or more, `
  + `${measureValue(measure, pattern.less.average)} on ${LESS_WORD[condition]} rides`;
}

// What a comparison rests on, or what it still needs.
export function patternBasis(data: EnvironmentData, condition: EnvironmentCondition, measure: EnvironmentMeasure): string {
 const pattern: EnvironmentPattern = data.patterns[condition][measure];
 const {per_side: needed, temperature_gap, altitude_gap} = data.rules;
 const gap = conditionValue(condition, condition === 'temperature' ? temperature_gap : altitude_gap);
 if (pattern.status === 'too_few') {
  return `${pattern.rides ? count(pattern.rides, 'ride') : 'No rides'} so far. A comparison needs at least ${needed * 2}: `
   + `${needed} ${condition === 'temperature' ? 'warmer and' : 'higher and'} ${needed} ${LESS_WORD[condition]}.`;
 }
 if (pattern.status === 'one_sided') {
  return `${count(pattern.rides, 'ride')}, nearly all on one side. A comparison needs ${needed} on each side.`;
 }
 if (pattern.status === 'too_alike') {
  return `${count(pattern.rides, 'ride')}, but a comparison needs ${needed} on each side averaging at least ${gap} apart.`;
 }
 const {more, less, change_pct} = pattern;
 const averages = pattern.status === 'same'
  ? ` They averaged ${measureValue(measure, more.average)} and ${measureValue(measure, less.average)}.`
  : ` That is ${Math.abs(change_pct)}% ${pattern.status}.`;
 return `From ${more.rides} rides at ${conditionValue(condition, pattern.split)} or more and ${less.rides} ${LESS_WORD[condition]}.${averages}`;
}

const compared = (pattern: EnvironmentPattern) => 'split' in pattern;

// The card's heading: the first difference found, else the first comparison, else why there is none.
export function environmentFinding(data: EnvironmentData): string {
 const pairs = CONDITIONS.flatMap(condition => MEASURES.map(measure => ({condition, measure, pattern: data.patterns[condition][measure]})));
 const best = pairs.find(({pattern}) => compared(pattern) && pattern.status !== 'same') ?? pairs.find(({pattern}) => compared(pattern));
 if (best) return patternFinding(data, best.condition, best.measure);
 if (!data.considered) return `No outdoor rides in the last ${data.rules.days} days`;
 if (!data.rides.length) return 'No rides to compare by heat or altitude yet';
 if (pairs.some(({pattern}) => pattern.status === 'too_alike') && !pairs.some(({pattern}) => pattern.status === 'one_sided')) return 'Your rides were in conditions too alike to compare';
 return 'Too few rides to compare heat or altitude yet';
}

const LEFT_OUT: Record<EnvironmentData['left_out'][number]['reason'], string> = {
 no_power_or_heart_rate: 'no measured power with heart rate',
 waiting: 'not worked out yet',
 denied: 'Strava refused access',
 unavailable: 'recording no longer available',
 no_conditions: 'no temperature or altitude recorded',
 no_steady_time: 'too little steady time',
};

export function leftOutSummary(data: EnvironmentData): string {
 const reasons = data.left_out.map(group => `${LEFT_OUT[group.reason]} (${group.count})`);
 if (data.indoor) reasons.push(`indoor (${data.indoor})`);
 return reasons.length ? `Left out: ${reasons.join(', ')}.` : '';
}

// An axis range with round ends around the values, never flat.
export function roundRange(values: number[], step: number): {low: number; high: number} {
 // Rounded past float noise: 1.2 / 0.1 is 11.999….
 const steps = values.map(value => Number((value / step).toFixed(6)));
 const low = Math.floor(Math.min(...steps));
 const high = Math.max(low + 1, Math.ceil(Math.max(...steps)));
 return {low: Number((low * step).toFixed(6)), high: Number((high * step).toFixed(6))};
}
