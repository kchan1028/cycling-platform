import React, {useEffect, useState} from 'react';
import {Link} from 'react-router-dom';
import {getTeamReport, type TeamGoal, type TeamPowerProfile, type TeamRow, type TeamWorkoutQuality} from '../api/coach';
import {GOAL_STATUS_LABEL, goalLine} from '../utils/goalProgress';
import {teamProfileLine} from '../utils/powerProfile';
import {shortDate} from './week/weekFormat';

const WINDOWS = [1, 4, 8, 12];
const cell = {padding:'8px 10px', borderTop:'1px solid #202837', whiteSpace:'nowrap' as const};
const dash = '—';

const value = (number: number | null | undefined, suffix = '') => number === null || number === undefined ? dash : `${number}${suffix}`;

function compliance({completed, planned}: TeamRow['compliance']) {
 return planned ? `${completed} of ${planned} (${Math.round(completed / planned * 100)}%)` : 'None planned';
}

function WorkoutQuality({quality, athleteId}: {quality: TeamWorkoutQuality | null; athleteId: number}) {
 if (!quality) return <span aria-label="Workout quality unavailable">{dash}</span>;
 const {counts, under_target: underTarget} = quality;
 if (!counts.on_plan && !counts.partly && !counts.off_plan && !underTarget.length) {
  return <span style={{color:'#a2adbd'}}>No workouts graded</span>;
 }
 return (
  <>
   <span>{counts.on_plan} on plan · {counts.partly} partly · {counts.off_plan} off plan</span>
   {underTarget.length > 0 && <ul style={{margin:'6px 0 0', paddingInlineStart:'17px'}}>
    {underTarget.map(session => (
     <li key={session.workout_id}>
      <Link to={`/coaching/${athleteId}/rides/${session.ride_id}`}>{session.workout}</Link>
      {' '}{shortDate(session.date)} · {session.below_percent}% below {session.metric === 'power' ? 'power' : 'heart rate'} target
     </li>
    ))}
   </ul>}
  </>
 );
}

const wrapping = {...cell, whiteSpace:'normal' as const, minWidth:'160px'};

// Each opens the detail on the athlete's calendar page, which scrolls to the panel.
function GoalCell({goal, athleteId}: {goal: TeamGoal | null; athleteId: number}) {
 return <Link to={`/coaching/${athleteId}#goal`}>
  {goal ? <>{goalLine(goal)}<br/>{GOAL_STATUS_LABEL[goal.status]}</> : 'No goal'}
 </Link>;
}

function ProfileCell({profile, athleteId}: {profile: TeamPowerProfile; athleteId: number}) {
 return <Link to={`/coaching/${athleteId}#power-profile`}>{teamProfileLine(profile)}</Link>;
}

// The coach's whole team in one table: how much of the plan each athlete rode,
// their goal race and, with their consent, training load, power, goal and power profile.
export default function TeamReport({reloadKey}: {reloadKey: string}) {
 const [weeks, setWeeks] = useState(4);
 // Each answer keeps the window and roster it was for, so one window's rows never show under another's label.
 const [report, setReport] = useState<{weeks: number; reloadKey: string; rows: TeamRow[]} | null>(null);
 const [error, setError] = useState('');

 useEffect(() => {
  let current = true;
  setError('');
  getTeamReport(weeks)
   .then(data => { if (current) setReport({weeks, reloadKey, rows: data.athletes}); })
   .catch(err => { if (current) { setReport(null); setError(err.message); } });
  return () => { current = false; };
 }, [weeks, reloadKey]);

 // A changed roster (reloadKey) hides the old rows too, so a removed athlete's data goes at once.
 const rows = report?.weeks === weeks && report.reloadKey === reloadKey ? report.rows : null;
 return (
  <section aria-labelledby="team-report-title" style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'25px'}}>
   <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', gap:'12px', flexWrap:'wrap', marginBottom:'12px'}}>
    <h3 id="team-report-title" style={{margin:0, fontSize:'18px'}}>Team</h3>
    <label style={{fontSize:'13px', color:'#828d9d'}}>Last{' '}
     <select value={weeks} onChange={e => setWeeks(Number(e.target.value))}>
      {WINDOWS.map(n => <option key={n} value={n}>{n} {n === 1 ? 'week' : 'weeks'}</option>)}
     </select>
    </label>
   </div>
   {error ? <p role="alert" style={{color:'#ff9090'}}>{error}</p>
    : !rows ? <p style={{color:'#828d9d'}}>Loading…</p>
    : !rows.length ? <p style={{color:'#828d9d'}}>No active athletes yet.</p>
    : (
     <div style={{overflowX:'auto'}}>
      <table style={{width:'100%', borderCollapse:'collapse', fontSize:'13px', color:'#c7cedb'}}>
       <caption className="sr-only">Each athlete's plan completion, training and next A race over the last {weeks} weeks, with workout quality for the previous 7 days, their goal and the power profile for the last 90 days</caption>
       <thead>
        <tr style={{color:'#828d9d', textAlign:'left'}}>
         {['Athlete', 'Sessions done', 'Workout quality · 7 days', 'Hours', 'Fitness', 'Fatigue', 'Form', '20-min best', 'W/kg', 'Goal', 'Power profile · 90 days', 'Next A race']
          .map(heading => <th key={heading} scope="col" style={{...cell, borderTop:'none', fontWeight:600}}>{heading}</th>)}
        </tr>
       </thead>
       <tbody>
        {rows.map(row => {
         const p = row.performance;
         return (
          <tr key={row.athlete.id}>
           <th scope="row" style={{...cell, textAlign:'left', color:'#f5f7fb', whiteSpace:'normal', overflowWrap:'anywhere', minWidth:'140px'}}>{row.athlete.label}</th>
           <td style={cell}>{compliance(row.compliance)}</td>
           <td style={{...cell, whiteSpace:'normal', minWidth:'190px'}}>
            <WorkoutQuality quality={row.workout_quality} athleteId={row.athlete.id}/>
           </td>
           {p ? (
            <>
             <td style={cell}>{p.hours} h</td>
             <td style={cell}>{value(p.fitness)}</td>
             <td style={cell}>{value(p.fatigue)}</td>
             <td style={cell}>{value(p.form)}</td>
             <td style={cell}>{value(p.best_20min_watts, ' W')}</td>
             <td style={cell}>{value(p.best_20min_wkg)}</td>
             <td style={wrapping}><GoalCell goal={row.goal} athleteId={row.athlete.id}/></td>
             <td style={wrapping}>{row.power_profile
              ? <ProfileCell profile={row.power_profile} athleteId={row.athlete.id}/> : dash}</td>
            </>
           ) : <td colSpan={8} style={{...cell, color:'#828d9d'}}>Training data shared only with the athlete's consent</td>}
           <td style={{...cell, whiteSpace:'normal'}}>{row.next_a_race ? `${row.next_a_race.title}, ${shortDate(row.next_a_race.date)}` : dash}</td>
          </tr>
         );
        })}
       </tbody>
      </table>
     </div>
    )}
  </section>
 );
}
