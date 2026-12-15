import React, {useEffect, useRef, useState} from 'react';
import {
 confirmDuplicate, getDuplicateReview, markSeparate, undoDuplicate, type DuplicateReview as Review, type RideRecord,
} from '../api/duplicateRides';
import {formatRideDuration} from '../sections/TrainingCalendar';
import {formatDistance, useDistanceUnit} from '../utils/distance';

const SOURCE: Record<string, string> = {strava: 'Strava', wahoo: 'Wahoo', fit: 'FIT file'};
const sourceLabel = (source: string) => SOURCE[source.toLowerCase()] || source;
const when = (iso: string) => new Date(iso).toLocaleString(undefined, {dateStyle: 'medium', timeStyle: 'short'});

function Record({ride}: {ride: RideRecord}) {
 const unit = useDistanceUnit();
 return (
  <dl className="dup-record">
   <dt>{ride.name}</dt>
   <dd>{sourceLabel(ride.source)} · {when(ride.started_at)}</dd>
   <dd>{formatRideDuration(ride.duration_seconds)}{ride.distance_km != null ? ` · ${formatDistance(ride.distance_km, unit, 1, 1)}` : ''}
    {ride.avg_power != null ? ` · ${Math.round(ride.avg_power)} W` : ''}</dd>
  </dl>
 );
}

// Probable duplicates from different imports, side by side: the rider keeps the record that represents the
// ride (the other stays, with its match, notes and intervals, but counts once) or marks them as separate rides.
// Every decision can be undone. Hidden when there's nothing to review or undo. `refresh` changes when the
// rides do (a sync or an upload), so new pairs show up; onChanged lets the page reload its rides and totals.
export default function DuplicateReview({refresh, onChanged}: {refresh?: unknown; onChanged?: () => void}) {
 const [review, setReview] = useState<Review | null>(null);
 const [error, setError] = useState('');
 const [busy, setBusy] = useState(false);
 // Only the latest load or decision's reply is shown, so an older read can't replace a newer answer.
 const latest = useRef(0);

 useEffect(() => {
  const mine = ++latest.current;
  getDuplicateReview().then(r => { if (latest.current === mine) setReview(r); }).catch(() => {});   // optional panel
  return () => { if (latest.current === mine) latest.current++; };
 }, [refresh]);

 const decide = async (action: () => Promise<Review>) => {
  const mine = ++latest.current;
  setBusy(true); setError('');
  try {
   const result = await action();
   if (latest.current === mine) setReview(result);
   onChanged?.();
  } catch (err) {
   setError(err.message);
   // The decision may have been saved even though its reply was lost: show the list as it is now, and
   // reload the rides and totals, which it may have changed.
   getDuplicateReview().then(r => { if (latest.current === mine) { setReview(r); onChanged?.(); } }).catch(() => {});
  }
  finally { setBusy(false); }
 };

 if (!review || (!review.probable.length && !review.confirmed.length && !review.separate.length)) return null;
 return (
  <section className="dup-review" aria-labelledby="dup-review-heading">
   <h2 id="dup-review-heading">Possible duplicate rides</h2>
   {review.probable.length > 0 && <p className="dup-hint">These records overlap in time. Keep the one that represents the ride: the other stays, with its workout match, notes and intervals, but counts once in load, totals and best efforts.</p>}
   <ul className="dup-list">
    {review.probable.map(({rides: [a, b]}) => (
     <li key={`${a.id}-${b.id}`} className="dup-pair" aria-label={`Possible duplicate: ${a.name} and ${b.name}`}>
      <div className="dup-side"><Record ride={a}/>
       <button type="button" disabled={busy} onClick={() => decide(() => confirmDuplicate(b.id, a.id))}>Keep this one</button></div>
      <div className="dup-side"><Record ride={b}/>
       <button type="button" disabled={busy} onClick={() => decide(() => confirmDuplicate(a.id, b.id))}>Keep this one</button></div>
      <button type="button" className="outline dup-separate" disabled={busy} onClick={() => decide(() => markSeparate(a.id, b.id))}>
       Separate rides</button>
     </li>
    ))}
   </ul>
   {(review.confirmed.length > 0 || review.separate.length > 0) && (
    <details className="dup-decided">
     <summary>Decided ({review.confirmed.length + review.separate.length})</summary>
     <ul className="dup-list">
      {review.confirmed.map(({kept, duplicate}) => (
       <li key={`dup-${duplicate.id}`}>
        <span><strong>{duplicate.name}</strong> ({sourceLabel(duplicate.source)}) counts as <strong>{kept.name}</strong> ({sourceLabel(kept.source)}), {when(kept.started_at)}.</span>
        <button type="button" className="outline" disabled={busy} onClick={() => decide(() => undoDuplicate(duplicate.id))}>Undo</button>
       </li>
      ))}
      {review.separate.map(({rides: [a, b]}) => (
       <li key={`sep-${a.id}-${b.id}`}>
        <span><strong>{a.name}</strong> and <strong>{b.name}</strong> are separate rides, {when(a.started_at)}.</span>
        <button type="button" className="outline" disabled={busy} onClick={() => decide(() => markSeparate(a.id, b.id, false))}>Undo</button>
       </li>
      ))}
     </ul>
    </details>
   )}
   {error && <p role="alert" className="dup-error">{error}</p>}
  </section>
 );
}
