import React, {useState} from 'react';
import {shareRecap, shareRide, sharedUrl} from '../api/shareLinks';

// Makes a public link to a ride (FIT or Wahoo data only) or a month's recap, and shows it to copy. When the ride
// can't be shared (Strava data), says why instead.
export default function ShareLinkButton({activityId, month, reason, routeAvailable}: {
 activityId?: number; month?: string; reason?: string; routeAvailable?: boolean;
}) {
 const [url, setUrl] = useState('');
 const [withRoute, setWithRoute] = useState(false);   // what the made link actually includes
 const [includeRoute, setIncludeRoute] = useState(false);
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');
 if (reason) return <p className="share-link-note">{reason}</p>;

 const make = async () => {
  setBusy(true); setError('');
  try {
   const {created} = activityId !== undefined ? await shareRide(activityId, includeRoute) : await shareRecap(month!);
   if (created) { setUrl(sharedUrl(created)); setWithRoute(activityId !== undefined && includeRoute); }
  } catch (err) { setError(err.message); }
  finally { setBusy(false); }
 };

 return (
  <div className="share-link">
   {url ? <label>Public link{withRoute ? ', with the route map' : ''} (anyone with it can see this; revoke it in Profile)
    <input readOnly value={url} onFocus={event => event.target.select()}/></label> : <>
    {routeAvailable && <label className="share-link-route"><input type="checkbox" checked={includeRoute} disabled={busy}
     onChange={event => setIncludeRoute(event.target.checked)}/> Include the route map</label>}
    <button type="button" className="outline" disabled={busy} onClick={() => void make()}>
     {activityId !== undefined ? 'Make a public link to this ride' : 'Make a public link to this recap'}</button>
   </>}
   {url && <button type="button" className="outline" onClick={() => void navigator.clipboard?.writeText(url)}>Copy link</button>}
   {error && <p role="alert" className="share-link-error">{error}</p>}
  </div>
 );
}
