import {formatDay} from '../utils/calendarDates';
import {useEffect, useState, type FormEvent} from 'react';
import {apiFetch, API_BASE} from '../api';

const tokenEndpoint = API_BASE + '/account/personal-access-token/';
type TokenStatus = {eligible: boolean; expires_at: string | null};

export default function PersonalAccessPanel() {
 const [status, setStatus] = useState<TokenStatus>();
 const [token, setToken] = useState('');
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');

 useEffect(() => {
  const controller = new AbortController();
  apiFetch(tokenEndpoint, {signal: controller.signal}).then(response => response.json()).then(setStatus)
   .catch(failure => {
    if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Couldn’t check token status.');
   });
  return () => controller.abort();
 }, []);

 async function create(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  const form = event.currentTarget;
  const password = new FormData(form).get('token-password');
  setBusy(true);
  setError('');
  try {
   const response = await apiFetch(tokenEndpoint, {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({password}),
   });
   const created = await response.json();
   setStatus({eligible: true, expires_at: created.expires_at});
   setToken(created.token);
   form.reset();
  } catch (failure) {
   setError(failure instanceof Error ? failure.message : 'Couldn’t create a token.');
  } finally {
   setBusy(false);
  }
 }

 async function revoke() {
  setBusy(true);
  setError('');
  try {
   await apiFetch(tokenEndpoint, {method: 'DELETE'});
   setStatus(previous => previous && {...previous, expires_at: null});
   setToken('');
  } catch (failure) {
   setError(failure instanceof Error ? failure.message : 'Couldn’t revoke the token.');
  } finally {
   setBusy(false);
  }
 }

 return <section aria-labelledby="personal-access-heading">
  <h3 id="personal-access-heading">Personal access token</h3>
  {!status && !error && <p role="status">Checking token status…</p>}
  {status && !status.eligible && <p>Available when your account’s birth year confirms you’re at least 18.</p>}
  {status?.eligible && <>
   <p>Give a tool read-only access to your data export. Tokens expire after 90 days. Creating a new token replaces the old one.</p>
   <p>Send an <code>Authorization: Bearer YOUR_TOKEN</code> header with a GET request to{' '}
    <code style={{overflowWrap: 'anywhere'}}>{API_BASE}/account/personal-data/</code>.</p>
   <p role="status">{status.expires_at
    ? `Token expires ${formatDay(status.expires_at)}.`
    : 'No active token.'}</p>
   <form onSubmit={create}>
    <fieldset disabled={busy} className="profile-fields">
     <label>Current password for token
      <input name="token-password" type="password" required autoComplete="current-password"/>
     </label>
    </fieldset>
    <div className="profile-actions">
     <button type="submit" className="outline" disabled={busy}>{status.expires_at ? 'Replace token' : 'Create token'}</button>
    </div>
   </form>
  </>}
  {status?.expires_at && <button type="button" className="outline" disabled={busy} onClick={revoke}>Revoke token</button>}
  {token && <div className="profile-fields">
   <label>Copy your token now. It’s shown only once.
    <input readOnly value={token} onFocus={event => event.currentTarget.select()} spellCheck={false} autoComplete="off"/>
   </label>
   <button type="button" className="outline" onClick={() => setToken('')}>Hide token</button>
  </div>}
  {error && <p className="profile-error" role="alert">{error}</p>}
 </section>;
}
