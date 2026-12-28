import React, {useEffect, useId, useRef, useState} from 'react';
import {Link} from 'react-router-dom';
import {getDragTest, removeDragTest, saveDragTest, type DragPair, type DragResult} from '../api/dragTest';
import {cdaText, dragFinding, PROBLEMS, windText} from '../utils/dragTest';
import {useDistanceUnit} from '../utils/distance';
import {elapsedTime} from '../utils/rideFormat';
import BusyButton from './BusyButton';
import DragPositions from './DragPositions';
import RuleNote from './RuleNote';
import './sessionFeel.css';
import './dragTest.css';

// Both times: a new analysis can keep a pair's start and move its end, and a typed name mustn't follow it to that other pair.
const pairKey = (pair: DragPair) => `${pair.start_seconds}-${pair.end_seconds}`;
// The form's text: 'bike', 'crr', and the name on each pair by its key.
type Fields = Record<string, string>;
const savedFields = (result: DragResult): Fields => ({
 bike: String(result.inputs.bike_kg), crr: String(result.inputs.crr),
 ...Object.fromEntries(result.pairs.map(pair => [pairKey(pair), pair.setup ?? ''])),
});
// What the rider typed in a field, and the saved value it was typed over.
type Edits = Record<string, {text: string; from: string}>;
// Bike weight and Crr are compared as numbers (9.0 is 9), names as text.
const same = (field: string, text: string, other: string) => text.trim() === other.trim()
 || ((field === 'bike' || field === 'crr') && text.trim() !== '' && Number(text) === Number(other));
// The edits still to save once fresh values arrive. One that changed nothing, or that is now saved, is done with, so it can't
// cover a value saved later. A name typed on a pair this analysis didn't find is kept, in case the next one does.
const unsaved = (edits: Edits, saved: Fields): Edits => Object.fromEntries(Object.entries(edits)
 .filter(([field, {text, from}]) => !same(field, text, from) && !(field in saved && same(field, text, saved[field]))));
const SAVED = 'Saved.', REMOVED = 'Names and bike details removed.';
const inside = (text: string, low: number, high: number) => text.trim() !== '' && Number(text) >= low && Number(text) <= high;

type Recording = {drag_analysis?: string | null; drag_waiting?: boolean};
// The latest reply for a recording, and the `analysis` that recording belongs to (the first reply's, if the timeline doesn't say).
// A reply from another one, made in another tab for example, may have other passes or judge them differently, so it doesn't fit
// the recording shown here.
type Loaded = {result: DragResult; recording: Recording; analysis?: string};
const receive = (reply: DragResult, recording: Recording) => (current: Loaded | null): Loaded => ({
 result: reply, recording, analysis: recording.drag_analysis ?? (current?.recording === recording ? current.analysis : reply.analysis)});

