import type {TrainingWeekResponse} from '../../types/types';
import React, {useState} from 'react';
import {proposePlanFtp, setPlanFtp} from '../../api/trainingWeek';
import {shortDate} from './weekFormat';
import {STRAVA_ENABLED} from '../../features';

// After a ridden FTP test: offers the FTP it points to (95% of its
// 20-minute power) as the rider's This Week FTP. Saving doesn't rebuild the
// week; the rider does that when they want the targets updated.
export default function FtpFromTest({data, disabled, onBusy, onSaved}: {
 data: TrainingWeekResponse; disabled: boolean; onBusy: (busy: boolean) => void; onSaved: (result: TrainingWeekResponse) => void;
}) {
 const test = data.ftp_from_test;
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');
 const [saved, setSaved] = useState<number | null>(null);
 if (saved !== null && !test) {
  return <p className="wk-box" role="status" style={{marginTop: 16}}>Saved {saved} W as your FTP. Rebuild the week to update its targets.</p>;
 }
 const proposal = data.ftp_proposal;
 if (proposal && (!test || proposal.watts === test.watts)) {
  return <p className="wk-box" role="status" style={{marginTop: 16}}>
   {proposal.watts === null
    ? `You asked your coach to go back to your ${STRAVA_ENABLED ? 'Strava or profile' : 'profile'} FTP. It changes once they approve it.`
    : `You sent ${proposal.watts} W${proposal.source === 'test' && proposal.date ? ` from your FTP test on ${shortDate(proposal.date)}` : ''} to your coach. It becomes your FTP once they approve it.`}
  </p>;
 }
 if (!test) return null;
 // A coached athlete's new FTP goes to their coach to approve; otherwise the rider saves it.
 const coached = !!data.has_coach;
 const use = async () => {
  setBusy(true); onBusy(true); setError('');
  try {
   const result = coached ? await proposePlanFtp(data.week_start) : await setPlanFtp(data.week_start, test.watts, data.consent_stamp);
   if (!coached) setSaved(test.watts);
   onSaved(result);
  }
  catch (err) { setError(err instanceof Error ? err.message : 'Could not save the FTP.'); }
  finally { setBusy(false); onBusy(false); }
 };
 return (
  <section className="wk-box" style={{marginTop: 16}} aria-labelledby="ftp-test-title">
   <h2 id="ftp-test-title">Your FTP test</h2>
   {/* The ride was matched to the planned test by day, so the rider confirms it was the test. */}
   <p>Was <strong>{test.ride}</strong> on {shortDate(test.date)} your FTP test? Its best 20 minutes averaged
    <strong> {test.twenty_minute} W</strong>, which puts your FTP at about <strong>{test.watts} W</strong> (95% of it).</p>
   {error && <p role="alert" className="wk-warn">{error}</p>}
   <button type="button" disabled={busy || disabled} onClick={use}>{busy ? (coached ? 'Sending…' : 'Saving…') : coached ? `Yes, send ${test.watts} W to my coach` : `Yes, use ${test.watts} W as my FTP`}</button>
  </section>
 );
}
