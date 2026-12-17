import {daysBetween} from '../utils/repeatability';
import './repeatability.css';

// A ride on a season chart: its id and its date (YYYY-MM-DD).
export interface SeasonRide {id: number; date: string}

export const rideDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, {month: 'short', day: 'numeric'});
const monthLabel = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, {month: 'short', year: 'numeric'});

// One value per ride as a dot over the season, oldest on the left. A table beside it carries every value as text;
// the plot's label summarises it for screen readers.
export default function SeasonChart<Ride extends SeasonRide>({label, unit, rides, value, start, end, describe}: {
 label: string; unit: string; rides: Ride[]; value: (ride: Ride) => number;
 start: string; end: string; describe: (ride: Ride) => string;
}) {
 if (!rides.length) return null;
 const values = rides.map(value);
 const low = Math.min(0, ...values);
 const high = Math.max(1, ...values);
 const step = Math.max(1, Math.ceil((high - low) / 4));
 const top = Math.ceil(high / step) * step;
 const bottom = Math.floor(low / step) * step;
 const span = Math.max(1, daysBetween(start, end));
 const x = (ride: Ride) => 100 * Math.min(1, Math.max(0, daysBetween(start, ride.date) / span));
 const y = (amount: number) => 100 * (top - amount) / (top - bottom);
 const ticks = [bottom, (top + bottom) / 2, top].filter((tick, index, all) => all.indexOf(tick) === index);
 const latest = rides[rides.length - 1];
 const summary = `${label}: ${rides.length} rides from ${rideDate(rides[0].date)} to ${rideDate(latest.date)}, `
  + `lowest ${Math.min(...values)}${unit}, highest ${Math.max(...values)}${unit}, latest ${describe(latest)}.`;
 return <figure className="repeatability-chart">
  <figcaption>{label}</figcaption>
  <div className="repeatability-plot" role="img" aria-label={summary}>
   {ticks.map(tick => <div className="repeatability-gridline" key={tick} style={{top: `${y(tick)}%`}} aria-hidden="true">
    <span>{Math.round(tick * 10) / 10}</span>
   </div>)}
   {rides.map((ride, index) => <span key={ride.id} className="repeatability-dot" aria-hidden="true"
    style={{left: `${x(ride)}%`, top: `${y(values[index])}%`}}/>)}
  </div>
  <div className="repeatability-ticks" aria-hidden="true"><span>{monthLabel(start)}</span><span>{monthLabel(end)}</span></div>
 </figure>;
}
