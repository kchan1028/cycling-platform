import {useEffect, useState} from 'react';
import {Link, useSearchParams} from 'react-router-dom';
import {getBenchmarkProgress, getBenchmarks, type BenchmarkKind, type BenchmarkOption, type BenchmarkProgress} from '../api/benchmarks';
import BenchmarkChart from '../components/BenchmarkChart';
import ChartHeading from '../components/ChartHeading';
import {useDistanceUnit} from '../utils/distance';
import {climbFacts} from '../utils/climbFormat';
import {conditions, METRICS, missingReason, progressFinding, shortDate, type MetricKey} from '../utils/benchmarks';
import './monthlyRecap.css';
import './benchmarks.css';

const GROUPS: {kind: BenchmarkKind; label: string; unit: string}[] = [
 {kind: 'climb', label: 'Climbs', unit: 'attempt'},
 {kind: 'route', label: 'Routes', unit: 'ride'},
 {kind: 'interval', label: 'Saved intervals', unit: 'attempt'},
];

const optionValue = (option: {kind: BenchmarkKind; key: string}) => `${option.kind}:${option.key}`;

// The rider's own benchmarks: pick a climb, route name or saved interval and see every attempt over time.
export default function Benchmarks() {
 const unit = useDistanceUnit();
 const [search, setSearch] = useSearchParams();
 const [options, setOptions] = useState<BenchmarkOption[] | null>(null);
 const [error, setError] = useState('');
 const [attempt, setAttempt] = useState(0);

 useEffect(() => {
  const controller = new AbortController();
  setError(''); setOptions(null);
  getBenchmarks(controller.signal).then(reply => setOptions(reply.benchmarks))
   .catch(err => { if (!controller.signal.aborted) setError(err.message); });
  return () => controller.abort();
 }, [attempt]);

 const kindParam = search.get('kind');
 const kind = GROUPS.some(group => group.kind === kindParam) ? kindParam as BenchmarkKind : null;
 const key = search.get('key');
 // With none chosen, start with the benchmark ridden most often.
 const fallback = options?.length ? options.reduce((most, option) => option.attempts > most.attempts ? option : most) : null;
 const chosen = kind && key ? {kind, key} : fallback;
 const name = (option: BenchmarkOption) => option.kind === 'climb' ? climbFacts(option as Required<BenchmarkOption>, unit) : option.name;

 return <section className="monthly-recap benchmarks-page">
  <Link className="training-analysis-link" to="/performance/trends">Performance Trends</Link>
  <header>
   <h1>Benchmarks</h1>
   <p>Pick a climb, route or saved interval you ride again and again to see every attempt over time.</p>
  </header>
  {error && <div><p role="alert">{error}</p>
   <button type="button" className="outline" onClick={() => setAttempt(previous => previous + 1)}>Try again</button></div>}
  {!options && !error && <p role="status">Loading your benchmarks…</p>}
  {options && !options.length && <p className="recap-panel">No benchmarks yet. Climbs are found on outdoor rides with GPS.
   Give repeat rides the same route name on the ride page, or save an interval on a ride’s timeline with the same name each time.</p>}
  {options && options.length > 0 && chosen && <>
   <label className="benchmark-picker">Benchmark
    <select value={optionValue(chosen)} onChange={event => {
     const [nextKind, ...rest] = event.target.value.split(':');
     setSearch({kind: nextKind, key: rest.join(':')});
    }}>
     {!options.some(option => optionValue(option) === optionValue(chosen)) && <option value={optionValue(chosen)}>{chosen.key}</option>}
     {GROUPS.map(group => {
      const items = options.filter(option => option.kind === group.kind);
      return items.length > 0 && <optgroup key={group.kind} label={group.label}>
       {items.map(option => <option key={optionValue(option)} value={optionValue(option)}>
        {name(option)} · {option.attempts} {group.unit}{option.attempts === 1 ? '' : 's'}
       </option>)}
      </optgroup>;
     })}
    </select>
   </label>
   <Progress key={optionValue(chosen)} kind={chosen.kind} benchmarkKey={chosen.key}/>
  </>}
 </section>;
}

function Progress({kind, benchmarkKey}: {kind: BenchmarkKind; benchmarkKey: string}) {
 const unit = useDistanceUnit();
 const [progress, setProgress] = useState<BenchmarkProgress | null>(null);
 const [error, setError] = useState('');
 const [metricKey, setMetricKey] = useState<MetricKey>('seconds');

 useEffect(() => {
  const controller = new AbortController();
  getBenchmarkProgress(kind, benchmarkKey, controller.signal).then(setProgress)
   .catch(err => { if (!controller.signal.aborted) setError(err.message); });
  return () => controller.abort();
 }, [kind, benchmarkKey]);

 if (error) return <p role="alert">{error}</p>;
 if (!progress) return <p role="status">Loading attempts…</p>;
 const {benchmark} = progress;
 const from = `/performance/benchmarks?kind=${kind}&key=${encodeURIComponent(benchmarkKey)}`;
 const title = benchmark.kind === 'climb' ? climbFacts(benchmark as Required<typeof benchmark>, unit) : benchmark.name;
 const cell = (attempt: BenchmarkProgress['attempts'][number], key: MetricKey) => {
  const value = attempt[key];
  return value === null ? <span className="benchmark-missing">{missingReason(attempt, key, progress)}</span>
   : METRICS.find(item => item.key === key)!.format(value);
 };
 return <section className="recap-panel benchmark-progress" aria-labelledby="benchmark-finding">
  <ChartHeading id="benchmark-finding" kind={title} finding={progressFinding(progress)}/>
  <p>{progress.attempts.length} {progress.attempts.length === 1 ? 'attempt' : 'attempts'}.
   Best is the {benchmark.kind === 'interval' ? 'highest average power' : 'fastest whole attempt'}.
   W/kg uses your weight on the day. Efficiency Factor is {benchmark.ef_power === 'normalized' ? 'normalized' : 'average'} power
   divided by average heart rate. Select a point to open its ride.</p>
  <div className="benchmark-metrics" role="group" aria-label="Chart">
   {METRICS.map(item => <button key={item.key} type="button" aria-pressed={metricKey === item.key}
    onClick={() => setMetricKey(item.key)}>{item.label}</button>)}
  </div>
  <BenchmarkChart progress={progress} metricKey={metricKey} from={from}/>
  <div className="benchmark-table-wrap" role="region" aria-labelledby="benchmark-table-caption" tabIndex={0}>
   <table className="benchmark-table">
    <caption id="benchmark-table-caption">Every attempt, newest first</caption>
    <thead><tr><th scope="col">Ride</th>{METRICS.map(item => <th scope="col" key={item.key}>{item.label}</th>)}<th scope="col">Notes</th></tr></thead>
    <tbody>{[...progress.attempts].reverse().map(attempt => <tr key={attempt.id}>
     <th scope="row"><Link to={`/activities/${attempt.ride_id}`} state={{from}}>{attempt.ride_name}</Link>
      <small>{shortDate(attempt.date)}</small></th>
     {METRICS.map(item => <td key={item.key}>{cell(attempt, item.key)}</td>)}
     <td>{[attempt.id === progress.best_id && 'Best', attempt.id === progress.latest_id && 'Latest', ...conditions(attempt)]
      .filter(Boolean).join(', ')}</td>
    </tr>)}</tbody>
   </table>
  </div>
 </section>;
}
