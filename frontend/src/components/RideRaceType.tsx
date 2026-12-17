import {useState} from 'react';
import {saveRideRaceType} from '../api/rideAnalysis';
import {RACE_TYPES, raceTypeLabel, suggestionNote, type RaceType, type RaceTypeSuggestion} from '../utils/raceTypes';

// The kind of race on a ride marked as a race. The rider sets it, or takes the suggested one; a coach reads it.
// Nothing is saved until the rider chooses, so a suggestion never changes the ride on its own.
export default function RideRaceType({rideId, raceType, suggestion, coachView}: {
 rideId: string; raceType: RaceType | ''; suggestion: RaceTypeSuggestion | null; coachView: boolean;
}) {
 const [saved, setSaved] = useState(raceType);
 const [suggested, setSuggested] = useState(suggestion);
 const [saving, setSaving] = useState(false);
 const [error, setError] = useState('');

 if (coachView) {
  return <p className="ride-import-context">Race type <strong>{raceTypeLabel(saved) || 'Not set'}</strong></p>;
 }

 // One save at a time, so an earlier choice can't finish last and replace a later one.
 const save = (value: RaceType | '') => {
  setError('');
  setSaving(true);
  saveRideRaceType(rideId, value)
   .then(result => { setSaved(result.race_type); setSuggested(result.race_type_suggestion); })
   .catch(err => setError(err.message || 'Could not save the race type.'))
   .finally(() => setSaving(false));
 };

 return <p className="ride-import-context">
  <label>Race type{' '}
   <select value={saved} disabled={saving} onChange={event => save(event.target.value as RaceType | '')}>
    <option value="">Not set</option>
    {RACE_TYPES.map(type => <option key={type.value} value={type.value}>{type.label}</option>)}
   </select></label>
  {!saved && suggested && <>
   {' '}<span>{suggestionNote(suggested)}</span>{' '}
   <button type="button" className="outline" disabled={saving} onClick={() => save(suggested.race_type)}>
    Use {raceTypeLabel(suggested.race_type)}</button>
  </>}
  {error && <span role="alert" className="ride-analysis-error"> {error}</span>}
 </p>;
}
