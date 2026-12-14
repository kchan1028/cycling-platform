import React from 'react';
import type {ComparisonPeriod, CyclingComparison, CyclingSensor, SensorAverage, SensorInterval} from '../api/trends';
import {parseDateKey, shiftDays} from '../utils/calendarDates';
import ChartHeading from './ChartHeading';
import {sensorFinding} from '../utils/chartFindings';

const SENSORS: {key: CyclingSensor; label: string; unit: string; source: string}[] = [
 {key: 'heart_rate', label: 'Heart rate', unit: 'bpm', source: 'Wear a heart-rate strap or watch'},
 {key: 'power', label: 'Power', unit: 'W', source: 'Ride with a power meter or smart trainer'},
 {key: 'efficiency_factor', label: 'Efficiency Factor', unit: 'W/bpm', source: 'Record normalized power and heart rate on the same ride'},
 {key: 'cadence', label: 'Cadence', unit: 'rpm', source: 'Use a cadence sensor or a smart trainer'},
];
const EMPTY_AVERAGE: SensorAverage = {average: null, rides: 0};

function valueLabel(value: number | null, unit: string) {
 return value === null ? '—' : `${value.toLocaleString(undefined, {maximumFractionDigits: unit === 'W/bpm' ? 2 : 1})} ${unit}`;
}

function datesForBucket(period: ComparisonPeriod, index: number, interval: SensorInterval) {
 const start = parseDateKey(period.start);
 const end = parseDateKey(period.end);
 const format = (day: Date) => day.toLocaleDateString(undefined, {month: 'short', day: 'numeric'});
 const month = new Date(start.getFullYear(), start.getMonth() + index, 1);
 const first = interval === 'month'
  ? index === 0 ? start : month
  : shiftDays(start, index * (interval === 'week' ? 7 : 1));
 const last = interval === 'month'
  ? new Date(month.getFullYear(), month.getMonth() + 1, 0)
  : shiftDays(first, interval === 'week' ? 6 : 0);
 if (first > end) return '—';
 const lastDate = last < end ? last : end;
 return first.getTime() === lastDate.getTime() ? format(first) : `${format(first)} – ${format(lastDate)}`;
}

export default function CyclingSensorTrends({stats, first, second, sensor, onSensorChange}: {
 stats: CyclingComparison; first: ComparisonPeriod; second: ComparisonPeriod;
 sensor: CyclingSensor; onSensorChange: (sensor: CyclingSensor) => void;
}) {
 const metric = SENSORS.find(item => item.key === sensor)!;
 const a = stats.first.sensors?.[sensor];
 const b = stats.second.sensors?.[sensor];
 const interval = stats.sensor_interval;
 const buckets = Array.from({length: Math.max(a?.buckets.length ?? 0, b?.buckets.length ?? 0)}, (_, index) => [
  a?.buckets[index] ?? EMPTY_AVERAGE, b?.buckets[index] ?? EMPTY_AVERAGE,
 ]);
 const maximum = Math.max(0, ...buckets.flat().map(bucket => bucket.average ?? 0));
 const hasData = Boolean(a?.rides || b?.rides);
 const efficiency = sensor === 'efficiency_factor';
 const axisStep = efficiency ? 0.5 : 10;
 const axisMaximum = Math.max(axisStep, Math.ceil(maximum / axisStep) * axisStep);

 return <section className="sensor-trends" aria-label="Cycling sensor trends">
  <ChartHeading kind="Cycling sensor trends"
   finding={sensorFinding(metric.label, metric.unit, a?.average, b?.average, first.label, second.label, efficiency ? 2 : 1)}/>
  <div className="sensor-legend">
   <span className="sensor-first">{first.label}</span><span className="sensor-second">{second.label}</span>
  </div>
  <div className="sensor-options" role="group" aria-label="Sensor metric">
   {SENSORS.map(({key, label, unit}) => {
    const firstMetric = stats.first.sensors?.[key] ?? EMPTY_AVERAGE;
    const secondMetric = stats.second.sensors?.[key] ?? EMPTY_AVERAGE;
    return <button key={key} type="button" aria-pressed={sensor === key} aria-label={label} onClick={() => onSensorChange(key)}>
     <span>{label}</span>
     <span className="sensor-first"><strong>{valueLabel(firstMetric.average, unit)}</strong><small>{firstMetric.rides} of {stats.first.ride_count} rides</small></span>
     <span className="sensor-second"><strong>{valueLabel(secondMetric.average, unit)}</strong><small>{secondMetric.rides} of {stats.second.ride_count} rides</small></span>
    </button>;
   })}
  </div>
  <h3>{metric.label}{interval && hasData ? ` by ${interval}` : ''}</h3>
  {hasData && interval ? <>
   <div className="sensor-chart" aria-hidden="true">
    <div className="sensor-axis"><span>{valueLabel(axisMaximum, metric.unit)}</span><span>0</span></div>
    <div className="sensor-bars">
     {buckets.map(([firstBucket, secondBucket], index) => <div className="sensor-bin" key={index}>
      <div className="sensor-bin-bars">
       {[firstBucket, secondBucket].map((bucket, position) => (
        <div key={position} className={position === 0 ? 'sensor-first' : 'sensor-second'}>
         {bucket.average != null && <span style={{height: bucket.average / axisMaximum * 100 + '%'}}/>}
        </div>
       ))}
      </div>
      <small>{index + 1}</small>
     </div>)}
    </div>
   </div>
   <details className="sensor-values">
    <summary>Show {interval} values</summary>
    <table className="comparison-table">
     <thead><tr><th scope="col">{interval[0].toUpperCase() + interval.slice(1)}</th><th scope="col">{first.label}</th><th scope="col">{second.label}</th></tr></thead>
     <tbody>{buckets.map(([firstBucket, secondBucket], index) => <tr key={index}>
      <th scope="row">{index + 1}</th>
      {[{period: first, ...firstBucket}, {period: second, ...secondBucket}].map((bucket, position) => (
       <td key={position}><small>{datesForBucket(bucket.period, index, interval)}</small>
        <strong>{valueLabel(bucket.average, metric.unit)}</strong>
        {bucket.rides > 0 && <small>{bucket.rides} {bucket.rides === 1 ? 'ride' : 'rides'}</small>}
       </td>
      ))}
     </tr>)}</tbody>
    </table>
   </details>
  </> : <p>No {metric.label.toLowerCase()} data in either period. {metric.source}, or import rides from Strava or FIT files.</p>}
  <p className="comparison-note">{efficiency
   ? 'Each ride with both normalized power and average heart rate counts once. Compare rides of similar intensity and duration.'
   : 'Each ride with a recorded average counts once. More easy rides can lower average power or heart rate. Use Efficiency Factor to compare similar sessions. Power can include estimates.'}</p>
 </section>;
}
