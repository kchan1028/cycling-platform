import {useEffect, useId, useState} from 'react';
import {Link} from 'react-router-dom';
import {getRecovery, type RecoveryData, type RecoveryDay, type RecoveryMeasure} from '../api/performance';
import {dayLabel, pastFlagLine, recoveryFinding} from '../utils/recovery';
import MissingData from './MissingData';
import RuleNote from './RuleNote';
import './recovery.css';

export interface RecoveryState {data?: RecoveryData; error: string; retry: () => void}

// The rider's own recovery, or a coached athlete's with athleteId. A failed load leaves the rest of the page.
export function useRecovery(athleteId?: number): RecoveryState {
 const [data, setData] = useState<RecoveryData>();
 const [error, setError] = useState('');
 const [attempt, setAttempt] = useState(0);
 useEffect(() => {
  const controller = new AbortController();
  setData(undefined); setError('');
  getRecovery({athleteId, signal: controller.signal})
   .then(result => {
    if (!Array.isArray(result?.days) || !result.rules) throw new Error('The reply had no days.');
    if (!controller.signal.aborted) setData(result);
   })
   .catch(err => { if (!controller.signal.aborted) setError(err.message || 'Could not load recovery.'); });
  return () => controller.abort();
 }, [athleteId, attempt]);
 return {data, error, retry: () => setAttempt(value => value + 1)};
}

export const recoveryTitle = (state: RecoveryState, coach = false) => state.data ? recoveryFinding(state.data, coach) : undefined;

const MEASURES: {measure: RecoveryMeasure; label: string; unit: string}[] = [
 {measure: 'resting_hr', label: 'Resting heart rate', unit: ' bpm'},
 {measure: 'hrv_ms', label: 'HRV', unit: ' ms'},
 {measure: 'sleep_hours', label: 'Sleep', unit: ' h'},
 {measure: 'soreness', label: 'Soreness (1 none to 5 very sore)', unit: ''},
];

const show = (value: number | null, unit = '') => value === null ? '–' : `${Math.round(value * 10) / 10}${unit}`;
// Form with its sign, as elsewhere in the app: +4, 0, -8.
const signedForm = (value: number | null) => value === null || value <= 0 ? show(value) : `+${show(value)}`;

