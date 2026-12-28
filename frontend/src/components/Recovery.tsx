import {useEffect, useId, useState} from 'react';
import {Link} from 'react-router-dom';
import {getRecovery, type RecoveryData, type RecoveryDay, type RecoveryMeasure, type RecoveryWeek} from '../api/performance';
import type {WeightUnit} from '../types/types';
import {scaleWeight} from '../utils/weight';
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
    if (!Array.isArray(result?.days) || !Array.isArray(result.weeks) || !result.rules) throw new Error('The reply had no days.');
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

const NO_DAYS = new Set<string>();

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
 const {days, rules, weeks, weight_unit: unit} = data;
 const flagDays = new Set(days.filter(day => day.flags.length).map(day => day.date));
 const raised = days.filter(day => day.flags.length);
 const ridden = days.some(day => day.load !== null);
 return <div className="recovery">
  {!data.check_ins && <MissingData>{coach
   ? 'No check-ins in the last 12 weeks. Resting heart rate, HRV, sleep, soreness and weight appear here once they log them on Today.'
   : <>No check-ins in the last 12 weeks. <Link to="/today" className="training-analysis-link">Log resting heart rate, HRV, sleep, soreness and weight on Today</Link> to see them here.</>}</MissingData>}
  {data.check_ins > 0 && MEASURES.map(item => <MeasureChart key={item.measure} {...item} days={days} flagDays={flagDays}/>)}
  {data.check_ins > 0 && <WeightCharts days={days} unit={unit} flagDays={flagDays} coach={coach}/>}
  {ridden
   ? <>
    <DayChart label="Daily load" unit="" days={days} flagDays={flagDays} value={day => day.load} bars
     summary={loadSummary(days)}/>
    <DayChart label="Form (fitness minus fatigue)" unit="" days={days} flagDays={flagDays} value={day => day.form} zero
     summary={formSummary(days)}/>
    <WeeklyWork weeks={weeks}/>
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
      <th scope="col">Soreness</th><th scope="col">Weight</th><th scope="col">W/kg</th><th scope="col">Status</th><th scope="col">Load</th><th scope="col">Form</th><th scope="col">Flags raised</th>
     </tr></thead>
     <tbody>
      {[...days].reverse().map(day => <tr key={day.date}>
       <th scope="row">{dayLabel(day.date)}</th>
       <td>{day.checked_in ? `${show(day.resting_hr)} (${show(day.usual.resting_hr)})` : '–'}</td>
       <td>{day.checked_in ? `${show(day.hrv_ms)} (${show(day.usual.hrv_ms)})` : '–'}</td>
       <td>{show(day.sleep_hours, ' h')}</td>
       <td>{show(day.soreness)}</td>
       <td>{day.weight_kg === null ? '–' : `${scaleWeight(day.weight_kg, unit)} ${unit}`}</td>
       <td>{day.w_per_kg === null ? '–' : day.w_per_kg.toFixed(2)}</td>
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
   <p>W/kg here is the confirmed FTP in force on the day divided by the weight logged that day; elsewhere the app uses the weight
    in {coach ? 'their' : 'your'} profile. Work is average power times riding time, from rides with a power meter.</p>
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

// The weights logged, and W/kg from the FTP in force on those days. Shown as they are: no usual level, flag or target.
function WeightCharts({days, unit, flagDays, coach}: {days: RecoveryDay[]; unit: WeightUnit; flagDays: Set<string>; coach: boolean}) {
 const weights = readings(days, day => day.weight_kg === null ? null : scaleWeight(day.weight_kg, unit));
 if (!weights.length) return <p className="recovery-note">No weight logged in the last 12 weeks. It’s optional.</p>;
 const ratios = readings(days, day => day.w_per_kg);
 return <>
  <DayChart label="Weight" unit={` ${unit}`} days={days} flagDays={flagDays} dots step={0.5}
   value={day => day.weight_kg === null ? null : scaleWeight(day.weight_kg, unit)}
   summary={rangeSummary('Weight', weights, amount => `${amount} ${unit}`)}/>
  {ratios.length > 0
   ? <DayChart label="FTP for each kilogram" unit=" W/kg" days={days} flagDays={flagDays} dots step={0.1} value={day => day.w_per_kg}
    summary={rangeSummary('FTP for each kilogram', ratios, amount => `${amount.toFixed(2)} W/kg`)}/>
   : <p className="recovery-note">W/kg appears once {coach ? 'they confirm their' : 'you confirm your'} FTP in {coach ? 'their' : 'your'} profile.</p>}
 </>;
}

// Work on the bike in each 7 days counted back from today. It's energy spent, not eaten, so it's never read as fueling.
function WeeklyWork({weeks}: {weeks: RecoveryWeek[]}) {
 const known = weeks.flatMap(week => week.work_kj === null ? [] : [{week, work: week.work_kj}]);
 const unmeasured = weeks.reduce((sum, week) => sum + week.without_power, 0);
 const leftOut = unmeasured > 0 && `${unmeasured} ${unmeasured === 1 ? 'ride' : 'rides'} without a power meter ${unmeasured === 1 ? 'isn’t' : 'aren’t'} counted.`;
 if (!known.some(item => item.work > 0)) {
  return <p className="recovery-note">No rides with a power meter in the last 12 weeks, so there’s no weekly work to show.</p>;
 }
 const most = known.reduce((high, item) => item.work > high.work ? item : high);
 const latest = weeks[weeks.length - 1];
 const kilojoules = (work: number) => `${work.toLocaleString()} kJ`;
 return <div className="recovery-work">
  <DayChart label="Work on the bike each week" unit=" kJ" days={weeks} flagDays={NO_DAYS} value={week => week.work_kj} bars
   summary={`Work on the bike each week: most ${kilojoules(most.work)} in the 7 days to ${dayLabel(most.week.end)}, `
    + `latest ${latest.work_kj === null ? 'not measured' : kilojoules(latest.work_kj)}.`}/>
  <p className="recovery-note">Energy spent on the bike only. It doesn’t show what was eaten, or whether it was enough. {leftOut}</p>
  <details className="recovery-days">
   <summary>View weeks ({weeks.length})</summary>
   <div className="recovery-table-wrap">
    <table>
     <caption>Work on the bike in each 7 days, newest first</caption>
     <thead><tr><th scope="col">Week</th><th scope="col">Work (kJ)</th><th scope="col">Rides</th><th scope="col">No power meter</th></tr></thead>
     <tbody>{[...weeks].reverse().map(week => <tr key={week.date}>
      <th scope="row">{dayLabel(week.date)} to {dayLabel(week.end)}</th>
      <td>{week.work_kj === null ? '–' : week.work_kj.toLocaleString()}</td><td>{week.rides}</td><td>{week.without_power}</td>
     </tr>)}</tbody>
    </table>
   </div>
  </details>
 </div>;
}

function rangeSummary(label: string, values: {day: RecoveryDay; amount: number}[], format: (amount: number) => string) {
 const lowest = values.reduce((low, item) => item.amount < low.amount ? item : low);
 const highest = values.reduce((high, item) => item.amount > high.amount ? item : high);
 const latest = values[values.length - 1];
 return `${label}: ${values.length} ${values.length === 1 ? 'reading' : 'readings'}, lowest ${format(lowest.amount)} on ${dayLabel(lowest.day.date)}, `
  + `highest ${format(highest.amount)} on ${dayLabel(highest.day.date)}, latest ${format(latest.amount)} on ${dayLabel(latest.day.date)}.`;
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

// One value per day (or per week, with its `end`) over the 12 weeks, oldest on the left: dots (a reading past its flag line is a hollow
// triangle), bars, or a line, with the usual level (solid) and flag line (dashed) when given. Days without a value
// are left empty. `dots`: plain dots, for a measure without a usual level. `step`: the axis's smallest step. Flag days are dashed upright lines. The table carries every value as text.
function DayChart<Day extends {date: string; end?: string}>({label, unit, days, flagDays, value, usual, line, past, bars, zero, dots, step = 1, summary}: {
 label: string; unit: string; days: Day[]; flagDays: Set<string>; value: (day: Day) => number | null;
 usual?: (day: Day) => number | null; line?: (day: Day) => number | null;
 past?: (day: Day, amount: number) => boolean; bars?: boolean; zero?: boolean; dots?: boolean; step?: number; summary: string;
}) {
 const count = days.length;
 const all = days.flatMap(day => [value(day), usual?.(day) ?? null, line?.(day) ?? null]).filter((v): v is number => v !== null);
 if (bars || zero) all.push(0);
 const rawLow = Math.min(...all);
 const rawHigh = Math.max(...all);
 const onStep = (amount: number, round: (steps: number) => number) => Number((round(amount / step) * step).toFixed(2));
 const pad = Math.max(step, (rawHigh - rawLow) * 0.1);
 const low = bars ? 0 : onStep(rawLow - pad, Math.floor);
 const high = onStep(rawHigh + pad, Math.ceil);
 const x = (index: number) => 100 * (index + 0.5) / count;
 const y = (amount: number) => 100 * (high - amount) / (high - low);
 const ticks = [low, onStep((low + high) / 2, Math.round), high].filter((tick, index, list) => list.indexOf(tick) === index);
 const segments = (series: (day: Day) => number | null) => {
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
    {!bars && !usual && !dots && segments(value).map((points, index) => <polyline key={`value-${index}`} className="recovery-line" points={points.join(' ')} vectorEffect="non-scaling-stroke"/>)}
   </svg>
   {/* A lone value on a line chart (say, form on the day of a first ride) has no stroke to draw: mark it. */}
   {!bars && !usual && !dots && days.map((day, index) => {
    const amount = value(day);
    const alone = amount !== null && (index === 0 || value(days[index - 1]) === null) && (index === count - 1 || value(days[index + 1]) === null);
    return alone ? <span key={day.date} className="recovery-dot recovery-dot-line" aria-hidden="true" style={{left: `${x(index)}%`, top: `${y(amount)}%`}}/> : null;
   })}
   {(usual || dots) && days.map((day, index) => {
    const amount = value(day);
    if (amount === null) return null;
    const flagged = past?.(day, amount);
    return <span key={day.date} className={flagged ? 'recovery-dot recovery-dot-past' : 'recovery-dot'} aria-hidden="true"
     style={{left: `${x(index)}%`, top: `${y(amount)}%`}}/>;
   })}
  </div>
  <div className="recovery-ticks" aria-hidden="true"><span>{dayLabel(days[0].date)}</span><span>{dayLabel(days[count - 1].end ?? days[count - 1].date)}</span></div>
  {usual && <p className="recovery-key" aria-hidden="true">
   <span className="recovery-key-usual">Usual</span> <span className="recovery-key-line">Flag line</span> <span className="recovery-key-past">Past the line</span>
  </p>}
 </figure>;
}
