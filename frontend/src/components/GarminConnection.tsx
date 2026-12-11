import React, {useEffect, useState} from 'react';
import {Link2} from 'lucide-react';
import {connectGarmin, disconnectGarmin, getGarminStatus} from '../api/deviceExport';

const OUTCOME: Record<string, string> = {
 connected: 'Garmin connected. Open a workout in your calendar to send it to Garmin Connect.',
 cancelled: 'Garmin connection cancelled. You can try again.',
 linked_elsewhere: 'That Garmin account is already connected to another SurgeIQ Lab account.',
 error: 'Garmin connection failed. Please try again.',
};

// Connect or disconnect Garmin (Training API: sends workouts to Garmin Connect).
// Hidden when the server has no Garmin credentials.
export default function GarminConnection() {
 const [status, setStatus] = useState<{configured: boolean; connected: boolean; pending_removals: number} | null>(null);
 const [busy, setBusy] = useState(false);
 const [message, setMessage] = useState('');

 useEffect(() => {
  getGarminStatus().then(setStatus).catch(() => setStatus(null));
  const params = new URLSearchParams(window.location.search);
  const outcome = params.get('garmin');
  if (outcome) {
   setMessage(OUTCOME[outcome] || '');
   params.delete('garmin');
   const query = params.toString();
   window.history.replaceState({}, document.title, window.location.pathname + (query ? '?' + query : '') + window.location.hash);
  }
 }, []);

 if (!status?.configured) return null;

 const connect = async () => {
  setBusy(true); setMessage('');
  try { window.location.href = (await connectGarmin(window.location.pathname)).auth_url; }
  catch (err) { setMessage(err.message); setBusy(false); }
 };

 const disconnect = async () => {
  if (!window.confirm('Disconnect Garmin? Workouts already on your Garmin calendar stay there.')) return;
  setBusy(true); setMessage('');
  try { await disconnectGarmin(); setStatus({...status, connected: false}); setMessage('Garmin disconnected.'); }
  catch (err) { setMessage(err.message); }
  finally { setBusy(false); }
 };

 return (
  <div style={{marginTop:'16px', paddingTop:'14px', borderTop:'1px solid #252e3e'}}>
   <p style={{margin:'0 0 10px'}}>
    {status.connected
     ? 'Garmin is connected. Open a workout in your calendar and choose Send to Garmin Connect.'
     : 'Connect Garmin to send planned workouts to your watch or Edge.'}
   </p>
   {message && <p role="status" style={{color:'#9cff78', fontSize:'13px', margin:'0 0 10px'}}>{message}</p>}
   {status.connected && status.pending_removals > 0 && (
    <p role="status" style={{color:'#ffb84d', fontSize:'13px', margin:'0 0 10px'}}>
     {status.pending_removals === 1 ? '1 deleted workout is' : `${status.pending_removals} deleted workouts are`} still on your Garmin Connect calendar because Garmin couldn’t be reached. We’ll keep trying each time you open your dashboard.
    </p>
   )}
   {status.connected ? (
    <button onClick={disconnect} disabled={busy} style={{background:'transparent', color:'#ff6b6b', border:'1px solid #3b2228', padding:'8px 14px', borderRadius:'10px', fontSize:'13px', cursor:'pointer'}}>
     Disconnect Garmin
    </button>
   ) : (
    <button onClick={connect} disabled={busy} style={{background:'#007cc3', color:'#fff', border:'none', padding:'10px 16px', borderRadius:'10px', fontWeight:600, cursor:'pointer', display:'flex', alignItems:'center', gap:'6px'}}>
     <Link2 size={17}/> {busy ? 'Opening Garmin…' : 'Connect Garmin'}
    </button>
   )}
  </div>
 );
}