// Twelve weeks of check-ins against the usual level, then load and form, with the flag days listed and every
// day in a table. athleteId: a coach's view of that athlete.
export default function Recovery({state, athleteId}: {state: RecoveryState; athleteId?: number}) {
 const coach = athleteId !== undefined;
 const their = coach ? 'their' : 'your';
 const {data, error, retry} = state;
 if (!data) {
  return error
   ? <div><p role="status">Couldn’t load recovery. {error}</p>
    <button type="button" className="outline" onClick={retry}>Try again</button></div>
   : <p role="status">Loading recovery…</p>;
 }
 const {days, rules} = data;
 const flagDays = new Set(days.filter(day => day.flags.length).map(day => day.date));
 const raised = days.filter(day => day.flags.length);
 const ridden = days.some(day => day.load !== null);
 return <div className="recovery">
  {!data.check_ins && <MissingData>{coach
   ? 'No check-ins in the last 12 weeks. Resting heart rate, HRV, sleep and soreness appear here once they log them on Today.'
   : <>No check-ins in the last 12 weeks. <Link to="/today" className="training-analysis-link">Log resting heart rate, HRV, sleep and soreness on Today</Link> to see them against your usual range.</>}</MissingData>}
  {data.check_ins > 0 && MEASURES.map(item => <MeasureChart key={item.measure} {...item} days={days} flagDays={flagDays}/>)}
  {ridden
   ? <>
    <DayChart label="Daily load" unit="" days={days} flagDays={flagDays} value={day => day.load} bars
     summary={loadSummary(days)}/>
    <DayChart label="Form (fitness minus fatigue)" unit="" days={days} flagDays={flagDays} value={day => day.form} zero
     summary={formSummary(days)}/>
   </>
   : <MissingData>No rides recorded yet, so there’s no training load or form to show beside the check-ins.</MissingData>}
  {flagDays.size > 0 && <p className="recovery-legend">Dashed upright lines mark the days a check-in flag was raised.</p>}
  {raised.length > 0 && <section aria-label="Flags raised">
   <h5>Flags raised in the last 12 weeks</h5>
   <ul className="recovery-flags">
    {[...raised].reverse().flatMap(day => day.flags.map(flag => <li key={`${day.date}-${flag.kind}`}>
     <strong>{dayLabel(day.date)}</strong> {flag.message}
    </li>))}
   </ul>
  </section>}
  <details className="recovery-days">
   <summary>View days ({days.length})</summary>
   <div className="recovery-table-wrap">
    <table>
     <caption>Check-ins, usual levels, load and form each day, newest first</caption>
     <thead><tr>
      <th scope="col">Day</th><th scope="col">Resting HR (usual)</th><th scope="col">HRV (usual)</th><th scope="col">Sleep</th>
      <th scope="col">Soreness</th><th scope="col">Status</th><th scope="col">Load</th><th scope="col">Form</th><th scope="col">Flags raised</th>
     </tr></thead>
     <tbody>
      {[...days].reverse().map(day => <tr key={day.date}>
       <th scope="row">{dayLabel(day.date)}</th>
       <td>{day.checked_in ? `${show(day.resting_hr)} (${show(day.usual.resting_hr)})` : '–'}</td>
       <td>{day.checked_in ? `${show(day.hrv_ms)} (${show(day.usual.hrv_ms)})` : '–'}</td>
       <td>{show(day.sleep_hours, ' h')}</td>
       <td>{show(day.soreness)}</td>
       <td>{day.checked_in ? day.status : 'No check-in'}</td>
       <td>{show(day.load)}</td>
       <td>{signedForm(day.form)}</td>
       <td>{day.flags.length ? day.flags.map(flag => flag.message).join(' ') : '–'}</td>
      </tr>)}
     </tbody>
    </table>
   </div>
  </details>
  <RuleNote>
   <p>{coach ? 'Their' : 'Your'} usual level is the median of {their} check-ins from {rules.baseline_days[0]} to {rules.baseline_days[1]} days
    before each day, once there are {rules.baseline_min} of them. It’s the same usual level the check-in flags use.</p>
   <p>A flag is raised when {their} last {rules.sustained} readings within {rules.recent_days} days are all past its line: resting heart
    rate {rules.resting_hr_rise} bpm or more above usual, HRV {rules.hrv_drop_pct}% or more below usual, under {rules.short_sleep_hours} hours’
    sleep, or soreness {rules.high_soreness} or higher. A sick or injured check-in in the last {rules.illness_days} days is flagged at once.
    A day without a check-in is a gap, not a zero.</p>
   <p>Load and form come from the same fitness and fatigue model as Training Analysis: form is the 42-day load less the 7-day load.</p>
  </RuleNote>
 </div>;
}

// The coach's view on the athlete page: the same charts under the card's finding.
export function RecoveryPanel({athleteId}: {athleteId: number}) {
 const id = useId();
 const state = useRecovery(athleteId);
 return <section className="recovery-panel" aria-labelledby={`${id}-title`}>
  <h2 id={`${id}-title`}>{recoveryTitle(state, true) ?? 'Recovery'}</h2>
  <Recovery state={state} athleteId={athleteId}/>
 </section>;
}

function readings(days: RecoveryDay[], value: (day: RecoveryDay) => number | null) {
 return days.flatMap(day => { const amount = value(day); return amount === null ? [] : [{day, amount}]; });
}

