import React, {useEffect, useState} from 'react';
import {Link, useSearchParams} from 'react-router-dom';
import {getCyclingExtremes} from '../api/trends';
import type {ComparisonPeriod, CyclingPeriodStats, CyclingRideType, CyclingSensor, PeriodSelection} from '../api/trends';
import type {Ride} from '../types/types';
import {usePerformanceTrends} from '../hooks/usePerformanceTrends';
import {calendarPeriod, quickPeriods} from '../utils/comparisonPeriods';
import type {ComparisonPreset} from '../utils/comparisonPeriods';
import {parseDateKey} from '../utils/calendarDates';
import {formatDistance, useDistanceUnit} from '../utils/distance';
import CyclingBestEfforts from '../components/CyclingBestEfforts';
import CyclingSensorTrends from '../components/CyclingSensorTrends';
import CyclingDataCoverage from '../components/CyclingDataCoverage';
import WeeklyIntensity from '../components/WeeklyIntensity';
import './performanceTrends.css';

const PRESETS: {key: ComparisonPreset; label: string}[] = [
 {key: 'rolling', label: 'Last 30 days'},
 {key: 'power-90', label: '90-day power curve'},
 {key: 'week', label: 'This week vs. last'},
 {key: 'month', label: 'This month vs. last'},
 {key: 'custom', label: 'Pick periods'},
];

type Metric = {
 label: string;
 value: (stats: CyclingPeriodStats) => number | null;
 format: (value: number) => string;
};

function PeriodFields({label, selection, onChange, scale, years}: {
 label: string;
 selection: PeriodSelection;
 onChange: (next: PeriodSelection) => void;
 scale: 'month' | 'year';
 years: number[];
}) {
 return <fieldset className="comparison-period-fields">
  <legend>{label}</legend>
  <div className="comparison-period-inputs">
   {scale === 'month' && <label>Month
    <select value={selection.month} onChange={event => onChange({...selection, month: Number(event.target.value)})}>
     {Array.from({length: 12}, (_, month) => (
      <option key={month} value={month}>{new Date(2000, month, 1).toLocaleDateString(undefined, {month: 'long'})}</option>
     ))}
    </select>
   </label>}
   <label><span className={scale === 'year' ? 'sr-only' : undefined}>Year</span>
    <select value={selection.year} onChange={event => onChange({...selection, year: Number(event.target.value)})}>
     {years.map(year => <option key={year} value={year}>{year}</option>)}
    </select>
   </label>
  </div>
 </fieldset>;
}

function MetricRows({metrics, first, second}: {metrics: Metric[]; first: CyclingPeriodStats; second: CyclingPeriodStats}) {
 return <tbody>
  {metrics.map(({label, value, format}) => {
   const a = value(first);
   const b = value(second);
   const change = a === null || b === null ? null : a - b;
   return <tr key={label}>
    <th scope="row">{label}</th>
    <td>{a === null ? '—' : format(a)}</td>
    <td>{b === null ? '—' : format(b)}</td>
    <td>{change === null ? '—' : `${change >= 0 ? '+' : '−'}${format(Math.abs(change))}`}</td>
   </tr>;
  })}
 </tbody>;
}

function PeriodHeading({period}: {period: ComparisonPeriod}) {
 const format = (value: string) => parseDateKey(value).toLocaleDateString(undefined, {month: 'short', day: 'numeric', year: 'numeric'});
 return <><span>{period.label}</span><small>{format(period.start)} – {format(period.end)}</small></>;
}

