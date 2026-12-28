import BusyButton from './BusyButton';
import type {CanonicalStructure, DevicePlatform, ExportIssue, WorkoutDeviceInfo} from '../types/types';
import React, {useEffect, useState} from 'react';
import {AlertTriangle, CheckCircle2, Download, Info, Link2, Pencil, Send} from 'lucide-react';
import {connectProvider, disconnectProvider, downloadWorkoutFile, getWorkoutDevice, sendWorkoutToProvider} from '../api/deviceExport';
import {isProvider, PROVIDERS, resendAdvice, type Provider} from './providers';
import WorkoutStepChart from './workout/WorkoutStepChart';

function Issues({issues, severity}: {issues: ExportIssue[]; severity: ExportIssue['severity']}) {
 const shown = issues.filter(i => i.severity === severity);
 if (!shown.length) return null;
 return (
  <ul style={{margin:'6px 0 0', paddingLeft:'18px', color: severity === 'blocking' ? '#ffb84d' : '#c7cedb', fontSize:'12px', lineHeight:1.5}}>
   {shown.map(issue => <li key={issue.code + issue.message}>{issue.message}</li>)}
  </ul>
 );
}

// "2026-12-12" -> "Sat 12 Dec", read as a calendar date (no timezone shift).
const calendarDay = (iso: string) =>
 new Date(iso + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'short', day: 'numeric', month: 'short'});

const buttonStyle = (ready: boolean): React.CSSProperties => ({
 background:'#1d2636', border:'1px solid #252e3e', color: ready ? '#9cff78' : '#8f9bad', padding:'10px 14px', borderRadius:'10px',
 fontWeight:600, cursor: ready ? 'pointer' : 'not-allowed', display:'flex', alignItems:'center', gap:'6px', fontSize:'13px',
});

