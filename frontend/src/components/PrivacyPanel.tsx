import React, {useEffect, useRef, useState} from 'react';
import {apiFetch, API_BASE} from '../api';
import PersonalAccessPanel from './PersonalAccessPanel';
import {STRAVA_ENABLED} from '../features';
import type {Athlete} from '../types/types';

type Account = {email: string; email_verified?: boolean; health_consent?: boolean; coach_route_sharing?: boolean} | null;

const post = (path: string, body: object = {}) => apiFetch(API_BASE + path, {
 method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body),
}).then(r => r.json());

// Data rights in one place: email confirmation, health-data consent,
// a download of everything stored, and permanent account deletion.
export default function PrivacyPanel({account, consentStamp, onChanged}: {account: Account; consentStamp?: string | null; onChanged: (consent?: boolean, athlete?: Athlete) => void}) {
 const [busy, setBusy] = useState(false);
 const [message, setMessage] = useState('');
 const [error, setError] = useState('');
 // The setting the server last confirmed, so the panel never depends on the profile refresh succeeding.
 const [savedSharing, setSavedSharing] = useState<boolean | undefined>();
 // A fresh account from the server (a refresh, another device's change) replaces it.
 useEffect(() => setSavedSharing(undefined), [account]);
 const sharing = savedSharing ?? account?.coach_route_sharing ?? false;

 // Pages that need consent link to /profile#data-privacy; the panel only exists once the profile loads.
 const section = useRef<HTMLElement>(null);
 const loaded = account !== null;
 useEffect(() => {
  if (loaded && window.location.hash === '#data-privacy') section.current?.scrollIntoView();
 }, [loaded]);

 async function run(task: () => Promise<string | void>) {
  setBusy(true); setError(''); setMessage('');
  try { const done = await task(); if (done) setMessage(done); }
  catch (err) { setError(err.message); }
  finally { setBusy(false); }
 }

 const resend = () => run(async () => (await post('/auth/verify-email/resend/')).detail);

 const setConsent = (consent: boolean) => run(async () => {
  if (!consent && !window.confirm(`Withdrawing consent ${STRAVA_ENABLED ? 'disconnects Strava and ' : ''}permanently deletes your rides, FTP, weight, heart-rate zones, readiness history, weekly summaries and check-ins, and the figures your plans took from them. On planned rides and copies of planned workouts, lines of notes and sentences of instructions with a number in them are deleted too, even ones you typed, such as “Meet at 9”. Continue?`)) return;
  const {athlete} = await post('/account/health-consent/', {consent, ...(consentStamp ? {consent_stamp: consentStamp} : {})});   // so a late request can't undo a newer change
  if (!consent) setSavedSharing(false);   // withdrawing consent also stops route sharing
  onChanged(consent, athlete);
  return consent ? 'Consent recorded.' : 'Consent withdrawn and the related data deleted.';
 });

 const setRouteSharing = (share: boolean) => run(async () => {
  const response = await apiFetch(API_BASE + '/account/coach-route-sharing/', {
   method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({share}),
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.detail || 'Could not change route sharing.');
  setSavedSharing(body.coach_route_sharing === true);
  onChanged();
  return share ? 'Your coaches can now see your route maps.' : 'Your route maps are private again.';
 });

 const download = () => run(async () => {
  const blob = await apiFetch(API_BASE + '/account/export/').then(r => r.blob());
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement('a'), {href: url, download: 'surgeiq-lab-data.json'});
  link.click();
  URL.revokeObjectURL(url);
  return 'Your data has been downloaded.';
 });

 const remove = (event: React.FormEvent<HTMLFormElement>) => {
  event.preventDefault();
  const password = new FormData(event.currentTarget).get('password');
  run(async () => {
   if (!window.confirm('Permanently delete your account and all of its training data? This cannot be undone.')) return;
   await post('/account/delete/', {password});
   window.location.assign('/');
  });
 };

 return <section id="data-privacy" ref={section} className="profile-panel" aria-labelledby="privacy-heading"><h2 id="privacy-heading">Privacy &amp; data</h2>
  {account?.email && <>
   <p>Email address: <strong>{account.email_verified ? 'confirmed' : 'not confirmed yet'}</strong></p>
   {!account.email_verified && <button type="button" className="outline" disabled={busy} onClick={resend}>Resend confirmation email</button>}
  </>}
  <p>Training and heart-rate data: <strong>{account?.health_consent ? 'consent given' : 'no consent'}</strong>. It lets us import {STRAVA_ENABLED ? 'Strava activities' : 'your rides'} and calculate load and readiness. See the <a href="/privacy/">privacy policy</a> and <a href="/health-data-privacy/">consumer health data policy</a>.</p>
  <button type="button" className="outline" disabled={busy} onClick={() => setConsent(!account?.health_consent)}>{account?.health_consent ? 'Withdraw consent' : 'Give consent'}</button>
  {account?.health_consent && <>
   <p>Route maps: <strong>{sharing ? 'shared with your coaches' : 'only you see them'}</strong>. A route shows where you start and finish, which is often home. Coaches always see power, heart rate and intervals.</p>
   <button type="button" className="outline" disabled={busy} onClick={() => setRouteSharing(!sharing)}>{sharing ? 'Stop sharing route maps' : 'Share my route maps with my coach'}</button>
  </>}
  <p>Download a copy of everything stored about you (JSON).</p>
  <button type="button" className="outline" disabled={busy} onClick={download}>Download my data</button>
  {account && <PersonalAccessPanel key={account.email}/>}
  <form onSubmit={remove}>
   <p>Delete your account, activities, plans and coach links permanently.{STRAVA_ENABLED && ' Strava access is revoked too.'}</p>
   <fieldset disabled={busy} className="profile-fields">
    <label>Current password<input name="password" type="password" required autoComplete="current-password" /></label>
   </fieldset>
   <div className="profile-actions"><button type="submit" disabled={busy}>Delete my account</button></div>
  </form>
  <p role="status">{message}</p>
  {error && <p className="profile-error" role="alert">{error}</p>}
 </section>;
}