function MeasureChart({measure, label, unit, days, flagDays}: {
 measure: RecoveryMeasure; label: string; unit: string; days: RecoveryDay[]; flagDays: Set<string>;
}) {
 const values = readings(days, day => day[measure]);
 if (!values.length) return <p className="recovery-note">No {label.replace(/ \(.*/, '').toLowerCase()} logged in the last 12 weeks.</p>;
 const today = days[days.length - 1];
 const past = values.filter(({day, amount}) => day.flag_line[measure] !== null && pastFlagLine(measure, amount, day.flag_line[measure]!));
 const lowest = values.reduce((low, item) => item.amount < low.amount ? item : low);
 const highest = values.reduce((high, item) => item.amount > high.amount ? item : high);
 const latest = values[values.length - 1];
 const usual = today.usual[measure];
 const summary = `${label}: ${values.length} readings from ${dayLabel(values[0].day.date)} to ${dayLabel(latest.day.date)}, `
  + `lowest ${show(lowest.amount, unit)} on ${dayLabel(lowest.day.date)}, highest ${show(highest.amount, unit)} on ${dayLabel(highest.day.date)}, `
  + `latest ${show(latest.amount, unit)}. `
  + (usual === null ? 'Not enough earlier check-ins for a usual level yet. ' : `Usual now ${show(usual, unit)}, flag line ${show(today.flag_line[measure], unit)}. `)
  + `${past.length} of ${values.length} past the flag line.`;
 return <DayChart label={label} unit={unit} days={days} flagDays={flagDays} value={day => day[measure]} summary={summary}
  usual={day => day.usual[measure]} line={day => day.flag_line[measure]}
  past={(day, amount) => day.flag_line[measure] !== null && pastFlagLine(measure, amount, day.flag_line[measure]!)}/>;
}

function loadSummary(days: RecoveryDay[]) {
 const loads = readings(days, day => day.load);
 const rideDays = loads.filter(item => item.amount > 0);
 const total = loads.reduce((sum, item) => sum + item.amount, 0);
 const top = rideDays.length ? rideDays.reduce((high, item) => item.amount > high.amount ? item : high) : null;
 return `Daily load: ${rideDays.length} days with load in the last 12 weeks, ${Math.round(total)} in total`
  + (top ? `, highest ${show(top.amount)} on ${dayLabel(top.day.date)}.` : '.');
}

function formSummary(days: RecoveryDay[]) {
 const forms = readings(days, day => day.form);
 if (!forms.length) return 'Form: no values yet.';
 const lowest = forms.reduce((low, item) => item.amount < low.amount ? item : low);
 const latest = forms[forms.length - 1];
 return `Form (fitness minus fatigue): latest ${signedForm(latest.amount)} on ${dayLabel(latest.day.date)}, `
  + `lowest ${signedForm(lowest.amount)} on ${dayLabel(lowest.day.date)}.`;
}

// One value per day over the 12 weeks, oldest on the left: dots (a reading past its flag line is a hollow
// triangle), bars, or a line, with the usual level (solid) and flag line (dashed) when given. Days without a value
// are left empty. Flag days are dashed upright lines. The table carries every value as text.
function DayChart({label, unit, days, flagDays, value, usual, line, past, bars, zero, summary}: {
 label: string; unit: string; days: RecoveryDay[]; flagDays: Set<string>; value: (day: RecoveryDay) => number | null;
 usual?: (day: RecoveryDay) => number | null; line?: (day: RecoveryDay) => number | null;
 past?: (day: RecoveryDay, amount: number) => boolean; bars?: boolean; zero?: boolean; summary: string;
}) {
 const count = days.length;
 const all = days.flatMap(day => [value(day), usual?.(day) ?? null, line?.(day) ?? null]).filter((v): v is number => v !== null);
 if (bars || zero) all.push(0);
 const rawLow = Math.min(...all);
 const rawHigh = Math.max(...all);
 const pad = Math.max(1, (rawHigh - rawLow) * 0.1);
 const low = bars ? 0 : Math.floor(rawLow - pad);
 const high = Math.ceil(rawHigh + pad);
 const x = (index: number) => 100 * (index + 0.5) / count;
 const y = (amount: number) => 100 * (high - amount) / (high - low);
 const ticks = [low, Math.round((low + high) / 2), high].filter((tick, index, list) => list.indexOf(tick) === index);
 const segments = (series: (day: RecoveryDay) => number | null) => {
  const parts: string[][] = [];
  let current: string[] = [];
  days.forEach((day, index) => {
   const amount = series(day);
   if (amount === null) { if (current.length) parts.push(current); current = []; return; }
   current.push(`${x(index)},${y(amount)}`);
  });
  if (current.length) parts.push(current);
  // A lone point (a usual level first known today, say) draws nothing as a line: give it a day's width.
  return parts.map(points => {
   if (points.length > 1) return points;
   const [px, py] = points[0].split(',').map(Number);
   const half = 50 / count;
   return [`${px - half},${py}`, `${px + half},${py}`];
  });
 };
 return <figure className="recovery-chart">
  <figcaption>{label}{unit.trim() ? ` (${unit.trim()})` : ''}</figcaption>
  <div className="recovery-plot" role="img" aria-label={summary}>
   {ticks.map(tick => <div className="recovery-gridline" key={tick} style={{top: `${y(tick)}%`}} aria-hidden="true"><span>{tick}</span></div>)}
   <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
    {days.map((day, index) => flagDays.has(day.date) &&
     <line key={`flag-${day.date}`} className="recovery-flag-day" x1={x(index)} x2={x(index)} y1={0} y2={100} vectorEffect="non-scaling-stroke"/>)}
    {zero && low < 0 && <line className="recovery-zero" x1={0} x2={100} y1={y(0)} y2={y(0)} vectorEffect="non-scaling-stroke"/>}
    {bars && days.map((day, index) => {
     const amount = value(day);
     return amount ? <rect key={day.date} className="recovery-bar" x={x(index) - 40 / count} width={80 / count} y={y(amount)} height={100 - y(amount)}/> : null;
    })}
    {usual && segments(usual).map((points, index) => <polyline key={`usual-${index}`} className="recovery-usual" points={points.join(' ')} vectorEffect="non-scaling-stroke"/>)}
    {line && segments(line).map((points, index) => <polyline key={`line-${index}`} className="recovery-flag-line" points={points.join(' ')} vectorEffect="non-scaling-stroke"/>)}
    {!bars && !usual && segments(value).map((points, index) => <polyline key={`value-${index}`} className="recovery-line" points={points.join(' ')} vectorEffect="non-scaling-stroke"/>)}
   </svg>
   {/* A lone value on a line chart (say, form on the day of a first ride) has no stroke to draw: mark it. */}
   {!bars && !usual && days.map((day, index) => {
    const amount = value(day);
    const alone = amount !== null && (index === 0 || value(days[index - 1]) === null) && (index === count - 1 || value(days[index + 1]) === null);
    return alone ? <span key={day.date} className="recovery-dot recovery-dot-line" aria-hidden="true" style={{left: `${x(index)}%`, top: `${y(amount)}%`}}/> : null;
   })}
   {usual && days.map((day, index) => {
    const amount = value(day);
    if (amount === null) return null;
    const flagged = past?.(day, amount);
    return <span key={day.date} className={flagged ? 'recovery-dot recovery-dot-past' : 'recovery-dot'} aria-hidden="true"
     style={{left: `${x(index)}%`, top: `${y(amount)}%`}}/>;
   })}
  </div>
  <div className="recovery-ticks" aria-hidden="true"><span>{dayLabel(days[0].date)}</span><span>{dayLabel(days[count - 1].date)}</span></div>
  {usual && <p className="recovery-key" aria-hidden="true">
   <span className="recovery-key-usual">Usual</span> <span className="recovery-key-line">Flag line</span> <span className="recovery-key-past">Past the line</span>
  </p>}
 </figure>;
}
