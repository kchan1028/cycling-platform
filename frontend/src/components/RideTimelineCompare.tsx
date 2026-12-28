import {useEffect, useRef, useState} from 'react';
import {getPastRides, getRideTimeline, type PastRide, type RideTimelineData} from '../api/rideAnalysis';
import {elapsedTime} from '../utils/rideFormat';
import RideTimeline, {type TimelineComparison, type TimelineRange} from './RideTimeline';
import RouteCoverage from './RouteCoverage';
import {STRAVA_ENABLED} from '../features';

const dateFormat = new Intl.DateTimeFormat(undefined, {month: 'short', day: 'numeric'});
const CACHED_TIMELINES = 5;

export default function RideTimelineCompare({rideId, data, range, setRange, coachView, routeName, selection, onSelectRange, timeFocusRevision}: {
 rideId: string;
 data: RideTimelineData;
 range: TimelineRange;
 setRange: (range: TimelineRange) => void;
 coachView: boolean;
 routeName?: string;
 timeFocusRevision: number;
 selection?: TimelineRange;
 onSelectRange?: (range: TimelineRange) => void;
}) {
 const [rides, setRides] = useState<PastRide[]>();
 const [listError, setListError] = useState(false);
 const [sameRoute, setSameRoute] = useState(false);
 const [chosen, setChosen] = useState('');
 const [compare, setCompare] = useState<TimelineComparison | null>(null);
 const [status, setStatus] = useState('');
 const [needsFile, setNeedsFile] = useState(false);
 const [file, setFile] = useState<File>();
 const [pending, setPending] = useState(false);
 const [distanceAxis, setDistanceAxis] = useState(false);
 const [distanceRange, setDistanceRange] = useState<TimelineRange>({start: 0, end: 0});
 const loading = useRef<AbortController>();
 const cache = useRef(new Map<number, RideTimelineData>());

 useEffect(() => {
  if (coachView) return;
  const controller = new AbortController();
  setRides(undefined);
  setListError(false);
  getPastRides(rideId, controller.signal, sameRoute).then(result => {
   if (!controller.signal.aborted) setRides(result);
  }).catch(() => {
   if (!controller.signal.aborted) setListError(true);
  });
  return () => controller.abort();
 }, [rideId, coachView, sameRoute, routeName]);

 useEffect(() => () => loading.current?.abort(), []);
 useEffect(() => setDistanceAxis(false), [timeFocusRevision]);

 // A replacement FIT recording or a changed route invalidates the current comparison.
 useEffect(() => {
  clearComparison();
 }, [data, routeName]);

 function clearComparison() {
  loading.current?.abort();
  setChosen('');
  setCompare(null);
  setStatus('');
  setNeedsFile(false);
  setFile(undefined);
  setPending(false);
  setDistanceAxis(false);
 }

 function choose(id: string) {
  clearComparison();
  setChosen(id);
  const ride = rides?.find(entry => String(entry.id) === id);
  if (!ride) return;
  if (ride.has_strava === false) setNeedsFile(true);
  else void load(ride, 'strava');
 }

 async function load(ride: PastRide, source: File | 'strava') {
  loading.current?.abort();
  const controller = new AbortController();
  loading.current = controller;
  setPending(true);
  setStatus(`Loading ${ride.name}…`);
  try {
   let timeline = source === 'strava' ? cache.current.get(ride.id) : undefined;
   if (!timeline) timeline = await getRideTimeline(String(ride.id), source, controller.signal);
   if (controller.signal.aborted) return;
   if (source === 'strava') {
    cache.current.delete(ride.id);
    cache.current.set(ride.id, timeline);
    if (cache.current.size > CACHED_TIMELINES) cache.current.delete(cache.current.keys().next().value!);
   }
   const fits = Math.ceil(data.elapsed_seconds / timeline.bucket_seconds);
   const shared = (Object.keys(data.series) as (keyof typeof data.series)[])
    .some(key => data.series[key]?.some(Boolean) && timeline.series[key]?.slice(0, fits).some(Boolean));
   if (!shared && !(sameRoute && data.distance && timeline.distance)) {
    setStatus(`${ride.name} recorded none of the same sensors as this ride, so there is nothing to lay over it.`);
    return;
   }
   setCompare({label: `${ride.name}, ${dateFormat.format(new Date(`${ride.date}T12:00:00`))}`, data: timeline});
   if (sameRoute && data.distance && timeline.distance) {
    setDistanceRange({start: 0, end: Math.max(data.distance.end_metres, timeline.distance.end_metres)});
    setDistanceAxis(true);
   }
   setNeedsFile(false);
   setStatus('');
  } catch (error) {
   if (!controller.signal.aborted) {
    setStatus(`Couldn’t load ${ride.name}: ${error instanceof Error ? error.message : 'Try again.'}`);
    if (sameRoute) setNeedsFile(true);
   }
  } finally {
   if (!controller.signal.aborted) setPending(false);
  }
 }

 const currentDistance = data.distance;
 const earlierDistance = compare?.data.distance;
 const canCompareDistance = Boolean(sameRoute && currentDistance && earlierDistance);
 const selectedRide = rides?.find(entry => String(entry.id) === chosen);
 const showDistance = distanceAxis && canCompareDistance;

 return <>
  {!coachView && (routeName || !!rides?.length) && <div className="ride-chart-compare">
   {routeName && <label>
    <span>Find a ride</span>
    <select value={sameRoute ? 'route' : 'recent'} onChange={event => {
     clearComparison();
     setRides(undefined);
     setSameRoute(event.target.value === 'route');
    }}>
     <option value="recent">{STRAVA_ENABLED ? 'Recent Strava rides' : 'Recent rides'}</option>
     <option value="route">Same route · {routeName}</option>
    </select>
   </label>}
   {!!rides?.length && <label>
    <span>Compare with an earlier ride</span>
    <select value={chosen} onChange={event => choose(event.target.value)}>
     <option value="">None</option>
     {rides.map(ride => <option key={ride.id} value={ride.id}>
      {ride.name} · {dateFormat.format(new Date(`${ride.date}T12:00:00`))} · {elapsedTime(ride.duration_seconds)}{ride.is_indoor ? ' · indoor' : ''}
     </option>)}
    </select>
   </label>}
   {selectedRide && needsFile && <form className="ride-compare-fit" onSubmit={event => {
    event.preventDefault();
    if (file) void load(selectedRide, file);
   }}>
    <label>Original FIT file for {selectedRide.name}
     <input key={chosen} type="file" accept=".fit" onChange={event => setFile(event.target.files?.[0])}/>
    </label>
    <button className="outline" type="submit" disabled={!file || pending}>Load comparison FIT</button>
   </form>}
   {listError && <p role="status">Couldn’t load earlier rides.</p>}
   {sameRoute && rides?.length === 0 && <p>No earlier rides saved under this route.</p>}
   <p aria-live="polite">{status || (compare && `Dashed line: ${selectedRide?.name}, aligned by ${showDistance ? 'recorded distance' : 'elapsed time'}.`)}</p>
  </div>}
  {canCompareDistance && <div className="ride-chart-filters ride-distance-axis" role="group" aria-label="Timeline axis">
   <button className="outline" type="button" aria-pressed={!showDistance} onClick={() => setDistanceAxis(false)}>Elapsed time</button>
   <button className="outline" type="button" aria-pressed={showDistance} onClick={() => setDistanceAxis(true)}>Distance</button>
  </div>}
  {sameRoute && compare && !canCompareDistance && <p className="ride-chart-missing">Distance view needs recorded distance in both rides.</p>}
  {showDistance && currentDistance && earlierDistance && <RouteCoverage current={currentDistance} previous={earlierDistance}/>}
  <RideTimeline key={showDistance ? 'distance' : 'time'} data={data}
   range={showDistance ? distanceRange : range} setRange={showDistance ? setDistanceRange : setRange}
   compare={compare} distanceAxis={showDistance} selection={showDistance ? undefined : selection}
   onSelectRange={showDistance ? undefined : onSelectRange}/>
 </>;
}
