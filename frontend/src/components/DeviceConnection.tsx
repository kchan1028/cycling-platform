import React, {useEffect, useState} from 'react';
import {Link2} from 'lucide-react';
import {connectProvider, disconnectProvider, getProviderStatus} from '../api/deviceExport';
import {PROVIDERS, type Provider} from './providers';

const outcomeText = (name: string): Record<string, string> => ({
 connected: `${name} connected. Open a workout in your calendar to send it to ${name}.`,
 cancelled: `${name} connection cancelled. You can try again.`,
 linked_elsewhere: `That ${name} account is already connected to another SurgeIQ Lab account.`,
 error: `${name} connection failed. Please try again.`,
});

// Connect or disconnect a service workouts can be sent to (Garmin Connect, Wahoo).
// Hidden when the server has no credentials for it.
export default function DeviceConnection({provider}: {provider: Provider}) {
 const meta = PROVIDERS[provider];
 const [status, setStatus] = useState<{configured: boolean; connected: boolean; pending_removals?: number} | null>(null);
 const [busy, setBusy] = useState(false);
 const [message, setMessage] = useState('');

 useEffect(() => {
  getProviderStatus(provider).then(setStatus).catch(() => setStatus(null));
  // The OAuth callback returns here with ?<provider>=<outcome>.
  const params = new URLSearchParams(window.location.search);
  const outcome = params.get(provider);
  if (outcome) {
   setMessage(outcomeText(meta.name)[outcome] || '');
   params.delete(provider);
   const query = params.toString();
   window.history.replaceState({}, document.title, window.location.pathname + (query ? '?' + query : '') + window.location.hash);
  }
 }, [provider]);

 if (!status?.configured) return null;
 const pending = status.pending_removals || 0;

 const connect = async () => {
  setBusy(true); setMessage('');
  try { window.location.href = (await connectProvider(provider, window.location.pathname)).auth_url; }
  catch (err) { setMessage(err.message); setBusy(false); }
 };

 const disconnect = async () => {
  if (!window.confirm(meta.confirmDisconnect)) return;
  setBusy(true); setMessage('');
  try { await disconnectProvider(provider); setStatus({...status, connected: false}); setMessage(`${meta.name} disconnected.`); }
  catch (err) { setMessage(err.message); }
  finally { setBusy(false); }
 };

 return (
  <div style={{marginTop:'16px', paddingTop:'14px', borderTop:'1px solid #252e3e'}}>
   <p style={{margin:'0 0 10px'}}>{status.connected ? meta.connectedNote : meta.pitch}</p>
   {message && <p role="status" style={{color:'#9cff78', fontSize:'13px', margin:'0 0 10px'}}>{message}</p>}
   {status.connected && pending > 0 && (
    <p role="status" style={{color:'#ffb84d', fontSize:'13px', margin:'0 0 10px'}}>
     {pending === 1 ? '1 deleted workout is' : `${pending} deleted workouts are`} still in your {meta.name} account because {meta.name} couldn’t be reached. We’ll keep trying each time you open your dashboard.
    </p>
   )}
   {status.connected ? (
    <button onClick={disconnect} disabled={busy} style={{background:'transparent', color:'#ff6b6b', border:'1px solid #3b2228', padding:'8px 14px', borderRadius:'10px', fontSize:'13px', cursor:'pointer'}}>
     Disconnect {meta.name}
    </button>
   ) : (
    <button onClick={connect} disabled={busy} style={{background:meta.color, color:'#fff', border:'none', padding:'10px 16px', borderRadius:'10px', fontWeight:600, cursor:'pointer', display:'flex', alignItems:'center', gap:'6px'}}>
     <Link2 size={17}/> {busy ? `Opening ${meta.name}…` : `Connect ${meta.name}`}
    </button>
   )}
  </div>
 );
}
