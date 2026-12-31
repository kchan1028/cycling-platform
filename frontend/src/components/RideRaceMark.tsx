import {useState} from 'react';
import {saveRideIsRace} from '../api/rideAnalysis';

// The rider marks a ride from a FIT file or Wahoo as a race, which race comparisons and W′ balance need.
export default function RideRaceMark({rideId, isRace, disabled, onSaved}: {
 rideId: string; isRace: boolean; disabled: boolean; onSaved: (saved: Awaited<ReturnType<typeof saveRideIsRace>>) => void;
}) {
 const [saving, setSaving] = useState(false);
 const [error, setError] = useState('');

 // One save at a time, so an earlier choice can't finish last and replace a later one.
 const save = (value: boolean) => {
  setError('');
  setSaving(true);
  saveRideIsRace(rideId, value).then(onSaved)
   .catch(err => setError(err.message || 'Could not save whether this was a race.'))
   .finally(() => setSaving(false));
 };

 return <p className="ride-import-context">
  <label className="ride-race-mark">
   <input type="checkbox" checked={isRace} disabled={disabled || saving} onChange={event => save(event.target.checked)}/>
   This was a race</label>
  {error && <span role="alert" className="ride-analysis-error"> {error}</span>}
 </p>;
}
