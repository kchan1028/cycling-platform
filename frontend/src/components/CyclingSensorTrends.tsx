import React from 'react';
import type {ComparisonPeriod, CyclingComparison, CyclingSensor, SensorAverage, SensorInterval} from '../api/trends';
import {parseDateKey, shiftDays} from '../utils/calendarDates';

const SENSORS: {key: CyclingSensor; label: string; unit: string}[] = [
 {key: 'heart_rate', label: 'Heart rate', unit: 'bpm'},
 {key: 'power', label: 'Power', unit: 'W'},
 {key: 'cadence', label: 'Cadence', unit: 'rpm'},
];
const EMPTY_AVERAGE: SensorAverage = {average: null, rides: 0};

function valueLabel(value: number | null, unit: string) {
 return value === null ? '—' : `${value.toLocaleString(undefined, {maximumFractionDigits: 1})} ${unit}`;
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
 const axisMaximum = Math.max(10, Math.ceil(maximum / 10) * 10);

 return <section className="sensor-trends" aria-labelledby="sensor-trends-title">
  <h2 id="sensor-trends-title">Cycling sensor trends</h2>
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
  </> : <p>No {metric.label.toLowerCase()} data in either period.</p>}
  <p className="comparison-note">Each ride with a recorded average counts once. Power can include estimates from the source. Time in zones requires sensor samples.</p>
 </section>;
}
