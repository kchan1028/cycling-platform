import React from 'react';
import type {EffortMetric, RideEfforts} from '../api/rideAnalysis';
import {useDistanceUnit} from '../utils/distance';
import {effortDuration} from '../utils/rideFormat';

const COLUMNS: {metric: EffortMetric; label: string}[] = [
 {metric: 'power', label: 'Power'},
 {metric: 'cadence', label: 'Cadence'},
 {metric: 'speed', label: 'Speed'},
];

// The ride's highest continuous averages. Choosing a value shows that stretch on the timeline.
export default function RideBestEfforts({efforts, onFocus}: {
 efforts: RideEfforts;
 onFocus: (start: number, duration: number) => void;
}) {
 const unit = useDistanceUnit();
 const durations = [...new Set(COLUMNS.flatMap(({metric}) => Object.keys(efforts[metric] ?? {})))]
  .map(Number).sort((a, b) => a - b);
 if (!durations.length) return <p>This recording has no power, cadence, or speed samples long enough for a best effort.</p>;

 function format(metric: EffortMetric, value: number) {
  if (metric === 'power') return `${Math.round(value)} W`;
  if (metric === 'cadence') return `${Math.round(value)} rpm`;
  const kph = value * 3.6;
  return unit === 'mi' ? `${(kph / 1.609344).toFixed(1)} mph` : `${kph.toFixed(1)} km/h`;
 }

 return <div className="ride-efforts-wrap">
  <table className="ride-efforts-table">
   <caption>Highest continuous average for each duration. Choose a value to show it on the timeline.</caption>
   <thead><tr><th scope="col">Time</th>{COLUMNS.map(({metric, label}) => <th key={metric} scope="col">{label}</th>)}</tr></thead>
   <tbody>{durations.map(seconds => <tr key={seconds}>
    <th scope="row">{effortDuration(seconds)}</th>
    {COLUMNS.map(({metric, label}) => {
     const effort = efforts[metric]?.[seconds];
     return <td key={metric}>{effort
      ? <button type="button" className="ride-interval-focus" aria-label={`${label} best ${effortDuration(seconds)}: ${format(metric, effort.value)}. Show on timeline`}
        onClick={() => onFocus(effort.start_seconds, seconds)}>{format(metric, effort.value)}</button>
      : '—'}</td>;
    })}
   </tr>)}</tbody>
  </table>
 </div>;
}