export default function PerformanceTrends({activities}: {activities: Ride[]}) {
 const distanceUnit = useDistanceUnit();
 const today = new Date();
 const currentYear = today.getFullYear();
 const currentMonth = today.getMonth();
 const previousMonth = new Date(currentYear, currentMonth - 1, 1);
 const [sensor, setSensor] = useState<CyclingSensor>('heart_rate');
 const [search, setSearch] = useSearchParams();
 const preset = PRESETS.find(option => option.key === search.get('period'))?.key ?? 'rolling';
 const [rideType, setRideType] = useState<CyclingRideType>('all');
 const [extremes, setExtremes] = useState<{key: string; periods?: {first: PeriodSelection; second: PeriodSelection} | null; error?: string}>();
 const [scale, setScale] = useState<'month' | 'year'>('month');
 const [firstPick, setFirstPick] = useState({year: currentYear, month: currentMonth});
 const [secondPick, setSecondPick] = useState({year: previousMonth.getFullYear(), month: previousMonth.getMonth()});
 const oldestYear = activities.reduce((earliest, ride) => {
  const year = new Date(ride.started_at).getFullYear();
  return year < earliest ? year : earliest;
 }, currentYear - 1);
 const years = Array.from({length: currentYear - oldestYear + 1}, (_, index) => currentYear - index);
 const [first, second] = preset === 'custom'
  ? [calendarPeriod(firstPick, scale), calendarPeriod(secondPick, scale)]
  : quickPeriods(preset, today);
 const {result, refresh, retry} = usePerformanceTrends(first, second, rideType);
 const stats = result?.data;
 const extremesKey = `${scale}/${rideType}`;
 const history = extremes?.key === extremesKey ? extremes : undefined;
 useEffect(() => {
  if (preset !== 'custom') return;
  const controller = new AbortController();
  getCyclingExtremes(scale, rideType, controller.signal).then(({periods}) => {
   if (!controller.signal.aborted) setExtremes({key: extremesKey, periods});
  }).catch(error => {
   if (!controller.signal.aborted) setExtremes({key: extremesKey, error: error.message});
  });
  return () => controller.abort();
 }, [preset, scale, rideType, extremesKey]);

 const number = (value: number) => value.toLocaleString(undefined, {maximumFractionDigits: 1});
 const hours = (value: number) => `${number(value)} h`;
 const distance = (value: number) => formatDistance(value, distanceUnit);
 const watts = (value: number) => `${number(value)} W`;
 const volume: Metric[] = [
  {label: 'Rides', value: period => period.ride_count, format: number},
  {label: 'Time', value: period => period.total_duration_hours, format: hours},
  {label: 'Distance', value: period => period.total_distance_km, format: distance},
  {label: 'Elevation gain', value: period => period.elevation_m, format: value => `${number(value)} m`},
  {label: 'Training load', value: period => period.total_training_load, format: value => `${number(value)} TSS`},
 ];
 const power: Metric[] = [
  {label: 'Rides with power', value: period => period.rides_with_power, format: number},
  {label: 'Best 5-minute power', value: period => period.best_5_min_watts, format: watts},
  {label: 'Best 20-minute power', value: period => period.best_20_min_watts, format: watts},
 ];
 const weeklyAverages: Metric[] = [
  {label: 'Average time per week', value: period => period.total_duration_hours * 7 / period.days, format: hours},
  {label: 'Average distance per week', value: period => period.total_distance_km * 7 / period.days, format: distance},
 ];

 return <section className="cycling-comparison">
  <header><div><h1>Performance Trends</h1><p>Compare your cycling volume, heart rate, power, and cadence across two periods.</p><Link className="training-analysis-link" to="/performance/analysis">Training Analysis</Link>{' · '}
   <Link className="training-analysis-link" to="/performance/recap">Monthly recap</Link>{' · '}
   <Link className="training-analysis-link" to="/performance/climbs">Climbs</Link>{' · '}
   <Link className="training-analysis-link" to="/performance/benchmarks">Benchmarks</Link></div></header>
  <WeeklyIntensity className="trends-intensity"/>
  <div className="comparison-controls comparison-toolbar">
   <div className="calendar-controls" role="group" aria-label="Comparison preset">
    {PRESETS.map(option => (
     <button key={option.key} aria-pressed={preset === option.key} onClick={() => setSearch(previous => {
      const next = new URLSearchParams(previous);
      if (option.key === 'rolling') next.delete('period');
      else next.set('period', option.key);
      return next;
     })}>{option.label}</button>
    ))}
   </div>
   <label>Ride type
    <select value={rideType} onChange={event => setRideType(event.target.value as CyclingRideType)}>
     <option value="all">All cycling</option>
     <option value="indoor">Indoor rides</option>
     <option value="outdoor">Outdoor rides</option>
    </select>
   </label>
  </div>
  {preset === 'custom' && <div className="comparison-controls comparison-custom" data-scale={scale}>
   <label htmlFor="comparison-scale">Period length
    <select id="comparison-scale" value={scale} onChange={event => {
     const next = event.target.value as 'month' | 'year';
     if (next === 'year' && firstPick.year === secondPick.year) {
      setSecondPick({...secondPick, year: firstPick.year > oldestYear ? firstPick.year - 1 : firstPick.year + 1});
     }
     setScale(next);
    }}>
     <option value="month">Months</option>
     <option value="year">Years</option>
    </select>
   </label>
   <PeriodFields label="First period" selection={firstPick} onChange={setFirstPick} scale={scale} years={years}/>
   <PeriodFields label="Second period" selection={secondPick} onChange={setSecondPick} scale={scale} years={years}/>
   <div className="comparison-shortcut">
    <button className="outline" disabled={!history?.periods} onClick={() => {
     if (!history?.periods) return;
     setFirstPick(history.periods.first);
     setSecondPick(history.periods.second);
    }}>Busiest vs. quietest</button>
    <small>{history?.error ?? (history?.periods === null
     ? 'At least two complete months or years are needed within the recorded history.'
     : 'Ranked by riding time between the first and last recorded rides. Import gaps can affect the ranking.')}</small>
   </div>
  </div>}

  {!result && <p role="status">Loading cycling comparison…</p>}
  {result?.error && <div className="comparison-error">
   <p role="alert">{result.error}</p><button className="outline" onClick={retry}>Try again</button>
  </div>}
  {stats && <>
   {(!stats.first.ride_count || !stats.second.ride_count) && <p role="status">
    {!stats.first.ride_count && !stats.second.ride_count
     ? 'No cycling rides recorded in either period.'
     : `No cycling rides recorded in ${!stats.first.ride_count ? first.label : second.label}.`}
   </p>}
   <CyclingDataCoverage stats={stats} first={first} second={second}/>
   {(stats.first.efforts || stats.second.efforts) && (
    <CyclingBestEfforts key={[first.start, first.end, second.start, second.end, rideType].join('/')}
     stats={stats} first={first} second={second} onAnalyzed={refresh} showPowerCurve={preset === 'power-90'}/>
   )}
   <CyclingSensorTrends stats={stats} first={first} second={second} sensor={sensor} onSensorChange={setSensor}/>
   <div className="comparison-table-wrap">
    <table className="comparison-table">
     <caption>Cycling comparison</caption>
     <thead><tr>
      <th scope="col">Metric</th><th scope="col"><PeriodHeading period={first}/></th>
      <th scope="col"><PeriodHeading period={second}/></th><th scope="col">Difference</th>
     </tr></thead>
     <MetricRows metrics={volume} {...stats}/>
     {stats.first.days !== stats.second.days && <MetricRows metrics={weeklyAverages} {...stats}/>}
     <MetricRows metrics={power} {...stats}/>
    </table>
   </div>
   <p className="comparison-note">Totals use imported rides. A dash means the metric wasn’t recorded.</p>
  </>}
 </section>;
}
