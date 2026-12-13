import type {DistanceUnit, RideComparison, RideComparisonMetric} from '../types/types';
import {elapsedTime} from '../utils/rideFormat';
import './rideHighlights.css';

const WORDS: Record<RideComparisonMetric['metric'], {label: string; more: string; less: string}> = {
 effort: {label: 'Relative effort', more: 'Harder than', less: 'Easier than'},
 duration: {label: 'Moving time', more: 'Longer than', less: 'Shorter than'},
 climbing: {label: 'Climbing', more: 'More climbing than', less: 'Less climbing than'},
};

function formatValue(metric: RideComparisonMetric['metric'], value: number, unit: DistanceUnit) {
 if (metric === 'duration') return elapsedTime(value);
 if (metric === 'climbing') {
  return unit === 'mi' ? `${Math.round(value * 3.28084).toLocaleString()} ft` : `${Math.round(value).toLocaleString()} m`;
 }
 return Math.round(value).toLocaleString();
}

// A share of the earlier rides. Near 0% or 100% it gives the count instead
// ("1 of your 250"), so one ride that differs is never rounded away.
function share(count: number, rides: number) {
 const percent = Math.round(100 * count / rides);
 return percent === 0 || (percent === 100 && count < rides) ? `${count} of your ${rides}` : `${percent}% of your`;
}

// "Harder than 83% of" when more earlier rides were lower, "Easier than 60% of" when
// more were higher, and "About the same as" only when every earlier ride was equal.
function ranking(item: RideComparisonMetric, rides: string) {
 const words = WORDS[item.metric];
 if (item.rides_below === 0 && item.rides_above === 0) return `About the same as all of your ${rides}`;
 return item.rides_below >= item.rides_above
  ? `${words.more} ${share(item.rides_below, item.rides)} ${rides}`
  : `${words.less} ${share(item.rides_above, item.rides)} ${rides}`;
}

export default function RideComparisonPanel({comparison, unit}: {comparison: RideComparison; unit: DistanceUnit}) {
 // The window ends at this ride, not today, so older rides compare with their own year.
 const rides = `${comparison.kind} rides in the 12 months before this one`;
 const [lead] = comparison.metrics;
 return <section className="ride-analysis-panel" aria-labelledby="ride-comparison-title">
  <h2 id="ride-comparison-title">{ranking(lead, rides)}</h2>
  <ul className="ride-comparison-rows">
   {comparison.metrics.map(item => <li key={item.metric}>
    <span className="ride-comparison-label">{WORDS[item.metric].label}</span>
    <strong>{formatValue(item.metric, item.value, unit)}</strong>
    <span>{ranking(item, rides)}</span>
    <div className="ride-comparison-track" aria-hidden="true"><div style={{width: `${100 * item.rides_below / item.rides}%`}}/></div>
    <small>Usual: {formatValue(item.metric, item.usual, unit)} · {item.rides} rides</small>
   </li>)}
  </ul>
  <p className="ride-zones-note">Usual is the middle value of those rides.</p>
 </section>;
}
