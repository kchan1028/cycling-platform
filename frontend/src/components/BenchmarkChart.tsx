import {Link} from 'react-router-dom';
import type {BenchmarkAttempt, BenchmarkProgress} from '../api/benchmarks';
import {axisRange, conditions, datePositions, metric, missingReason, sameSpotOffsets, shortDate, type MetricKey} from '../utils/benchmarks';
import './benchmarkChart.css';

// Every attempt with a value for the metric, by date. Each point is a link to its ride; the best and latest
// carry a visible label, and shape (not colour alone) shows indoor and partial attempts.
export default function BenchmarkChart({progress, metricKey, from}: {progress: BenchmarkProgress; metricKey: MetricKey; from: string}) {
 const {axis, label} = metric(metricKey);
 const plotted = progress.attempts.filter(attempt => attempt[metricKey] !== null);
 const left = progress.attempts.filter(attempt => attempt[metricKey] === null);
 const reasons = new Map<string, BenchmarkAttempt[]>();
 for (const attempt of left) {
  const reason = missingReason(attempt, metricKey, progress) ?? 'Not recorded';
  reasons.set(reason, [...(reasons.get(reason) ?? []), attempt]);
 }
 return <div className="benchmark-chart">
  {plotted.length > 0 && <p className="benchmark-axis-name">{axis}</p>}
  {plotted.length ? <Plot progress={progress} attempts={plotted} metricKey={metricKey} from={from}/>
   : <p className="benchmark-empty">No attempt has {metricKey === 'watts_per_kg' ? label : label.toLowerCase()} to chart.</p>}
  <ul className="benchmark-legend" aria-label="Chart key">
   <li><span className="benchmark-shape" aria-hidden="true"/> Outdoor</li>
   <li><span className="benchmark-shape is-indoor" aria-hidden="true"/> Indoor</li>
   <li><span className="benchmark-shape is-partial" aria-hidden="true"/> Partial</li>
   <li><span className="benchmark-shape is-estimated" aria-hidden="true"/> Estimated power</li>
   <li><span className="benchmark-shape is-best" aria-hidden="true"/> Best</li>
  </ul>
  {reasons.size > 0 && <ul className="benchmark-left-out">
   {[...reasons].map(([reason, attempts]) => <li key={reason}>
    Not charted: {attempts.length} {attempts.length === 1 ? 'attempt' : 'attempts'}, {reason.toLowerCase()} ({attempts.map(attempt => shortDate(attempt.date)).join(', ')})
   </li>)}
  </ul>}
 </div>;
}

function Plot({progress, attempts, metricKey, from}: {progress: BenchmarkProgress; attempts: BenchmarkAttempt[]; metricKey: MetricKey; from: string}) {
 const {format} = metric(metricKey);
 const values = attempts.map(attempt => attempt[metricKey]!);
 const {bottom, top, ticks} = axisRange(values);
 const xs = datePositions(attempts.map(attempt => attempt.date));
 const x = (index: number) => 4 + 92 * xs[index];
 const y = (value: number) => 100 * (top - value) / (top - bottom);
 // Attempts on the same day at the same value would cover each other: spread them 14 px apart.
 const offsets = sameSpotOffsets(attempts.map((attempt, index) => `${xs[index]}:${attempt[metricKey]}`));
 const tags = (attempt: BenchmarkAttempt) => [attempt.id === progress.best_id && 'Best', attempt.id === progress.latest_id && 'Latest']
  .filter((text): text is string => Boolean(text));
 return <div className="benchmark-plot-wrap">
  <div className="benchmark-plot">
   {ticks.map(tick => <div className="benchmark-gridline" key={tick} style={{top: `${y(tick)}%`}} aria-hidden="true">
    <span>{format(tick)}</span>
   </div>)}
   <svg className="benchmark-line" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
    <polyline points={attempts.map((attempt, index) => `${x(index)},${y(attempt[metricKey]!)}`).join(' ')}/>
   </svg>
   {attempts.map((attempt, index) => {
    const tagged = tags(attempt);
    const shape = ['benchmark-shape', attempt.indoor && 'is-indoor', attempt.partial && 'is-partial', attempt.estimated_power && 'is-estimated',
     attempt.id === progress.best_id && 'is-best'].filter(Boolean).join(' ');
    const details = [...tagged, ...conditions(attempt)].join(', ');
    return <Link key={attempt.id} to={`/activities/${attempt.ride_id}`} state={{from}}
     className="benchmark-point" style={{left: `calc(${x(index)}% + ${offsets[index]}px)`, top: `${y(attempt[metricKey]!)}%`}}
     aria-label={`${shortDate(attempt.date)}, ${attempt.ride_name}: ${format(attempt[metricKey]!)}${details ? `. ${details}` : ''}`}>
     <span className={shape} aria-hidden="true"/>
     {/* Best sits above its point and Latest below, so the two never cover each other. */}
     {tagged.length > 0 && <span className={`benchmark-tag${tagged.length === 1 && tagged[0] === 'Latest' ? ' is-below' : ''}${xs[index] > 0.7 ? ' is-end' : ''}`}
      aria-hidden="true">{tagged.join(' · ')}</span>}
    </Link>;
   })}
  </div>
  <div className="benchmark-dates" aria-hidden="true">
   <span>{shortDate(attempts[0].date)}</span>
   {attempts.length > 1 && <span>{shortDate(attempts[attempts.length - 1].date)}</span>}
  </div>
 </div>;
}
