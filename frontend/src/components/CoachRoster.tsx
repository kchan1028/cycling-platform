import React, {useEffect, useState} from 'react';
import {Link} from 'react-router-dom';
import {FtpIntervalHolds, SuggestionEfforts} from './week/FtpSuggestion';
import {ChevronLeft, ChevronRight} from 'lucide-react';
import {decideFtpProposal, getCoachRoster, type RosterAthlete} from '../api/coach';
import {formatMinutes, shiftWeek, shortDate, weekRange} from './week/weekFormat';
import {STRAVA_ENABLED} from '../features';

const STATUS: Record<string, {label: string; color: string}> = {
 completed: {label: 'Done', color: '#9cff78'},
 missed: {label: 'Missed', color: '#ff9090'},
 planned: {label: 'Planned', color: '#8ecbff'},
 draft: {label: 'Draft', color: '#ffb84d'},
 rest: {label: 'Rest', color: '#828d9d'},
 moved_out: {label: 'Moved', color: '#ffb84d'},
};

// The coach's week at a glance: who completed, missed or changed a session.
// reloadKey changes when the coach adds or removes an athlete or assigns a plan, to reload.
export default function CoachRoster({reloadKey}: {reloadKey: string}) {
 const [start, setStart] = useState<string | undefined>();
 const [data, setData] = useState<{week_start: string; week_end: string; athletes: RosterAthlete[]} | null>(null);
 const [error, setError] = useState('');
 const [attempt, setAttempt] = useState(0);

 useEffect(() => {
  // A late answer for a week the coach already left must not replace the current one.
  let current = true;
  setError('');
  // Moving to another week: hide the old one while the new one loads.
  setData(d => (d && start && d.week_start !== start ? null : d));
  // On failure, drop the previous week so the heading and sessions never show another week than the one asked for.
  getCoachRoster(start).then(d => { if (current) setData(d); }).catch(err => { if (current) { setData(null); setError(err.message); } });
  return () => { current = false; };
 }, [start, attempt, reloadKey]);

 return (
  <section aria-label="Roster this week" style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'25px', marginBottom:'25px'}}>
   <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', gap:'10px', flexWrap:'wrap'}}>
    <div>
     <span className="kicker">Roster</span>
     <h3 style={{margin:'4px 0 0'}}>{data ? weekRange(data.week_start, data.week_end) : start ? `Week of ${shortDate(start)}` : 'This week'}</h3>
    </div>
    {(start || data) && (
     <div style={{display:'flex', gap:'6px'}}>
      <button type="button" className="outline" aria-label="Previous week" onClick={() => setStart(shiftWeek(start ?? data!.week_start, -1))}><ChevronLeft size={16}/></button>
      <button type="button" className="outline" aria-label="Next week" onClick={() => setStart(shiftWeek(start ?? data!.week_start, 1))}><ChevronRight size={16}/></button>
     </div>
    )}
   </div>
   {error && (
    <p role="alert" style={{color:'#ff9090'}}>
     {error} <button type="button" className="outline" onClick={() => setAttempt(n => n + 1)}>Try again</button>
    </p>
   )}
   {!data && !error && <p style={{color:'#828d9d'}}>Loading…</p>}
   {data && data.athletes.length === 0 && <p style={{color:'#828d9d'}}>No active athletes yet. Athletes appear here once they accept your invitation.</p>}
   {data?.athletes.map(({athlete, sessions, totals, check_in_flags: flags = [], other_rated: otherRated = [], ftp_proposal: ftpProposal}) => (
    <article key={athlete.id} id={`roster-athlete-${athlete.id}`} aria-label={athlete.label ?? athlete.name} style={{borderTop:'1px solid #252e3e', padding:'14px 0 4px', marginTop:'12px'}}>
     <div style={{display:'flex', justifyContent:'space-between', gap:'10px', flexWrap:'wrap'}}>
      <strong><Link to={`/coaching/${athlete.id}`}>{athlete.label ?? athlete.name}</Link></strong>
      <span style={{color:'#a2adbd', fontSize:'13px'}}>
       {totals.completed} done · {totals.missed} missed · {totals.planned} to come
       {totals.drafts > 0 && ` · ${totals.drafts} draft${totals.drafts === 1 ? '' : 's'}`}
       {totals.changed > 0 && <span style={{color:'#ffb84d'}}> · {totals.changed} changed by athlete</span>}
      </span>
     </div>
     {ftpProposal && <FtpProposal athleteId={athlete.id} proposal={ftpProposal} onDone={() => setAttempt(n => n + 1)}/>}
     {flags.length > 0 && (
      <ul aria-label="Check-in flags" style={{listStyle:'none', padding:'8px 10px', margin:'8px 0', display:'grid', gap:'4px', background:'#2a2112', border:'1px solid #5a4520', borderRadius:'10px'}}>
       {flags.map(flag => <li key={flag.kind} style={{fontSize:'13px', color:'#ffb84d'}}>{flag.message}</li>)}
      </ul>
     )}
     {sessions.length === 0 ? <p style={{color:'#828d9d', fontSize:'13px', margin:'6px 0'}}>Nothing scheduled this week.</p> : (
      <ul style={{listStyle:'none', padding:0, margin:'8px 0', display:'grid', gap:'4px'}}>
       {sessions.map(s => (
        <li key={s.id} style={{fontSize:'13px', color:'#c7cedb'}}>
         <span style={{color:STATUS[s.status].color, fontWeight:600, display:'inline-block', minWidth:'64px'}}>{STATUS[s.status].label}</span>
         {shortDate(s.date)} · {s.ride_id
          ? <Link to={`/coaching/${athlete.id}/rides/${s.ride_id}`} state={{from: '/coaching'}}>{s.name}</Link>
          : s.name} · {formatMinutes(s.duration_minutes)}
         {s.changes.length > 0 && <span style={{color:'#ffb84d'}}> · athlete {s.changes.join(', ')}</span>}
         {s.feel && <span style={{color:'#828d9d', overflowWrap:'anywhere'}}>
          {s.feel.rpe !== null && ` · RPE ${s.feel.rpe}`}{s.feel.comment && ` · “${s.feel.comment}”`}</span>}
        </li>
       ))}
      </ul>
     )}
     {otherRated.length > 0 && (
      <ul aria-label="Other sessions the athlete rated" style={{listStyle:'none', padding:0, margin:'4px 0 8px', display:'grid', gap:'4px'}}>
       {otherRated.map(o => (
        <li key={o.id} style={{fontSize:'13px', color:'#c7cedb'}}>
         <span style={{color:'#828d9d', display:'inline-block', minWidth:'64px'}}>Unplanned</span>
         {shortDate(o.date)} · {o.ride_id
          ? <Link to={`/coaching/${athlete.id}/rides/${o.ride_id}`} state={{from: '/coaching'}}>{o.name}</Link>
          : o.name}
         {o.feel && <span style={{color:'#828d9d', overflowWrap:'anywhere'}}>
          {o.feel.rpe !== null && ` · RPE ${o.feel.rpe}`}{o.feel.comment && ` · “${o.feel.comment}”`}</span>}
        </li>
       ))}
      </ul>
     )}
    </article>
   ))}
  </section>
 );
}

