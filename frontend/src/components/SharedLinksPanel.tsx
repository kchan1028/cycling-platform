import React, {useEffect, useState} from 'react';
import {listShareLinks, revokeShareLink, sharedUrl, type ShareLinkItem} from '../api/shareLinks';

const monthName = (month: string) => new Date(`${month}-15T12:00:00`).toLocaleDateString(undefined, {month: 'long', year: 'numeric'});

// The rider's public links, each revocable at once. Hidden when there are none.
export default function SharedLinksPanel() {
 const [links, setLinks] = useState<ShareLinkItem[]>([]);
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');
 const [loadError, setLoadError] = useState('');
 const [attempt, setAttempt] = useState(0);

 useEffect(() => {
  let current = true;
  setLoadError('');
  listShareLinks().then(reply => { if (current) setLinks(reply.links); })
   .catch(err => { if (current) setLoadError(`Couldn’t load your shared links: ${err.message}`); });
  return () => { current = false; };
 }, [attempt]);

 // A failed load is shown (quietly), so a rider never takes "no panel" to mean "no public links".
 if (loadError) return (
  <section className="profile-panel shared-links" aria-labelledby="shared-links-heading">
   <h2 id="shared-links-heading">Shared links</h2>
   <p role="status">{loadError}</p>
   <button type="button" className="outline" onClick={() => setAttempt(value => value + 1)}>Try again</button>
  </section>
 );
 if (!links.length && !error) return null;
 const revoke = async (id: number) => {
  setBusy(true); setError('');
  try { setLinks((await revokeShareLink(id)).links); }
  catch (err) { setError(err.message); }
  finally { setBusy(false); }
 };
 return (
  <section className="profile-panel shared-links" aria-labelledby="shared-links-heading">
   <h2 id="shared-links-heading">Shared links</h2>
   <p>Anyone with one of these links can see what it shares. Revoking a link removes its page at once.</p>
   <ul>
    {links.map(link => (
     <li key={link.id}>
      <span>{link.kind === 'ride' ? `Ride: ${link.ride?.name ?? 'removed ride'}` : `Recap: ${monthName(link.month!)}`}
       {link.includes_route ? ' (with route)' : ''} · <a href={sharedUrl(link.slug)} target="_blank" rel="noreferrer">Open</a></span>
      <button type="button" className="outline" disabled={busy} onClick={() => void revoke(link.id)}>Revoke</button>
     </li>
    ))}
   </ul>
   {error && <p role="alert" className="profile-error">{error}</p>}
  </section>
 );
}
