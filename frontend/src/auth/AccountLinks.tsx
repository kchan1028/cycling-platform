import React, {useEffect, useState} from 'react';
import {apiFetch, API_BASE} from '../api';

const post = (path: string, body: object) => apiFetch(API_BASE + path, {
 method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body),
}).then(r => r.json());

// Pages reached from emailed links, usable signed in or out:
// /verify-email?token=… and /reset-password?uid=…&token=…
export function isAccountLinkPath(pathname: string) {
 return pathname === '/verify-email' || pathname === '/reset-password';
}

export default function AccountLinks({hasCsrfToken}: {hasCsrfToken: boolean}) {
 const params = new URLSearchParams(window.location.search);
 const verifying = window.location.pathname === '/verify-email';
 const [status, setStatus] = useState(verifying ? 'Confirming your email address…' : '');
 const [error, setError] = useState('');
 const [done, setDone] = useState(false);
 const [busy, setBusy] = useState(false);

 useEffect(() => {
  if (!verifying || !hasCsrfToken) return;
  post('/auth/verify-email/', {token: params.get('token') || ''})
   .then(d => {setStatus(d.detail); setDone(true);})
   .catch(err => {setStatus(''); setError(err.message);});
 }, [hasCsrfToken]);

 async function reset(event: React.FormEvent<HTMLFormElement>) {
  event.preventDefault();
  setBusy(true); setError('');
  try {
   const d = await post('/auth/password-reset/confirm/', {
    uid: params.get('uid'), token: params.get('token'), password: new FormData(event.currentTarget).get('password'),
   });
   setStatus(d.detail); setDone(true);
  } catch (err) { setError(err.message); }
  finally { setBusy(false); }
 }

 return <main className="auth-page">
  <section className="auth-card">
   <a href="/" style={{color:'#8ecbff', fontSize:'13px'}}>← SurgeIQ Lab home</a>
   <h1>{verifying ? 'Confirm your email' : 'Choose a new password'}</h1>
   {!verifying && !done && <form onSubmit={reset}>
    <label htmlFor="new-password">New password</label>
    <input id="new-password" name="password" type="password" autoComplete="new-password" required minLength={8} />
    <small>Use at least 8 characters and avoid common passwords.</small>
    <button className="auth-submit" disabled={busy || !hasCsrfToken}>{busy ? 'Please wait…' : 'Set password'}</button>
   </form>}
   <p role="status">{status}</p>
   {error && <p className="auth-error" role="alert">{error}</p>}
   {(done || error) && <a className="auth-switch" href="/today">Continue to SurgeIQ Lab</a>}
  </section>
 </main>;
}
