import type {PowerProfilePeriod, RiderProfileAxis, RiderProfileData, RiderProfileSeries} from '../api/performance';
import type {CyclingRideType} from '../api/trends';
import {notJudgedReason} from './powerProfile';
import {RACE_TYPES} from './raceTypes';

// Each series gets its own stroke pattern and marker as well as a colour, so none depends on colour alone.
export const SERIES_STYLE: Record<RiderProfileSeries['key'], {color: string; dash: string; marker: 'circle' | 'square' | 'triangle' | 'diamond'}> = {
 recent: {color: '#9cff78', dash: '', marker: 'circle'},
 previous: {color: '#8ecbff', dash: '6 4', marker: 'square'},
 all_time: {color: '#ffb84d', dash: '2 3', marker: 'triangle'},
 races: {color: '#d170ff', dash: '10 3 2 3', marker: 'diamond'},
};

const WHERE: Record<CyclingRideType, string> = {all: '', indoor: 'indoor ', outdoor: 'outdoor '};

// coached: a coach reading an athlete's profile, so the copy says "their" instead of "your".
export function seriesLabel(series: RiderProfileSeries, data: Pick<RiderProfileData, 'race_type' | 'ride_type'>, coached = false) {
 if (series.key !== 'races') return series.label;
 const kind = RACE_TYPES.find(type => type.value === data.race_type)?.plural ?? 'races';
 return `${coached ? 'Their' : 'Your'} ${WHERE[data.ride_type]}${kind}`;
}

// How many races have no race type, so a filter by type leaves them out; empty when none.
export function untypedLine(data: RiderProfileData, coached = false) {
 const count = data.untyped_races;
 if (!count) return '';
 const races = `${count} of ${coached ? 'their' : 'your'} ${WHERE[data.ride_type]}races ${count === 1 ? 'has' : 'have'} no race type`;
 return coached ? `${races}, so only All race types includes ${count === 1 ? 'it' : 'them'}.`
  : `${races}, so only All race types includes ${count === 1 ? 'it' : 'them'}. Set the type on the ride page.`;
}

// The value as shown: W/kg for the power axes, the share kept for durability.
export function axisValue(axis: RiderProfileAxis) {
 if (axis.value === null) return null;
 return axis.axis === 'durability' ? `${axis.value}%` : `${axis.value.toFixed(1)} W/kg`;
}

// What the value rests on, in words: the watts, the weight that day or the fresh power, and the date.
export function axisDetail(axis: RiderProfileAxis) {
 if (axis.value === null) return '';
 const watts = axis.axis === 'durability' ? `${axis.watts} W of ${axis.fresh_watts} W fresh` : `${axis.watts} W at ${axis.weight_kg} kg`;
 return `${watts} · ${axis.date}`;
}

// Why an axis is empty for this series, naming what would fill it.
export function axisReason(axis: RiderProfileAxis, series: RiderProfileSeries, data: RiderProfileData, coached = false) {
 if (series.key === 'races' && series.rides === 0) {
  return data.race_type === 'all' && data.ride_type === 'all' ? 'No rides marked as races.' : 'No races of this kind.';
 }
 if (axis.reason === 'no_weight') {
  return data.weight_confirmed ? `${axis.watts} W, but no weight saved for ${axis.date}.` : coached ? `${axis.watts} W. Their FTP and weight aren’t confirmed, so there’s no W/kg.` : `${axis.watts} W. Confirm your FTP and weight in Profile to see W/kg.`;
 }
 if (axis.axis === 'durability') return `No 20-minute effort after ${data.durability_kj.toLocaleString('en')} kJ on a ride with a fresh 20-minute best.`;
 if (series.key === 'races') return `No ${axis.label} effort in a race.`;
 if (series.key === 'all_time') return `No ${axis.label} effort saved yet.`;
 return `No ${axis.label} effort in these ${data.window_days} days.`;
}

// Where each series sits on each axis, as a share (0 to 1) of the axis's length. W/kg axes run to the
// highest of the series on that axis; durability runs to 100%. null where the axis is empty.
export function radarShares(data: RiderProfileData) {
 const top = (index: number) => Math.max(0, ...data.series.map(series => series.axes[index]?.value ?? 0));
 return data.series.map(series => series.axes.map((axis, index) => {
  if (axis.value === null) return null;
  const length = axis.axis === 'durability' ? 100 : top(index);
  return length > 0 ? Math.min(1, axis.value / length) : 0;
 }));
}

// The card heading: the weakest axis, answer first.
export function riderProfileFinding(data: RiderProfileData, coached = false) {
 const {weakest} = data;
 const whose = coached ? 'their' : 'your';
 if (!weakest.judged) return `Not enough efforts to name ${whose} weakest axis yet`;
 if (!weakest.axis) return `No axis stands out as ${whose} weakest`;
 return `${weakest.label} is ${whose} weakest axis`;
}

// The sentence under the chart saying how the weakest axis was picked, or why none was.
export function weakestLine(data: RiderProfileData, coached = false) {
 const {weakest, window_days: days, margin_pct: margin} = data;
 const whose = coached ? 'their' : 'your';
 if (!weakest.judged) {
  // Narrowed by hand: the project's non-strict compiler doesn't narrow on a boolean literal.
  const {reason, rides_with_power} = weakest as Extract<RiderProfileData['weakest'], {judged: false}>;
  const period: PowerProfilePeriod = {start: '', end: '', rides: 0, efforts: [], judged: false, reason, rides_with_power};
  return `Over the last ${days} days: ${notJudgedReason(period, data.min_rides)}`;
 }
 if (!weakest.axis) return `Over the last ${days} days none of 5 s, 1, 5 or 20-minute power is ${margin}% or more below ${whose} own average.`;
 return `Over the last ${days} days ${whose} ${weakest.label} power (${weakest.tests}) is ${weakest.relative} against ${whose} own average of 100, ${whose} lowest relative limiter.`;
}
