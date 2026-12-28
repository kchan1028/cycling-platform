import {ArrowRight} from 'lucide-react';
import {Link} from 'react-router-dom';
import type {Ride} from '../types/types';
import {dateKey, weekDays} from '../utils/calendarDates';
import {formatDistance, useDistanceUnit} from '../utils/distance';
import {isCyclingRide} from '../utils/rideFormat';
import ChartHeading from './ChartHeading';
import {weekRidesFinding} from '../utils/chartFindings';
import './weeklyRideSummary.css';
import {STRAVA_ENABLED} from '../features';

type Props = {
 activities: Ride[];
 status: 'loading' | 'ready' | 'error';
 onRetry: () => void;
};

const shortDate = new Intl.DateTimeFormat(undefined, {month: 'short', day: 'numeric'});
const weekday = new Intl.DateTimeFormat(undefined, {weekday: 'short'});
const fullDay = new Intl.DateTimeFormat(undefined, {weekday: 'long', month: 'long', day: 'numeric'});

function duration(seconds: number) {
 if (seconds > 0 && seconds < 60) return '<1 min';
 const minutes = Math.round(seconds / 60);
 const hours = Math.floor(minutes / 60);
 const remainder = minutes % 60;
 return hours ? (remainder ? `${hours}h ${remainder}m` : `${hours}h`) : `${minutes} min`;
}

export default function WeeklyRideSummary({activities, status, onRetry}: Props) {
 const unit = useDistanceUnit();
 const today = new Date();
 const todayKey = dateKey(today);
 const days = weekDays(today).map(date => ({date, key: dateKey(date), seconds: 0}));
 const byDate = new Map(days.map(day => [day.key, day]));
 let latest: {ride: Ride; started: Date} | undefined;
 let count = 0;
 let seconds = 0;
 let distance = 0;
 let hasDistance = false;

 for (const ride of activities) {
  if (!isCyclingRide(ride)) continue;
  const started = new Date(ride.started_at);
  if (!Number.isFinite(started.getTime()) || started > today) continue;
  if (!latest || started > latest.started) latest = {ride, started};

  const day = byDate.get(dateKey(started));
  if (!day) continue;
  count += 1;
  day.seconds += ride.duration_seconds;
  seconds += ride.duration_seconds;
  if (ride.distance_km != null) {
   distance += ride.distance_km;
   hasDistance = true;
  }
 }

 const peak = Math.max(1, ...days.map(day => day.seconds));

 return (
  <section className="weekly-rides" aria-label="This week’s rides">
   <div className="weekly-rides-heading">
    <div>
     <ChartHeading kind="This week’s rides" finding={status === 'loading' ? 'Loading this week’s rides' : status === 'error' ? 'Couldn’t load this week’s rides'
      : weekRidesFinding(count, duration(seconds))}/>
     <p>{shortDate.formatRange(days[0].date, days[6].date)}</p>
    </div>
    <Link to="/plan" className="weekly-rides-link">View weekly plan <ArrowRight size={16} aria-hidden="true"/></Link>
   </div>
   {status === 'loading' && <p role="status">Loading rides…</p>}
   {status === 'error' && <div className="weekly-rides-error">
    <p role="status">Couldn’t load rides.</p>
    <button type="button" className="outline" onClick={onRetry}>Try again</button>
   </div>}
   {status === 'ready' && <div className="weekly-rides-body">
    <div>
     <dl className="weekly-rides-totals">
      <div><dt>Rides</dt><dd>{count}</dd></div>
      <div><dt>Ride time</dt><dd>{duration(seconds)}</dd></div>
      <div><dt>Distance</dt><dd>{count && !hasDistance ? '—' : formatDistance(distance, unit)}</dd></div>
     </dl>
     {count > 0 ? <ul className="weekly-rides-chart" aria-label="Ride time by day">
      {days.map(day => {
       const isToday = day.key === todayKey;
       const isFuture = day.key > todayKey;
       const label = isFuture ? 'Upcoming' : duration(day.seconds);
       return <li key={day.key} className="weekly-rides-day" aria-current={isToday ? 'date' : undefined}>
        <span className="weekly-rides-visually-hidden">{fullDay.format(day.date)} · {label}</span>
        <div aria-hidden="true" className="weekly-rides-column">
         <span className="weekly-rides-value">{isFuture ? '–' : label}</span>
         <span className="weekly-rides-track" data-future={isFuture}>
          <span className="weekly-rides-bar" style={{height: `${100 * day.seconds / peak}%`}}/>
         </span>
         <span className="weekly-rides-day-label">{weekday.format(day.date)}</span>
        </div>
       </li>;
      })}
     </ul> : <p className="weekly-rides-empty">No rides recorded this week.</p>}
    </div>
    {latest ? <div className="weekly-rides-latest">
     <h3>Latest ride</h3>
     <strong>{latest.ride.name || `Activity #${latest.ride.id}`}</strong>
     <p>{shortDate.format(latest.started)} · {duration(latest.ride.duration_seconds)}</p>
     <Link to={`/activities/${latest.ride.id}`} state={{from: '/today'}} className="weekly-rides-link">
      Review ride <ArrowRight size={16} aria-hidden="true"/>
     </Link>
    </div> : <div className="weekly-rides-latest">
     <p>{STRAVA_ENABLED ? 'Sync Strava or import' : 'Import'} a FIT recording to see your rides here.</p>
     <Link to="/activities" className="weekly-rides-link">Open Activities <ArrowRight size={16} aria-hidden="true"/></Link>
    </div>}
   </div>}
  </section>
 );
}
