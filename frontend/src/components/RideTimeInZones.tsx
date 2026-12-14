import {useState} from 'react';
import {Link} from 'react-router-dom';
import type {RideZoneSummary} from '../api/rideAnalysis';
import {elapsedTime} from '../utils/rideFormat';
import ChartHeading from './ChartHeading';
import {usualZoneDifference, zonesFinding} from '../utils/chartFindings';
import './rideHighlights.css';

const HR_COLORS = ['#758092', '#8ecbff', '#9cff78', '#ffb84d', '#ff7070'];
const percent = new Intl.NumberFormat(undefined, {maximumFractionDigits: 1, style: 'percent'});
const duration = (seconds: number) => seconds > 0 && seconds < 1 ? '<1 s' : elapsedTime(seconds);

function ZoneRows({summary, unit}: {summary: RideZoneSummary; unit: 'W' | 'bpm'}) {
 const {zones, recorded_seconds: total, outside_seconds: outside, basis} = summary;
 const classified = zones.reduce((sum, zone) => sum + zone.seconds, 0);
 // The usual share is of zoned time, so it sits beside this ride's share of zoned time (not of all
 // recorded time): a marker on each bar and both numbers in text. Nothing zoned, nothing to compare.
 const usual = summary.past?.rides && classified > 0 ? summary.past.zones : null;
 const rows = outside
  ? [...zones, {zone: 'Outside zones', seconds: outside, min: undefined, max: null, color: '#758092'}]
  : zones;
 return <>
  <p className="ride-zones-note">{basis} · {duration(total)} recorded</p>
  <ul className="ride-zone-rows">
   {rows.map(({zone, min, max, seconds, color}, index) => <li key={zone}>
    <div className="ride-zone-label">
     <strong>{zone}</strong>
     {min !== undefined && <span>{max === null ? `${min}+ ${unit}` : `${min}–${max - 1} ${unit}`}</span>}
    </div>
    <div className="ride-zone-track" aria-hidden="true"><div style={{width: `${Math.min(100, 100 * seconds / total)}%`,
     backgroundColor: color ?? HR_COLORS[index % HR_COLORS.length]}}/>
     {usualShare(usual, zone) !== null && <i className="ride-zone-usual" style={{left: `${Math.min(100, usualShare(usual, zone)! * classified / total)}%`}}/>}
    </div>
    <div className="ride-zone-value"><strong>{duration(seconds)}</strong><span>{percent.format(seconds / total)}</span>
     {usualShare(usual, zone) !== null && <span className="ride-zone-usual-text">
      {percent.format(seconds / classified)} of zoned time · usually {usualShare(usual, zone)}%</span>}</div>
   </li>)}
  </ul>
 </>;
}

function usualShare(usual: {zone: string; pct: number}[] | null, zone: string) {
 return usual?.find(entry => entry.zone === zone)?.pct ?? null;
}

function estimatedHeartRateZones(summary: RideZoneSummary, max: number): RideZoneSummary {
 const limits = [50, 60, 70, 80, 90].map(value => Math.ceil(max * value / 100));
 const zones = limits.map((min, index) => ({zone: `Z${index + 1}`, min, max: limits[index + 1] ?? null, seconds: 0}));
 for (const [key, seconds] of Object.entries(summary.bpm_seconds ?? {})) {
  const bpm = Number(key);
  const zone = zones.find(entry => bpm >= entry.min && (entry.max === null || bpm < entry.max));
  if (zone) zone.seconds += seconds;
 }
 const classified = zones.reduce((total, zone) => total + zone.seconds, 0);
 // Zones estimated here from a typed maximum aren't the saved ones past rides were zoned with: no comparison.
 return {...summary, past: null, zones, outside_seconds: Math.max(0, Math.round(1000 * (summary.recorded_seconds - classified)) / 1000),
  basis: `Estimated from a maximum heart rate of ${max} bpm`};
}

function PastNote({summary, kind}: {summary: RideZoneSummary; kind: 'power' | 'heart-rate'}) {
 const past = summary.past!;
 if (!summary.zones.some(zone => zone.seconds > 0)) return null;   // nothing zoned on this ride
 const basis = kind === 'power' ? 'each zoned with the FTP of its day' : 'each zoned with the heart-rate zones in force on its day';
 if (!past.rides) {
  return <p className="ride-zones-note">No rides in the {past.days} days before this one have saved {kind} zones to compare. A ride’s zones are saved when it is analysed or opened.</p>;
 }
 const difference = usualZoneDifference(summary, kind);
 return <>
  {difference && <p className="ride-zones-note"><strong>{difference}.</strong></p>}
  <p className="ride-zones-note">“Usually” is your average share of zoned time over {past.rides} {past.rides === 1 ? 'ride' : 'rides'} in the {past.days} days before this one, {basis}. The white mark on each bar shows it.</p>
 </>;
}

export default function RideTimeInZones({power, heartRate, coachView = false}: {
 power: RideZoneSummary;
 heartRate: RideZoneSummary;
 coachView?: boolean;
}) {
 const [maximum, setMaximum] = useState<number>();
 const hr = !heartRate.zones.length && maximum
  ? estimatedHeartRateZones(heartRate, maximum)
  : heartRate;

 return <section className="ride-analysis-panel" aria-label="Time in zones">
  <ChartHeading kind="Time in zones" finding={zonesFinding(power, hr)}/>
  <p className="ride-zones-note">Percentages use the recorded time for each sensor. Pauses and gaps are left out.</p>
  <div className="ride-zones-grid">
   <section className="ride-zone-card" aria-labelledby="ride-power-zones-title">
    <h3 id="ride-power-zones-title">Power zones</h3>
    {!power.recorded_seconds ? <p>No usable power samples. Ride with a power meter or smart trainer, or import the ride's FIT file, to see power zones.</p> : power.zones.length
     ? <>
      <ZoneRows summary={power} unit="W"/>
      {power.past && <PastNote summary={power} kind="power"/>}
     </>
     // A confirmed FTP that doesn't reach back to this ride's date: say so rather than ask for one.
     : power.basis ? <p>{power.basis}</p>
     : coachView ? <p>Power zones require a confirmed FTP in the athlete’s profile.</p>
      : <p><Link to="/profile">Confirm your FTP in My profile</Link> to see power zones.</p>}
   </section>
   <section className="ride-zone-card" aria-labelledby="ride-hr-zones-title">
    <h3 id="ride-hr-zones-title">Heart-rate zones</h3>
    {!heartRate.recorded_seconds ? <p>No usable heart-rate samples. Wear a heart-rate strap or watch, or import the ride's FIT file, to see heart-rate zones.</p> : <>
     {hr.zones.length > 0 && <ZoneRows summary={hr} unit="bpm"/>}
     {hr.zones.length > 0 && hr.past && <PastNote summary={hr} kind="heart-rate"/>}
     {!heartRate.zones.length && Object.keys(heartRate.bpm_seconds ?? {}).length > 0 && <form className="ride-zone-form"
      onSubmit={event => {
       event.preventDefault();
       const value = Number(new FormData(event.currentTarget).get('maxHR'));
       if (Number.isInteger(value) && value >= 50 && value <= 250) setMaximum(value);
      }}>
      <label>Maximum heart rate (bpm)
       <input type="number" name="maxHR" min="50" max="250" step="1" required defaultValue={maximum}/>
      </label>
      <button type="submit" className="outline">{maximum ? 'Update zones' : 'Estimate zones'}</button>
     </form>}
     {!hr.zones.length && <p className="ride-zones-note">Saved heart-rate zones are unavailable for this rider.</p>}
    </>}
   </section>
  </div>
 </section>;
}
