import {Link} from 'react-router-dom';
import type {FuelingFade as Fade, FuelingFadeRide} from '../types/types';
import {
 carbsRange, DECOUPLING_REASON, loggedButLeftOut, measureBasis, measureFinding, measureName, measureValue, RETENTION_REASON, RIDE_REASON, roomForSplit,
 valueRange, type Measure,
} from '../utils/fuelingFade';
import MissingData from './MissingData';
import RideScatter from './RideScatter';
import RuleNote from './RuleNote';
import './fuelingFade.css';

const shortDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, {month: 'short', day: 'numeric'});
const value = (ride: FuelingFadeRide, measure: Measure) => measure === 'decoupling' ? ride.decoupling : ride.retention_pct;

// Lab's Fueling card: carbohydrate an hour on the rider's long rides against decoupling and against power after
// 2,000 kJ as a share of fresh. Every point is a link to its ride; the table under the charts is the text alternative,
// so nothing depends on hover or colour.
export default function FuelingFade({fade}: {fade: Fade}) {
 const leftOut = fade.left_out.reduce((sum, group) => sum + group.count, 0);
 return <div className="fueling-fade">
  <p>{fade.rides.length} of {fade.considered} rides of {fade.min_minutes} minutes or more in the last {fade.months} months
   have carbohydrate logged and measured power.</p>
  <p className="fueling-fade-caveat"><strong>A pattern, not a cause.</strong> This compares your own rides. Rides with more
   carbohydrate may also differ in pace, weather or how rested you were, so it can’t show that fueling made the difference.</p>
  {fade.rides.length === 0
   ? <MissingData>{loggedButLeftOut(fade)
    ? 'Your rides with carbohydrate logged need measured power and an analysed recording to compare. Left out, below, says what each is missing.'
    : `Log the carbohydrate you took in the Fueling section of a ride’s page after rides of ${fade.min_minutes} minutes or more.`}</MissingData>
   : <>
    {(['decoupling', 'retention'] as Measure[]).map(measure => <Comparison key={measure} fade={fade} measure={measure}/>)}
    <details className="fueling-fade-details">
     <summary>Fueled long rides ({fade.rides.length})</summary>
     <div className="fueling-fade-table">
      <table>
       <thead><tr><th scope="col">Ride</th><th scope="col">Carbs an hour</th><th scope="col">Decoupling</th>
        <th scope="col">{measureName(fade, 'retention')}</th></tr></thead>
       <tbody>{fade.rides.map(ride => <tr key={ride.id}>
        <td><Link to={`/activities/${ride.id}`}>{ride.name}</Link><span>{shortDate(ride.date)}</span></td>
        <td>{ride.carbs_per_hour} g</td>
        <td>{ride.decoupling !== null ? `${ride.decoupling}%` : DECOUPLING_REASON[ride.decoupling_missing!]}</td>
        <td>{ride.retention_pct !== null ? measureValue('retention', ride.retention_pct) : RETENTION_REASON[ride.retention_missing!]}</td>
       </tr>)}</tbody>
      </table>
     </div>
    </details>
   </>}
  {leftOut > 0 && <details className="fueling-fade-details">
   <summary>Left out ({leftOut} {leftOut === 1 ? 'ride' : 'rides'})</summary>
   {fade.left_out.map(group => <div key={group.reason}>
    <h5>{RIDE_REASON[group.reason]} ({group.count})</h5>
    <ul>{group.rides.map(ride => <li key={ride.id}>{shortDate(ride.date)} · <Link to={`/activities/${ride.id}`}>{ride.name}</Link></li>)}</ul>
   </div>)}
  </details>}
  <RuleNote confirmed={fade.confirmed}><p>{fade.how}</p></RuleNote>
 </div>;
}

function Comparison({fade, measure}: {fade: Fade; measure: Measure}) {
 const pattern = fade[measure];
 const reasons: Record<string, string> = measure === 'decoupling' ? DECOUPLING_REASON : RETENTION_REASON;
 const missing = pattern.left_out.reduce((sum, group) => sum + group.count, 0);
 return <section className="fueling-fade-measure" aria-label={measureName(fade, measure)}>
  <h5>{measureFinding(fade, measure)}</h5>
  <p>{measureBasis(fade, measure)}</p>
  {pattern.rides > 0 && <Chart fade={fade} measure={measure}/>}
  {missing > 0 && <p className="fueling-fade-missing">Left out: {pattern.left_out.map(group =>
   `${reasons[group.reason]} (${group.count})`).join(', ')}</p>}
 </section>;
}

function Chart({fade, measure}: {fade: Fade; measure: Measure}) {
 const rides = fade.rides.filter(ride => value(ride, measure) !== null);
 const {low, high} = valueRange(measure, rides.map(ride => value(ride, measure)!));
 const pattern = fade[measure];
 const split = pattern.status === 'shown' ? pattern.split_g_per_hour : undefined;
 return <RideScatter label={`${measureName(fade, measure)} against carbohydrate an hour, one link per ride`}
  points={rides.map(ride => ({id: ride.id, x: ride.carbs_per_hour, y: value(ride, measure)!,
   label: `${ride.name}, ${shortDate(ride.date)}: ${ride.carbs_per_hour} g an hour, ${measureValue(measure, value(ride, measure)!)}`}))}
  x={{...roomForSplit({low: 0, high: carbsRange(rides.map(ride => ride.carbs_per_hour))}, split, 30), title: 'g carbohydrate an hour', tick: String}}
  y={{low, high, title: measure === 'decoupling' ? 'Decoupling %' : '% of fresh', tick: tick => `${tick}%`}}
  split={split === undefined ? undefined : {at: split, label: `${split} g`}}/>;
}
