import {formatDay} from '../utils/calendarDates';
import React, {useEffect, useState} from 'react';
import {getCalendarFeed, makeCalendarFeed, removeCalendarFeed, type CalendarFeedStatus} from '../api/calendarFeed';

// A private link that puts the plan into Google, Apple or Outlook Calendar. The link is shown once, when it's
// made: the server keeps only a fingerprint of it, so a lost link is replaced rather than shown again.
export default function CalendarFeedPanel({athleteId}: {athleteId?: number}) {
 const [status, setStatus] = useState<CalendarFeedStatus | null>(null);
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');
 const [copied, setCopied] = useState(false);

 useEffect(() => {
  let current = true;
  getCalendarFeed(athleteId).then(value => { if (current) setStatus(value); }).catch(() => {});   // optional panel
  return () => { current = false; };
 }, [athleteId]);

 const change = async (action: () => Promise<CalendarFeedStatus>) => {
  setBusy(true); setError(''); setCopied(false);
  try { setStatus(await action()); }
  catch (err) { setError(err.message); }
  finally { setBusy(false); }
 };

 const copy = async (url: string) => {
  try { await navigator.clipboard.writeText(url); setCopied(true); }
  catch { setError('Copy the link by selecting it.'); }
 };

 if (!status) return null;
 const whose = athleteId === undefined ? 'your' : 'this athlete’s';
 return (
  <details className="calendar-feed">
   <summary>Subscribe in your calendar app</summary>
   <p>Adds {whose} planned workouts to Google, Apple or Outlook Calendar and keeps them up to date. The link works without signing in, so keep it private.
    {athleteId !== undefined && ' It stops working if you stop coaching this athlete.'}</p>
   {status.url ? (
    <div className="calendar-feed-link">
     <label>Your link (shown only now)<input readOnly value={status.url} onFocus={event => event.target.select()}/></label>
     <button type="button" className="outline" onClick={() => void copy(status.url!)}>{copied ? 'Copied' : 'Copy link'}</button>
     {status.webcal_url && <a href={status.webcal_url}>Open in calendar app</a>}
    </div>
   ) : status.active ? <p>A link is active{status.created_at ? ` (made ${formatDay(status.created_at)})` : ''}.
    Replace it if you’ve lost it or shared it by mistake.</p> : null}
   <div className="calendar-feed-actions">
    <button type="button" disabled={busy} onClick={() => void change(() => makeCalendarFeed(athleteId))}>
     {status.active ? 'Replace link' : 'Make a link'}</button>
    {status.active && <button type="button" className="outline" disabled={busy}
     onClick={() => void change(() => removeCalendarFeed(athleteId))}>Turn off</button>}
   </div>
   {error && <p role="alert" className="calendar-feed-error">{error}</p>}
  </details>
 );
}
