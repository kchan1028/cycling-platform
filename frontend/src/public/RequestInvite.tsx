import React, {useState} from 'react';
import {requestInvite} from './publicApi';

const NOTE_MAX = 500;
export const WHO_CAN_JOIN = 'For now we’re inviting riders who live in the United States and are 18 or older.';

// Asks the owner for an invite (accounts are invite-only). Used on the
// accounts page and in place of an error when someone without an invite tries
// to sign up. Nothing is created but the request; the confirmation reads the
// same whether or not the email was already listed.
export default function RequestInvite({email = '', submitClass = 'btn btn-primary'}: {email?: string; submitClass?: string}) {
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');
 const [sent, setSent] = useState('');

 async function submit(event: React.FormEvent<HTMLFormElement>) {
  event.preventDefault();
  const fields = new FormData(event.currentTarget);
  setBusy(true);
  setError('');
  try {
   setSent(await requestInvite({
    email: String(fields.get('email') || ''), note: String(fields.get('note') || ''), website: String(fields.get('website') || ''),
   }));
  } catch (err) { setError((err as Error).message); }
  finally { setBusy(false); }
 }

 if (sent) return <p role="status" className="invite-sent">{sent}</p>;
 return (
  <form className="invite-request" onSubmit={submit} aria-label="Request an invite">
   <div className="field">
    <label htmlFor="invite-email">Email address</label>
    <input id="invite-email" name="email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false}
     required maxLength={150} defaultValue={email} placeholder="you@example.com"/>
    <small>We use it only for your invite.</small>
   </div>
   <div className="field">
    <label htmlFor="invite-note">Where you live and what you ride for (optional)</label>
    <textarea id="invite-note" name="note" rows={3} maxLength={NOTE_MAX}/>
   </div>
   {/* Left empty by people, who never see it; filled in by form-filling bots. */}
   <div aria-hidden="true" style={{position: 'absolute', left: '-9999px'}}>
    <label htmlFor="invite-website">Website</label>
    <input id="invite-website" name="website" tabIndex={-1} autoComplete="off"/>
   </div>
   {error && <p className="auth-error" role="alert">{error}</p>}
   <button className={submitClass} disabled={busy}>{busy ? 'Sending…' : 'Request an invite'}</button>
  </form>
 );
}
