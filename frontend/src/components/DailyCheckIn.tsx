import {formatDay} from '../utils/calendarDates';
import BusyButton from './BusyButton';
import React, {useEffect, useId, useState} from 'react';
import {ApiRequestError} from '../api';
import type {WeightUnit} from '../types/types';
import {displayWeight, MAX_WEIGHT_KG, MIN_WEIGHT_KG, scaleWeight, weightInKilograms} from '../utils/weight';
import {getCheckIns, saveCheckIn, type CheckIn, type CheckInStatus} from '../api/checkIns';

const STATUS_LABEL: Record<CheckInStatus, string> = {well: 'Well', sick: 'Sick', injured: 'Injured'};

type Draft = {resting_hr: string; hrv_ms: string; sleep_hours: string; soreness: string; weight: string; status: CheckInStatus; note: string};

const toDraft = (saved?: CheckIn, unit: WeightUnit = 'kg'): Draft => ({
 resting_hr: saved?.resting_hr?.toString() ?? '', hrv_ms: saved?.hrv_ms?.toString() ?? '',
 sleep_hours: saved?.sleep_hours?.toString() ?? '', soreness: saved?.soreness?.toString() ?? '',
 weight: saved?.weight_kg == null ? '' : String(scaleWeight(saved.weight_kg, unit)),
 status: saved?.status ?? 'well', note: saved?.note ?? '',
});
const number = (value: string) => value.trim() === '' ? null : Number(value);
// The saved check-in in words, so the rider can compare it with their own entries.
const describe = (entry: CheckIn, unit: WeightUnit) => [
 entry.resting_hr != null && `resting HR ${entry.resting_hr}`, entry.hrv_ms != null && `HRV ${entry.hrv_ms}`,
 entry.sleep_hours != null && `sleep ${entry.sleep_hours} h`, entry.soreness != null && `soreness ${entry.soreness}`,
 entry.weight_kg != null && `weight ${scaleWeight(entry.weight_kg, unit)} ${unit}`,
 STATUS_LABEL[entry.status].toLowerCase(), entry.note && `note "${entry.note}"`,
].filter(Boolean).join(', ');

// The limits the server accepts, in kg. In the field they are rounded outwards to its 0.1 steps, so a saved weight at a
// limit still fits in either unit, and what is sent is held to the limits.
const weightLimits = (unit: WeightUnit) => ({
 min: Math.floor(displayWeight(MIN_WEIGHT_KG, unit) * 10) / 10, max: Math.ceil(displayWeight(MAX_WEIGHT_KG, unit) * 10) / 10, step: 0.1,
});

const typedKilograms = (value: string, unit: WeightUnit) => value.trim() === '' ? null
 : Math.min(MAX_WEIGHT_KG, Math.max(MIN_WEIGHT_KG, Math.round(weightInKilograms(Number(value), unit) * 100) / 100));

