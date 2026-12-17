import React, {useEffect, useId, useRef, useState} from 'react';
import {getGoal, getGoalSuggestion, removeGoal, saveGoal, type GoalInput, type GoalSuggestion, type GoalMetric, type GoalProgress as Progress, type GoalState} from '../api/goals';
import {formatGoalValue, formatRate, goalFinding, goalLine, isBestPower, METRIC_LABEL, perKg, shortDate, TARGET_LIMITS, valueRange} from '../utils/goalProgress';
import {announceSetupChanged} from '../api/guides';
import BusyButton from './BusyButton';
import ChartHeading from './ChartHeading';
import CoachExplanationNote from './CoachExplanationNote';
import MissingData from './MissingData';
import PastGoals from './PastGoals';
import RuleNote from './RuleNote';
import './goalProgress.css';

const WIDTH = 420;
const HEIGHT = 230;
const PAD = {left: 66, right: 14, top: 26, bottom: 32};
const DAY_MS = 86_400_000;
const DAYS_PER_MONTH = 30.44;

const addDays = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

// The rider's measurable goal (FTP, W/kg, critical power or a best power for 5 s to 20 min, by a date): their values over time, the trend toward
// the target and whether it's on track. The rider and their active coaches set and see it; with athleteId, the
// coach's view beside the athlete's profile.
export default function GoalProgress({athleteId, athleteName}: {athleteId?: number; athleteName?: string}) {
 const id = useId();
 const coachView = athleteId !== undefined;
 const [state, setState] = useState<GoalState | null>(null);
 const [loadFailed, setLoadFailed] = useState(false);
 const [draft, setDraft] = useState<GoalInput | null>(null);
 // The goal's revision when the form opened: a save or removal is made against it, never a newer one fetched since.
 const [draftRevision, setDraftRevision] = useState<string | null>(null);
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');
 const section = useRef<HTMLElement>(null);
 // A goal suggested for the power profile's limiter (undefined while loading, null with none); optional, so a
 // failed load only notes it.
 const [suggestion, setSuggestion] = useState<GoalSuggestion | null | undefined>(undefined);
 const [suggestionFailed, setSuggestionFailed] = useState(false);
 const [fromSuggestion, setFromSuggestion] = useState(false);

 useEffect(() => {
  let current = true;
  getGoal(athleteId).then(value => { if (current) setState(value); }).catch(() => { if (current) setLoadFailed(true); });
  getGoalSuggestion(athleteId).then(value => { if (current) setSuggestion(value.suggestion); })
   .catch(() => { if (current) setSuggestionFailed(true); });
  return () => { current = false; };
 }, [athleteId]);

 // A goal notice links to #goal; the section only exists once the goal loads.
 const loaded = state !== null;
 useEffect(() => {
  if (loaded && window.location.hash === '#goal') section.current?.scrollIntoView();
 }, [loaded]);

 if (loadFailed) return <section className="goal-progress"><p role="status">The goal couldn’t be loaded. Reload the page to try again.</p></section>;
 if (!state) return null;

 const change = async (request: () => Promise<GoalState>) => {
  setBusy(true); setError('');
  try {
   setState(await request()); setDraft(null);
   // A saved goal finishes the rider's Guides setup step.
   if (!coachView) announceSetupChanged();
  }
  catch (err) {
   setError(err.message);
   // A refused change (a newer goal saved elsewhere) closes the form and shows the goal as it is now; editing
   // stays locked until it has loaded, so the newer goal is seen before anyone edits or removes it again.
   if (err.status === 409) {
    setDraft(null);
    try { setState(await getGoal(athleteId)); } catch { setLoadFailed(true); }
   }
  } finally { setBusy(false); }
 };
 // The form opens on the goal, or on the suggestion; either way it saves against the revision the rider saw.
 const startEditing = (start?: GoalInput) => {
  setError('');
  setFromSuggestion(Boolean(start));
  setDraftRevision(state.goal?.revision ?? null);
  setDraft(start ?? (state.goal ? {metric: state.goal.metric, target: state.goal.target, target_date: state.goal.target_date}
   : {metric: 'ftp', target: 0, target_date: ''}));
 };
 const privacy = coachView ? `Only ${athleteName ?? 'the athlete'} and their coaches see this goal.` : 'Only you and your coach see this goal.';

 return <section id="goal" ref={section} className="goal-progress" aria-labelledby={`${id}-title`}>
  {state.goal ? <ChartHeading id={`${id}-title`} kind="Goal" finding={goalFinding(state as Progress)}/>
   : <><p className="chart-kind">Goal</p><h2 id={`${id}-title`} className="chart-finding">No goal set yet</h2></>}
  <p className="goal-progress-note">{state.goal ? `${setByText(state.goal.set_by, coachView, athleteName)} ${privacy}` :
   `Set an FTP, W/kg, critical power or best 5 s to 20 min power to reach by a date, and see whether ${coachView ? 'they’re' : 'you’re'} on track. ${privacy}`}</p>
  {state.goal && !draft && <Summary progress={state as Progress} coachView={coachView}/>}
  {state.goal && !draft && <CoachExplanationNote topic="goal" note={(state as Progress).note} athleteId={athleteId}
   goalRevision={state.goal.revision}
   onChange={(note, revision) => setState(current => current?.goal && current.goal.revision === revision ? {...current, note} : current)}
   onStale={() => getGoal(athleteId).then(setState).catch(() => setLoadFailed(true))}/>}
  {/* Hidden only once the goal is the suggestion itself; any other goal, even for the same measure, can be replaced. */}
  {!draft && suggestion && !(state.goal && state.goal.metric === suggestion.metric && state.goal.target === suggestion.target
   && state.goal.target_date === suggestion.target_date) &&
   <SuggestedGoal suggestion={suggestion} current={state.goal} busy={busy} onUse={startEditing}/>}
  {!draft && suggestionFailed && <p role="status" className="goal-progress-note">The suggested goal couldn’t be loaded.</p>}
  {draft && (state as Progress).note && <p className="goal-progress-note">Changing the goal removes the coach’s note on it.</p>}
  {draft && fromSuggestion && <p className="goal-progress-note">Filled in from the suggestion. Change the target or date as you like before saving.</p>}
  {draft ? <GoalForm draft={draft} today={state.today} busy={busy} onChange={setDraft}
   onSave={() => change(() => saveGoal(draft, draftRevision, athleteId))}
   onRemove={draftRevision ? () => change(() => removeGoal(draftRevision, athleteId)) : undefined}
   onCancel={() => { setDraft(null); setError(''); }}/>
   : <button type="button" className="outline" disabled={busy} onClick={() => startEditing()}>{state.goal ? 'Change goal' : 'Set a goal'}</button>}
  {error && <p role="alert" className="goal-progress-error">{error}</p>}
  {/* Keyed by athlete, so one athlete's past goals never show while another's load. */}
  <PastGoals key={athleteId ?? 'me'} athleteId={athleteId} athleteName={athleteName} refreshKey={state.goal?.revision ?? 'none'}/>
 </section>;
}

