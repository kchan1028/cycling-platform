import BusyButton from './BusyButton';
import React, {useId, useState} from 'react';
import {getAthleteProfile, saveAthleteProfile, type AthleteProfile} from '../api/coach';

const FIELDS: {key: keyof Omit<AthleteProfile, 'updated_at'>; label: string; hint: string; max: number; rows: number}[] = [
 {key: 'goals', label: 'Goals', hint: 'What this season is for, e.g. a podium at the state crit.', max: 1000, rows: 2},
 {key: 'limiters', label: 'Limiters', hint: 'What holds them back, e.g. sprint or sustained climbing.', max: 500, rows: 2},
 {key: 'injury_history', label: 'Injury history', hint: 'Past injuries that shape the plan.', max: 2000, rows: 2},
 {key: 'notes', label: 'Private notes', hint: 'Anything else worth remembering.', max: 4000, rows: 3},
];

// The coach's private profile of an athlete, beside their week: goals and limiters
// at a glance, and a form for all four fields. The athlete never sees any of it.
export default function AthleteProfilePanel({athleteId, athleteName, initial, onSaved, suggestedLimiters = ''}: {
 athleteId: number; athleteName: string; initial: AthleteProfile; onSaved?: (profile: AthleteProfile) => void;
 // A line from the athlete's power profile the coach can add to Limiters while editing.
 suggestedLimiters?: string;
}) {
 const id = useId();
 const [profile, setProfile] = useState(initial);
 const [draft, setDraft] = useState(initial);
 const [editing, setEditing] = useState(false);
 const [saving, setSaving] = useState(false);
 const [error, setError] = useState('');
 // After a 409: the version another window saved, shown beside the coach's own edits.
 const [newer, setNewer] = useState<AthleteProfile | null>(null);
 const [conflicts, setConflicts] = useState<string[]>([]);

 const save = async (event: React.FormEvent) => {
  event.preventDefault();
  setSaving(true); setError('');
  try {
   const saved = await saveAthleteProfile(athleteId, draft, profile.updated_at);
   setProfile(saved); setDraft(saved); setNewer(null); setConflicts([]); setEditing(false); onSaved?.(saved);
  } catch (err) {
   if (err.status !== 409) { setError(err.message); return; }
   try {
    // Rebase the coach's edits onto the newer version: a field only the other window
    // changed takes its value, a field only this coach changed keeps theirs, and a field
    // both changed keeps this coach's text and is named so they can compare.
    const latest = await getAthleteProfile(athleteId);
    const both = FIELDS.filter(({key}) => draft[key] !== profile[key] && latest[key] !== profile[key] && draft[key] !== latest[key]);
    setDraft(previous => ({...previous, ...Object.fromEntries(FIELDS.map(({key}) =>
     [key, previous[key] === profile[key] ? latest[key] : previous[key]]))}));
    setProfile(latest);
    setNewer(both.length ? latest : null);
    setConflicts(both.map(({key}) => key));
    setError(both.length
     ? `This profile was saved in another window. ${both.map(f => f.label).join(', ')} changed there too: its version is below. Save again to keep yours.`
     : 'This profile was saved in another window. Its changes are now in the form with yours; save again to keep both.');
   } catch (again) { setError(again.message); }
  } finally { setSaving(false); }
 };

 const glance = [['Goals', profile.goals], ['Limiters', profile.limiters]].filter(([, value]) => value);
 return <section aria-labelledby={`${id}-title`}
  style={{marginTop:'20px', background:'#121823', border:'1px solid #252e3e', borderRadius:'14px', padding:'16px 18px'}}>
  <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', gap:'10px', flexWrap:'wrap'}}>
   <h2 id={`${id}-title`} style={{margin:0, fontSize:'17px'}}>Athlete profile</h2>
   {!editing && <button type="button" className="outline" onClick={() => { setDraft(profile); setEditing(true); }}>
    {glance.length || profile.injury_history || profile.notes ? 'Edit profile' : 'Add profile'}
   </button>}
  </div>
  <p style={{margin:'4px 0 0', color:'#828d9d', fontSize:'13px'}}>Private to you. {athleteName} can't see it.</p>
  {!editing && (glance.length ? <dl style={{margin:'10px 0 0', display:'grid', gap:'6px'}}>
   {glance.map(([label, value]) => <div key={label}><dt style={{color:'#828d9d', fontSize:'12px'}}>{label}</dt>
    <dd style={{margin:0, whiteSpace:'pre-wrap', overflowWrap:'anywhere'}}>{value}</dd></div>)}
  </dl> : <p style={{margin:'10px 0 0', color:'#bdc8d7'}}>No goals or limiters yet. Add them so every plan you write starts from them.</p>)}
  {editing && <form onSubmit={save} style={{display:'grid', gap:'12px', marginTop:'12px'}}>
   {FIELDS.map(field => <React.Fragment key={field.key}><label htmlFor={`${id}-${field.key}`} style={{display:'grid', gap:'4px', fontSize:'13px'}}>
    <span>{field.label}</span>
    <textarea id={`${id}-${field.key}`} rows={field.rows} maxLength={field.max} value={draft[field.key]}
     readOnly={saving}   // nothing typed during a save can be lost when it closes the form
     aria-describedby={`${id}-${field.key}-hint`}
     onChange={e => setDraft(previous => ({...previous, [field.key]: e.target.value}))}
     style={{width:'100%', boxSizing:'border-box', background:'#0c1017', color:'#f5f7fb', border:'1px solid #43516a', borderRadius:'8px', padding:'8px', font:'inherit'}}/>
    <small id={`${id}-${field.key}-hint`} style={{color:'#828d9d'}}>{field.hint}</small>
   </label>
    {field.key === 'limiters' && suggestedLimiters && !draft.limiters.includes(suggestedLimiters) &&
     <button type="button" className="outline" disabled={saving || (draft.limiters ? draft.limiters.length + 1 : 0) + suggestedLimiters.length > field.max}
      style={{justifySelf:'start'}}
      onClick={() => setDraft(previous => ({...previous, limiters: previous.limiters ? `${previous.limiters}\n${suggestedLimiters}` : suggestedLimiters}))}>
      Add from power profile
     </button>}
   </React.Fragment>)}
   {error && <p role="alert" style={{color:'#ff9090', margin:0}}>{error}</p>}
   {newer && <dl aria-label="Saved in another window" style={{margin:0, display:'grid', gap:'6px', padding:'10px', border:'1px solid #43516a', borderRadius:'8px'}}>
    {FIELDS.filter(field => conflicts.includes(field.key)).map(field => <div key={field.key}><dt style={{color:'#828d9d', fontSize:'12px'}}>{field.label}</dt>
     <dd style={{margin:0, whiteSpace:'pre-wrap', overflowWrap:'anywhere'}}>{newer[field.key] || '—'}</dd></div>)}
   </dl>}
   <div style={{display:'flex', gap:'8px', flexWrap:'wrap'}}>
    <BusyButton type="submit" aria-busy={saving} disabled={saving}>Save profile</BusyButton>
    <button type="button" className="outline" disabled={saving} onClick={() => { setEditing(false); setError(''); setNewer(null); setConflicts([]); }}>Cancel</button>
   </div>
  </form>}
 </section>;
}
