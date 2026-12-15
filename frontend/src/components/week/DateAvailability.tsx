import React, {useEffect, useRef, useState} from 'react';
import {addDateException, getAvailability, removeDateException, type Availability, type NewDateException} from '../../api/availability';
import {availabilityLabel, conflictText} from '../../utils/dateAvailability';
import {formatMinutes, shortDate} from './weekFormat';

const range = (start: string, end: string) => (start === end ? shortDate(start) : `${shortDate(start)} – ${shortDate(end)}`);

// The rider's date exceptions and the planned workouts they clash with. Without onRemove it's read only (a coach's view).
export function AvailabilityList({availability, onRemove, busy}: {availability: Availability; onRemove?: (id: string) => void; busy?: boolean}) {
 const {exceptions, conflicts} = availability;
 return (<>
  {conflicts.length > 0 && (
   <div className="wk-availability-review" role="status">
    <strong>Needs review</strong>
    <ul>
     {conflicts.map(c => (
      <li key={c.workout_id}>
       {c.title}, {shortDate(c.date)} ({formatMinutes(c.minutes)}): {conflictText(c)}
       {' '}{c.generated ? 'Swap or move it from the session, or rebuild the week.' : 'Change it in Calendar.'}
      </li>
     ))}
    </ul>
   </div>
  )}
  {exceptions.length === 0
   ? <p className="wk-hint">No dates set.</p>
   : <ul className="wk-availability-list">
     {exceptions.map(e => (
      <li key={e.id}>
       <span><strong>{range(e.start, e.end)}</strong> · {availabilityLabel(e)}</span>
       {onRemove && <button type="button" className="outline" disabled={busy} aria-label={`Remove ${range(e.start, e.end)}`}
        onClick={() => onRemove(e.id)}>Remove</button>}
      </li>
     ))}
    </ul>}
 </>);
}

const EMPTY = {start: '', end: '', limited: false, hours: '1', note: ''};

// Dates the rider can't ride or has less time on. They win over the weekday settings when a week is
// generated and in swaps; onChanged lets the page reload what they affect. `refresh` changes whenever the
// week does (a swap, a move, a rebuild), so the workouts that need review are worked out again.
export default function DateAvailability({onChanged, refresh}: {onChanged?: () => void; refresh?: unknown}) {
 const [data, setData] = useState<Availability | null>(null);
 const [form, setForm] = useState(EMPTY);
 const [error, setError] = useState('');   // a save that failed
 const [loadError, setLoadError] = useState('');
 const [busy, setBusy] = useState(false);
 // Every load and save takes the next number; only the latest one's reply is shown, so an older read
 // finishing late can't replace what a save returned.
 const latest = useRef(0);

 const load = () => {
  const mine = ++latest.current;
  getAvailability().then(r => { if (latest.current === mine) { setData(r); setLoadError(''); } })
   .catch(err => { if (latest.current === mine) setLoadError(`Couldn’t load your dates: ${err.message}`); });
  return mine;
 };

 useEffect(() => {
  const mine = load();
  return () => { if (latest.current === mine) latest.current++; };
 }, [refresh]);

 const save = async (action: () => Promise<Availability>, after?: () => void) => {
  const mine = ++latest.current;
  setBusy(true); setError('');
  try {
   const result = await action();
   if (latest.current === mine) setData(result);
   after?.();
   onChanged?.();
  } catch (err) {
   // The save may have cut off a read that was under way: read the list again so it isn't left empty or stale.
   if (latest.current === mine) load();
   setError(err.message);
  }
  finally { setBusy(false); }
 };

 const add = (event: React.FormEvent) => {
  event.preventDefault();
  const exception: NewDateException = {start: form.start, end: form.end || form.start,
   hours: form.limited ? Number(form.hours) : null, note: form.note.trim()};
  save(() => addDateException(exception), () => setForm(EMPTY));
 };

 return (
  <section className="wk-box wk-availability" aria-label="Dates you can’t ride">
   <h2>Dates you can’t ride</h2>
   <p className="wk-hint">Travel, work or time off. These dates come before your usual days when a week is generated or a session is swapped.</p>
   {data ? <AvailabilityList availability={data} busy={busy} onRemove={id => save(() => removeDateException(id))}/>
    : !loadError && <p className="wk-hint">Loading…</p>}
   {/* A failed read isn't urgent (the rest of the week still works): shown quietly, unlike a failed save. */}
   {loadError && <p role="status" className="wk-hint">{loadError}</p>}
   {/* Locked while saving, so a reply can't wipe edits made after the form was sent. */}
   <form className="wk-availability-form" onSubmit={add}>
    <fieldset className="wk-availability-fields" disabled={busy}>
    <label className="wk-field">From
     <input type="date" required value={form.start} onChange={e => setForm(f => ({...f, start: e.target.value}))}/>
    </label>
    <label className="wk-field">To
     <input type="date" min={form.start || undefined} value={form.end} onChange={e => setForm(f => ({...f, end: e.target.value}))}/>
    </label>
    <fieldset>
     <legend className="sr-only">Time on those dates</legend>
     <label className="wk-choice"><input type="radio" name="availability-kind" checked={!form.limited}
      onChange={() => setForm(f => ({...f, limited: false}))}/> No riding</label>
     <label className="wk-choice"><input type="radio" name="availability-kind" checked={form.limited}
      onChange={() => setForm(f => ({...f, limited: true}))}/> Up to
      <input type="number" aria-label="Hours each day" min={0.5} max={12} step={0.5} value={form.hours} disabled={!form.limited}
       required={form.limited} onChange={e => setForm(f => ({...f, hours: e.target.value}))}/> h a day</label>
    </fieldset>
    <label className="wk-field">Note (optional)
     <input type="text" maxLength={120} value={form.note} placeholder="Work trip" onChange={e => setForm(f => ({...f, note: e.target.value}))}/>
    </label>
    <button type="submit" disabled={busy || !form.start}>{busy ? 'Saving…' : 'Add dates'}</button>
    </fieldset>
   </form>
   {error && <p role="alert" className="wk-warn">{error}</p>}
  </section>
 );
}