// Out-and-back passes found on the rider's own ride: they name the position used on each pair, and see the drag area.
// `recording` changes each time the ride is analysed, which is when its passes are found. Until the
// passes of the current analysis arrive, or while it is `outdated`, nothing is shown, but what the rider typed is kept.
export default function RideDragTest({rideId, recording, outdated, onFocus, onRefresh}: {
 rideId: string; recording: Recording; outdated: boolean; onFocus: (start: number, duration: number) => void; onRefresh: () => void;
}) {
 const id = useId();
 const unit = useDistanceUnit();
 const [loaded, setLoaded] = useState<Loaded | null>(null);
 const result = loaded?.recording === recording ? loaded.result : null;
 const [edits, setEdits] = useState<Edits>({});
 const [busy, setBusy] = useState<'' | 'save' | 'remove'>('');
 const [status, setStatus] = useState('');
 const [loadError, setLoadError] = useState(false);
 const [attempt, setAttempt] = useState(0);
 const read = useRef<{controller: AbortController; settled: boolean}>();

 useEffect(() => {
  const controller = new AbortController();
  const current = {controller, settled: false};
  read.current = current;
  setLoadError(false);
  getDragTest(rideId, controller.signal).then(reply => {
   if (controller.signal.aborted) return;
   if (!Array.isArray(reply?.pairs)) { setLoaded(null); return; }
   setLoaded(receive(reply, recording));
   setEdits(current => unsaved(current, savedFields(reply)));
  }).catch(() => { if (!controller.signal.aborted) setLoadError(true); }).finally(() => { current.settled = true; });
  return () => controller.abort();
 }, [rideId, recording, attempt]);

 if (outdated) return null;
 if (loadError) return <section className="ride-analysis-panel" aria-label="Drag test">
  <p role="alert">Couldn’t check this ride for a drag test.</p>
  <button type="button" className="outline" onClick={() => setAttempt(value => value + 1)}>Try again</button>
 </section>;
 // This analysis wasn't saved, because another file is open or because saving it was refused, so the passes aren't its own.
 if (recording.drag_analysis === null) {
  const other = result && (result.saved || result.pairs.some(pair => pair.problem === null));
  if (!result || !(other || recording.drag_waiting)) return null;
  return <section className="ride-analysis-panel" aria-label="Drag test">
   <p role="note">{!other ? <>You rode the same road both ways, but the drag test isn’t ready: this ride’s analysis hasn’t been saved yet. A new ride
    usually takes a few minutes. Refresh the analysis to check again.</> : <>This ride’s drag test comes from another analysis, so it can’t be shown with this one. Refresh the analysis, or if you
    opened another file, go back to the ride’s own recording.</>}</p>
   <button type="button" className="outline" onClick={onRefresh}>Refresh analysis</button>
  </section>;
 }
 if (result && loaded && result.analysis !== loaded.analysis) return <section className="ride-analysis-panel" aria-label="Drag test">
  <p role="alert">{status} This ride was analysed again somewhere else, so its drag test may have changed. Refresh the analysis to see it.</p>
  <button type="button" className="outline" onClick={onRefresh}>Refresh analysis</button>
 </section>;
 if (!result || (!result.pairs.length && !result.saved)) return null;

 const {pairs, positions, comparisons, inputs, rule} = result;
 // Pairs that count, or would with other bike details, and any already named, so its name can be seen and changed.
 const nameable = pairs.filter(pair => pair.setup || pair.problem === null || pair.problem === 'windy' || pair.problem === 'impossible');
 // An ordinary ride that happened to turn round: nothing to name, so only a closed note.
 if (!nameable.length && !result.saved) return <details className="ride-analysis-panel drag-unusable">
  <summary>Out-and-back passes: none can be used for a drag test</summary>
  <ul>{pairs.map(pair => <li key={pair.start_seconds}>
   {elapsedTime(pair.start_seconds)}–{elapsedTime(pair.end_seconds)}: {PROBLEMS[pair.problem!]}</li>)}</ul>
 </details>;

 const saved = savedFields(result);
 const draft: Fields = {...saved, ...Object.fromEntries(Object.entries(edits).map(([field, {text}]) => [field, text]))};
 const bikeValid = inside(draft.bike, 4, 30), crrValid = inside(draft.crr, 0.002, 0.015);
 const isChanged = (field: string) => !same(field, draft[field], saved[field]);
 const changed = ['bike', 'crr', ...nameable.map(pairKey)].some(isChanged);
 const names = [...new Set(nameable.map(pair => draft[pairKey(pair)].trim()).filter(Boolean))];

 const edit = (field: string, value: string) => {
  setStatus('');
  setEdits(current => ({...current, [field]: {text: value, from: saved[field]}}));
 };

 async function act(kind: 'save' | 'remove', work: () => Promise<DragResult>, done: string) {
  setBusy(kind); setStatus('');
  const settled = read.current?.settled ? read.current : undefined;
  try {
   const next = await work();
   // A read that overlapped this change may hold what was there before it, or newer passes than this reply: drop it and
   // read once more.
   if (read.current !== settled) { read.current?.controller.abort(); setAttempt(value => value + 1); }
   setLoaded(receive(next, recording)); setStatus(done);
   // A save sends only the pairs on the screen: a name typed on a pair this analysis didn't find is still unsaved.
   const sent = ['bike', 'crr', ...nameable.map(pairKey)];
   setEdits(current => kind === 'remove' ? {} : Object.fromEntries(Object.entries(current).filter(([field]) => !sent.includes(field))));
  } catch (error) { setStatus(error.message); } finally { setBusy(''); }
 }
 const save = (event: React.FormEvent) => {
  event.preventDefault();
  if (!bikeValid || !crrValid) return;
  // Only what changed, so this page can't undo a change saved from another one.
  void act('save', () => saveDragTest(rideId, {
   ...(isChanged('bike') && {bike_kg: Number(draft.bike)}), ...(isChanged('crr') && {crr: Number(draft.crr)}),
   ...(!result.saved && {shown: {bike_kg: inputs.bike_kg, crr: inputs.crr}}),
   setups: nameable.filter(pair => isChanged(pairKey(pair))).map(pair => ({start_seconds: pair.start_seconds, end_seconds: pair.end_seconds, name: draft[pairKey(pair)].trim()}))}), SAVED);
 };

 const finding = inputs.rider_kg ? dragFinding(positions, comparisons) : undefined;   // no drag area without a weight

 return <section className="ride-analysis-panel session-feel drag-test" aria-labelledby={`${id}-title`}>
  <h2 id={`${id}-title`}>{finding || 'Drag test'}</h2>
  <p className="session-feel-hint">You rode the same road both ways, so your drag area (CdA) can be worked out. Name the position
   or equipment used on each pair to compare them. Lower is faster.</p>
  {!inputs.rider_kg && <p role="note">Drag needs your weight. <Link to="/profile">Confirm your weight in My profile</Link>, then reopen this ride.</p>}
  {finding && <DragPositions positions={positions} comparisons={comparisons} minPairs={rule.min_pairs} heading={finding}/>}
  <form onSubmit={save}>
   <fieldset disabled={!!busy} className="session-feel-fields">
    <datalist id={`${id}-names`}>{names.map(name => <option key={name} value={name}/>)}</datalist>
    <ol className="drag-pairs">{pairs.map((pair, index) => <li key={pair.start_seconds}>
     <div>
      <strong>Pair {index + 1}</strong>
      {!!inputs.rider_kg && pair.cda !== null && <span className="drag-cda">CdA {cdaText(pair.cda)} m²</span>}
      <button type="button" className="drag-time" aria-label={`${elapsedTime(pair.start_seconds)}–${elapsedTime(pair.end_seconds)}, show pair ${index + 1} on the timeline`}
       onClick={() => onFocus(pair.start_seconds, pair.end_seconds - pair.start_seconds)}>
       {elapsedTime(pair.start_seconds)}–{elapsedTime(pair.end_seconds)}</button>
      {pair.problem && <span className="drag-note">{PROBLEMS[pair.problem]}</span>}
      {!!inputs.rider_kg && pair.wind_ms !== null && <span className="drag-note">{windText(pair.wind_ms, unit)}</span>}
     </div>
     {nameable.includes(pair) && <label><span>Position on pair {index + 1}</span>
      <input type="text" maxLength={40} list={`${id}-names`} placeholder="Such as Hoods" value={draft[pairKey(pair)]}
       onChange={event => edit(pairKey(pair), event.target.value)}/></label>}
    </li>)}</ol>
    <div className="drag-inputs">
     <label><span>Bike, kit and bottles (kg)</span>
      <input inputMode="decimal" value={draft.bike} aria-invalid={!bikeValid} aria-describedby={bikeValid ? undefined : `${id}-bike`}
       onChange={event => edit('bike', event.target.value)}/></label>
     <label><span>Rolling resistance (Crr)</span>
      <input inputMode="decimal" value={draft.crr} aria-invalid={!crrValid} aria-describedby={crrValid ? undefined : `${id}-crr`}
       onChange={event => edit('crr', event.target.value)}/></label>
    </div>
    {!bikeValid && <p id={`${id}-bike`} className="ride-fueling-error">Enter 4 to 30 kg.</p>}
    {!crrValid && <p id={`${id}-crr`} className="ride-fueling-error">Enter 0.002 to 0.015. A road tyre is about 0.005.</p>}
    <div className="session-feel-actions">
     <BusyButton type="submit" aria-busy={busy === 'save'} disabled={!changed || !bikeValid || !crrValid || !nameable.length}>Save</BusyButton>
     {result.saved && <button type="button" className="session-feel-clear"
      onClick={() => void act('remove', () => removeDragTest(rideId), REMOVED)}>Remove names and bike details</button>}
     {/* A name typed on a pair that was missing during the save can come back unsaved: the message mustn't cover it. */}
     <p aria-live="polite">{changed && (status === SAVED || status === REMOVED) ? '' : status}</p>
    </div>
   </fieldset>
  </form>
  <RuleNote confirmed={result.rule_confirmed}>
   <p>Going out and back cancels a slope, and a steady wind that slows one way helps the other, so both can be taken out.
    What’s left of your power after tyres ({inputs.crr} Crr) and{inputs.rider_kg ? ` the ${inputs.rider_kg} kg you weighed that day plus` : ''} {inputs.bike_kg} kg
    of bike is spent on the air. Each way needs {rule.min_pass_metres} m of road at {rule.min_speed_kmh} km/h or more.</p>
   <p>A position is called lower only with {rule.min_pairs} or more pairs each, a difference of {rule.change_pct}% or more, and pairs
    that agree well enough that chance would rarely explain it. More pairs make a small difference easier to see.</p>
   <p>It’s an estimate: side wind, passing traffic and riding behind someone can’t be seen in the data.</p>
  </RuleNote>
 </section>;
}
