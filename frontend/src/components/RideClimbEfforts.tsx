import {Link} from 'react-router-dom';
import type {RideClimbEffort} from '../api/climbs';
import {useDistanceUnit} from '../utils/distance';
import {elapsedTime} from '../utils/rideFormat';
import {climbFacts, effortFacts} from '../utils/climbFormat';
import './rideHighlights.css';

// The ride's efforts on climbs, each linking to the climb and, with the timeline loaded, showing its stretch.
// climbsPath is the climbs page to link to: the rider's own, or a coach's view of the athlete's.
export default function RideClimbEfforts({efforts, onFocus, climbsPath = '/performance/climbs'}: {
 efforts: RideClimbEffort[];
 onFocus?: (start: number, duration: number) => void;
 climbsPath?: string;
}) {
 const unit = useDistanceUnit();
 return <section className="ride-analysis-panel" aria-labelledby="ride-climbs">
  <h2 id="ride-climbs">Climbs</h2>
  <ul className="ride-highlights">{efforts.map(effort => <li key={`${effort.climb_id}-${effort.start_seconds}`} className="ride-highlight">
   <span className="ride-highlight-label"><Link to={`${climbsPath}?climb=${effort.climb_id}`}>{climbFacts(effort, unit)}</Link></span>
   <strong>{elapsedTime(effort.seconds)}</strong>
   <small>{effortFacts(effort)}</small>
   {onFocus && <button type="button" className="ride-interval-focus"
    onClick={() => onFocus(effort.start_seconds, effort.end_seconds - effort.start_seconds)}
    aria-label={`Show the ${climbFacts(effort, unit)} climb on the timeline`}>Show climb</button>}
  </li>)}</ul>
 </section>;
}