// "Export to bike computer": status, the canonical step chart, and only the
// export paths the backend reports as supported (with exact reasons if not).
export default function BikeComputerPanel({workoutId, onEdit}: {workoutId: number; onEdit?: (structure: CanonicalStructure | null) => void}) {
 const [info, setInfo] = useState<WorkoutDeviceInfo | null>(null);
 const [error, setError] = useState('');
 const [message, setMessage] = useState('');
 const [busy, setBusy] = useState('');
 const [syncMessage, setSyncMessage] = useState<{provider: string; text: string; ok: boolean} | null>(null);

 useEffect(() => {
  setInfo(null); setError(''); setMessage('');
  getWorkoutDevice(workoutId).then(setInfo).catch(err => setError(err.message));
 }, [workoutId]);

 const reload = () => getWorkoutDevice(workoutId).then(setInfo).catch(err => setError(err.message));

 if (error) return <p role="alert" style={{color:'#ff9090', fontSize:'13px'}}>{error}</p>;
 if (!info) return <p role="status" style={{color:'#828d9d', fontSize:'13px'}}>Checking workout structure…</p>;
 if (info.status === 'not_applicable') return null;

 const download = async (format: string, label: string) => {
  setBusy(format); setMessage('');
  try {
   await downloadWorkoutFile(workoutId, format);
   setMessage(`${label.replace('Download ', '')} file downloaded to this computer. Downloading doesn’t send it to Garmin, Wahoo or any account.`);
  } catch (err) { setMessage(err.message); }
  finally { setBusy(''); }
 };

 const startConnect = async (provider: Provider) => {
  setBusy(provider); setMessage('');
  try { window.location.href = (await connectProvider(provider, window.location.pathname)).auth_url; }
  catch (err) { setMessage(err.message); setBusy(''); }
 };

 const sendTo = async (provider: Provider) => {
  setBusy(provider); setSyncMessage(null);
  try {
   await sendWorkoutToProvider(provider, workoutId);
   setSyncMessage({provider, ok: true, text: PROVIDERS[provider].sent});
  } catch (err) { setSyncMessage({provider, ok: false, text: err.message}); }
  await reload();
  setBusy('');
 };

 const disconnect = async (provider: Provider) => {
  if (!window.confirm(PROVIDERS[provider].confirmDisconnect)) return;
  setBusy(provider); setMessage('');
  try { await disconnectProvider(provider); setSyncMessage({provider, ok: true, text: `${PROVIDERS[provider].name} disconnected.`}); await reload(); }
  catch (err) { setMessage(err.message); }
  finally { setBusy(''); }
 };

 const syncButton = (platform: DevicePlatform) => {
  if (!isProvider(platform.key)) return null;
  const provider = platform.key, meta = PROVIDERS[provider];
  if (!platform.connected) {
   return (
    <button disabled={!!busy} onClick={() => startConnect(provider)} style={buttonStyle(true)}>
     <Link2 size={16}/> {busy === provider ? `Opening ${meta.name}…` : `Connect ${meta.name}`}
    </button>
   );
  }
  const note = syncMessage?.provider === provider ? syncMessage : null;
  return (
   <div style={{display:'flex', alignItems:'center', gap:'12px', flexWrap:'wrap'}}>
    <button disabled={!platform.ready || !!busy} onClick={() => sendTo(provider)} style={buttonStyle(platform.ready)}>
     <Send size={16}/> {busy === provider ? 'Sending…' : platform.sent ? `Send to ${meta.name} again` : platform.label}
    </button>
    <button type="button" disabled={!!busy} onClick={() => disconnect(provider)}
     style={{background:'transparent', border:'none', color:'#828d9d', fontSize:'12px', cursor:'pointer', textDecoration:'underline', padding:0}}>
     Disconnect {meta.name}
    </button>
    {platform.out_of_date ? (
     <p style={{flexBasis:'100%', color:'#ffb84d', fontSize:'12px', margin:0, display:'flex', alignItems:'center', gap:'4px'}}>
      <AlertTriangle size={14}/> {meta.outOfDate}
     </p>
    ) : platform.sent && platform.scheduled_date && (
     <p style={{flexBasis:'100%', color:'#9cff78', fontSize:'12px', margin:0, display:'flex', alignItems:'center', gap:'4px'}}>
      <CheckCircle2 size={14}/> {meta.scheduledFor} {calendarDay(platform.scheduled_date)}
     </p>
    )}
    {note && (
     <p role={note.ok ? 'status' : 'alert'} style={{flexBasis:'100%', color: note.ok ? '#c7cedb' : '#ff9090', fontSize:'12px', margin:0}}>
      {note.text}
     </p>
    )}
   </div>
  );
 };

 return (
  <section aria-label="Export to bike computer" style={{background:'#171e2c', border:'1px solid #252e3e', padding:'14px', borderRadius:'12px', marginBottom:'18px'}}>
   <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', gap:'10px', marginBottom:'10px'}}>
    <span style={{fontSize:'11px', color:'#828d9d', textTransform:'uppercase', fontWeight:700}}>Export to bike computer</span>
    {info.status === 'ready'
     ? <span style={{color:'#9cff78', fontSize:'12px', display:'flex', alignItems:'center', gap:'4px'}}><CheckCircle2 size={14}/> Bike Computer Ready</span>
     : <span style={{color:'#ffb84d', fontSize:'12px', display:'flex', alignItems:'center', gap:'4px'}}><AlertTriangle size={14}/> Needs Details</span>}
   </div>

   {info.workout && <WorkoutStepChart structure={info.workout} ftp={info.ftp}/>}
   {info.status === 'needs_details' && <Issues issues={info.issues} severity="blocking"/>}
   {onEdit && (
    <button type="button" onClick={() => onEdit(info.workout ? {version: 1, steps: info.workout.steps} : null)}
     style={{background:'transparent', border:'1px solid #252e3e', color:'#8ecbff', padding:'6px 12px', borderRadius:'8px', fontSize:'12px', cursor:'pointer', display:'flex', alignItems:'center', gap:'6px', marginTop:'10px'}}>
     <Pencil size={13}/> {info.status === 'ready' ? 'Edit steps' : 'Add workout structure'}
    </button>
   )}

   {info.platforms.map(platform => (
    <div key={platform.key} style={{marginTop:'12px'}}>
     {platform.kind === 'sync' ? syncButton(platform) : (
      <BusyButton disabled={!platform.ready || !!busy} aria-busy={busy === platform.key} onClick={() => download(platform.key, platform.label)} style={buttonStyle(platform.ready)}>
       <Download size={16}/> {platform.label}
      </BusyButton>
     )}
     {info.status === 'ready' && <Issues issues={platform.issues} severity="blocking"/>}
     <Issues issues={platform.issues} severity="warning"/>
     <p style={{color:'#828d9d', fontSize:'12px', margin:'6px 0 0', lineHeight:1.5}}>{platform.help}</p>
    </div>
   ))}

   {info.status === 'ready' && info.trainer_files.length > 0 && (
    <div style={{marginTop:'14px', borderTop:'1px solid #252e3e', paddingTop:'12px'}}>
     <span style={{fontSize:'11px', color:'#828d9d', textTransform:'uppercase', fontWeight:700}}>Smart trainer apps (Zwift, ERG mode)</span>
     <div style={{display:'flex', gap:'8px', marginTop:'8px', flexWrap:'wrap'}}>
      {info.trainer_files.map(file => (
       <BusyButton key={file.key} disabled={!file.ready || !!busy} aria-busy={busy === file.key} onClick={() => download(file.key, file.label)} style={buttonStyle(file.ready)}>
        <Download size={16}/> {file.label}
       </BusyButton>
      ))}
     </div>
     {info.trainer_files.map(file => (
      <React.Fragment key={file.key}>
       <Issues issues={file.issues} severity="blocking"/>
       <Issues issues={file.issues} severity="warning"/>
      </React.Fragment>
     ))}
    </div>
   )}

   {message && <p role="status" style={{color:'#c7cedb', fontSize:'12px', margin:'10px 0 0'}}>{message}</p>}

   {info.unavailable.map(({key, out_of_date}) => out_of_date && isProvider(key) && (
    <p key={key} role="status" style={{color:'#ffb84d', fontSize:'12px', margin:'10px 0 0', display:'flex', gap:'6px', lineHeight:1.5}}>
     <AlertTriangle size={14} style={{flexShrink:0, marginTop:'2px'}}/>
     The copy in your {PROVIDERS[key].name} account may not match this workout. {resendAdvice(key, '')}
    </p>
   ))}

   {info.unavailable.length > 0 && (
    <p style={{color:'#8f9bad', fontSize:'11px', margin:'10px 0 0', display:'flex', gap:'6px', lineHeight:1.5}}>
     <Info size={13} style={{flexShrink:0, marginTop:'2px'}}/>
     Sending directly to {info.unavailable.map(p => p.label.replace('Send to ', '')).join(' or ')} isn’t available yet; downloading a file never sends it to an account.
    </p>
   )}
  </section>
 );
}
