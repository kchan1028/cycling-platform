import React from 'react';
import type {ComparisonPeriod, CyclingComparison, CyclingPeriodStats, PowerSource} from '../api/trends';

const POWER_SOURCES: {key: PowerSource; label: string}[] = [
 {key: 'measured', label: 'Measured power'},
 {key: 'estimated', label: 'Estimated power'},
 {key: 'unknown', label: 'Unknown power source'},
];

const METRICS: {label: string; count: (period: CyclingPeriodStats) => number | undefined}[] = [
 {label: 'Power summary', count: period => period.sensors?.power?.rides},
 {label: 'Heart-rate summary', count: period => period.sensors?.heart_rate?.rides},
 {label: 'Cadence summary', count: period => period.sensors?.cadence?.rides},
 {label: 'Saved power efforts', count: period => period.efforts?.power_rides},
 {label: 'Normalized power and heart rate', count: period => period.rides_with_paired_power_hr},
];

export default function CyclingDataCoverage({stats, first, second}: {
 stats: CyclingComparison;
 first: ComparisonPeriod;
 second: ComparisonPeriod;
}) {
 const periods = [{...stats.first, label: first.label}, {...stats.second, label: second.label}];
 const metrics = METRICS.filter(metric => periods.some(period => metric.count(period) !== undefined));
 const hasPowerSources = periods.some(period => period.power_by_source !== undefined);
 if (!metrics.length && !hasPowerSources) return null;

 const noPower = periods.filter(period => period.efforts?.power_rides === 0);
 const hasPower = periods.some(period => (period.efforts?.power_rides ?? 0) > 0);
 const [missingPower] = noPower;
 return <section className="cycling-coverage" aria-label="Ride data coverage">
  <h2>Ride data coverage</h2>
  {hasPower && missingPower && <p className="comparison-note">
   No saved power efforts in {missingPower.label}. There’s no baseline for a change in best power.
  </p>}
  {noPower.length === 2 && <p className="comparison-note">Neither period has saved power efforts to compare.</p>}
  <div className="comparison-table-wrap">
   <table className="comparison-table cycling-coverage-table" aria-label="Rides contributing to each metric">
    <thead><tr><th scope="col">Data available</th>
     {periods.map((period, index) => <th key={index} scope="col">{period.label}</th>)}
    </tr></thead>
    <tbody>{metrics.map(({label, count}) => <tr key={label}>
     <th scope="row">{label}</th>
     {periods.map((period, index) => {
      const rides = count(period);
      return <td key={index} className={index === 0 ? 'coverage-first' : 'coverage-second'}>
       {rides === undefined ? '—' : <>
        <span>{rides} of {period.ride_count}</span>
        {period.ride_count > 0 && <div className="coverage-track" aria-hidden="true">
         <div style={{width: `${rides / period.ride_count * 100}%`}}/>
        </div>}
       </>}
      </td>;
     })}
    </tr>)}</tbody>
   </table>
  </div>
  {hasPowerSources && <>
   <div className="comparison-table-wrap cycling-power-sources">
    <table className="comparison-table cycling-coverage-table">
     <caption>Average power by source</caption>
     <thead><tr><th scope="col">Power source</th>
      {periods.map((period, index) => <th key={index} scope="col">{period.label}</th>)}
     </tr></thead>
     <tbody>{POWER_SOURCES.map(({key, label}) => <tr key={key}>
      <th scope="row">{label}</th>
      {periods.map((period, index) => {
       const group = period.power_by_source?.[key];
       return <td key={index}>
        <span>{group?.average == null ? '—' : `${group.average.toLocaleString(undefined, {maximumFractionDigits: 1})} W`}</span>
        {group && <small className="power-source-ride-count">{group.rides} {group.rides === 1 ? 'ride' : 'rides'}</small>}
       </td>;
      })}
     </tr>)}</tbody>
    </table>
   </div>
   <p className="comparison-note">Unknown means the import did not identify how average power was obtained. Each ride counts once.</p>
  </>}
  <p className="comparison-note">Power summaries can include estimates. Saved power efforts come from analyzed recordings or bests reported by the import source.</p>
 </section>;
}
