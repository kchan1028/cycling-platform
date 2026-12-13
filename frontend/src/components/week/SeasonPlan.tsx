import type {SeasonPlan as SeasonPlanData} from '../../types/types';
import React, {useEffect, useRef, useState} from 'react';
import {getCoachSeasonPlan, setCoachWeekTarget} from '../../api/coach';
import {getSeasonPlan} from '../../api/trainingWeek';
import {formatMinutes, shortDate} from './weekFormat';

// Every week from this one to the goal race: block, target time (an estimate
// until the week is generated), what is planned, and races, camps and tests.
// Loaded each time it's opened, so it reflects weeks generated or edited since.
// athleteId: a coach's view of that athlete, where each week's target can be set.
export default function SeasonPlan({athleteId}: {athleteId?: number}) {
 const [plan, setPlan] = useState<SeasonPlanData | null>(null);
 const [error, setError] = useState('');
 const latest = useRef(0);
 // Loads and saves share one counter: only the newest request's answer is shown,
 // so a slow earlier answer can't put back an older plan.
 const show = (request: Promise<SeasonPlanData>, failure: string) => {
  const id = ++latest.current;
  setError('');
  request
   .then(result => { if (id === latest.current) setPlan(result); })
   .catch(err => { if (id === latest.current) setError(err instanceof Error ? err.message : failure); });
 };
 // A reload waits for saves still in flight, so it can't read the target from before them.
 const saving = useRef<Promise<unknown>>(Promise.resolve());
 const saveTarget = (weekStart: string, hours: number | null) => {
  if (!athleteId) return;
  // Saves go one after another, in the order the coach made them.
  const request = saving.current.then(() => setCoachWeekTarget(athleteId, weekStart, hours));
  saving.current = request.catch(() => undefined);
  show(request, 'Could not save the target.');
 };
 const load = (event: React.SyntheticEvent<HTMLDetailsElement>) => {
  if (!event.currentTarget.open) return;
  show(saving.current.then(() => athleteId ? getCoachSeasonPlan(athleteId) : getSeasonPlan()), 'Could not load the season.');
 };
 return (
  <details className="wk-box" style={{marginTop: 24}} onToggle={load}>
   <summary><strong>Season plan</strong>{plan?.race && ` to ${plan.race.title} (${shortDate(plan.race.date)})`}</summary>
   {error && <p role="alert" className="wk-warn">{error}</p>}
   {!plan && !error && <p role="status">Loading the season…</p>}
   {plan && !plan.race && <p>Add an A race to your calendar (or a race date in Profile) to see the season week by week.</p>}
   {plan?.race && (
    <div style={{overflowX: 'auto'}}>
     <table className="wk-table">
      <thead><tr><th>Week of</th><th>Block</th><th>Target</th><th>Planned</th><th>Load</th><th>Races, camps and tests</th></tr></thead>
      <tbody>
       {plan.weeks.map(week => (
        <tr key={week.week_start}>
         <td>{shortDate(week.week_start)}</td>
         <td>{week.block?.label ?? '—'}</td>
         <td title={week.coach_target ? 'Set by the coach' : week.target_estimated
          ? 'Estimated from riding now; set when the week is generated' : 'From the generated week'}>
          {week.target_minutes === null ? '—' : `${week.target_estimated ? '~' : ''}${formatMinutes(week.target_minutes)}`}
          {week.coach_target && !athleteId && (week.coach_target === week.target_minutes
           ? ' (coach)' : ` · coach ${formatMinutes(week.coach_target)}`)}
          {athleteId && <TargetInput week={week.week_start} minutes={week.coach_target} onSave={hours => saveTarget(week.week_start, hours)}/>}
         </td>
         <td>{week.planned_minutes ? formatMinutes(week.planned_minutes) : '—'}</td>
         <td>{week.planned_load ?? '—'}</td>
         <td>{[
          ...week.races.map(race => `${race.title}${race.priority ? ` (${race.priority})` : ''}`),
          ...week.camps.map(camp => `${camp.title} (${camp.kind} camp)`),
          ...(week.ftp_tests ? ['FTP test'] : []),
         ].join(', ') || '—'}</td>
        </tr>
       ))}
      </tbody>
     </table>
     {plan.truncated && <p className="wk-hint">Showing the next {plan.weeks.length} weeks; the race is further away.</p>}
    </div>
   )}
  </details>
 );
}

// The coach's target hours for one week: saved when the field is left (empty clears it).
function TargetInput({week, minutes, onSave}: {week: string; minutes: number | null; onSave: (hours: number | null) => void}) {
 const saved = minutes ? String(minutes / 60) : '';
 const [text, setText] = useState(saved);
 // A new saved value (another edit, a reload) replaces what the field shows.
 useEffect(() => { setText(saved); }, [saved]);
 const save = (input: HTMLInputElement) => {
  // Text the browser can't read as a number shows as empty: that isn't a request to clear.
  if (input.validity.badInput) { setText(saved); return; }
  if (text === saved) return;
  const hours = text.trim() === '' ? null : Number(text);
  if (hours !== null && !(hours >= 1 && hours <= 40)) { setText(saved); return; }
  onSave(hours);
 };
 return (
  <input type="number" inputMode="decimal" min={1} max={40} step={0.5} value={text} placeholder="Set h"
   aria-label={`Target hours for the week of ${week}`} style={{width: 64, marginLeft: 6}}
   onChange={e => setText(e.target.value)} onBlur={e => save(e.currentTarget)} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}/>
 );
}
