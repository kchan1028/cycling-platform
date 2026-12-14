import {useEffect, useRef, useState} from 'react';
import {getPastRides, getRideTimeline, type PastRide, type RideTimelineData} from '../api/rideAnalysis';
import {elapsedTime} from '../utils/rideFormat';
import RideTimeline, {type TimelineComparison, type TimelineRange} from './RideTimeline';

const dateFormat = new Intl.DateTimeFormat(undefined, {month: 'short', day: 'numeric'});
// Earlier rides' timelines kept while this page is open, so going back to one doesn't ask Strava again.
const CACHED_TIMELINES = 5;

// The ride's timeline with an optional earlier ride laid over it. The rider picks one of their Strava
// rides from the 90 days before; its timeline loads from Strava like this one's. Coaches see no picker.
export default function RideTimelineCompare({rideId, data, range, setRange, coachView, selection, onSelectRange}: {
 rideId: string;
 data: RideTimelineData;
 range: TimelineRange;
 setRange: (range: TimelineRange) => void;
 coachView: boolean;
 selection?: TimelineRange;
 onSelectRange?: (range: TimelineRange) => void;
}) {
 const [rides, setRides] = useState<PastRide[]>();
 const [chosen, setChosen] = useState('');
 const [compare, setCompare] = useState<TimelineComparison | null>(null);
 const [status, setStatus] = useState('');
 const loading = useRef<AbortController>();
 const cache = useRef(new Map<number, RideTimelineData>());   // oldest first, newest last

 useEffect(() => {
  if (coachView) return;
  const controller = new AbortController();
  getPastRides(rideId, controller.signal).then(setRides).catch(() => {
   if (!controller.signal.aborted) setRides([]);
  });
  return () => controller.abort();
 }, [rideId, coachView]);

 useEffect(() => () => loading.current?.abort(), []);

 // A new recording of this ride (another FIT file) starts without a comparison: the earlier
 // check of shared sensors was against the old one, and a request still loading is dropped.
 useEffect(() => {
  loading.current?.abort();
  setChosen('');
  setCompare(null);
  setStatus('');
 }, [data]);

 async function choose(id: string) {
  loading.current?.abort();
  setChosen(id);
  setCompare(null);
  setStatus('');
  const ride = rides?.find(entry => String(entry.id) === id);
  if (!ride) return;
  const controller = new AbortController();
  loading.current = controller;
  try {
   let timeline = cache.current.get(ride.id);
   if (timeline) {
    cache.current.delete(ride.id);   // re-added below as the most recent
   } else {
    setStatus(`Loading ${ride.name}…`);
    timeline = await getRideTimeline(String(ride.id), 'strava', controller.signal);
    if (controller.signal.aborted) return;
   }
   cache.current.set(ride.id, timeline);
   if (cache.current.size > CACHED_TIMELINES) cache.current.delete(cache.current.keys().next().value!);
   // Only readings within this ride's length can be drawn on its chart.
   const fits = Math.ceil(data.elapsed_seconds / timeline.bucket_seconds);
   const shared = (Object.keys(data.series) as (keyof typeof data.series)[])
    .filter(key => data.series[key]?.some(Boolean) && timeline.series[key]?.slice(0, fits).some(Boolean));
   if (!shared.length) {
    setStatus(`${ride.name} recorded none of the same sensors as this ride, so there is nothing to lay over it.`);
    return;
   }
   setCompare({label: `${ride.name}, ${dateFormat.format(new Date(`${ride.date}T12:00:00`))}`, data: timeline});
   setStatus(`Dashed line: ${ride.name}, aligned by elapsed time.`);
  } catch (error) {
   if (!controller.signal.aborted) setStatus(`Couldn’t load ${ride.name}: ${error.message}`);
  }
 }

 return <>
  {!coachView && rides && rides.length > 0 && <div className="ride-chart-compare">
   <label>
    <span>Compare with an earlier ride</span>
    <select value={chosen} onChange={event => void choose(event.target.value)}>
     <option value="">None</option>
     {rides.map(ride => <option key={ride.id} value={ride.id}>
      {ride.name} · {dateFormat.format(new Date(`${ride.date}T12:00:00`))} · {elapsedTime(ride.duration_seconds)}{ride.is_indoor ? ' · indoor' : ''}
     </option>)}
    </select>
   </label>
   <p aria-live="polite">{status}</p>
  </div>}
  <RideTimeline data={data} range={range} setRange={setRange} compare={compare} selection={selection} onSelectRange={onSelectRange}/>
 </>;
}
