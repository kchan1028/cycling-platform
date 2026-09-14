import React, {useEffect, useState} from 'react';

export const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api';
let csrfToken = '';

export async function apiFetch(url, options: RequestInit = {}) {
 const response = await fetch(url, {
  ...options,
  credentials: 'include',
  headers: {...options.headers, ...(!['GET', 'HEAD'].includes(options.method || 'GET') ? {'X-CSRFToken': csrfToken} : {})},
 });
 if (response.status === 403) {
  const session = await fetch(API_BASE + '/auth/session/', {credentials: 'include'}).then(r => r.json());
  if (!session.user) window.dispatchEvent(new Event('session-expired'));
 }
 if (!response.ok) {
  const data = await response.json().catch(() => ({}));
  throw new Error(data.detail || Object.entries(data).map(([field, errors]) => field + ': ' + (Array.isArray(errors) ? errors.join(' ') : errors)).join(' ') || 'Request failed. Please try again.');
 }
 return response;
}

export function AuthGate({children}: {children: React.ReactNode}) {
 const [user, setUser] = useState(null);
 const [loading, setLoading] = useState(true);
 const [register, setRegister] = useState(false);
 const [error, setError] = useState('');
 const [busy, setBusy] = useState(false);

 async function refresh() {
  setLoading(true);
  setError('');
  try {
   const data = await apiFetch(API_BASE + '/auth/session/').then(r => r.json());
   csrfToken = data.csrf_token;
   setUser(data.user);
  } catch (err) { setError(err.message); }
  finally { setLoading(false); }
 }
 useEffect(() => {
  refresh();
  const expired = () => { setUser(null); setError('Your session expired. Please sign in again.'); };
  window.addEventListener('session-expired', expired);
  return () => window.removeEventListener('session-expired', expired);
 }, []);

 async function submit(event) {
  event.preventDefault();
  const fields = new FormData(event.currentTarget);
  await changeSession({action: register ? 'register' : 'login', username: fields.get('username'), password: fields.get('password')});
 }
 async function changeSession(payload) {
  setBusy(true);
  setError('');
  try {
   const data = await apiFetch(API_BASE + '/auth/session/', {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload),
   }).then(r => r.json());
   csrfToken = data.csrf_token;
   setUser(data.user);
  } catch (err) { setError(err.message); }
  finally { setBusy(false); }
 }

 if (loading) return <div className="auth-page" role="status">Loading your account…</div>;
 if (user) return <>
  <div className="account-bar"><a href="#challenges" onClick={() => window.dispatchEvent(new HashChangeEvent('hashchange'))}>Challenges</a><a href="#profile" onClick={() => window.dispatchEvent(new HashChangeEvent('hashchange'))}>My profile</a><span>Signed in as <strong>{user.username}</strong></span><button disabled={busy} onClick={() => changeSession({action: 'logout'})}>Log out</button>{error && <span role="alert">{error}</span>}</div>
  {children}
 </>;
 return <main className="auth-page">
  <section className="auth-card">
   <span className="kicker">VELO AI · YOUR TRAINING SPACE</span>
   <h1>{register ? 'Start your next chapter.' : 'Welcome back.'}</h1>
   <p>{register ? 'Create an account to keep your training in one place.' : 'Sign in to your rides, training plan, and progress.'}</p>
   <form onSubmit={submit}>
    <label htmlFor="username">Username</label>
    <input id="username" name="username" autoComplete="username" required maxLength={150} />
    <label htmlFor="password">Password</label>
    <input id="password" name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} required minLength={register ? 8 : undefined} />
    {register && <small>Use at least 8 characters and avoid common passwords.</small>}
    {error && <p className="auth-error" role="alert">{error}</p>}
    <button className="auth-submit" disabled={busy || !csrfToken}>{busy ? 'Please wait…' : register ? 'Create account' : 'Log in'}</button>
   </form>
   {!csrfToken && <button onClick={refresh}>Retry connection</button>}
   <button className="auth-switch" onClick={() => {setRegister(!register); setError('');}}>{register ? 'Already have an account? Log in' : 'New here? Create an account'}</button>
   <div className="auth-strava"><strong>Connect your Strava account</strong><p>After signing in, connect Strava from Activities to import rides into your personal training profile.</p></div>
  </section>
 </main>;
}
