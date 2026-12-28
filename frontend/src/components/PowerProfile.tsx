import {formatDay} from '../utils/calendarDates';
import {useEffect, useId, useState} from 'react';
import {Link} from 'react-router-dom';
import {getPowerProfile, setTrainLimiter, type PowerProfileData, type PowerProfilePeriod} from '../api/performance';
import type {CyclingRideType} from '../api/trends';
import ChartHeading from './ChartHeading';
import CoachExplanationNote from './CoachExplanationNote';
import MissingData from './MissingData';
import {limiterRuleText, notJudgedReason, powerProfileFinding, profileChange, profileHow, relativeLabel} from '../utils/powerProfile';
import RuleNote from './RuleNote';
import './powerProfile.css';

// Relative values are drawn from 60 to 140 around the rider's own average (100).
const SCALE_MIN = 60, SCALE_MAX = 140;
const position = (value: number) => Math.min(100, Math.max(0, (value - SCALE_MIN) / (SCALE_MAX - SCALE_MIN) * 100));

// The rider's power profile on Performance, or a coached athlete's (read-only) with athleteId.
export default function PowerProfile({rideType = 'all', athleteId, onLoaded}: {
 rideType?: CyclingRideType; athleteId?: number; onLoaded?: (data: PowerProfileData) => void;
}) {
 const id = useId();
 const [data, setData] = useState<PowerProfileData>();
 const [error, setError] = useState('');
 const [attempt, setAttempt] = useState(0);

 useEffect(() => {
  const controller = new AbortController();
  setData(undefined); setError('');
  getPowerProfile({rideType, athleteId, signal: controller.signal})
   .then(result => {
    // An optional panel: a reply without periods shows its status line instead of breaking the page.
    if (!Array.isArray(result?.periods) || !result.periods.length) throw new Error('The reply had no profile.');
    if (!controller.signal.aborted) { setData(result); onLoaded?.(result); }
   })
   .catch(err => { if (!controller.signal.aborted) setError(err.message || 'Could not load the power profile.'); });
  return () => controller.abort();
  // onLoaded is a callback from the parent; reloading on its identity would refetch every render.
 }, [rideType, athleteId, attempt]);

 const ridePath = (rideId: number) => athleteId === undefined ? `/activities/${rideId}` : `/coaching/${athleteId}/rides/${rideId}`;
 return <section className="power-profile" aria-labelledby={`${id}-title`}>
  {!data ? error
   ? <div><p role="status">Couldn’t load the power profile. {error}</p>
    <button type="button" className="outline" onClick={() => setAttempt(value => value + 1)}>Try again</button></div>
   : <p role="status">Loading the power profile…</p>
   : <>
    <Profile data={data} titleId={`${id}-title`} ridePath={ridePath} coached={athleteId !== undefined}/>
    <CoachExplanationNote topic="limiter" note={data.limiter_note ?? null} athleteId={athleteId}
     onChange={note => setData(current => current && {...current, limiter_note: note})}
     onStale={() => setAttempt(value => value + 1)}/>
    <LimiterSwitch initial={data.train_limiter ?? true} athleteId={athleteId} rule={data.limiter_rule} days={data.window_days}/>
   </>}
 </section>;
}

