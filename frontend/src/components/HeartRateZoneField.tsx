import React from 'react';
import type {RiderHeartRateZones} from '../types/types';
import RuleNote from './RuleNote';

// '134–150 bpm', or 'under 134 bpm' for the first zone and '178 bpm and over' for the open last one.
const range = ({min, max}: {min: number; max: number | null}) =>
 max === null ? `${min} bpm and over` : min === 0 ? `under ${max + 1} bpm` : `${min}–${max} bpm`;

// Profile's threshold heart rate, with the zones now in use below it. Spans both columns of the form.
export default function HeartRateZoneField({saved}: {saved?: RiderHeartRateZones}) {
 const zones = saved?.zones ?? [];
 return <div className="heart-rate-zone-field">
  <label>Threshold heart rate (bpm, optional)<input name="threshold_hr" type="number" inputMode="numeric" min={100} max={210} step={1}
   key={saved?.threshold_hr ?? 'none'} defaultValue={saved?.threshold_hr ?? ''} aria-describedby="threshold-hr-hint"/></label>
  <p id="threshold-hr-hint">The average heart rate you can hold for about an hour. To estimate it, ride alone as hard as you can hold for
   30 minutes and take your average heart rate over the last 20. <a href="/guides/heart-rate-zones/">How heart rate zones work</a></p>
  {zones.length > 0 && <>
   <p>{saved?.source === 'rider' ? 'Your heart-rate zones' : 'Your heart-rate zones from Strava. Enter a threshold to use your own'}:</p>
   <ul aria-label="Heart-rate zones">{zones.map(zone => <li key={zone.zone}><strong>{zone.zone}</strong> {range(zone)}</li>)}</ul>
  </>}
  {saved?.source === 'rider' ? <RuleNote confirmed={saved.confirmed}>
   <p>Zone 2 starts at 81% of your threshold heart rate, zone 3 at 90%, zone 4 at your threshold and zone 5 at 106%. These are Joe
    Friel’s cycling zones grouped into five.</p>
  </RuleNote> : !zones.length && <p>Without zones, time in heart-rate zones and heart-rate workout targets stay off. Time in zones is worked out when a
   ride is added, so set this before you upload rides.</p>}
 </div>;
}
