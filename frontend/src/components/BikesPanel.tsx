import {formatDay} from '../utils/calendarDates';
import React, {useEffect, useRef, useState} from 'react';
import {useLocation} from 'react-router-dom';
import {
 addBike, addPart, getBikes, getStravaGear, removeBike, removePart, replacePart, updateBike, updatePartLimits, PART_KINDS,
 type Bike, type BikePart, type NewPart, type PartKind, type StravaGear,
} from '../api/bikes';
import {STRAVA_ENABLED} from '../features';

const kindLabel = (kind: PartKind) => PART_KINDS.find(k => k.value === kind)?.label ?? kind;
const STATUS: Record<BikePart['status'], string> = {ok: 'OK', near: 'Near its limit', over: 'Past its limit', no_limit: 'No limit set', replaced: 'Replaced'};

function wear(part: BikePart) {
 const km = part.limit_km ? `${part.used_km} of ${part.limit_km} km` : `${part.used_km} km`;
 const hours = part.limit_hours ? `${part.used_hours} of ${part.limit_hours} h` : `${part.used_hours} h`;
 return `${km} · ${hours}`;
}

const optionalNumber = (value: string) => value === '' ? null : Number(value);
const todayKey = () => new Date().toLocaleDateString('en-CA');
const EMPTY_PART = {kind: 'chain' as PartKind, name: '', installed_on: '', limit_km: '', limit_hours: ''};

function PartForm({onAdd, busy}: {onAdd: (part: NewPart) => Promise<boolean>; busy: boolean}) {
 const [form, setForm] = useState({...EMPTY_PART, installed_on: todayKey()});
 return (
  <form className="bike-part-form" onSubmit={async event => {
   event.preventDefault();
   // Cleared only once saved, so a refused part keeps what the rider typed.
   if (await onAdd({kind: form.kind, name: form.name.trim(), installed_on: form.installed_on,
    limit_km: optionalNumber(form.limit_km), limit_hours: optionalNumber(form.limit_hours)})) setForm({...EMPTY_PART, installed_on: todayKey()});
  }}>
   <fieldset disabled={busy}>
    <label>Part<select value={form.kind} onChange={e => setForm(f => ({...f, kind: e.target.value as PartKind}))}>
     {PART_KINDS.map(kind => <option key={kind.value} value={kind.value}>{kind.label}</option>)}</select></label>
    <label>Name (optional)<input maxLength={80} value={form.name} onChange={e => setForm(f => ({...f, name: e.target.value}))}/></label>
    <label>Fitted on<input type="date" required max={todayKey()} value={form.installed_on}
     onChange={e => setForm(f => ({...f, installed_on: e.target.value}))}/></label>
    <label>Limit (km)<input type="number" min={1} step={1} value={form.limit_km} onChange={e => setForm(f => ({...f, limit_km: e.target.value}))}/></label>
    <label>Limit (hours)<input type="number" min={1} step={1} value={form.limit_hours} onChange={e => setForm(f => ({...f, limit_hours: e.target.value}))}/></label>
    <button type="submit" className="outline">Add part</button>
   </fieldset>
  </form>
 );
}

function PartLimitsForm({part, busy, onSave, onCancel}: {
 part: BikePart; busy: boolean;
 onSave: (limits: Pick<BikePart, 'limit_km' | 'limit_hours'>) => Promise<boolean>;
 onCancel: () => void;
}) {
 return (
  <form className="bike-part-form" aria-label={`Edit service limits for ${kindLabel(part.kind)}`} onSubmit={async event => {
   event.preventDefault();
   const data = new FormData(event.currentTarget);
   if (await onSave({limit_km: optionalNumber(String(data.get('km'))),
    limit_hours: optionalNumber(String(data.get('hours')))})) onCancel();
  }}>
   <fieldset disabled={busy}>
    <label>Limit (km)<input name="km" type="number" min={1} max={200000} step="any" defaultValue={part.limit_km ?? ''}/></label>
    <label>Limit (hours)<input name="hours" type="number" min={1} max={20000} step="any" defaultValue={part.limit_hours ?? ''}/></label>
    <button type="submit" className="outline">Save limits</button>
    <button type="button" className="outline" onClick={onCancel}>Cancel</button>
   </fieldset>
  </form>
 );
}