// An FTP from the athlete's ridden test, waiting for the coach: approving makes it
// the FTP their plan and zones use.
function FtpProposal({athleteId, proposal, onDone}: {
 athleteId: number; proposal: NonNullable<RosterAthlete['ftp_proposal']>; onDone: () => void;
}) {
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');
 const decide = async (approve: boolean) => {
  setBusy(true); setError('');
  try { await decideFtpProposal(athleteId, approve, proposal.id); onDone(); }
  catch (err) { setError(err.message); setBusy(false); }
 };
 return (
  <div style={{padding:'8px 10px', margin:'8px 0', background:'#14202e', border:'1px solid #24415e', borderRadius:'10px', fontSize:'13px', color:'#c7cedb'}}>
   <p style={{margin:'0 0 6px'}}>{proposal.source === 'test' && proposal.date
     ? <>FTP test on {shortDate(proposal.date)} ({proposal.ride}): best 20 minutes {proposal.twenty_minute} W, so FTP about </>
     : proposal.source === 'suggestion' ? <>The athlete's critical power from their last 90 days of best efforts puts FTP at about </>
     : proposal.watts === null ? <>The athlete asks to go back to their {STRAVA_ENABLED && 'Strava or '}profile FTP</> : <>The athlete entered a new FTP of </>}
    {proposal.watts !== null && <strong>{proposal.watts} W</strong>}{proposal.current_ftp ? ` (now ${proposal.current_ftp} W)` : ''}.</p>
   {proposal.source === 'suggestion' && proposal.efforts?.length
    ? <SuggestionEfforts efforts={proposal.efforts} rideLink={rideId => `/coaching/${athleteId}/rides/${rideId}`}/> : null}
   <FtpIntervalHolds evidence={proposal.interval_evidence} rideLink={id => `/coaching/${athleteId}/rides/${id}`}/>
   <div style={{display:'flex', gap:'8px', flexWrap:'wrap'}}>
    <button type="button" disabled={busy} onClick={() => decide(true)}>{proposal.watts === null ? 'Approve' : `Approve ${proposal.watts} W`}</button>
    <button type="button" className="outline" disabled={busy} onClick={() => decide(false)}>Decline</button>
   </div>
   {error && <p role="alert" style={{margin:'6px 0 0', color:'#ff9090'}}>{error}</p>}
  </div>
 );
}
