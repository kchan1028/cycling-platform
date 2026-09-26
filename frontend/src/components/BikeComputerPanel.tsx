import type {CanonicalStructure, ExportIssue, WorkoutDeviceInfo} from '../types/types';
import React, {useEffect, useState} from 'react';
import {AlertTriangle, CheckCircle2, Download, Info, Pencil} from 'lucide-react';
import {downloadWorkoutFile, getWorkoutDevice} from '../api/deviceExport';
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

const buttonStyle = (ready: boolean): React.CSSProperties => ({
 background:'#1d2636', border:'1px solid #252e3e', color: ready ? '#9cff78' : '#5f6b7c', padding:'10px 14px', borderRadius:'10px',
 fontWeight:600, cursor: ready ? 'pointer' : 'not-allowed', display:'flex', alignItems:'center', gap:'6px', fontSize:'13px',
});

// "Export to bike computer": status, the canonical step chart, and only the
// export paths the backend reports as supported (with exact reasons if not).
export default function BikeComputerPanel({workoutId, onEdit}: {workoutId: number; onEdit?: (structure: CanonicalStructure | null) => void}) {
 const [info, setInfo] = useState<WorkoutDeviceInfo | null>(null);
 const [error, setError] = useState('');
 const [message, setMessage] = useState('');
 const [busy, setBusy] = useState('');

 useEffect(() => {
  setInfo(null); setError(''); setMessage('');
  getWorkoutDevice(workoutId).then(setInfo).catch(err => setError(err.message));
 }, [workoutId]);

 if (error) return <p role="alert" style={{color:'#ff9090', fontSize:'13px'}}>{error}</p>;
 if (!info) return <p role="status" style={{color:'#828d9d', fontSize:'13px'}}>Checking workout structure…</p>;
 if (info.status === 'not_applicable') return null;

 const download = async (format: string, label: string) => {
  setBusy(format); setMessage('');
  try {
   await downloadWorkoutFile(workoutId, format);
   setMessage(`${label.replace('Download ', '')} file downloaded to this computer. It has not been sent to Garmin, Wahoo or any account.`);
  } catch (err) { setMessage(err.message); }
  finally { setBusy(''); }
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
     <button disabled={!platform.ready || !!busy} onClick={() => download(platform.key, platform.label)} style={buttonStyle(platform.ready)}>
      <Download size={16}/> {busy === platform.key ? 'Generating…' : platform.label}
     </button>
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
       <button key={file.key} disabled={!file.ready || !!busy} onClick={() => download(file.key, file.label)} style={buttonStyle(file.ready)}>
        <Download size={16}/> {busy === file.key ? 'Generating…' : file.label}
       </button>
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

   {info.unavailable.length > 0 && (
    <p style={{color:'#5f6b7c', fontSize:'11px', margin:'10px 0 0', display:'flex', gap:'6px', lineHeight:1.5}}>
     <Info size={13} style={{flexShrink:0, marginTop:'2px'}}/>
     Sending directly to Garmin Connect or Wahoo isn’t available yet; downloading a file never sends it to an account.
    </p>
   )}
  </section>
 );
}