// The goal suggested for the power profile's limiter, with how it was worked out. With a goal already set, using it
// first asks whether to replace that goal; nothing is saved until the form is.
function SuggestedGoal({suggestion, current, busy, onUse}: {
 suggestion: GoalSuggestion; current: Progress['goal'] | null; busy: boolean; onUse: (start: GoalInput) => void;
}) {
 const id = useId();
 const [asking, setAsking] = useState(false);
 const use = () => onUse({metric: suggestion.metric, target: suggestion.target, target_date: suggestion.target_date});
 return <div className="goal-suggestion" role="group" aria-labelledby={`${id}-title`}>
  <p className="chart-kind" id={`${id}-title`}>Suggested goal</p>
  <p className="goal-suggestion-line">{goalLine(suggestion)}</p>
  <p className="goal-progress-note">{suggestion.basis} A suggestion only: change it as you like before saving.</p>
  {suggestion.how && <RuleNote confirmed={suggestion.rule_confirmed}><p>{suggestion.how}</p></RuleNote>}
  {asking && current ? <>
   <p>This replaces the current goal, {goalLine(current)}. Replace it?</p>
   <div className="goal-progress-actions">
    <button type="button" disabled={busy} onClick={use}>Replace with the suggestion</button>
    <button type="button" className="outline" disabled={busy} onClick={() => setAsking(false)}>Keep the current goal</button>
   </div>
  </> : <button type="button" className="outline" disabled={busy} onClick={current ? () => setAsking(true) : use}>
   {current ? 'Use instead of the current goal' : 'Use this suggestion'}</button>}
 </div>;
}

function setByText(setBy: Progress['goal']['set_by'], coachView: boolean, athleteName?: string) {
 if (setBy === 'you') return 'Set by you.';
 if (setBy === 'athlete') return `Set by ${athleteName ?? 'the athlete'}.`;
 if (setBy === 'coach') return coachView ? 'Set by another coach.' : 'Set by your coach.';
 return '';
}