function BikeCard({bike, gear, busy, act}: {bike: Bike; gear: StravaGear[]; busy: boolean; act: (change: () => Promise<Bike[]>) => Promise<boolean>}) {
 const linkable = gear.filter(g => g.linked_bike === null || g.linked_bike === bike.id);
 // Removing a bike deletes its parts and their history, so it asks first.
 const [confirming, setConfirming] = useState(false);
 const [editingPart, setEditingPart] = useState<number | null>(null);
 return (
  <article className="bike-card" aria-label={bike.name}>
   <header>
    <h3>{bike.name}{bike.is_default && <span className="bike-tag">Default</span>}{bike.retired && <span className="bike-tag">Retired</span>}</h3>
    <p>{bike.km} km · {bike.hours} h · {bike.rides} rides</p>
   </header>
   <div className="bike-actions">
    {linkable.length > 0 && <label>Strava gear
     <select disabled={busy} value={bike.strava_gear_id} onChange={e => act(() => updateBike(bike.id, {strava_gear_id: e.target.value}))}>
      <option value="">Not linked</option>
      {linkable.map(g => <option key={g.gear_id} value={g.gear_id}>{g.gear_id} ({g.rides} rides)</option>)}
     </select></label>}
    {!bike.is_default && <button type="button" className="outline" disabled={busy} onClick={() => act(() => updateBike(bike.id, {is_default: true}))}>Make default</button>}
    <button type="button" className="outline" disabled={busy} onClick={() => act(() => updateBike(bike.id, {retired: !bike.retired}))}>
     {bike.retired ? 'Bring back' : 'Retire'}</button>
    {confirming
     ? <span role="group" aria-label={`Remove ${bike.name}?`}>Remove {bike.name} and its parts’ history?{' '}
       <button type="button" disabled={busy} onClick={() => act(() => removeBike(bike.id)).then(() => setConfirming(false))}>Remove bike</button>{' '}
       <button type="button" className="outline" disabled={busy} onClick={() => setConfirming(false)}>Keep it</button></span>
     : <button type="button" className="outline" disabled={busy} onClick={() => setConfirming(true)}>Remove</button>}
   </div>
   {bike.parts.length > 0 && <ul className="bike-parts">
    {bike.parts.map(part => (
     <li key={part.id} id={`bike-part-${part.id}`} tabIndex={-1} className={`bike-part is-${part.status}`}>
      <span><strong>{kindLabel(part.kind)}{part.name ? ` · ${part.name}` : ''}</strong> since {formatDay(part.installed_on)}: {wear(part)}.
       {' '}<em>{STATUS[part.status]}</em></span>
      <span>
       <button type="button" className="outline" disabled={busy} onClick={() => act(() => replacePart(bike.id, part.id))}>Replaced today</button>
       {' '}<button type="button" className="outline" disabled={busy || editingPart === part.id}
        onClick={() => setEditingPart(part.id)}>Edit limits</button>
       {' '}<button type="button" className="outline" disabled={busy} aria-label={`Remove ${kindLabel(part.kind)}`}
        onClick={() => act(() => removePart(bike.id, part.id))}>Remove</button>
      </span>
      {editingPart === part.id && <PartLimitsForm part={part} busy={busy}
       onSave={limits => act(() => updatePartLimits(bike.id, part.id, limits))}
       onCancel={() => setEditingPart(null)}/>}
     </li>
    ))}
   </ul>}
   {bike.replaced.length > 0 && <details><summary>Replaced parts ({bike.replaced.length})</summary>
    <ul className="bike-parts">{bike.replaced.map(part => <li key={part.id}>
     {kindLabel(part.kind)}{part.name ? ` · ${part.name}` : ''}: {formatDay(part.installed_on)} to {formatDay(part.removed_on)}, {part.used_km} km · {part.used_hours} h</li>)}</ul>
   </details>}
   <PartForm busy={busy} onAdd={part => act(() => addPart(bike.id, part))}/>
  </article>
 );
}

