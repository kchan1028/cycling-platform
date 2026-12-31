import React, {useCallback, useEffect, useRef, useState} from 'react';
import {ArrowLeft, ExternalLink} from 'lucide-react';
import {Link, useLocation, useParams} from 'react-router-dom';
import type {Ride} from '../types/types';
import {getBikes, setRideBike, type Bike} from '../api/bikes';
import ShareLinkButton from '../components/ShareLinkButton';
import {
 downloadRideRecording, getRide, getRideTimeline, keepRideRecording, removeRideRecording,
 type RecordingInput, type RideTimelineData, type SensorCorrectionStatus,
} from '../api/rideAnalysis';
import {formatDistance, useDistanceUnit} from '../utils/distance';
import {elapsedTime, isCyclingRide, powerSourceLabel} from '../utils/rideFormat';
import {POWER_CURVE_PATH} from '../utils/comparisonPeriods';
import RideRouteMap from '../components/RideRouteMap';
import {type TimelineRange} from '../components/RideTimeline';
import RideTimelineCompare from '../components/RideTimelineCompare';
import RideSensorCorrections from '../components/RideSensorCorrections';
import RecordedRideIntervals from '../components/RecordedRideIntervals';
import RideRacePacingReview from '../components/RideRacePacingReview';
import {RideIntervalResults} from '../components/RideIntervalAnalysis';
import WorkoutAlignment from '../components/WorkoutAlignment';
import RideBestEfforts from '../components/RideBestEfforts';
import RideComparisonPanel from '../components/RideComparison';
import RideHighlights from '../components/RideHighlights';
import RideClimbEfforts from '../components/RideClimbEfforts';
import {scanRideClimbs} from '../api/climbs';
import PedalQuadrants from '../components/PedalQuadrants';
import RideTimeInZones from '../components/RideTimeInZones';
import RepeatRideComparison from '../components/RepeatRideComparison';
import RideDragTest from '../components/RideDragTest';
import RideFueling from '../components/RideFueling';
import RideRaceMark from '../components/RideRaceMark';
import RideRaceType from '../components/RideRaceType';
import SessionFeel from '../components/SessionFeel';
import RideConversation from '../components/RideConversation';
import '../components/rideDetails.css';
import './rideAnalysis.css';
import AnalysisLineChart from '../components/AnalysisLineChart';
import ChartHeading from '../components/ChartHeading';
import {wPrimeFinding, wPrimePastFinding} from '../utils/chartFindings';
import {STRAVA_ENABLED} from '../features';

// Asks for a ride's climb scan at most this many times per visit, this far apart after the first.
const CLIMB_SCAN_TRIES = 3;
const CLIMB_SCAN_RETRY_MS = 30_000;

export default function RideAnalysis() {
 // athleteId is set on a coach's read-only view of a coached athlete's ride.
 const {rideId = '', athleteId} = useParams();
 const location = useLocation();
 const from = location.state?.from;
 const back = athleteId ? (from === '/coaching' ? {path: '/coaching', label: 'Coaching'} :
   {path: `/coaching/${athleteId}`, label: 'Athlete calendar'}) :
  from === '/today' ? {path: '/today', label: 'Today'} :
  from === '/plan' ? {path: '/plan', label: 'This Week'} :
  from === '/calendar' ? {path: '/calendar', label: 'Calendar'} :
  from === POWER_CURVE_PATH ? {path: POWER_CURVE_PATH, label: '90-day power curve'} :
  // The recap passes its own address, month included, so Back returns to the same month.
  typeof from === 'string' && from.startsWith('/performance/recap') ? {path: from, label: 'Monthly recap'} :
  typeof from === 'string' && from.startsWith('/performance/benchmarks') ? {path: from, label: 'Benchmarks'} :
   {path: '/activities', label: 'Activities'};
 // Activities' "Add FIT file" opens the FIT loader.
 const askedForFit = new URLSearchParams(location.search).get('fit') === '1';
 return <RideAnalysisPage key={`${athleteId}-${rideId}`} rideId={rideId} athleteId={athleteId} back={back} askedForFit={askedForFit}/>;
}

