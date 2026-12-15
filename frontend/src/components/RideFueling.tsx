import BusyButton from './BusyButton';
import React, {useState} from 'react';
import {saveRideCarbs} from '../api/rideAnalysis';
import type {RideFueling as Fueling} from '../types/types';
import {fuelingVersusPlan} from '../utils/rideFueling';
import './sessionFeel.css';

// Carbohydrate the rider took on a long ride, beside the planned target. The rider
// logs it; a coach reads it. An empty entry is "not logged", kept apart from 0 g.
export default function RideFueling({rideId, fueling, coachView}: {
 rideId: string; fueling: Fueling | null | undefined; coachView: boolean;
}) {
 const [saved, setSaved] = useState(fueling ?? null);
 const [draft, setDraft] = useState(fueling?.carbs_g?.toString() ?? '');
 const [saving, setSaving] = useState(false);
 const [status, setStatus] = useState('');
 if (!saved) {
  // A cleared entry on a ride that no longer takes a log: confirm it and drop the form.
  return status ? <section className="ride-analysis-panel session-feel" aria-labelledby="ride-page-fueling">
   <h2 id="ride-page-fueling">Fueling</h2>
   <p aria-live="polite">{status}</p>
  </section> : null;
 }
 // A coach sees the panel when there's anything to read: a target, a logged intake or a burn estimate.
 if (coachView && saved.carbs_g === null && !saved.target && !saved.burned) return null;

 const comparison = fuelingVersusPlan(saved);
 const summary = (
  <dl className="ride-fueling-summary">
   <div>
    <dt>Planned</dt>
    <dd>{saved.target ? `${saved.target.per_hour} g an hour, about ${saved.target.total} g` : 'No planned target'}</dd>
   </div>
   <div>
    <dt>Taken</dt>
    <dd>{saved.carbs_g === null ? 'Not logged'
     : saved.per_hour === null ? `${saved.carbs_g} g` : `${saved.carbs_g} g, ${saved.per_hour} g an hour`}</dd>
   </div>
   {comparison && <div><dt>Against the plan</dt><dd>{comparison}</dd></div>}
   {saved.burned && <div>
    <dt>Burned (estimate)</dt>
    <dd>About {saved.burned.grams} g, {saved.burned.per_hour} g an hour{saved.burned.g_per_kg !== null ? ` (${saved.burned.g_per_kg} g per kg of the ${saved.burned.weight_kg} kg you weighed that day)` : ''}.
     <small className="ride-fueling-note"> Estimated from your power: the work done, at a typical 23.5% efficiency,
      {saved.burned.intensity !== null
       ? ` and ${Math.round(saved.burned.intensity * 100)}% of your FTP that day, which sets how much of the energy came from carbohydrate.`
       : ' with a moderate ride’s share from carbohydrate, as there’s no FTP for that day.'}</small></dd>
   </div>}
  </dl>
 );

 if (coachView) {
  return (
   <section className="ride-analysis-panel session-feel" aria-labelledby="ride-page-fueling">
    <h2 id="ride-page-fueling">Fueling</h2>
    {summary}
   </section>
  );
 }

 const grams = draft.trim() === '' ? null : Number(draft);
 const valid = grams === null || (Number.isInteger(grams) && grams >= 0 && grams <= 2000);
 const changed = grams !== saved.carbs_g;

 const save = async (event: React.FormEvent) => {
  event.preventDefault();
  if (!valid) return;
  setSaving(true); setStatus('');
  try {
   const result = await saveRideCarbs(rideId, grams);
   setSaved(result);
   setDraft(result?.carbs_g?.toString() ?? '');
   setStatus(!result ? 'Cleared. Rides under an hour without a planned target don’t take a fueling log.'
    : result.carbs_g === null ? 'Cleared.' : 'Saved.');
  } catch (error) {
   setStatus(error.message);
  } finally {
   setSaving(false);
  }
 };

 return (
  <section className="ride-analysis-panel session-feel" aria-labelledby="ride-page-fueling">
   <h2 id="ride-page-fueling">Fueling</h2>
   <p className="session-feel-hint">Log the carbohydrate you took, from drinks, gels and food. Enter 0 if you took none.</p>
   {summary}
   <form onSubmit={save}>
    <fieldset disabled={saving} className="session-feel-fields">
     <label className="ride-fueling-entry">
      <span>Carbohydrate taken (g)</span>
      <input type="number" inputMode="numeric" min={0} max={2000} step={1} value={draft}
       aria-invalid={!valid} aria-describedby={valid ? undefined : 'ride-fueling-error'}
       onChange={e => setDraft(e.target.value)}/>
     </label>
     {!valid && <p id="ride-fueling-error" className="ride-fueling-error">Enter whole grams from 0 to 2000.</p>}
     <div className="session-feel-actions">
      <BusyButton type="submit" aria-busy={saving} disabled={!changed || !valid}>{saving ? 'Saving…' : 'Save'}</BusyButton>
      {saved.carbs_g !== null && <button type="button" className="session-feel-clear"
       onClick={() => setDraft('')}>Clear entry</button>}
      <p aria-live="polite">{status}</p>
     </div>
    </fieldset>
   </form>
  </section>
 );
}
