// The out-and-back drag test: the backend works out every number; this only words them.
import type {DragComparison, DragPosition, DragProblem} from '../api/dragTest';
import type {DistanceUnit} from '../types/types';

export const PROBLEMS: Record<DragProblem, string> = {
 short: 'Turned back too soon for a full pass.',
 slow: 'Too slow: air drag wasn’t most of the work.',
 uneven: 'Slowed down or coasted too much, as for traffic.',
 gaps: 'Part of the recording is missing.',
 lengths: 'The recorded speed doesn’t match the distance ridden. Check the speed sensor’s wheel size.',
 bends: 'The road bends too much, so the wind changes along it.',
 long_stop: 'Stopped too long at the turn: the wind may have changed.',
 no_altitude: 'No altitude was recorded.',
 hilly: 'The road is too steep.',
 windy: 'Too windy for a trustworthy answer.',
 impossible: 'The numbers don’t add up. Check your weight, bike weight and tyres.',
};

export const cdaText = (cda: number) => cda.toFixed(3);

// The wind solved from the two ways, in the rider's own speed unit.
export function windText(windMs: number, unit: DistanceUnit): string {
 const speed = Math.round(Math.abs(windMs) * 3.6 / (unit === 'mi' ? 1.609344 : 1));
 if (speed === 0) return 'No wind along the road';
 return `Wind ${speed} ${unit === 'mi' ? 'mph' : 'km/h'} ${windMs > 0 ? 'against you' : 'behind you'} on the way out`;
}

export function comparisonText({lower, higher, pct, status}: DragComparison, minPairs?: number): string {
 if (status === 'lower') return `${lower} had ${pct}% less drag than ${higher}`;
 if (status === 'too_few') return `Too few pairs to compare ${lower} with ${higher}${minPairs ? `: each needs ${minPairs}` : ''}`;
 return `No clear difference between ${lower} and ${higher}`;
}

// The one line that sums a test up: its clearest finding, else what is known so far.
export function dragFinding(positions: DragPosition[], comparisons: DragComparison[]): string | undefined {
 const clear = comparisons.filter(item => item.status === 'lower').sort((a, b) => b.pct - a.pct)[0];
 if (clear) return comparisonText(clear);
 if (comparisons.length) return comparisons.some(item => item.status === 'unclear')
  ? 'No clear difference between your positions' : 'Too few pairs to compare your positions yet';
 return positions[0] && `${positions[0].name}: CdA about ${cdaText(positions[0].cda)} m²`;
}
