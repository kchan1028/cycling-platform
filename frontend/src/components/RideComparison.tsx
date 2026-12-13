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

// "Harder than 83% of" when most earlier rides were lower, "Easier than 60% of" when
// most were higher, and "About the same as" when every earlier ride was equal.
function ranking(item: RideComparisonMetric, rides: string) {
 const words = WORDS[item.metric];
 if (item.percent_below === 0 && item.percent_above === 0) return `About the same as all of your ${rides}`;
 return item.percent_below >= item.percent_above
  ? `${words.more} ${item.percent_below}% of your ${rides}`
  : `${words.less} ${item.percent_above}% of your ${rides}`;
}

export default function RideComparisonPanel({comparison, unit}: {comparison: RideComparison; unit: DistanceUnit}) {
 const rides = `${comparison.kind} rides in the past year`;
 const [lead] = comparison.metrics;
 return <section className="ride-analysis-panel" aria-labelledby="ride-comparison-title">
  <h2 id="ride-comparison-title">{ranking(lead, rides)}</h2>
  <ul className="ride-comparison-rows">
   {comparison.metrics.map(item => <li key={item.metric}>
    <span className="ride-comparison-label">{WORDS[item.metric].label}</span>
    <strong>{formatValue(item.metric, item.value, unit)}</strong>
    <span>{ranking(item, rides)}</span>
    <div className="ride-comparison-track" aria-hidden="true"><div style={{width: `${item.percent_below}%`}}/></div>
    <small>Usual: {formatValue(item.metric, item.usual, unit)} · {item.rides} rides</small>
   </li>)}
  </ul>
  <p className="ride-zones-note">Compared with your {comparison.kind} rides from the year before this one. Usual is the middle value.</p>
 </section>;
}
