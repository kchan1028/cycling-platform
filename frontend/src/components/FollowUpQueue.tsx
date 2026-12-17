import React, {useEffect, useState} from 'react';
import {Link} from 'react-router-dom';
import {getFollowUp, markFollowUp, type FollowUpGroup, type FollowUpItem} from '../api/coach';
import {shortDate} from './week/weekFormat';

const button = {background:'transparent', border:'1px solid #252e3e', color:'#8ecbff', padding:'4px 10px', borderRadius:'8px', cursor:'pointer', fontSize:'12px', whiteSpace:'nowrap' as const};

// Where each item came from: the ride, the athlete's calendar, or their check-in flags in the roster below.
function SourceLink({item, athleteId}: {item: FollowUpItem; athleteId: number}) {
 if (item.kind === 'below_target' && item.ride_id) {
  return <Link to={`/coaching/${athleteId}/rides/${item.ride_id}`} state={{from: '/coaching'}}>Open ride</Link>;
 }
 if (item.kind === 'check_in') return <a href={`#roster-athlete-${athleteId}`}>See check-ins</a>;
 return <Link to={`/coaching/${athleteId}`}>Open calendar</Link>;
}

// Check-in flags and missed or below-target key sessions across the coach's athletes.
// Each coach marks items reviewed for themselves; the check-in or workout is not changed.
export default function FollowUpQueue({reloadKey}: {reloadKey: string}) {
 const [data, setData] = useState<{days: number; athletes: FollowUpGroup[]} | null>(null);
 const [error, setError] = useState('');
 const [attempt, setAttempt] = useState(0);
 const [busy, setBusy] = useState('');
 const [markError, setMarkError] = useState('');
 // While a reload is in flight, marks wait: its answer could predate them and undo them on screen.
 const [reloading, setReloading] = useState(true);

 useEffect(() => {
  let current = true;
  setError('');
  setReloading(true);
  getFollowUp()
   .then(d => { if (current) setData(d); })
   .catch(err => { if (current) { setData(null); setError(err.message); } })
   .finally(() => { if (current) setReloading(false); });
  return () => { current = false; };
 }, [reloadKey, attempt]);

 const mark = async (athleteId: number, item: FollowUpItem) => {
  const id = `${athleteId}:${item.key}`;
  setBusy(id); setMarkError('');
  try {
   const {reviewed_at} = await markFollowUp(athleteId, item.key, !item.reviewed_at);
   setData(d => d && {...d, athletes: d.athletes.map(group => group.athlete.id !== athleteId ? group : {
    ...group, items: group.items.map(i => i.key === item.key ? {...i, reviewed_at} : i),
   })});
   // Read the queue again: this answer follows the mark, and any older reload still in flight is dropped.
   setAttempt(n => n + 1);
  } catch (err) { setMarkError(err.message); }
  finally { setBusy(''); }
 };

 const groups = data?.athletes ?? [];
 const open = groups.reduce((sum, group) => sum + group.items.filter(i => !i.reviewed_at).length, 0);
 return (
  <section aria-labelledby="follow-up-title" style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'25px', marginBottom:'25px'}}>
   <h3 id="follow-up-title" style={{margin:'0 0 6px', fontSize:'18px'}}>Follow-up{data && ` · ${open} to review`}</h3>
   <p style={{margin:'0 0 12px', color:'#828d9d', fontSize:'13px'}}>
    Check-in flags and missed or below-target key sessions from the last {data?.days ?? 14} days. Your review marks are yours alone.
   </p>
   {error ? (
    <p role="status" style={{color:'#ff9090'}}>
     Follow-up didn’t load: {error} <button type="button" className="outline" onClick={() => setAttempt(n => n + 1)}>Try again</button>
    </p>
   ) : !data ? <p style={{color:'#828d9d'}}>Loading…</p>
    : !groups.length ? <p style={{color:'#828d9d'}}>Nothing to follow up.</p>
    : groups.map(({athlete, items}) => (
     <article key={athlete.id} aria-label={athlete.label} style={{borderTop:'1px solid #252e3e', padding:'12px 0 4px'}}>
      <strong style={{overflowWrap:'anywhere'}}>{athlete.label}</strong>
      <ul style={{listStyle:'none', padding:0, margin:'8px 0', display:'grid', gap:'6px'}}>
       {[...items.filter(i => !i.reviewed_at), ...items.filter(i => i.reviewed_at)].map(item => (
        <li key={item.key} style={{display:'flex', justifyContent:'space-between', alignItems:'center', gap:'10px', flexWrap:'wrap',
         fontSize:'13px', color:item.reviewed_at ? '#828d9d' : '#c7cedb'}}>
         <span style={{overflowWrap:'anywhere'}}>
          {shortDate(item.date)} · {item.text} <SourceLink item={item} athleteId={athlete.id}/>
          {item.reviewed_at && ` · Reviewed ${new Date(item.reviewed_at).toLocaleDateString('en-US', {month: 'short', day: 'numeric'})}`}
         </span>
         <button type="button" style={button} disabled={reloading || busy === `${athlete.id}:${item.key}`}
          aria-label={`${item.reviewed_at ? 'Reopen' : 'Mark reviewed'}: ${athlete.label}, ${item.text}`}
          onClick={() => mark(athlete.id, item)}>
          {item.reviewed_at ? 'Reopen' : 'Mark reviewed'}
         </button>
        </li>
       ))}
      </ul>
     </article>
    ))}
   {markError && <p role="alert" style={{color:'#ff9090', margin:'8px 0 0'}}>{markError}</p>}
  </section>
 );
}
