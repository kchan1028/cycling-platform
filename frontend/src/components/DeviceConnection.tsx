import BusyButton from './BusyButton';
import React, {useEffect, useState} from 'react';
import {Link2} from 'lucide-react';
import {DEVICE_CONNECTION_CHANGED, connectProvider, disconnectProvider, getProviderStatus, importWahooRides} from '../api/deviceExport';
import {OFFERED, PROVIDERS, type Provider} from './providers';

const outcomeText = (name: string): Record<string, string> => ({
 connected: `${name} connected. Open a workout in your calendar to send it to ${name}.`,
 cancelled: `${name} connection cancelled. You can try again.`,
 linked_elsewhere: `That ${name} account is already connected to another SurgeIQ Lab account.`,
 error: `${name} connection failed. Please try again.`,
});

// Connect or disconnect a service workouts can be sent to (Garmin Connect, Wahoo).
// Offered when the server has credentials for it and this build has it on. Otherwise hidden, except that a rider who is
// still connected can disconnect.
export default function DeviceConnection({provider, onActivitiesChange, showRideImport = false}: {
 provider: Provider;
 onActivitiesChange?: () => void;
 showRideImport?: boolean;
}) {
 const meta = PROVIDERS[provider];
 const canImportRides = provider === 'wahoo' && showRideImport;
 const [status, setStatus] = useState<{configured: boolean; connected: boolean; pending_removals?: number} | null>(null);
 const [busy, setBusy] = useState(false);
 const [importing, setImporting] = useState(false);
 const [action, setAction] = useState('');     // what the last button did
 const [outcome, setOutcome] = useState('');   // what the provider's sign-in page came back with

 useEffect(() => {
  getProviderStatus(provider).then(setStatus).catch(() => setStatus(null));
  // The OAuth callback returns here with ?<provider>=<outcome>.
  const params = new URLSearchParams(window.location.search);
  const result = params.get(provider);
  if (result) {
   setOutcome(canImportRides && result === 'connected' ? 'Wahoo connected. You can now import recent rides.' : outcomeText(meta.name)[result] || '');
   params.delete(provider);
   const query = params.toString();
   window.history.replaceState({}, document.title, window.location.pathname + (query ? '?' + query : '') + window.location.hash);
  }
 }, [provider, canImportRides, meta.name]);

 const offered = Boolean(status?.configured) && OFFERED[provider];
 // Connection outcomes tell the rider to send or try again, so they are only for a service that is offered.
 const message = action || (offered ? outcome : '');
 const setMessage = (text: string) => { setOutcome(''); setAction(text); };
 if (!status || (!offered && !status.connected && !message)) return null;
 const pending = status.pending_removals || 0;

 const connect = async () => {
  setBusy(true); setMessage('');
  try { window.location.href = (await connectProvider(provider, window.location.pathname)).auth_url; }
  catch (err) { setMessage(err.message); setBusy(false); }
 };

 const disconnect = async () => {
  if (!window.confirm(meta.confirmDisconnect)) return;
  setBusy(true); setMessage('');
  try {
   await disconnectProvider(provider);
   setStatus({...status, connected: false});
   window.dispatchEvent(new Event(DEVICE_CONNECTION_CHANGED));
   setMessage(`${meta.name} disconnected.`);
   onActivitiesChange?.();
  }
  catch (err) { setMessage(err.message); }
  finally { setBusy(false); }
 };

 const importRides = async () => {
  setImporting(true);
  setMessage('');
  try {
   const result = await importWahooRides();
   onActivitiesChange?.();
   const imported = result.imported ? `Imported ${result.imported} Wahoo ${result.imported === 1 ? 'ride' : 'rides'}.` : 'No new Wahoo rides.';
   setMessage(result.duplicates ? `${imported} Skipped ${result.duplicates} already in your log.` : imported);
  } catch (err) {
   setMessage(err.message);
   getProviderStatus(provider).then(setStatus).catch(() => {});
  } finally {
   setImporting(false);
  }
 };

 return (
  <div style={{marginTop:'16px', paddingTop:'14px', borderTop:'1px solid #252e3e'}}>
   {!offered && status.connected && <p style={{margin:'0 0 10px'}}>{meta.name} isn’t available at the moment. You can still disconnect your account.</p>}
   {offered && <p style={{margin:'0 0 10px'}}>{canImportRides ? 'Import recent completed rides from Wahoo.' : status.connected ? meta.connectedNote : meta.pitch}</p>}
   {message && <p role="status" style={{color:'#9cff78', fontSize:'13px', margin:'0 0 10px'}}>{message}</p>}
   {status.connected && pending > 0 && (
    <p role="status" style={{color:'#ffb84d', fontSize:'13px', margin:'0 0 10px'}}>
     {pending === 1 ? '1 deleted workout is' : `${pending} deleted workouts are`} still in your {meta.name} account because {meta.name} couldn’t be reached. We’ll keep trying each time you open your dashboard.
    </p>
   )}
   {status.connected && offered && canImportRides && (
    <div style={{display:'flex', flexWrap:'wrap', gap:'8px', marginBottom:'8px'}}>
     <BusyButton type="button" onClick={importRides} aria-busy={importing} disabled={busy || importing}>
      Import Wahoo rides
     </BusyButton>
     <button type="button" className="outline" onClick={connect} disabled={busy || importing}>Reconnect Wahoo</button>
    </div>
   )}
   {status.connected ? (
    <button onClick={disconnect} disabled={busy || importing} style={{background:'transparent', color:'#ff6b6b', border:'1px solid #3b2228', padding:'8px 14px', borderRadius:'10px', fontSize:'13px', cursor:'pointer'}}>
     Disconnect {meta.name}
    </button>
   ) : offered && (
    <button onClick={connect} disabled={busy} style={{background:meta.color, color:'#fff', border:'none', padding:'10px 16px', borderRadius:'10px', fontWeight:600, cursor:'pointer', display:'flex', alignItems:'center', gap:'6px'}}>
     <Link2 size={17}/> {busy ? `Opening ${meta.name}…` : `Connect ${meta.name}`}
    </button>
   )}
  </div>
 );
}