function Summary({progress, coachView}: {progress: Progress; coachView: boolean}) {
 const {goal, current, trend} = progress;
 const value = (number: number) => formatGoalValue(goal.metric, number);
 return <>
  <dl className="goal-progress-stats">
   <div><dt>Now</dt><dd>{current === null ? '—' : value(current)}</dd></div>
   <div><dt>Target by {shortDate(goal.target_date)}</dt><dd>{value(goal.target)}</dd></div>
   {trend && <div><dt>Current rate</dt><dd>{formatRate(goal.metric, trend.per_month)}</dd></div>}
   {progress.needed_per_month !== null && progress.status !== 'reached' &&
    <div><dt>Needed from now</dt><dd>{formatRate(goal.metric, progress.needed_per_month)}</dd></div>}
  </dl>
  {progress.status === 'no_consent' ? <MissingData>Progress comes from {coachView ? 'the athlete’s' : 'your'} rides, which need training
   data consent{coachView ? '.' : ' (Profile, Privacy).'}</MissingData> : <>
   <GoalChart progress={progress}/>
   {progress.status === 'too_little_data' && <MissingData>{tooLittle(progress, coachView)}</MissingData>}
   <p className="goal-progress-note">{source(goal.metric)}{trend && <> The current rate is a straight line fitted through
    the {trend.points} values since {shortDate(trend.since)} and carried on to the target date: a projection, not a promise.</>}</p>
   <ValueTable progress={progress}/>
  </>}
 </>;
}

function source(metric: GoalMetric) {
 if (metric === 'cp') return 'Each value is critical power from the accepted test, or fitted from the best efforts in the 90 days before.';
 if (isBestPower(metric)) {
  return perKg(metric) ? 'Each value is the best measured effort for this duration in the 90 days before, each ride divided by the confirmed weight on its date.'
   : 'Each value is the best measured effort for this duration in the 90 days before.';
 }
 if (metric === 'wkg') return 'Each value is the confirmed FTP divided by the weight in force at the end of the month.';
 return 'Each value is the confirmed FTP in force at the end of the month.';
}

function tooLittle(progress: Progress, coachView: boolean) {
 if (progress.reason === 'unconfirmed') {
  return coachView ? 'The athlete hasn’t confirmed their FTP and weight, so there’s nothing to chart yet.'
   : 'Confirm your FTP and weight on Profile to chart them.';
 }
 const more = progress.goal.metric === 'cp' ? ' Hard efforts of 3 to 20 minutes with measured power fill it in.'
  : isBestPower(progress.goal.metric) ? ' Rides with measured power and a hard effort of this length fill it in.'
  : progress.goal.metric === 'wkg' ? ' Update FTP and weight on Profile when they change.' : ' Update FTP on Profile when it changes.';
 return `Judging the trend needs at least three values at least two months apart in the last six months.${more}`;
}