function RideAnalysisPage({rideId, athleteId, back, askedForFit}: {rideId: string; athleteId?: string; back: {path: string; label: string}; askedForFit: boolean}) {
 const coachView = !!athleteId;
 const unit = useDistanceUnit();
 const [ride, setRide] = useState<Ride | null>(null);
 const [rideError, setRideError] = useState('');
 const [rideMissing, setRideMissing] = useState(false);
 const [attempt, setAttempt] = useState(0);
 const [file, setFile] = useState<File | null>(null);
 const [recording, setRecording] = useState<{data: RideTimelineData; input: RecordingInput}>();
 const [bikes, setBikes] = useState<Bike[]>([]);
 const [bikeError, setBikeError] = useState('');
 const [bikeSaving, setBikeSaving] = useState(false);
 const [keepState, setKeepState] = useState<{busy: boolean; msg: string; ok: boolean}>({busy: false, msg: '', ok: true});
 const [timelineError, setTimelineError] = useState('');
 const [alignmentError, setAlignmentError] = useState('');
 const [pending, setPending] = useState(false);
 const [refreshRevision, setRefreshRevision] = useState(0);
 const [outdatedRecording, setOutdatedRecording] = useState(false);
 const [timeFocusRevision, setTimeFocusRevision] = useState(0);
 const [raceChanged, setRaceChanged] = useState(false);
 const [range, setRange] = useState<TimelineRange>({start: 0, end: 0});
 const timelineRequest = useRef<AbortController>();
 const timelineHeading = useRef<HTMLHeadingElement>(null);

 useEffect(() => {
  if (coachView) return;
  let current = true;
  getBikes().then(list => { if (current) setBikes(list); }).catch(() => {});   // optional: no picker without bikes
  return () => { current = false; };
 }, [coachView]);

 useEffect(() => {
  const controller = new AbortController();
  getRide(rideId, controller.signal, athleteId).then(data => {
   if (!controller.signal.aborted) setRide(data);
  }).catch(error => {
   if (controller.signal.aborted) return;
   setRideMissing(error.status === 404);
   setRideError(error.status === 404
    ? 'We couldn’t find this ride. It may have been deleted, or the link may be wrong.' : error.message);
  });
  return () => controller.abort();
 }, [rideId, athleteId, attempt]);

 // A ride not yet scanned for climbs is scanned on its first open; a coach's view never scans. While the
 // server says the scan is still pending (another tab is scanning it, or Strava failed), ask again a few times.
 const climbsPending = !coachView && Boolean(ride?.climbs_pending);
 const [climbScans, setClimbScans] = useState(0);
 useEffect(() => {
  if (!climbsPending || climbScans >= CLIMB_SCAN_TRIES) return;
  const controller = new AbortController();
  const timer = window.setTimeout(() => {
   scanRideClimbs(rideId, controller.signal).then(reply => {
    if (controller.signal.aborted) return;
    setRide(current => current && {...current, climb_efforts: reply.climb_efforts, climbs_pending: reply.climbs_pending});
    if (reply.climbs_pending) setClimbScans(previous => previous + 1);
   }).catch(() => {});   // optional: the scheduled scan finds them later
  }, climbScans ? CLIMB_SCAN_RETRY_MS : 0);
  return () => { window.clearTimeout(timer); controller.abort(); };
 }, [rideId, climbsPending, climbScans]);

 const loadTimeline = useCallback(async (source: RecordingInput, workoutStart?: number, refreshing = false) => {
  if (timelineRequest.current) return;
  const controller = new AbortController();
  timelineRequest.current = controller;
  setPending(true);
  setTimelineError('');
  setAlignmentError('');
  try {
   const data = await getRideTimeline(rideId, source, controller.signal, athleteId, workoutStart);
   if (controller.signal.aborted) return;
   setRecording({data, input: source});
   setOutdatedRecording(false);
   if (data.sensor_correction?.revision) setRefreshRevision(previous => previous + 1);
   setRange(previous => workoutStart !== undefined && previous.end <= data.elapsed_seconds
    ? previous : {start: 0, end: data.elapsed_seconds});
  } catch (error) {
   if (!controller.signal.aborted) {
    if (workoutStart === undefined || refreshing) setTimelineError(error.message);
    else setAlignmentError(error.message);
   }
  } finally {
   if (timelineRequest.current === controller) timelineRequest.current = undefined;
   if (!controller.signal.aborted) setPending(false);
  }
 }, [rideId, athleteId]);

 // W′ balance is worked out for races, so the open analysis is read again once the rider marks or unmarks one. A
 // recording still loading finishes first, so the one read again is the one left open.
 useEffect(() => {
  if (!raceChanged || pending) return;
  setRaceChanged(false);
  if (recording) void loadTimeline(recording.input, recording.data.workout_start_seconds, true);
 }, [raceChanged, pending, recording, loadTimeline]);

 async function refreshCorrections(states: SensorCorrectionStatus[]) {
  setRefreshRevision(previous => previous + 1);
  if (recording && states.some(state => state.recording_key === recording.data.sensor_correction?.recording_key && state.needs_refresh)) {
   setOutdatedRecording(true);
   await loadTimeline(recording.input, recording.data.workout_start_seconds, true);
  }
 }

 function focusTimeline(start: number, duration: number) {
  if (!recording) return;
  const end = Math.min(start + duration, recording.data.elapsed_seconds);
  if (start >= end) return;
  setRange({start, end});
  setTimeFocusRevision(revision => revision + 1);
  timelineHeading.current?.focus();
 }

 function renderTimeline(selection?: TimelineRange, onSelectRange?: (selected: TimelineRange) => void) {
  if (!recording || outdatedRecording) return null;
  if (!Object.keys(recording.data.series).length) return <p>{recording.data.sensor_correction?.exclusions.length
   ? 'No sensor samples remain after exclusions.' : 'No sensor samples were recorded for the timeline.'}</p>;
  return <RideTimelineCompare key={`${recording.input === 'strava' ? 'strava' : 'fit'}:${ride?.repeat_sessions?.route?.name ?? ''}`} rideId={rideId}
   data={recording.data} timeFocusRevision={timeFocusRevision} range={range} setRange={setRange} coachView={coachView} routeName={ride?.repeat_sessions?.route?.name}
   selection={selection} onSelectRange={onSelectRange}/>;
 }

 const analysis = outdatedRecording ? undefined : recording;
 const balanceReason = analysis?.data.w_prime_balance_reason ??
  (recording && !recording.data.series.power?.some(Boolean) ? 'no_power' : null);
 const decoupling = analysis?.data.aerobic_decoupling;
 const highlights = outdatedRecording ? [] : analysis?.data.highlights ?? ride?.highlights ?? [];
 const zones = analysis?.data.time_in_zones;
 const fromStrava = ride?.source === 'strava' || !!ride?.strava_id;
 const kept = coachView ? null : ride?.saved_recording ?? null;
 // A coach learns only that the athlete kept a file, and opens its timeline.
 const hasKept = coachView ? ride?.has_recording === true : !!kept;
 // The FIT file the rider kept opens first (their own recording); otherwise Strava's streams.
 const opening: RecordingInput | null = hasKept ? 'saved' : fromStrava ? 'strava' : null;
 // Opened once, when the ride first loads: keeping or removing a file later doesn't replace what the
 // rider is looking at (removing the file in use is handled where it's removed).
 const opened = useRef(false);
 useEffect(() => {
  if (!ride || opened.current) return;
  opened.current = true;
  if (opening) void loadTimeline(opening);
 }, [ride, opening, loadTimeline]);
 useEffect(() => () => {
  timelineRequest.current?.abort();
  timelineRequest.current = undefined;
 }, []);

 async function keepFile(chosen: File) {
  setKeepState({busy: true, msg: '', ok: true});
  try {
   const {saved_recording} = await keepRideRecording(rideId, chosen);
   setRide(previous => previous && {...previous, saved_recording});
   setKeepState({busy: false, ok: true, msg: 'Saved with the ride. It opens here next time.'});
  } catch (error) { setKeepState({busy: false, ok: false, msg: error.message}); }
 }

 async function removeFile() {
  setKeepState({busy: true, msg: '', ok: true});
  try {
   await removeRideRecording(rideId);
   setRide(previous => previous && {...previous, saved_recording: null});
   // The analysis can't stay on a file that's gone; a Strava ride reopens from Strava.
   if (recording?.input === 'saved') {
    setRecording(undefined);
    if (fromStrava) void loadTimeline('strava');
   }
   setKeepState({busy: false, ok: true, msg: 'Saved FIT file removed.'});
  } catch (error) { setKeepState({busy: false, ok: false, msg: error.message}); }
 }

 const recordingLabel = !recording ? null : recording.input === 'strava' ? 'Strava streams'
  : recording.input === 'saved' ? coachView ? 'the athlete’s FIT file' : `Your saved FIT file${kept ? ` (${kept.filename})` : ''}` : `FIT file ${recording.input.name}`;

 const formatNumber = (value: number | null | undefined, unitLabel: string) =>
  value == null ? '—' : `${Math.round(value).toLocaleString()} ${unitLabel}`;
 const averageSpeed = ride && ride.distance_km != null && ride.duration_seconds > 0 ? ride.distance_km * 3600 / ride.duration_seconds : null;
 const speed = averageSpeed == null ? '—' : unit === 'mi'
  ? `${(averageSpeed / 1.609344).toFixed(1)} mph` : `${averageSpeed.toFixed(1)} km/h`;
 const stats = ride ? [
  ['Distance', ride.distance_km == null ? '—' : formatDistance(ride.distance_km, unit)],
  ['Moving time', elapsedTime(ride.duration_seconds)],
  ['Average speed', speed],
  ['Elevation gain', formatNumber(ride.elevation_m == null ? null : ride.elevation_m * (unit === 'mi' ? 3.28084 : 1), unit === 'mi' ? 'ft' : 'm')],
  ['Normalized power', formatNumber(ride.normalized_power, 'W')],
  ['Average power', formatNumber(ride.avg_power, 'W'),
   ride.avg_power != null && ride.avg_power_source ? powerSourceLabel[ride.avg_power_source] : undefined],
  ['Average heart rate', formatNumber(ride.avg_hr, 'bpm')],
  ['Average cadence', formatNumber(ride.avg_cadence, 'rpm')],
  ['Training load', formatNumber(ride.training_load, 'TSS')],
 ] : [];
 const imported = ride?.import_context;
 const recorder = imported?.device_name || imported?.manufacturer?.replaceAll('_', ' ');
 const savedLaps = imported?.lap_starts ?? [];

 return <div className="ride-analysis-page">
  <Link className="ride-page-back" to={back.path}><ArrowLeft size={17} aria-hidden="true"/>
   {back.label}
  </Link>
  {rideError && <div>
   <p role="alert">{rideError}</p>
   {!rideMissing && <button type="button" className="outline" onClick={() => {setRideError(''); setAttempt(previous => previous + 1);}}>Try again</button>}
  </div>}
  {!ride && !rideError && <p role="status">Loading ride…</p>}
  {ride && <>
   <section className="ride-analysis-summary" aria-labelledby="ride-page-title">
    <header className="ride-analysis-header">
     <div>
      <h1 id="ride-page-title">{ride.name || `Activity #${ride.id}`}</h1>
      <p>{new Date(ride.started_at).toLocaleString(undefined, {dateStyle: 'long', timeStyle: 'short'})}</p>
     </div>
     {!!ride.strava_id && <a className="ride-source-link" href={`https://www.strava.com/activities/${ride.strava_id}`}
      target="_blank" rel="noreferrer">View on Strava <ExternalLink size={14} aria-hidden="true"/></a>}
    </header>
    {ride.description && <p className="ride-analysis-description">{ride.description}</p>}
    <dl className="ride-analysis-stats">
     {stats.map(([label, value, note]) => <div key={label}>
      <dt>{label}</dt><dd>{value}{note && <small>{note}</small>}</dd>
     </div>)}
    </dl>
    {!!recording?.data.sensor_correction?.revision && <p className="ride-import-context">Ride summary shows the imported values.</p>}
    {recorder && <p className="ride-import-context">Recorded with <strong>{recorder}</strong></p>}
    {recordingLabel && <p className="ride-import-context">Analysis from <strong>{recordingLabel}</strong></p>}
    {!coachView && ride.share && <ShareLinkButton activityId={ride.id} reason={ride.share.reason}
     routeAvailable={Boolean(ride.saved_recording)}/>}
    {!coachView && bikes.length > 0 && <p className="ride-import-context">
     <label>Bike{' '}
      <select value={ride.bike ?? ''} disabled={bikeSaving} onChange={event => {
       // One save at a time, so an earlier choice can't finish last and replace a later one.
       const chosen = event.target.value === '' ? null : Number(event.target.value);
       setBikeError('');
       setBikeSaving(true);
       setRideBike(rideId, chosen).then(({bike}) => setRide(previous => previous && {...previous, bike}))
        .catch(error => setBikeError(error.message)).finally(() => setBikeSaving(false));
      }}>
       <option value="">{STRAVA_ENABLED || fromStrava ? 'By Strava gear, else your default bike' : 'Your default bike'}</option>
       {bikes.filter(bike => !bike.retired || bike.id === ride.bike).map(bike => <option key={bike.id} value={bike.id}>{bike.name}</option>)}
      </select></label>
     {bikeError && <span role="alert" className="ride-analysis-error"> {bikeError}</span>}</p>}
    {/* Strava says which of its own rides were races, and each sync would undo a mark made here. */}
    {!coachView && ride.source !== 'strava' && isCyclingRide(ride) &&
     <RideRaceMark rideId={rideId} isRace={ride.is_race === true} disabled={pending} onSaved={saved => {
      setRide(previous => previous && {...previous, ...saved});
      setRaceChanged(true);
     }}/>}
    {ride.is_race && <RideRaceType rideId={rideId} raceType={ride.race_type ?? ''}
     suggestion={ride.race_type_suggestion ?? null} coachView={coachView}/>}
    {(imported?.manual || imported?.edited) && <p className="ride-import-context">
     {imported.manual && imported.edited ? 'Manually entered and edited in Wahoo' :
      imported.manual ? 'Manually entered in Wahoo' : 'Edited in Wahoo'}
    </p>}
    {savedLaps.length > 0 && <details className="ride-import-laps">
     <summary>Recorded laps ({savedLaps.length})</summary>
     <ol>{savedLaps.map(second => <li key={second}><time dateTime={`PT${second}S`}>{elapsedTime(second)}</time></li>)}</ol>
    </details>}
   </section>

   {ride.comparison && <RideComparisonPanel comparison={ride.comparison} unit={unit}/>}
   {highlights.length > 0 && <RideHighlights highlights={highlights} onFocus={recording ? focusTimeline : undefined}/>}
   {ride.climb_efforts && ride.climb_efforts.length > 0 &&
    <RideClimbEfforts efforts={ride.climb_efforts} onFocus={recording ? focusTimeline : undefined}
     climbsPath={coachView ? `/coaching/${athleteId}/climbs` : undefined}/>}
   {/* A coach gets the GPS track only when the athlete has opted in to share route maps. */}
   {recording && (!coachView || recording.data.route) && <RideRouteMap segments={recording.data.route ?? []}/>}
   <section className="ride-analysis-panel" aria-labelledby="ride-timeline-title">
    <h2 id="ride-timeline-title" ref={timelineHeading} tabIndex={-1}>Ride timeline</h2>
    {pending && <p role="status">Loading ride samples…</p>}
    {outdatedRecording && <button type="button" className="outline" disabled={pending}
     onClick={() => recording && void loadTimeline(recording.input, recording.data.workout_start_seconds, true)}>Refresh analysis</button>}
    {timelineError && <p className="ride-analysis-error" role="alert">{timelineError}</p>}
    {!pending && fromStrava && recording?.input !== 'strava' && <button type="button" className="outline" onClick={() => void loadTimeline('strava')}>
     {recording ? 'Use Strava instead' : 'Load Strava timeline'}</button>}
    {!pending && hasKept && recording?.input !== 'saved' && <button type="button" className="outline" onClick={() => void loadTimeline('saved')}>
     {coachView && !recording ? 'Load FIT timeline' : 'Use saved FIT file'}</button>}
    {!coachView && (kept ? (
     <p className="ride-saved-recording">Saved FIT file: <strong>{kept.filename}</strong> ({Math.max(1, Math.round(kept.size_bytes / 1024))} KB).{' '}
      <button type="button" className="link-button" disabled={keepState.busy || pending}
       onClick={() => void downloadRideRecording(rideId, kept.filename).catch(error => setKeepState({busy: false, ok: false, msg: error.message}))}>Download</button>{' · '}
      <button type="button" className="link-button" disabled={keepState.busy || pending} onClick={() => void removeFile()}>Remove</button></p>
    ) : recording?.input instanceof File && (
     <p className="ride-saved-recording">
      <button type="button" className="outline" disabled={keepState.busy || pending} onClick={() => void keepFile(recording.input as File)}>
       Keep this FIT file with the ride</button> Its timeline then opens without uploading it again, for you and any coach you’ve accepted. Only you can download the file.</p>
    ))}
    {keepState.msg && <p role={keepState.ok ? 'status' : 'alert'} className={keepState.ok ? 'ride-saved-recording' : 'ride-analysis-error'}>{keepState.msg}</p>}
    {coachView ? !opening && <p>This ride has no recording you can open. The athlete can load its FIT file on their own ride page and keep it with the ride.</p> :
    <details className="ride-timeline-fit" open={askedForFit || (!fromStrava && !recording)}>
     <summary>Load route and timeline from a FIT file</summary>
     <form onSubmit={event => {event.preventDefault(); if (file) void loadTimeline(file);}}>
      <label htmlFor="ride-timeline-fit">Original FIT recording</label>
      <input id="ride-timeline-fit" type="file" accept=".fit" disabled={pending}
       onChange={event => setFile(event.target.files?.[0] ?? null)}/>
      <button type="submit" className="outline" disabled={!file || pending}>Load FIT timeline</button>
     </form>
    </details>}
    {coachView ? renderTimeline() : <RecordedRideIntervals rideId={rideId} recording={analysis}
     range={range} renderTimeline={renderTimeline} onFocus={focusTimeline} refreshRevision={refreshRevision}/>}
    {!coachView && <RideSensorCorrections rideId={rideId} data={recording?.data} range={range}
     pending={pending} outdated={outdatedRecording} onChanged={refreshCorrections}/>}
   </section>

   {zones && <RideTimeInZones power={zones.power} heartRate={zones.heart_rate} coachView={coachView}/>}

   {/* After the recording is read: opening a ride is what saves its torque and cadence when they are missing.
       The panel shows nothing for a ride recorded without both. */}
   {analysis && ride.avg_power_source !== 'estimated' &&
    <PedalQuadrants key={refreshRevision} athleteId={athleteId} activityId={rideId}/>}

   {decoupling && <section className="ride-analysis-panel" aria-labelledby="ride-decoupling">
    <h2 id="ride-decoupling">Aerobic decoupling</h2>
    <p><strong>{decoupling.percent}%</strong> · Heart rate {decoupling.first_hr} → {decoupling.second_hr} bpm</p>
    <p>Compares power per heartbeat across two halves of a steady stretch. A positive value means power per heartbeat fell.</p>
    <button className="outline" onClick={() => focusTimeline(decoupling.start_seconds, decoupling.duration_seconds)}>
     Show steady stretch · {elapsedTime(decoupling.duration_seconds)}
    </button>
   </section>}

   {analysis?.data.w_prime_balance && <section className="ride-analysis-panel" aria-label="Estimated W′ balance">
    <ChartHeading kind="Estimated W′ balance" finding={wPrimeFinding(analysis.data.w_prime_balance)}/>
    <p>Lowest balance {analysis.data.w_prime_balance.minimum_kj} kJ · Starting capacity {analysis.data.w_prime_balance.capacity_kj} kJ</p>
    {wPrimePastFinding(analysis.data.w_prime_balance) && <p>{wPrimePastFinding(analysis.data.w_prime_balance)}</p>}
    <AnalysisLineChart lines={[{color: '#8ecbff', values: analysis.data.w_prime_balance.buckets}]}
     length={analysis.data.w_prime_balance.buckets.length} startLabel="Start"
     endLabel={elapsedTime(analysis.data.elapsed_seconds)} unit="kJ"/>
    <p>Uses {coachView ? 'the athlete’s' : 'your'} fitted critical power before this ride. Gaps in the power recording leave gaps in the estimate.</p>
   </section>}

   {!outdatedRecording && !recording?.data.w_prime_balance && balanceReason === 'no_cp_fit' &&
    <p className="ride-analysis-note">
     W′ balance needs a critical power estimate fitted from hard efforts in the 90 days before this ride.{' '}
     <Link to={athleteId ? `/coaching/${athleteId}/analysis` : '/performance/analysis'}>Training analysis</Link>
    </p>}
   {!outdatedRecording && !recording?.data.w_prime_balance && balanceReason === 'no_power' &&
    <p className="ride-analysis-note">No W′ balance for this ride: it needs power from a power meter or smart trainer.</p>}
   {!outdatedRecording && !recording?.data.w_prime_balance && balanceReason === 'never_above_cp' &&
    <p className="ride-analysis-note">Recorded power did not go above critical power, so no W′ was used.</p>}

   {analysis && <section className="ride-analysis-panel" aria-labelledby="ride-best-efforts">
    <h2 id="ride-best-efforts">Best efforts</h2>
    <RideBestEfforts efforts={analysis.data.best_efforts ?? {}} onFocus={focusTimeline}/>
   </section>}

   {!coachView && recording && <RideDragTest rideId={rideId} recording={recording.data} outdated={outdatedRecording} onFocus={focusTimeline}
   onRefresh={() => void loadTimeline(recording.input, recording.data.workout_start_seconds, true)}/>}

   {analysis?.data.race_pacing_review && <RideRacePacingReview review={analysis.data.race_pacing_review}
    onFocus={Object.keys(analysis.data.series).length ? focusTimeline : undefined}/>}

   {analysis && recording && (!analysis.data.race_pacing_review || recording.data.intervals.length > 0) && <section className="ride-analysis-panel" aria-labelledby="ride-timeline-intervals">
    <h2 id="ride-timeline-intervals">Planned vs. actual intervals</h2>
    {recording.data.workout_name && <p>{recording.data.workout_name}</p>}
    {recording.data.intervals.length > 0 ? (
     <>
      {recording.data.workout_start_seconds !== undefined &&
       <WorkoutAlignment key={`${recording.input instanceof File ? recording.input.name : recording.input}-${recording.data.workout_start_seconds}`}
        currentStart={recording.data.workout_start_seconds} elapsed={recording.data.elapsed_seconds}
        lapStarts={recording.data.lap_starts ?? []} pending={pending}
        onApply={start => void loadTimeline(recording.input, start)}/>}
      {recording.data.workout_start_source === 'found' && recording.data.workout_start_found && <p className="ride-import-context">
       Workout start found from your power at {elapsedTime(recording.data.workout_start_found.start_seconds)}
       {' '}({Math.round(recording.data.workout_start_found.confidence * 100)}% match). Adjust it above if it’s off.</p>}
      {recording.data.workout_start_source === 'not_found' && <p className="ride-import-context">
       No clear workout start in the power, so the intervals start with the ride. Adjust it above if needed.</p>}
      {alignmentError && <p className="ride-analysis-error" role="alert">{alignmentError}</p>}
      <RideIntervalResults intervals={recording.data.intervals}
       resultsSource={recording.input === 'strava' ? 'Strava' : 'FIT'}
       onFocus={focusTimeline} elapsed={recording.data.workout_start_seconds === undefined
        ? undefined : recording.data.elapsed_seconds}/>
     </>
    ) : <p>{recording.data.interval_note ?? (coachView ? 'No planned workout is linked to this ride.' :
     'Link a planned workout from the ride details to compare its intervals.')}</p>}
   </section>}

   {ride.repeat_sessions && <RepeatRideComparison ride={ride} data={ride.repeat_sessions} from={back.path}
    onSaved={repeat_sessions => setRide(previous => previous && {...previous, repeat_sessions})}/>}
   <SessionFeel rideId={rideId} rpe={ride.rpe} comment={ride.rider_comment} coachView={coachView}
    onSaved={rpe => setRide(previous => previous && {...previous, rpe})}/>

   <RideFueling key={rideId} rideId={rideId} fueling={ride.fueling} coachView={coachView}/>

   <RideConversation rideId={rideId} notes={ride.coach_feedback ?? []} coachView={coachView} replyCoachIds={ride.reply_coach_ids}/>
  </>}
 </div>;
}
