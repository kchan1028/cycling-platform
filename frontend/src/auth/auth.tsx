import React, {useEffect, useState} from 'react';
import {Link} from 'react-router-dom';
import {apiFetch, API_BASE, setCsrfToken} from '../api';
import {CHALLENGES_ENABLED} from '../features';
import {applyAppHead} from '../public/seo';

export function AuthGate({children}: {children: React.ReactNode}) {
 const [user, setUser] = useState(null);
 const [loading, setLoading] = useState(true);
 const [register, setRegister] = useState(false);
 const [error, setError] = useState('');
 const [busy, setBusy] = useState(false);
 const [hasCsrfToken, setHasCsrfToken] = useState(false);

 async function refresh() {
  setLoading(true);
  setError('');
  try {
   const data = await apiFetch(API_BASE + '/auth/session/').then(r => r.json());
   setCsrfToken(data.csrf_token);
   setHasCsrfToken(!!data.csrf_token);
   setUser(data.user);
  } catch (err) { setError(err.message); }
  finally { setLoading(false); }
 }
 useEffect(() => {
  // The app and its sign-in screen are never search landing pages.
  applyAppHead();
  refresh();
  const expired = () => { setUser(null); setError('Your session expired. Please sign in again.'); };
  window.addEventListener('session-expired', expired);
  return () => window.removeEventListener('session-expired', expired);
 }, []);

 async function submit(event) {
  event.preventDefault();
  const fields = new FormData(event.currentTarget);
  await changeSession({
   action: register ? 'register' : 'login',
   username: fields.get('username'),
   password: fields.get('password'),
   ...(register ? {role: fields.get('role')} : {}),
  });
 }
 async function changeSession(payload) {
  setBusy(true);
  setError('');
  try {
   const data = await apiFetch(API_BASE + '/auth/session/', {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload),
   }).then(r => r.json());
   setCsrfToken(data.csrf_token);
   setHasCsrfToken(!!data.csrf_token);
   setUser(data.user);
  } catch (err) { setError(err.message); }
  finally { setBusy(false); }
 }

 if (loading) return <div className="auth-page" role="status">Loading your account…</div>;
 if (user) return <>
  <div className="account-bar">{CHALLENGES_ENABLED && <Link to="/challenges">Challenges</Link>}<Link to="/profile">My profile</Link><span>Signed in as <strong>{user.username}</strong></span><button disabled={busy} onClick={() => changeSession({action: 'logout'})}>Log out</button>{error && <span role="alert">{error}</span>}</div>
  {children}
 </>;
 return <main className="auth-page">
  <section className="auth-card">
   <a href="/" style={{color:'#8ecbff', fontSize:'13px'}}>← SurgeIQ Lab home</a>
   <h1>{register ? 'Start your next chapter.' : 'Welcome back.'}</h1>
   <p>{register ? 'Create an account to keep your training in one place.' : 'Sign in to your rides, training plan, and progress.'}</p>
   <form onSubmit={submit}>
    <label htmlFor="username">Username</label>
    <input id="username" name="username" autoComplete="username" required maxLength={150} />
    <label htmlFor="password">Password</label>
    <input id="password" name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} required minLength={register ? 8 : undefined} />
    {register && <small>Use at least 8 characters and avoid common passwords.</small>}
    {register && <fieldset className="auth-role">
     <legend>I am signing up as a…</legend>
     <label><input type="radio" name="role" value="athlete" defaultChecked/> Athlete</label>
     <label><input type="radio" name="role" value="coach"/> Coach</label>
    </fieldset>}
    {error && <p className="auth-error" role="alert">{error}</p>}
    <button className="auth-submit" disabled={busy || !hasCsrfToken}>{busy ? 'Please wait…' : register ? 'Create account' : 'Log in'}</button>
   </form>
   {!hasCsrfToken && <button onClick={refresh}>Retry connection</button>}
   <button className="auth-switch" onClick={() => {setRegister(!register); setError('');}}>{register ? 'Already have an account? Log in' : 'New here? Create an account'}</button>
   <div className="auth-strava"><strong>Connect your Strava account</strong><p>After signing in, connect Strava from Activities to import rides into your personal training profile.</p></div>
  </section>
 </main>;
}
