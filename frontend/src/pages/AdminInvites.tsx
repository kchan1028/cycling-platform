import React, {useCallback, useEffect, useState} from 'react';
import {addInvite, dismissRequest, emailInvite, getInvites, removeInvite, type InviteList} from '../api/invites';
import './adminInvites.css';

function when(value: string | null | undefined) {
 return value ? new Date(value).toLocaleString(undefined, {dateStyle: 'medium', timeStyle: 'short'}) : '';
}

export default function AdminInvites() {
 const [list, setList] = useState<InviteList | null>(null);
 const [error, setError] = useState('');
 const [notice, setNotice] = useState('');
 const [busy, setBusy] = useState(false);
 const [email, setEmail] = useState('');

 const load = useCallback(() => getInvites().then(setList).catch(err => setError(err.message)), []);
 useEffect(() => { load(); }, [load]);

 // Every change reloads the list, so the page always shows what is saved.
 async function act(action: () => Promise<unknown>, done: string) {
  setBusy(true); setError(''); setNotice('');
  try { await action(); setNotice(done); await load(); }
  catch (err) { setError((err as Error).message); }
  finally { setBusy(false); }
 }

 return (
  <div className="admin-invites">
   <header>
    <span className="kicker">Admin Tools</span>
    <h1>Invites</h1>
    <p>Only emails on this list can create an account, through the sign-up link you email them; knowing the address alone isn’t enough. Nothing is emailed until you press Email sign-up link. A link works for 30 days, and the invite is used when the rider signs up.</p>
   </header>
   {error && <p role="alert" style={{color: '#ff9090', margin: '16px 0 0'}}>{error}</p>}
   {notice && <p role="status" style={{color: '#9cff78', margin: '16px 0 0'}}>{notice}</p>}
   {list && !list.invite_only && <p className="notice">ACCOUNTS_INVITE_ONLY is off on this server, so anyone can sign up here.</p>}
   {!list && !error && <p style={{color: '#828d9d'}}>Loading…</p>}
   {list && (
    <>
     <section aria-labelledby="add-heading">
      <h2 id="add-heading">Invite a rider</h2>
      <form onSubmit={event => { event.preventDefault(); act(() => addInvite({email}).then(() => setEmail('')), `Invited ${email.trim()}.`); }}>
       <label>Email address
        <input type="email" required maxLength={150} value={email} onChange={event => setEmail(event.target.value)} autoComplete="off"/>
       </label>
       <button className="primary" disabled={busy}>Add invite</button>
      </form>
     </section>

     <section aria-labelledby="requests-heading">
      <h2 id="requests-heading">Requests waiting ({list.requests.length})</h2>
      {list.requests.length === 0 ? <p style={{color: '#828d9d'}}>No requests waiting.</p> : (
       <div className="invites-scroll">
        <table>
         <thead><tr><th scope="col">Email</th><th scope="col">Note</th><th scope="col">Asked</th><th scope="col">Actions</th></tr></thead>
         <tbody>
          {list.requests.map(item => (
           <tr key={item.id}>
            <th scope="row">{item.email}</th>
            <td className="note">{item.note}</td>
            <td>{when(item.created_at)}</td>
            <td><div className="actions">
             <button className="primary" disabled={busy} onClick={() => act(() => addInvite({request_id: item.id}), `Invited ${item.email}.`)}>Invite</button>
             <button disabled={busy} onClick={() => act(() => dismissRequest(item.id), `Dismissed the request from ${item.email}.`)}>Dismiss</button>
            </div></td>
           </tr>
          ))}
         </tbody>
        </table>
       </div>
      )}
      <p style={{color: '#828d9d', fontSize: '12px'}}>Inviting or dismissing a request deletes it, with its note. One left unanswered is deleted after 90 days.</p>
     </section>

     <section aria-labelledby="invites-heading">
      <h2 id="invites-heading">Invite list ({list.invites.length})</h2>
      {list.invites.length === 0 ? <p style={{color: '#828d9d'}}>No invites yet.</p> : (
       <div className="invites-scroll">
        <table>
         <thead><tr><th scope="col">Email</th><th scope="col">Status</th><th scope="col">Invited</th><th scope="col">Actions</th></tr></thead>
         <tbody>
          {list.invites.map(item => (
           <tr key={item.id}>
            <th scope="row">{item.email}</th>
            <td>
             <span className={`invite-state ${item.status}`}>{item.status === 'used' ? 'Signed up' : 'Not used yet'}</span>
             {item.used_at ? <small>{when(item.used_at)}</small> : item.emailed_at && <small>Link emailed {when(item.emailed_at)}</small>}
             {!item.used_at && item.asked_again_at && <small className="asked-again">Asked again {when(item.asked_again_at)}: email a fresh link</small>}
            </td>
            <td>{when(item.created_at)}</td>
            <td>{item.status === 'unused' && <div className="actions">
             <button disabled={busy} onClick={() => act(() => emailInvite(item.id), `Emailed the sign-up link to ${item.email}.`)}>{item.emailed_at ? 'Email the link again' : 'Email sign-up link'}</button>
             <button disabled={busy} onClick={() => act(() => removeInvite(item.id), `Removed the invite for ${item.email}.`)}>Remove</button>
            </div>}</td>
           </tr>
          ))}
         </tbody>
        </table>
       </div>
      )}
     </section>
    </>
   )}
  </div>
 );
}
