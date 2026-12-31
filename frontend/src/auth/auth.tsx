import React, {useEffect, useState} from 'react';
import {Link, useNavigate} from 'react-router-dom';
import {apiFetch, API_BASE, ApiRequestError, setCsrfToken} from '../api';
import {CHALLENGES_ENABLED, STRAVA_ENABLED} from '../features';
import RequestInvite, {WHO_CAN_JOIN} from '../public/RequestInvite';
import {applyAppHead} from '../public/seo';
import AccountLinks, {isAccountLinkPath} from './AccountLinks';

const THIS_YEAR = new Date().getFullYear();
const MIN_AGE = 18;  // the server's rule (training/auth.py)
// Sign-in and sign-up have no page of their own in the app, so after either one these go to Today.
const AUTH_PATHS = ['/login', '/signup', '/register'];

export function AuthGate({children}: {children: React.ReactNode}) {
 const [user, setUser] = useState(null);
 const [loading, setLoading] = useState(true);
 const navigate = useNavigate();
 // The invite email links to /signup?invite=<token>, so that opens on the sign-up form and sends the token.
 const [register, setRegister] = useState(() => window.location.pathname === '/signup');
 const [inviteToken] = useState(() => new URLSearchParams(window.location.search).get('invite') || '');
 const [inviteOnly, setInviteOnly] = useState(false);
 // Set to the email someone without an invite tried to sign up with: they get the request form, not an error.
 const [notInvited, setNotInvited] = useState<string | null>(null);
 const [error, setError] = useState('');
 const [busy, setBusy] = useState(false);
 const [hasCsrfToken, setHasCsrfToken] = useState(false);
 const [forgot, setForgot] = useState(false);
 const [notice, setNotice] = useState('');
 const [birthYear, setBirthYear] = useState('');
 const age = birthYear.length === 4 ? THIS_YEAR - Number(birthYear) : null;

 async function refresh() {
  setLoading(true);
  setError('');
  try {
   const data = await apiFetch(API_BASE + '/auth/session/').then(r => r.json());
   setCsrfToken(data.csrf_token);
   setHasCsrfToken(!!data.csrf_token);
   setInviteOnly(Boolean(data.invite_only));
   setUser(data.user);
  } catch (err) { setError(err.message); }
  finally { setLoading(false); }
 }
 useEffect(() => {
  // The app and its sign-in screen are never search landing pages.
  applyAppHead();
  refresh();
  const expired = () => { setUser(null); setError('Your session expired. Please sign in again.'); };
  // Profile changes the login email; keep the account bar in step.
  const updated = (event: Event) => setUser((event as CustomEvent).detail);
  window.addEventListener('session-expired', expired);
  window.addEventListener('session-updated', updated);
  return () => { window.removeEventListener('session-expired', expired); window.removeEventListener('session-updated', updated); };
 }, []);

 async function submit(event) {
  event.preventDefault();
  const fields = new FormData(event.currentTarget);
  if (forgot) return requestReset(fields.get('email'));
  await changeSession({
   action: register ? 'register' : 'login',
   email: fields.get('email'),
   password: fields.get('password'),
   ...(register ? {
    name: fields.get('name'), role: fields.get('role'), birth_year: Number(fields.get('birth_year')),
    health_consent: fields.get('health_consent') === 'on', age_confirmed: fields.get('age_confirmed') === 'on',
    invite_token: inviteToken,
   } : {}),
  });
 }
 async function requestReset(email) {
  setBusy(true); setError(''); setNotice('');
  try {
   const data = await apiFetch(API_BASE + '/auth/password-reset/', {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({email}),
   }).then(r => r.json());
   setNotice(data.detail);
  } catch (err) { setError(err.message); }
  finally { setBusy(false); }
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
   if (data.user && AUTH_PATHS.includes(window.location.pathname)) navigate('/today', {replace: true});
  } catch (err) {
   if (err instanceof ApiRequestError && err.code === 'invite_required') setNotInvited(String(payload.email || '').trim());
   else setError(err.message);
  }
  finally { setBusy(false); }
 }
 function switchForm(toRegister: boolean) {
  setRegister(toRegister); setForgot(false); setNotInvited(null); setError(''); setNotice('');
 }

 if (isAccountLinkPath(window.location.pathname)) return <AccountLinks hasCsrfToken={hasCsrfToken} />;
 if (loading) return <div className="auth-page" role="status">Loading your account…</div>;
 if (user) return <>
  <div className="account-bar">{CHALLENGES_ENABLED && <Link to="/challenges">Challenges</Link>}<Link to="/profile">My profile</Link><span>Signed in as <strong>{user.email || user.username}</strong></span>{user.email && user.email_verified === false && <Link to="/profile">Confirm your email</Link>}<button disabled={busy} onClick={() => changeSession({action: 'logout'})}>Log out</button>{error && <span role="alert">{error}</span>}</div>
  {children}
 </>;
 if (notInvited !== null) return <main className="auth-page">
  <section className="auth-card">
   <a href="/" style={{color:'#8ecbff', fontSize:'13px'}}>← SurgeIQ Lab home</a>
   <h1>Accounts are invite-only for now.</h1>
   <p>Signing up needs the link from your invite email. If you were invited, open that link and sign up with the address it went to. If not, ask for an invite below. {WHO_CAN_JOIN}</p>
   <RequestInvite email={notInvited} submitClass="auth-submit"/>
   <button className="auth-switch" onClick={() => switchForm(true)}>Back to sign up</button>
   <button className="auth-switch" onClick={() => switchForm(false)}>Already have an account? Log in</button>
  </section>
 </main>;
 return <main className="auth-page">
  <section className="auth-card">
   <a href="/" style={{color:'#8ecbff', fontSize:'13px'}}>← SurgeIQ Lab home</a>
   <h1>{forgot ? 'Reset your password.' : register ? 'Start your next chapter.' : 'Welcome back.'}</h1>
   <p>{forgot ? 'Enter your login email and we’ll send a reset link.' : register ? (inviteOnly ? (inviteToken ? 'Sign up with the email address your invite went to.' : 'Accounts are invite-only for now. Open the link in your invite email to sign up.') : 'Create an account to keep your training in one place.') : 'Sign in to your rides, training plan, and progress.'}</p>
   <form onSubmit={submit}>
    <label htmlFor="email">Email address</label>
    {/* Plain text on login so accounts made before email sign-in can still enter their username. */}
    <input id="email" name="email" type={register ? 'email' : 'text'} inputMode="email" autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="you@example.com" required maxLength={150} />
    {!register && !forgot && <small>Signed up with a username before? Enter it here, then add your email in My profile.</small>}
    {register && <>
     <label htmlFor="name">Your name</label>
     <input id="name" name="name" autoComplete="name" required maxLength={120} />
     <small>Shown to coaches and on leaderboards. Your email stays private.</small>
    </>}
    {!forgot && <>
     <label htmlFor="password">Password</label>
     <input id="password" name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} required minLength={register ? 8 : undefined} />
    </>}
    {register && <small>Use at least 8 characters and avoid common passwords.</small>}
    {register && <>
     <label htmlFor="birth_year">Year of birth</label>
     <input id="birth_year" name="birth_year" type="number" inputMode="numeric" autoComplete="bday-year" required min={THIS_YEAR - 120} max={THIS_YEAR - MIN_AGE} value={birthYear} onChange={e => setBirthYear(e.target.value)} aria-describedby="birth_year_help" />
     <small id="birth_year_help">You must be {MIN_AGE} or older. Only the year is stored.</small>
     {age === MIN_AGE && <label className="auth-check"><input type="checkbox" name="age_confirmed" required/> I have already turned {MIN_AGE}.</label>}
     <label className="auth-check"><input type="checkbox" name="health_consent" required/> I agree to SurgeIQ Lab processing my training data, including heart rate and power, to plan and analyse my training, and showing it to coaches I accept. I can withdraw this in My profile. <a href="/privacy/" target="_blank" rel="noopener">Privacy policy</a> · <a href="/health-data-privacy/" target="_blank" rel="noopener">Health data policy</a></label>
    </>}
    {register && <fieldset className="auth-role">
     <legend>I am signing up as a…</legend>
     <label><input type="radio" name="role" value="athlete" defaultChecked/> Athlete</label>
     <label><input type="radio" name="role" value="coach"/> Coach</label>
    </fieldset>}
    {error && <p className="auth-error" role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <button className="auth-submit" disabled={busy || !hasCsrfToken}>{busy ? 'Please wait…' : forgot ? 'Email me a reset link' : register ? 'Create account' : 'Log in'}</button>
   </form>
   {!register && <button className="auth-switch" onClick={() => {setForgot(!forgot); setError(''); setNotice('');}}>{forgot ? 'Back to log in' : 'Forgot your password?'}</button>}
   {!hasCsrfToken && <button onClick={refresh}>Retry connection</button>}
   <button className="auth-switch" onClick={() => switchForm(!register)}>{register ? 'Already have an account? Log in' : 'New here? Create an account'}</button>
   {STRAVA_ENABLED && <div className="auth-strava"><strong>Connect your Strava account</strong><p>After signing in, connect Strava from Activities to import rides into your personal training profile.</p></div>}
  </section>
 </main>;
}
