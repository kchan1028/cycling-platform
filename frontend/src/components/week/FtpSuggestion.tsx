import type {FtpEffort, FtpIntervalEvidence, TrainingWeekResponse} from '../../types/types';
import React, {useState} from 'react';
import {Link} from 'react-router-dom';
import {acceptFtpSuggestion} from '../../api/trainingWeek';
import {shortDate} from './weekFormat';

const duration = (seconds: number) => seconds % 60 ? `${seconds} s` : `${seconds / 60} min`;
const where = (indoor: boolean | null) => indoor === null ? '' : indoor ? ', indoors' : ', outdoors';

// The best efforts a critical-power fit used, each linked to its ride. Shared with the coach's roster,
// so the coach approving a suggested FTP sees the same rides the rider did.
export function SuggestionEfforts({efforts, rideLink}: {efforts: FtpEffort[]; rideLink: (rideId: number) => string}) {
 return <ul style={{margin:'6px 0', paddingLeft:'18px'}}>
  {efforts.map(effort => <li key={effort.seconds}>
   {duration(effort.seconds)} at <strong>{effort.watts} W</strong>: <Link to={rideLink(effort.ride_id)}>{effort.ride}</Link>,
   {' '}{shortDate(effort.date)}{where(effort.indoor)}
  </li>)}
 </ul>;
}

export function FtpIntervalHolds({evidence, rideLink}: {evidence?: FtpIntervalEvidence[]; rideLink: (id: number) => string}) {
 if (!evidence?.length) return null;
 return <>
  <p style={{marginBottom: 0}}><strong>Recent sweet spot and threshold intervals</strong></p>
  <ul style={{margin:'6px 0', paddingLeft:'18px'}}>
   {evidence.map(hold => <li key={hold.ride_id}>
    <Link to={rideLink(hold.ride_id)}>{hold.ride}</Link> · {shortDate(hold.date)} ·{' '}
    {Math.round(100 * hold.within_seconds / hold.targeted_seconds)}% of recorded work time in target
   </li>)}
  </ul>
 </>;
}

// When the rider's critical power, fitted to their best efforts in the last 90 days, has moved away
// from the FTP the plan uses, offers it with the efforts behind it. Nothing changes unless the rider
// takes it; a coached rider's goes to their coach to approve. Saving doesn't rebuild the week.
export default function FtpSuggestion({data, disabled, onBusy, onSaved}: {
 data: TrainingWeekResponse; disabled: boolean; onBusy: (busy: boolean) => void; onSaved: (result: TrainingWeekResponse) => void;
}) {
 const suggestion = data.ftp_suggestion;
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');
 // Both belong to the suggestion the rider acted on: a different one arriving later is shown afresh.
 const [kept, setKept] = useState('');
 // What the save did, from the server's reply. Shown only while it still holds: the FTP saved is
 // still the one in use, or the proposal sent is still the one waiting (and no new suggestion is up).
 const [done, setDone] = useState<{ftp?: number; proposalId?: string; message: string} | null>(null);
 const holds = done && !suggestion && (done.ftp !== undefined ? data.ftp === done.ftp : data.ftp_proposal?.id === done.proposalId);
 if (holds) return <p className="wk-box" role="status" style={{marginTop: 16}}>{done.message}</p>;
 if (!suggestion || kept === suggestion.revision) return null;
 const coached = !!data.has_coach;
 const use = async () => {
  setBusy(true); onBusy(true); setError('');
  try {
   const result = await acceptFtpSuggestion(data.week_start, suggestion.revision);
   const {watts} = suggestion;
   const sent = result.ftp_proposal?.source === 'suggestion' ? result.ftp_proposal : null;
   // With a generated week, the FTP test card already says a proposal is waiting for the coach.
   if (sent && !result.week) setDone({proposalId: sent.id, message: `Sent ${watts} W to your coach. It becomes your FTP once they approve it.`});
   else if (!sent && result.ftp === watts) setDone({ftp: watts, message: `Saved ${watts} W as your FTP. Rebuild the week to update its targets.`});
   onSaved(result);
  }
  catch (err) { setError(err instanceof Error ? err.message : 'Could not save the FTP.'); }
  finally { setBusy(false); onBusy(false); }
 };
 const direction = suggestion.current_ftp === null ? '' : suggestion.watts > suggestion.current_ftp ? 'up' : 'down';
 return (
  <section className="wk-box" style={{marginTop: 16}} aria-labelledby="ftp-suggestion-title">
   <h2 id="ftp-suggestion-title">{direction ? `Your FTP looks ${direction === 'up' ? 'higher' : 'lower'}` : 'An FTP from your rides'}</h2>
   <p>Your best efforts in the last 90 days point to an FTP of about <strong>{suggestion.watts} W</strong>
    {suggestion.current_ftp !== null && <> (your plan uses {suggestion.current_ftp} W)</>}. It is the critical power
    fitted to these efforts:</p>
   <SuggestionEfforts efforts={suggestion.efforts} rideLink={id => `/activities/${id}`}/>
   <FtpIntervalHolds evidence={suggestion.interval_evidence} rideLink={id => `/activities/${id}`}/>
   {error && <p role="alert" className="wk-warn">{error}</p>}
   <div style={{display:'flex', gap:'8px', flexWrap:'wrap'}}>
    <button type="button" disabled={busy || disabled} onClick={use}>
     {busy ? (coached ? 'Sending…' : 'Saving…') : coached ? `Send ${suggestion.watts} W to my coach` : `Use ${suggestion.watts} W as my FTP`}</button>
    <button type="button" className="outline" disabled={busy} onClick={() => setKept(suggestion.revision)}>Keep my FTP</button>
   </div>
  </section>
 );
}