// Values over time (solid, with points), the projection to the target date (dashed, labelled) and the target
// (dotted line and a labelled marker). Every line has a different stroke and a label, not only a colour.
function GoalChart({progress}: {progress: Progress}) {
 const {goal, trend, today} = progress;
 const known = progress.points.filter(point => point.value !== null) as {date: string; value: number}[];
 if (!known.length) return null;
 const start = Date.parse(`${known[0].date}T00:00:00Z`);
 const end = Math.max(Date.parse(`${goal.target_date}T00:00:00Z`), Date.parse(`${today}T00:00:00Z`));
 const projectedNow = trend ? trend.projected - (trend.per_month / DAYS_PER_MONTH)
  * ((Date.parse(`${goal.target_date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY_MS) : null;
 const showProjection = trend && goal.target_date >= today;
 const {low, high} = valueRange(goal.metric, [...known.map(point => point.value), goal.target,
  ...(showProjection ? [trend!.projected, projectedNow!] : [])]);
 const x = (iso: string) => PAD.left + ((Date.parse(`${iso}T00:00:00Z`) - start) / Math.max(end - start, DAY_MS)) * (WIDTH - PAD.left - PAD.right);
 const y = (value: number) => HEIGHT - PAD.bottom - ((value - low) / Math.max(high - low, 0.01)) * (HEIGHT - PAD.top - PAD.bottom);
 const label = (value: number) => formatGoalValue(goal.metric, value);
 const monthYear = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, {month: 'short', year: '2-digit'});
 const path = known.map((point, index) => `${index ? 'L' : 'M'}${x(point.date).toFixed(1)},${y(point.value).toFixed(1)}`).join(' ');
 const targetX = x(goal.target_date), targetY = y(goal.target);
 const description = `${METRIC_LABEL[goal.metric]} by month: ${known.map(point => `${shortDate(point.date)} ${label(point.value)}`).join(', ')}. `
  + `Target ${label(goal.target)} by ${shortDate(goal.target_date)}.`
  + (showProjection ? ` Projection at the current rate: ${label(trend!.projected)}.` : '');
 return <svg className="goal-progress-chart" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} width="100%" role="img" aria-label={description}>
  {[low, high].map(tick => <g key={tick}>
   <line x1={PAD.left} x2={WIDTH - PAD.right} y1={y(tick)} y2={y(tick)} stroke="#202837"/>
   <text x={PAD.left - 8} y={y(tick) + 5} textAnchor="end" fontSize="15" fill="#9eacbd">{label(tick)}</text>
  </g>)}
  <text x={PAD.left} y={HEIGHT - 8} fontSize="15" fill="#9eacbd">{monthYear(known[0].date)}</text>
  <text x={WIDTH - PAD.right} y={HEIGHT - 8} textAnchor="end" fontSize="15" fill="#9eacbd">{monthYear(goal.target_date > today ? goal.target_date : today)}</text>
  <line x1={PAD.left} x2={WIDTH - PAD.right} y1={targetY} y2={targetY} stroke="#ffca80" strokeWidth="1.5" strokeDasharray="2 5"/>
  <text x={PAD.left + 4} y={targetY - 7} fontSize="15" fill="#ffca80">Target {label(goal.target)}</text>
  <path d={`M${targetX},${targetY - 8} l8,8 l-8,8 l-8,-8 z`} fill="#ffca80"/>
  {showProjection && <>
   <line x1={x(today)} y1={y(projectedNow!)} x2={targetX} y2={y(trend!.projected)} stroke="#8ecbff" strokeWidth="2.5" strokeDasharray="8 6"/>
   {/* Beside today's end of the line, on the side it moves away from, so the label never sits on it. */}
   <text x={Math.min(x(today) + 6, WIDTH - PAD.right - 135)} y={y(projectedNow!) + (trend!.per_month >= 0 ? 24 : -12)} fontSize="15" fill="#8ecbff">
    Projection {label(trend!.projected)}</text>
  </>}
  <path d={path} fill="none" stroke="#9cff78" strokeWidth="2.5"/>
  {known.map(point => <circle key={point.date} cx={x(point.date)} cy={y(point.value)} r="4.5" fill="#9cff78"/>)}
 </svg>;
}

function ValueTable({progress}: {progress: Progress}) {
 const rows = progress.points.filter(point => point.value !== null);
 if (!rows.length) return null;
 return <details className="goal-progress-values">
  <summary>Values by month</summary>
  <table>
   <thead><tr><th scope="col">Date</th><th scope="col">{METRIC_LABEL[progress.goal.metric]}</th></tr></thead>
   <tbody>{[...rows].reverse().map(point => <tr key={point.date}>
    <th scope="row">{point.date === progress.today ? 'Today' : shortDate(point.date)}</th>
    <td>{formatGoalValue(progress.goal.metric, point.value!)}</td>
   </tr>)}</tbody>
  </table>
 </details>;
}

function GoalForm({draft, today, busy, onChange, onSave, onRemove, onCancel}: {
 draft: GoalInput; today: string; busy: boolean; onChange: (draft: GoalInput) => void;
 onSave: () => void; onRemove?: () => void; onCancel: () => void;
}) {
 const id = useId();
 const wkg = perKg(draft.metric);
 const [low, high] = TARGET_LIMITS[draft.metric];
 const options = (keys: GoalMetric[]) => keys.map(metric => <option key={metric} value={metric}>{METRIC_LABEL[metric]}</option>);
 return <form className="goal-progress-form" onSubmit={event => { event.preventDefault(); onSave(); }}>
  <label htmlFor={`${id}-metric`}>Measure
   <select id={`${id}-metric`} value={draft.metric} disabled={busy}
    onChange={event => onChange({...draft, metric: event.target.value as GoalMetric, target: 0})}>
    {options(['ftp', 'wkg', 'cp'])}
    <optgroup label="Power profile">{options(['p5', 'p60', 'p300', 'p1200', 'w5', 'w60', 'w300', 'w1200'])}</optgroup>
   </select>
  </label>
  <label htmlFor={`${id}-target`}>Target ({wkg ? 'W/kg' : 'W'})
   <input id={`${id}-target`} type="number" required inputMode="decimal" min={low} max={high} step={wkg ? 0.01 : 1}
    value={draft.target || ''} disabled={busy} onChange={event => onChange({...draft, target: Number(event.target.value)})}/>
  </label>
  <label htmlFor={`${id}-date`}>By
   <input id={`${id}-date`} type="date" required min={addDays(today, 1)} max={addDays(today, 730)} value={draft.target_date} disabled={busy}
    onChange={event => onChange({...draft, target_date: event.target.value})}/>
  </label>
  <div className="goal-progress-actions">
   <BusyButton type="submit" aria-busy={busy} disabled={busy}>Save goal</BusyButton>
   <button type="button" className="outline" disabled={busy} onClick={onCancel}>Cancel</button>
   {onRemove && <button type="button" className="outline" disabled={busy} onClick={onRemove}>Remove goal</button>}
  </div>
 </form>;
}