function Profile({data, titleId, ridePath, coached}: {
 data: PowerProfileData; titleId: string; ridePath: (rideId: number) => string; coached: boolean;
}) {
 const current = data.periods[0];
 const change = profileChange(data);
 const how = profileHow(data, coached);
 return <>
  <ChartHeading id={titleId} kind={`Power profile · last ${data.window_days} days`} finding={powerProfileFinding(data)} level={3}/>
  <RuleNote confirmed={data.rule_confirmed}>
   <p>{how.method}</p>
   {how.lines.length > 0 && <ul>{how.lines.map(line => <li key={line}>{line}</li>)}</ul>}
  </RuleNote>
  {current.judged ? <ul className="power-profile-bars" aria-label="Each duration against the rider’s own average">
   {data.durations.map(({seconds, duration, tests}) => {
    const value = current.relative?.[String(seconds)];
    const label = relativeLabel(seconds, current);
    return <li key={seconds} data-kind={label === 'Relative strength' ? 'strength' : label === 'Relative limiter' ? 'limiter' : 'even'}>
     <span className="power-profile-duration"><strong>{duration}</strong> {tests}</span>
     {value === undefined ? <span className="power-profile-missing">No best in this period</span> : <>
      <span className="power-profile-track" aria-hidden="true">
       <i className="power-profile-average"/>
       <b style={{left: `${Math.min(position(value), 50)}%`, width: `${Math.abs(position(value) - 50)}%`}}/>
      </span>
      <span className="power-profile-value">{value} · {label}</span>
     </>}
    </li>;
   })}
  </ul> : <MissingData>{notJudgedReason(current, data.min_rides)}</MissingData>}

  {current.efforts.length > 0 && <>
   <h4>The efforts it rests on</h4>
   <ul className="power-profile-efforts">
    {current.efforts.map(effort => <li key={effort.seconds}>
     <strong>{effort.duration}: {effort.watts} W</strong>
     {effort.w_kg !== null && <> · {effort.w_kg} W/kg at {effort.weight_kg} kg that day</>}
     {' · '}<Link to={ridePath(effort.ride_id)}>{effort.ride || 'Cycling ride'}</Link> · {formatDay(effort.date)}
    </li>)}
   </ul>
  </>}

  <h4>Over the season</h4>
  {change && <p className="power-profile-change">{change}</p>}
  <ol className="power-profile-history">
   {data.periods.map(period => <li key={period.end}>
    <strong>{formatDay(period.start)} to {formatDay(period.end)}</strong>
    {' '}<PeriodSummary period={period} data={data}/>
   </li>)}
  </ol>
 </>;
}

function PeriodSummary({period, data}: {period: PowerProfilePeriod; data: PowerProfileData}) {
 if (!period.judged) return <span className="power-profile-missing">{notJudgedReason(period, data.min_rides)}</span>;
 const values = data.durations.filter(({seconds}) => period.relative?.[String(seconds)] !== undefined)
  .map(({seconds, duration}) => {
   const label = relativeLabel(seconds, period);
   return `${duration} ${period.relative![String(seconds)]}${label === 'Near your average' ? '' : ` (${label.replace('Relative ', '')})`}`;
  });
 return <span>{period.type_label}: {values.join(', ')}</span>;
}

// The switch for leaning weekly plans toward the limiter; the rider's own, or set by their coach.
function LimiterSwitch({initial, athleteId, rule, days}: {
 initial: boolean; athleteId?: number; rule: PowerProfileData['limiter_rule']; days: number;
}) {
 const [on, setOn] = useState(initial);
 const [saving, setSaving] = useState(false);
 const [error, setError] = useState('');
 const coached = athleteId !== undefined;
 useEffect(() => { setOn(initial); }, [initial]);
 const change = (next: boolean) => {
  setSaving(true); setError('');
  setTrainLimiter(next, athleteId)
   .then(result => setOn(result.train_limiter))
   .catch(err => setError(err.message || 'Could not save the change.'))
   .finally(() => setSaving(false));
 };
 return <div className="power-profile-switch">
  <h4>Weekly plans</h4>
  <label>
   <input type="checkbox" checked={on} disabled={saving} onChange={event => change(event.target.checked)}/>
   {' '}Aim {coached ? 'their' : 'my'} weekly hard session at {coached ? 'their' : 'my'} limiter
  </label>
  <p className="power-profile-note">
   A new plan picks the midweek hard session for the weakest limiter over the last {days} days of all rides and says why
   on the session. {limiterRuleText(rule)} The number of hard sessions, the hours and the day settings don’t change,
   and other weeks keep their usual session. With too little data for a profile, plans are unchanged.
   {rule && !rule.confirmed && ' Which session each limiter gets is a working estimate, not a published standard.'}
  </p>
  {error && <p role="alert">Couldn’t save: {error}</p>}
 </div>;
}
