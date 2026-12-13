import type {TrainingWeekResponse} from '../../types/types';
import React, {useState} from 'react';
import {setPlanFtp} from '../../api/trainingWeek';
import {shortDate} from './weekFormat';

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
 if (!test) return null;
 const use = async () => {
  setBusy(true); onBusy(true); setError('');
  try {
   const result = await setPlanFtp(data.week_start, test.watts);
   setSaved(test.watts);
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
   <button type="button" disabled={busy || disabled} onClick={use}>{busy ? 'Saving…' : `Yes, use ${test.watts} W as my FTP`}</button>
  </section>
 );
}
