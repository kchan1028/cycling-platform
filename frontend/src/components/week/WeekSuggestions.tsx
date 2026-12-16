import React, {useEffect, useState} from 'react';
import {Link} from 'react-router-dom';
import BusyButton from '../BusyButton';
import type {WeekSuggestion} from '../../types/types';

export default function WeekSuggestions({suggestions, rideLink, onApply, coach = false}: {
 suggestions: WeekSuggestion[];
 rideLink: (id: number) => string;
 onApply: (keys: string[]) => Promise<{applied: string[]; skipped: string[]}>;
 coach?: boolean;
}) {
 const [chosen, setChosen] = useState<string[]>(suggestions.map(s => s.key));
 const [busy, setBusy] = useState(false);
 const [message, setMessage] = useState('');
 const canApply = (s: WeekSuggestion) => coach || !s.coach_review;
 const selected = suggestions.filter(s => canApply(s) && chosen.includes(s.key)).map(s => s.key);
 useEffect(() => { setChosen(suggestions.map(s => s.key)); }, [suggestions]);
 if (!suggestions.length) {
  // Keep the outcome of the last apply visible after the list empties.
  return message ? <p role="status" style={{marginTop:'16px', color:'#9cff78'}}>{message}</p> : null;
 }
 const toggle = (key: string) => setChosen(c => c.includes(key) ? c.filter(k => k !== key) : [...c, key]);
 const apply = async () => {
  setBusy(true); setMessage('');
  try {
   const result = await onApply(selected);
   setMessage(result.skipped.length
    ? `Applied ${result.applied.length}. ${result.skipped.length} no longer fit the week and were skipped.`
    : `Applied ${result.applied.length} change${result.applied.length === 1 ? '' : 's'}.`);
  } catch (err) { setMessage(err.message); }
  finally { setBusy(false); }
 };
 return (
  <section className="wk-box" aria-label="Suggested changes" style={{marginTop:'16px', borderColor:'#ffb84d'}}>
   <h2>Suggested changes</h2>
   <p style={{marginTop:0}}>Review the reason for each change before applying it to the plan.</p>
   <ul style={{listStyle:'none', padding:0, margin:0, display:'grid', gap:'10px'}}>
    {suggestions.map(s => (
     <li key={s.key}>
      <div style={{display:'flex', gap:'10px', alignItems:'start'}}>
       {canApply(s) && <input type="checkbox" aria-label={`Select change for ${s.title}`} checked={chosen.includes(s.key)}
        disabled={busy} onChange={() => toggle(s.key)} style={{marginTop:'4px'}}/>}
       <div>
        <strong>{s.title}</strong> · {s.change}
        <div className="wk-hint">{s.reason}{s.ride_id && <> <Link to={rideLink(s.ride_id)}>View ride</Link></>}</div>
        {!canApply(s) && <small>Your coach reviews this change.</small>}
       </div>
      </div>
     </li>
    ))}
   </ul>
   {suggestions.some(canApply) && <BusyButton type="button" onClick={apply} aria-busy={busy}
    disabled={busy || !selected.length} style={{marginTop:'12px'}}>
    {`Apply ${selected.length === suggestions.filter(canApply).length ? 'all' : 'selected'}`}
   </BusyButton>}
   {message && <p role="status">{message}</p>}
  </section>
 );
}