// The rider's bikes and parts. Rides count for the bike chosen on the ride, else the bike linked to their
// Strava gear, else the default bike; parts warn near (90%) and past their limits.
export default function BikesPanel() {
 const [bikes, setBikes] = useState<Bike[] | null>(null);
 const {hash} = useLocation();
 const loaded = bikes !== null;
 const [gear, setGear] = useState<StravaGear[]>([]);
 const [name, setName] = useState('');
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');   // a change that failed
 const [loadError, setLoadError] = useState('');
 // Each load and change takes the next number; only the latest one's reply is shown, so the first load
 // finishing late can't hide a bike added meanwhile.
 const latest = useRef(0);
 const latestGear = useRef(0);

 const loadBikes = (keepError = false) => {
  const mine = ++latest.current;
  getBikes().then(list => { if (latest.current === mine) { setBikes(list); setLoadError(''); } })
   .catch(err => { if (latest.current === mine && !keepError) setLoadError(`Couldn’t load your bikes: ${err.message}`); });
 };
 // The gear list follows the latest change only: an older refresh finishing last can't restore a link.
 const loadGear = () => {
  const mine = ++latestGear.current;
  getStravaGear().then(list => { if (latestGear.current === mine) setGear(list); }).catch(() => {});
 };

 useEffect(() => {
  loadBikes();
  loadGear();
  return () => { latest.current++; latestGear.current++; };
 }, []);

 useEffect(() => {
  if (!loaded || !/^#bike-part-[0-9]+$/.test(hash)) return;
  const part = document.getElementById(hash.slice(1));
  const target = part ?? document.getElementById('bikes');
  target?.focus({preventScroll: true});
  target?.scrollIntoView({block: 'center'});
 }, [hash, loaded]);

 // True when the change was saved, so a form clears only then.
 const act = async (change: () => Promise<Bike[]>) => {
  const mine = ++latest.current;
  setBusy(true); setError('');
  try {
   const list = await change();
   if (latest.current === mine) setBikes(list);
   loadGear();
   return true;
  } catch (err) {
   setError(err.message);
   // A refused change may have cut off a load under way: read the list again so it isn't left hidden.
   if (latest.current === mine) loadBikes(true);
   return false;
  }
  finally { setBusy(false); }
 };

 const warnings = (bikes ?? []).flatMap(bike => bike.parts.filter(p => p.status === 'near' || p.status === 'over')
  .map(part => `${bike.name}: ${kindLabel(part.kind)} ${part.status === 'over' ? 'is past' : 'is near'} its limit (${wear(part)})`));

 return (
  <section id="bikes" tabIndex={-1} className="profile-panel bikes-panel" aria-labelledby="bikes-heading">
   <h2 id="bikes-heading">Bikes and parts</h2>
   <p>Rides count for the bike you choose on the ride, else {(STRAVA_ENABLED || gear.length > 0) && 'the bike linked to their Strava gear, else '}your default bike.</p>
   {warnings.length > 0 && <ul className="bike-warnings" role="status">{warnings.map(w => <li key={w}>{w}</li>)}</ul>}
   {bikes === null && !loadError && <p>Loading…</p>}
   {/* A failed read isn't urgent (the rest of Profile still works): shown quietly, unlike a failed change. */}
   {loadError && <p role="status">{loadError}</p>}
   {bikes?.map(bike => <BikeCard key={bike.id} bike={bike} gear={gear} busy={busy} act={act}/>)}
   <form className="bike-add" onSubmit={async event => {
    event.preventDefault();
    if (await act(() => addBike({name: name.trim()}))) setName('');
   }}>
    <label className="bike-add-name">New bike<input required maxLength={80} value={name} disabled={busy} onChange={e => setName(e.target.value)} placeholder="Road bike"/></label>
    <button type="submit" disabled={busy || !name.trim()}>Add bike</button>
   </form>
   {error && <p className="profile-error" role="alert">{error}</p>}
  </section>
 );
}
