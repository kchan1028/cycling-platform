import type {SeasonPlan as SeasonPlanData} from '../../types/types';
import React, {useRef, useState} from 'react';
import {getSeasonPlan} from '../../api/trainingWeek';
import {formatMinutes, shortDate} from './weekFormat';

// Every week from this one to the goal race: block, target time (an estimate
// until the week is generated), what is planned, and races, camps and tests.
// Loaded each time it's opened, so it reflects weeks generated or edited since.
export default function SeasonPlan() {
 const [plan, setPlan] = useState<SeasonPlanData | null>(null);
 const [error, setError] = useState('');
 const latest = useRef(0);
 const load = (event: React.SyntheticEvent<HTMLDetailsElement>) => {
  if (!event.currentTarget.open) return;
  const request = ++latest.current;   // only the newest request's answer is shown
  setError('');
  getSeasonPlan()
   .then(result => { if (request === latest.current) setPlan(result); })
   .catch(err => { if (request === latest.current) setError(err instanceof Error ? err.message : 'Could not load the season.'); });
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
         <td title={week.target_estimated ? 'Estimated from your riding now; set when the week is generated' : 'From the generated week'}>
          {week.target_minutes === null ? '—' : `${week.target_estimated ? '~' : ''}${formatMinutes(week.target_minutes)}`}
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
