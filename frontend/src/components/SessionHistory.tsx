import React, {useEffect, useState} from 'react';
import {Link} from 'react-router-dom';
import {getWorkoutHistory, type SessionHistory as History} from '../api/deviceExport';
import {shortDate} from './week/weekFormat';

const formText = (form: number) => `form ${form > 0 ? '+' : ''}${form} going in`;

// How a planned workout went for the rider before: each earlier session of it they rode, the effort
// they rated it (1-10) and their form that morning. What they recorded, not a prediction.
export default function SessionHistory({workoutId}: {workoutId: number}) {
 const [history, setHistory] = useState<History | null>(null);
 const [error, setError] = useState('');
 useEffect(() => {
  let current = true;   // an answer for a workout since closed or switched is dropped
  setHistory(null);
  setError('');
  getWorkoutHistory(workoutId)
   .then(reply => { if (current) setHistory(reply); })
   .catch(err => { if (current) setError(`Couldn’t load your earlier sessions: ${err.message}`); });
  return () => { current = false; };
 }, [workoutId]);

 if (error) return <p role="alert" style={{fontSize:'13px'}}>{error}</p>;
 if (!history) return null;
 return <section aria-label="Earlier sessions of this workout" style={{fontSize:'13px', margin:'0 0 14px'}}>
  <strong style={{display:'block', marginBottom:'4px'}}>When you rode it before</strong>
  {history.sessions.length === 0
   ? <p style={{margin:0}}>No history yet: you haven’t ridden this workout before.</p>
   : <ul style={{margin:0, paddingLeft:'18px'}}>
    {history.sessions.map(session => <li key={`${session.date}-${session.ride_id}`}>
     {shortDate(session.date)}, <Link to={`/activities/${session.ride_id}`}>{session.ride}</Link>:{' '}
     {session.rpe === null ? 'not rated' : `rated ${session.rpe}/10`}
     {session.form !== null && `, ${formText(session.form)}`}
    </li>)}
   </ul>}
  {history.sessions.length > 0 && !history.with_form &&
   <p style={{margin:'4px 0 0', color:'#9eacbd'}}>Form on those days needs training data consent (Privacy).</p>}
 </section>;
}
