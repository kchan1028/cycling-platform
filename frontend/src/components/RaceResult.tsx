import BusyButton from './BusyButton';
import React, {useEffect, useState} from 'react';
import {Link} from 'react-router-dom';
import {getRaceResult, saveRaceResult, type RaceResultData} from '../api/raceResults';

const DURATION_LABEL: Record<number, string> = {5: '5 s', 60: '1 min', 300: '5 min', 1200: '20 min'};
const box = {background:'#171e2c', border:'1px solid #252e3e', borderRadius:'12px', padding:'14px'};
const input = {background:'#0c1017', border:'1px solid #252e3e', color:'#f5f7fb', borderRadius:'8px', padding:'6px 8px', width:'72px'};

const numberOrNull = (value: string) => value.trim() === '' ? null : Number(value);

// A place is optional (a DNF has none), so the field size and note show without one.
function resultLine({position, field_size, note}: RaceResultData['result']) {
 const placed = position ? `Finished ${position}${field_size ? ` of ${field_size}` : ''}.` : field_size ? `${field_size} riders, no place recorded.` : '';
 return [placed, note].filter(Boolean).join(' ') || 'No result recorded yet.';
}

// A started race's result, recorded by the rider, and the power they produced in
// it against their best in the 90 days before. Coaches read it.
export default function RaceResult({eventId}: {eventId: number}) {
 const [data, setData] = useState<RaceResultData | null>(null);
 const [position, setPosition] = useState('');
 const [fieldSize, setFieldSize] = useState('');
 const [note, setNote] = useState('');
 const [status, setStatus] = useState('');
 const [saving, setSaving] = useState(false);

 const show = (loaded: RaceResultData) => {
  setData(loaded);
  setPosition(loaded.result.position?.toString() ?? '');
  setFieldSize(loaded.result.field_size?.toString() ?? '');
  setNote(loaded.result.note);
 };

 useEffect(() => {
  let current = true;
  getRaceResult(eventId).then(loaded => { if (current) show(loaded); }).catch(() => { if (current) setData(null); });
  return () => { current = false; };
 }, [eventId]);

 if (!data?.started) return null;
 const {result, review} = data;

 const save = async (event: React.FormEvent) => {
  event.preventDefault();
  setSaving(true); setStatus('');
  try {
   show(await saveRaceResult(eventId, {position: numberOrNull(position), field_size: numberOrNull(fieldSize), note}));
   setStatus('Result saved.');
  } catch (error) {
   setStatus(error.message);
  } finally {
   setSaving(false);
  }
 };

 return (
  <section aria-labelledby={`race-result-${eventId}`} style={box}>
   <h4 id={`race-result-${eventId}`} style={{margin:'0 0 10px', fontSize:'14px', color:'#f5f7fb'}}>Race result</h4>
   {data.can_record ? (
    <form onSubmit={save}>
     <fieldset disabled={saving} style={{border:'none', margin:0, padding:0, display:'flex', flexWrap:'wrap', gap:'10px', alignItems:'flex-end'}}>
     <legend className="sr-only">Your result</legend>
     <label style={{fontSize:'12px', color:'#828d9d', display:'flex', flexDirection:'column', gap:'4px'}}>Place
      <input type="number" min={1} max={2000} value={position} onChange={e => setPosition(e.target.value)} style={input}/>
     </label>
     <label style={{fontSize:'12px', color:'#828d9d', display:'flex', flexDirection:'column', gap:'4px'}}>Riders
      <input type="number" min={1} max={2000} value={fieldSize} onChange={e => setFieldSize(e.target.value)} style={input}/>
     </label>
     <label style={{fontSize:'12px', color:'#828d9d', display:'flex', flexDirection:'column', gap:'4px', flex:'1 1 100%'}}>Note
      <input type="text" maxLength={300} value={note} placeholder="DNF, the move that decided it…" onChange={e => setNote(e.target.value)}
       style={{...input, width:'100%', boxSizing:'border-box'}}/>
     </label>
     <BusyButton type="submit" aria-busy={saving} disabled={saving} style={{background:'#9cff78', color:'#0c1017', border:'none', borderRadius:'8px', padding:'7px 14px', fontWeight:700, cursor:'pointer'}}>
      {saving ? 'Saving…' : 'Save result'}
     </BusyButton>
     </fieldset>
    </form>
   ) : (
    <p style={{margin:0, fontSize:'13px', color:'#c7cedb'}}>
     {resultLine(result)}
    </p>
   )}
   <p aria-live="polite" style={{margin: status ? '8px 0 0' : 0, fontSize:'12px', color:'#828d9d'}}>{status}</p>

   {review && (review.rides.length ? review.rides.map(ride => (
    <div key={ride.id} style={{marginTop:'12px'}}>
     <p style={{margin:'0 0 6px', fontSize:'13px', color:'#c7cedb', overflowWrap:'anywhere'}}>
      {data.can_record || ride.coach_page
       ? <Link to={data.can_record ? `/activities/${ride.id}` : `/coaching/${data.athlete_id}/rides/${ride.id}`} style={{color:'#8ecbff'}}>{ride.name}</Link>
       : ride.name} · {ride.minutes} min
      {ride.normalized_power ? ` · ${Math.round(ride.normalized_power)} W normalized` : ''}
     </p>
     {ride.efforts.length ? (
      <table style={{width:'100%', fontSize:'12px', color:'#c7cedb', borderCollapse:'collapse'}}>
       <caption className="sr-only">Race efforts against your best in the 90 days before</caption>
       <thead><tr style={{color:'#828d9d', textAlign:'left'}}><th>Effort</th><th>Race</th><th>90-day best</th><th>Share</th></tr></thead>
       <tbody>{ride.efforts.map(effort => (
        <tr key={effort.seconds}>
         <td>{DURATION_LABEL[effort.seconds]}</td><td>{effort.watts} W</td>
         <td>{effort.usual_best ? `${effort.usual_best} W` : '—'}</td>
         <td>{effort.percent !== null ? `${effort.percent}%` : '—'}</td>
        </tr>
       ))}</tbody>
      </table>
     ) : <p style={{margin:0, fontSize:'12px', color:'#828d9d'}}>No power recorded on this ride.</p>}
    </div>
   )) : <p style={{margin:'10px 0 0', fontSize:'12px', color:'#828d9d'}}>No ride recorded on the race days yet.</p>)}
  </section>
 );
}