// Today's check-in: the rider logs only what they track, and sees the last week beside it.
export default function DailyCheckIn() {
 const uid = useId();
 const [today, setToday] = useState('');
 const [unit, setUnit] = useState<WeightUnit>('kg');
 const [history, setHistory] = useState<CheckIn[]>([]);
 const [draft, setDraft] = useState<Draft>(toDraft());
 // The saved version the form is editing, sent back so a stale tab can't overwrite a newer save.
 const [version, setVersion] = useState<string | null>(null);
 // The form as last loaded or saved, to tell the rider's unsaved changes from loaded values.
 const [loaded, setLoaded] = useState<Draft>(toDraft());
 const [state, setState] = useState<'loading' | 'ready' | 'no-consent' | 'error'>('loading');
 const [message, setMessage] = useState('');
 const [saving, setSaving] = useState(false);

 useEffect(() => {
  let active = true;
  getCheckIns(7).then(data => {
   if (!active) return;
   setToday(data.today);
   const savedUnit = data.weight_unit ?? 'kg';
   setUnit(savedUnit);
   setHistory(data.check_ins);
   const saved = data.check_ins.find(entry => entry.date === data.today);
   setDraft(toDraft(saved, savedUnit));
   setLoaded(toDraft(saved, savedUnit));
   setVersion(saved?.updated_at ?? null);
   setState('ready');
  }).catch(error => {
   if (!active) return;
   setState(error instanceof ApiRequestError && error.status === 403 ? 'no-consent' : 'error');
   setMessage(error.message);
  });
  return () => { active = false; };
 }, []);

 const set = (field: keyof Draft) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
  setDraft(current => ({...current, [field]: event.target.value}));

 const submit = async (event: React.FormEvent) => {
  event.preventDefault();
  setSaving(true);
  // An untouched weight is sent as saved: the field rounds it, so converting it back could change it.
  const savedKilograms = history.find(entry => entry.date === today)?.weight_kg ?? null;
  setMessage('');
  try {
   const saved = await saveCheckIn(today, {
    resting_hr: number(draft.resting_hr), hrv_ms: number(draft.hrv_ms), sleep_hours: number(draft.sleep_hours),
    soreness: number(draft.soreness),
    weight_kg: draft.weight === loaded.weight ? savedKilograms : typedKilograms(draft.weight, unit),
    status: draft.status, note: draft.note.trim(), expected_updated_at: version,
    for_today: true,
   });
   setHistory(current => [saved, ...current.filter(entry => entry.date !== saved.date)]);
   setVersion(saved.updated_at);
   const fresh = toDraft(saved, unit);
   setLoaded(fresh);
   // Shown as saved ("150.0" becomes "150"), so it doesn't count as an unsaved change; anything typed meanwhile stays.
   setDraft(current => (Object.keys(fresh) as (keyof Draft)[]).reduce(
    (next, field) => current[field] === draft[field] ? {...next, [field]: fresh[field]} : next, current));
   setMessage('Check-in saved.');
  } catch (error) {
   if (error instanceof ApiRequestError && error.status === 409) {
    // Saved elsewhere meanwhile (another tab or device). The rider's entries stay in the form;
    // the saved one is described, and saving again replaces it knowingly.
    const latest = await getCheckIns(7).catch(() => null);
    if (!latest) {
     setMessage(`${error.message} The saved check-in could not be loaded. Try again.`);
     return;
    }
    if (latest.today !== today) {
     // The page stayed open past midnight: start the new day's form from what's saved for it.
     const saved = latest.check_ins.find(entry => entry.date === latest.today);
     setToday(latest.today);
     setHistory(latest.check_ins);
     setVersion(saved?.updated_at ?? null);
     setLoaded(toDraft(saved, unit));
     // The new day starts from what's saved for it; only fields the rider changed carry over.
     const edited = (Object.keys(draft) as (keyof Draft)[]).filter(field => draft[field] !== loaded[field]);
     const fresh = toDraft(saved, unit);
     setDraft(edited.reduce((next, field) => ({...next, [field]: draft[field]}), fresh));
     setMessage(edited.length
      ? `It's now ${latest.today}. The fields you changed are kept for today${saved ? ` (already saved: ${describe(saved, unit)})` : ''}; save to log them.`
      : `It's now ${latest.today}. The form is ready for today's check-in.`);
     return;
    }
    const saved = latest.check_ins.find(entry => entry.date === today);
    setHistory(latest.check_ins);
    setVersion(saved?.updated_at ?? null);
    setLoaded(toDraft(saved, unit));
    setMessage(saved
     ? `This check-in was changed somewhere else. Saved: ${describe(saved, unit)}. Your entries are kept; save again to replace it.`
     : 'This check-in was deleted somewhere else. Your entries are kept; save again to log them.');
    return;
   }
   setMessage(error instanceof Error ? error.message : 'The check-in could not be saved.');
  } finally {
   setSaving(false);
  }
 };

 const field = (name: keyof Draft, label: string, props: React.InputHTMLAttributes<HTMLInputElement>) => (
  <label htmlFor={`${uid}-${name}`} className="check-in-field">{label}
   <input id={`${uid}-${name}`} type="number" inputMode="decimal" value={draft[name]} onChange={set(name)} {...props}/>
  </label>
 );

 return (
  <section className="check-in" aria-labelledby={`${uid}-title`}>
   <h2 id={`${uid}-title`}>Daily check-in</h2>
   {state === 'loading' && <p>Loading check-in…</p>}
   {state === 'no-consent' && <p>Turn on consent for training and heart-rate data in <a href="/profile">My profile</a> to log how you feel each day.</p>}
   {state === 'error' && <p>{message}</p>}
   {state === 'ready' && (
    <form onSubmit={submit}>
     <p>Log what you track. Every field is optional.</p>
     <div className="check-in-grid">
      {field('resting_hr', 'Resting heart rate (bpm)', {min: 25, max: 120, step: 1})}
      {field('hrv_ms', 'HRV (ms)', {min: 5, max: 300, step: 1})}
      {field('sleep_hours', 'Sleep (hours)', {min: 0, max: 16, step: 0.1})}
      <label htmlFor={`${uid}-soreness`} className="check-in-field">Soreness
       <select id={`${uid}-soreness`} value={draft.soreness} onChange={set('soreness')}>
        <option value="">Not logged</option>
        <option value="1">1 · None</option>
        <option value="2">2 · Mild</option>
        <option value="3">3 · Moderate</option>
        <option value="4">4 · Sore</option>
        <option value="5">5 · Very sore</option>
       </select>
      </label>
      {field('weight', `Weight (${unit})`, {...weightLimits(unit), 'aria-describedby': `${uid}-weight-note`})}
      <label htmlFor={`${uid}-status`} className="check-in-field">How are you?
       <select id={`${uid}-status`} value={draft.status} onChange={set('status')}>
        {(Object.keys(STATUS_LABEL) as CheckInStatus[]).map(status => <option key={status} value={status}>{STATUS_LABEL[status]}</option>)}
       </select>
      </label>
     </div>
     <p id={`${uid}-weight-note`} className="check-in-note">Weight is charted beside your recovery in <a href="/lab">Lab</a>. It doesn’t change the weight in <a href="/profile">My profile</a>, which the rest of the app uses. A coach you work with can see it, like the rest of your check-in.</p>
     <label htmlFor={`${uid}-note`} className="check-in-field">Note (optional)
      <input id={`${uid}-note`} type="text" maxLength={500} value={draft.note} onChange={set('note')}/>
     </label>
     <div className="check-in-actions">
      <BusyButton type="submit" aria-busy={saving} disabled={saving}>Save check-in</BusyButton>
      <span aria-live="polite">{message}</span>
     </div>
     {history.length > 0 && (
      <table className="check-in-history">
       <caption>Last 7 days</caption>
       <thead><tr><th scope="col">Day</th><th scope="col">Resting HR</th><th scope="col">HRV</th><th scope="col">Sleep</th><th scope="col">Soreness</th><th scope="col">Weight ({unit})</th><th scope="col">Status</th></tr></thead>
       <tbody>
        {history.map(entry => (
         <tr key={entry.date}>
          <th scope="row">{formatDay(entry.date)}</th>
          <td>{entry.resting_hr ?? '—'}</td>
          <td>{entry.hrv_ms ?? '—'}</td>
          <td>{entry.sleep_hours ?? '—'}</td>
          <td>{entry.soreness ?? '—'}</td>
          <td>{entry.weight_kg == null ? '—' : scaleWeight(entry.weight_kg, unit)}</td>
          <td>{STATUS_LABEL[entry.status]}</td>
         </tr>
        ))}
       </tbody>
      </table>
     )}
    </form>
   )}
  </section>
 );
}
