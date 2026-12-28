import AsyncButton from '../components/AsyncButton';
import type {LoadStatus, Ride, Workout} from '../types/types';
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Activity, Heart, RefreshCw, Zap} from 'lucide-react';
import {Link} from 'react-router-dom';
import {isCyclingRide} from '../utils/rideFormat';
import LoadError from '../components/LoadError';
import RideDetailModal from '../components/RideDetailModal';
import DeviceConnection from '../components/DeviceConnection';
import DuplicateReview from '../components/DuplicateReview';
import FitArchiveImport from '../components/FitArchiveImport';
import type {FitArchiveControls} from '../hooks/useFitArchiveImport';
import type {StravaHistoryControls} from '../hooks/useStrava';
import ActivityDateField, {isActivityDate} from '../components/ActivityDateField';
import {distanceInKilometers, formatDistance, useDistanceUnit} from '../utils/distance';
import {dateKey} from '../utils/calendarDates';
import {getRideDataStatus} from '../api/rideAnalysis';
import {analyzeStravaEfforts} from '../api/trends';
import {DATA_STATUS_FILTERS, dataStatusText, matchesDataStatus, type DataStatusFilter, type RideDataStatus} from '../utils/rideDataStatus';
import './activities.css';
import {STRAVA_ENABLED} from '../features';

const ACTIVITIES_PER_PAGE = 20;

const activityType = (ride: Ride) => ride.sport_type?.trim() || 'Ride';
const typeLabel = (type: string) => type.replace(/([A-Z])([A-Z][a-z])/g, '$1 $2').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replaceAll('_', ' ');

interface StravaStatus {connected: boolean; loading: boolean; syncing: boolean; msg: string}

export default function Activities({activities, activitiesStatus, loaded, workouts, workoutsStatus, workoutsLoaded, loadWorkouts, onRideMatch, onActivitiesChange, strava, stravaHistory, fitArchive, onConnectStrava, onSyncStrava, onDisconnectStrava}: {
 activities: Ride[];
 activitiesStatus: LoadStatus;
 loaded: boolean;
 workouts: Workout[];
 workoutsStatus: LoadStatus;
 workoutsLoaded: boolean;
 loadWorkouts: () => void;
 onRideMatch: (rideId: number, workoutId: number | null) => Promise<void>;
 onActivitiesChange: () => void;
 strava: StravaStatus;
 stravaHistory: StravaHistoryControls;
 fitArchive: FitArchiveControls;
 onConnectStrava: () => Promise<void>;
 onSyncStrava: () => void;
 onDisconnectStrava: () => void;
}) {
 const distanceUnit = useDistanceUnit();
 const [minimumDistance, setMinimumDistance] = useState('');
 const [maximumDistance, setMaximumDistance] = useState('');
 const [rideSetting, setRideSetting] = useState('');
 const [raceOnly, setRaceOnly] = useState(false);
 const [filterSource, setFilterSource] = useState('all');
 const [filterType, setFilterType] = useState('');
 const [search, setSearch] = useState('');
 const [startDate, setStartDate] = useState('');
 const [endDate, setEndDate] = useState('');
 const [dataFilter, setDataFilter] = useState<DataStatusFilter>('');
 const [requestedPage, setPage] = useState(1);
 const [selectedActivityId, setSelectedActivityId] = useState<number | null>(null);
 const selectedActivity = activities.find(ride => ride.id === selectedActivityId);
 // Why each cycling ride's data is missing; an optional load, so the list works without it.
 const [dataStatus, setDataStatus] = useState<{rides: Record<string, RideDataStatus>; waiting: number} | null>(null);
 const [dataStatusError, setDataStatusError] = useState(false);
 const [retrying, setRetrying] = useState<number | null>(null);
 const [retryError, setRetryError] = useState<{id: number; msg: string} | null>(null);
 // Only the latest status request counts, so an older reply (success or failure) can't replace a newer one.
 const latestStatusRequest = useRef(0);
 const loadDataStatus = useCallback((signal?: AbortSignal) => {
  const request = ++latestStatusRequest.current;
  return getRideDataStatus(signal).then(body => {
   if (request !== latestStatusRequest.current) return;
   // A reply of the wrong shape counts as a failed load, so it can't break the list.
   if (!body || typeof body.rides !== 'object' || body.rides === null || Array.isArray(body.rides)) throw new Error('Unreadable status');
   setDataStatus({rides: body.rides, waiting: Number(body.waiting_to_import) || 0});
   setDataStatusError(false);
  }).catch(error => {
   if (error?.name === 'AbortError' || request !== latestStatusRequest.current) return;
   // Statuses from an earlier load may be out of date, so none are shown and the filter is off.
   setDataStatus(null);
   setDataStatusError(true);
  });
 }, []);
 // Again whenever the rides change (a sync, upload or decision), so new rides get a status.
 useEffect(() => {
  const controller = new AbortController();
  void loadDataStatus(controller.signal);
  return () => controller.abort();
 }, [activities, loadDataStatus]);

 async function retryAnalysis(rideId: number) {
  setRetrying(rideId);
  setRetryError(null);
  try {
   await analyzeStravaEfforts(rideId, new AbortController().signal);
   await loadDataStatus();
  } catch (error) {
   setRetryError({id: rideId, msg: error instanceof Error ? error.message : 'The analysis didn’t finish. Try again later.'});
  } finally {
   setRetrying(null);
  }
 }

 const hasWahooRides = activities.some(ride => ride.source === 'wahoo');
 const activeFilter = filterSource === 'wahoo' && !hasWahooRides ? 'all' : filterSource;
 const query = search.trim().toLowerCase();
 const types = [...new Set(activities.map(activityType))].sort((left, right) => typeLabel(left).localeCompare(typeLabel(right)));
 const activeType = types.includes(filterType) ? filterType : '';
 const from = isActivityDate(startDate) ? startDate : '';
 const to = isActivityDate(endDate) ? endDate : '';
 const minKm = minimumDistance === '' ? null : distanceInKilometers(Number(minimumDistance), distanceUnit);
 const maxKm = maximumDistance === '' ? null : distanceInKilometers(Number(maximumDistance), distanceUnit);
 const invalidDistance = (minKm !== null && (!Number.isFinite(minKm) || minKm < 0))
  || (maxKm !== null && (!Number.isFinite(maxKm) || maxKm < 0))
  || (minKm !== null && maxKm !== null && minKm > maxKm);
 const filterByDistance = minKm !== null || maxKm !== null;
 const statusFilter = dataStatus ? dataFilter : '';
 const hasFilters = Boolean(query || startDate || endDate || activeType || activeFilter !== 'all'
  || rideSetting || raceOnly || filterByDistance || statusFilter);
 const earliestYear = activities.reduce((earliest, ride) => {
  const year = new Date(ride.started_at).getFullYear();
  return year < earliest ? year : earliest;
 }, new Date().getFullYear());
 const filteredActivities = activities.filter(activity => {
  if (invalidDistance) return false;
  if ((rideSetting || raceOnly || filterByDistance) && !isCyclingRide(activity)) return false;
  const indoor = activity.is_indoor === true || activityType(activity) === 'VirtualRide';
  if (rideSetting && indoor !== (rideSetting === 'indoor')) return false;
  if (raceOnly && !activity.is_race) return false;
  if (statusFilter && !matchesDataStatus(dataStatus?.rides[activity.id], statusFilter)) return false;
  if (filterByDistance && (
   activity.distance_km == null || !Number.isFinite(activity.distance_km)
   || (minKm !== null && activity.distance_km < minKm)
   || (maxKm !== null && activity.distance_km > maxKm)
  )) return false;
  if (activeFilter !== 'all' && activity.source.toLowerCase() !== activeFilter) return false;
  if (activeType && activityType(activity) !== activeType) return false;
  if (query && !(activity.name || `Activity #${activity.id}`).toLowerCase().includes(query)) return false;
  if (!from && !to) return true;
  const day = dateKey(new Date(activity.started_at));
  return (!from || day >= from) && (!to || day <= to);
 });
 const pageCount = Math.max(1, Math.ceil(filteredActivities.length / ACTIVITIES_PER_PAGE));
 const page = Math.min(requestedPage, pageCount);
 const offset = (page - 1) * ACTIVITIES_PER_PAGE;
 const visibleActivities = filteredActivities.slice(offset, offset + ACTIVITIES_PER_PAGE);
 const sourceOptions = [{value: 'all', label: 'All'}];
 if (STRAVA_ENABLED || activities.some(activity => activity.source === 'strava')) sourceOptions.push({value: 'strava', label: 'Strava'});
 if (hasWahooRides) sourceOptions.push({value: 'wahoo', label: 'Wahoo'});
 sourceOptions.push({value: 'fit', label: 'FIT File'});

 useEffect(() => {
  setPage(previous => Math.min(previous, pageCount));
 }, [pageCount]);

 const clearFilters = () => {
  setSearch('');
  setStartDate('');
  setEndDate('');
  setFilterSource('all');
  setFilterType('');
  setMinimumDistance('');
  setMaximumDistance('');
  setRideSetting('');
  setRaceOnly(false);
  setDataFilter('');
  setPage(1);
 };

 const totalDist = filteredActivities.reduce((acc, a) => acc + (a.distance_km || 0), 0);
 const sources = [strava.connected ? 'Strava' : '', hasWahooRides ? 'Wahoo' : '', 'FIT'].filter(Boolean).join(' + ');
 const totalTSS = filteredActivities.reduce((acc, a) => acc + (a.training_load || 0), 0);

 return (
  <>
   {activitiesStatus === 'error' && <LoadError onRetry={onActivitiesChange}
    message={loaded ? 'Your activities couldn’t be refreshed, so this list may be out of date.' : 'Your activities couldn’t be loaded.'}/>}
   {loaded && <section className="stats" aria-label="Activity summary" style={{margin:'0 0 25px'}}>
    <Card label="Total Rides" value={filteredActivities.length} sub="Synced activities"/>
    <Card label="Total Distance" value={formatDistance(totalDist, distanceUnit, 0)} sub="Cumulative distance"/>
    <Card label="Total Load" value={`${Math.round(totalTSS)} TSS`} sub="Cumulative load"/>
    <Card label="Sources" value={sources !== 'FIT' ? sources : activities.length ? 'FIT only' : 'None yet'} sub="Connected integrations"/>
   </section>}
   {(STRAVA_ENABLED || strava.connected) && <div className="activities-sync" role="group" aria-label="Strava connection">
     {strava.connected ? (
      <>
       {STRAVA_ENABLED && <><button className="outline" onClick={onSyncStrava} disabled={strava.syncing} style={{cursor:'pointer', display:'flex', alignItems:'center', gap:'6px'}}>
        <RefreshCw size={17} className={strava.syncing ? 'spin' : ''}/> Sync Strava
       </button>
       {stravaHistory.running ? (
        <button type="button" className="outline" onClick={stravaHistory.pause}>Pause history import</button>
       ) : (
        <button type="button" className="outline" onClick={stravaHistory.start} disabled={strava.syncing}>
         {stravaHistory.pending ? 'Resume Strava history import' : 'Import full Strava history'}
        </button>
       )}
       {stravaHistory.needsConnection && (
        <AsyncButton className="outline" onClick={onConnectStrava}>Reconnect Strava</AsyncButton>
       )}</>}
       <button onClick={onDisconnectStrava} disabled={strava.syncing} style={{background:'transparent', color:'#ff6b6b', border:'1px solid #3b2228', padding:'8px 14px', borderRadius:'10px', fontSize:'13px', cursor:'pointer'}}>Disconnect</button>
      </>
     ) : (
      <AsyncButton onClick={onConnectStrava} style={{background:'#cc3d00', color:'#fff', border:'none', padding:'10px 16px', borderRadius:'10px', fontWeight:600, cursor:'pointer', display:'flex', alignItems:'center', gap:'6px'}}>
       <Zap size={17}/> Connect Strava
      </AsyncButton>
     )}
   </div>}

   {strava.msg && <p role="status" style={{color:'#9cff78', fontSize:'14px', margin:'16px 0 0'}}>{strava.msg}</p>}

   <DeviceConnection provider="wahoo" showRideImport onActivitiesChange={onActivitiesChange}/>

   <FitArchiveImport controls={fitArchive}/>

   {/* Rides change with a sync or upload, so new pairs show; a decision reloads the rides and totals. */}
   <DuplicateReview refresh={activities} onChanged={onActivitiesChange}/>

   <section className="activity-log" aria-labelledby="activity-log-heading">
    <h1 id="activity-log-heading">Activities ({filteredActivities.length})</h1>
    <div className="activity-log-fields">
     <label>
      Search activities
      <input type="search" value={search} onChange={event => { setSearch(event.target.value); setPage(1); }}
       placeholder="Activity name"/>
     </label>
     <label>
      Activity type
      <select value={activeType} onChange={event => { setFilterType(event.target.value); setPage(1); }}>
       <option value="">All types</option>
       {types.map(type => <option key={type} value={type}>{typeLabel(type)}</option>)}
      </select>
     </label>
     <ActivityDateField label="From date" value={startDate} earliestYear={earliestYear} initialDate={to}
      onChange={value => { setStartDate(value); setPage(1); }}/>
     <ActivityDateField label="To date" value={endDate} earliestYear={earliestYear} initialDate={from}
      onChange={value => { setEndDate(value); setPage(1); }}/>
    </div>
    <div className="activity-log-fields activity-ride-filters" role="group" aria-label="Ride filters">
     <label>Ride setting
      <select value={rideSetting} onChange={event => { setRideSetting(event.target.value); setPage(1); }}>
       <option value="">Any setting</option><option value="indoor">Indoor rides</option><option value="outdoor">Outdoor rides</option>
      </select>
     </label>
     <label>Minimum distance ({distanceUnit})
      <input type="number" min="0" step="any" value={minimumDistance}
       aria-invalid={invalidDistance} aria-describedby={invalidDistance ? 'ride-distance-error' : undefined}
       onChange={event => { setMinimumDistance(event.target.value); setPage(1); }}/>
     </label>
     <label>Maximum distance ({distanceUnit})
      <input type="number" min="0" step="any" value={maximumDistance}
       aria-invalid={invalidDistance} aria-describedby={invalidDistance ? 'ride-distance-error' : undefined}
       onChange={event => { setMaximumDistance(event.target.value); setPage(1); }}/>
     </label>
     <label>Analysis status
      <select value={statusFilter} disabled={!dataStatus}
       onChange={event => { setDataFilter(event.target.value as DataStatusFilter); setPage(1); }}>
       {DATA_STATUS_FILTERS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
     </label>
     <label className="ride-race-filter">
      <input type="checkbox" checked={raceOnly} onChange={event => { setRaceOnly(event.target.checked); setPage(1); }}/>
      Races only
     </label>
    </div>
    {invalidDistance && <p id="ride-distance-error" role="status">Enter nonnegative distances with the minimum at or below the maximum.</p>}
    {dataStatusError && <p role="status" className="activity-data-status-note">Couldn’t load why ride data is missing, so the analysis status filter is off.{' '}
     <button type="button" className="link-button" onClick={() => void loadDataStatus()}>Try again</button></p>}
    {!!dataStatus?.waiting && <p role="status" className="activity-data-status-note">
     {dataStatus.waiting === 1 ? '1 new Strava ride is' : `${dataStatus.waiting} new Strava rides are`} waiting to be imported and analysed.</p>}
    <div className="activity-log-controls">
     <div className="activity-log-sources" role="group" aria-label="Activity source">
      {sourceOptions.map(source => (
       <button key={source.value} type="button" className="outline" aria-pressed={source.value === activeFilter}
        onClick={() => { setFilterSource(source.value); setPage(1); }}>
        {source.label}
       </button>
      ))}
     </div>
     {hasFilters && <button type="button" className="outline" onClick={clearFilters}>Clear filters</button>}
    </div>

    {!loaded ? activitiesStatus === 'loading' && <p>Loading your activities…</p> : filteredActivities.length === 0 ? (
     <div className="activity-log-empty">
      <Activity size={32} aria-hidden="true"/>
      <p>{activities.length ? 'No activities match these filters.' : 'No activities synced yet.'}</p>
     </div>
    ) : (
     <>
      <div className="activity-log-controls activity-log-pagination">
       <p aria-live="polite">Showing {offset + 1}–{offset + visibleActivities.length} of {filteredActivities.length}</p>
       {pageCount > 1 && (
        <nav aria-label="Activity pages">
         <button type="button" className="outline" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
         <span>Page {page} of {pageCount}</span>
         <button type="button" className="outline" disabled={page === pageCount} onClick={() => setPage(page + 1)}>Next</button>
        </nav>
       )}
      </div>
      <div className="activity-log-rows">
       {visibleActivities.map(act => (
        <div key={act.id} style={{background:'#171e2c', border:'1px solid #252e3e', borderRadius:'14px', padding:'16px 20px'}}>
         <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', flexWrap:'wrap', gap:'15px'}}>
          <div style={{display:'flex', gap:'15px', alignItems:'center'}}>
           <div style={{width:'42px', height:'42px', borderRadius:'10px', background: act.source==='strava'?'rgba(252, 76, 2, 0.15)':'rgba(142, 203, 255, 0.15)', display:'flex', alignItems:'center', justifyContent:'center', color: act.source==='strava'?'#fc4c02':'#8ecbff'}}>
            {act.source === 'strava' ? <Zap size={22}/> : <Activity size={22}/>}
           </div>
           <div>
            <div style={{display:'flex', alignItems:'center', gap:'8px', flexWrap:'wrap', marginBottom:'2px'}}>
             <strong style={{fontSize:'17px', color:'#f5f7fb'}}>
              {isCyclingRide(act)
               ? <Link className="activity-analysis-link" to={`/activities/${act.id}`}>{act.name || `Activity #${act.id}`}</Link>
               : (act.name || `Activity #${act.id}`)}
             </strong>
             <span style={{fontSize:'10px', textTransform:'uppercase', background: act.source==='strava'?'rgba(252,76,2,0.2)':'rgba(142,203,255,0.2)', color: act.source==='strava'?'#fc4c02':'#8ecbff', padding:'2px 6px', borderRadius:'4px', fontWeight:700}}>{act.source}</span>
            </div>
            <span style={{color:'#828d9d', fontSize:'13px'}}>{new Date(act.started_at).toLocaleString(undefined, {dateStyle: 'medium', timeStyle: 'short'})} • {Math.round(act.duration_seconds/60)} mins • {formatDistance(act.distance_km, distanceUnit, 2)}</span>
            {dataStatus?.rides[act.id] && <RideDataStatusLine rideId={act.id} status={dataStatus.rides[act.id]}
             retrying={retrying === act.id} disabled={retrying !== null} error={retryError?.id === act.id ? retryError.msg : ''}
             onRetry={() => void retryAnalysis(act.id)} onConnectStrava={onConnectStrava}/>}
           </div>
          </div>

          <div style={{display:'flex', gap:'20px', alignItems:'center', flexWrap:'wrap'}}>
           <div style={{textAlign:'center'}}><small style={{color:'#828d9d', display:'block', fontSize:'11px'}}>Avg Power</small><strong style={{fontSize:'15px', color:'#9cff78'}}>{act.avg_power ? `${Math.round(act.avg_power)} W` : '—'}</strong></div>
           <div style={{textAlign:'center'}}><small style={{color:'#828d9d', display:'block', fontSize:'11px'}}>Norm Power</small><strong style={{fontSize:'15px', color:'#9cff78'}}>{act.normalized_power ? `${Math.round(act.normalized_power)} W` : '—'}</strong></div>
           <div style={{textAlign:'center'}}><small style={{color:'#828d9d', display:'block', fontSize:'11px'}}>Avg HR</small><strong style={{fontSize:'15px', color:'#ff6b6b', display:'flex', alignItems:'center', gap:'3px'}}>{act.avg_hr ? <><Heart size={12}/>{Math.round(act.avg_hr)}</> : '—'}</strong></div>
           <div style={{textAlign:'center'}}><small style={{color:'#828d9d', display:'block', fontSize:'11px'}}>Avg Cadence</small><strong style={{fontSize:'15px', color:'#ffb84d'}}>{act.avg_cadence ? `${Math.round(act.avg_cadence)} rpm` : '—'}</strong></div>
           <div style={{textAlign:'center', background:'#1f2838', padding:'6px 14px', borderRadius:'10px', border:'1px solid #2b364a'}}>
            <small style={{color:'#a2adbd', display:'block', fontSize:'10px', textTransform:'uppercase'}}>Training Load</small>
            <strong style={{fontSize:'16px', color:'#8ecbff'}}>{act.training_load} TSS</strong>
           </div>
           <button type="button" className="outline" aria-label={`View ride details: ${act.name || `Activity #${act.id}`}`}
            onClick={() => setSelectedActivityId(act.id)}>
            View ride details
           </button>
          </div>
         </div>
        </div>
       ))}
      </div>
     </>
    )}
   </section>

   {selectedActivity && (
    <RideDetailModal key={selectedActivity.id} ride={selectedActivity} workouts={workouts} workoutsStatus={workoutsStatus} workoutsLoaded={workoutsLoaded} onRetryWorkouts={loadWorkouts}
     onMatch={workoutId => onRideMatch(selectedActivity.id, workoutId)} onClose={() => setSelectedActivityId(null)}/>
   )}
  </>
 );
}

// One ride's analysis status and its next action: retry, reconnect Strava, add the FIT file or open the ride.
function RideDataStatusLine({rideId, status, retrying, disabled, error, onRetry, onConnectStrava}: {
 rideId: number; status: RideDataStatus; retrying: boolean; disabled: boolean; error: string;
 onRetry: () => void; onConnectStrava: () => Promise<void>;
}) {
 const text = dataStatusText(status);
 if (!text) return null;
 let action: React.ReactNode = null;
 if (status.state === 'retry' && status.reason === 'not_analysed') {
  action = <button type="button" className="link-button" disabled={disabled} onClick={onRetry}>
   {retrying ? 'Analysing…' : 'Retry analysis'}</button>;
 } else if (status.state === 'retry' && status.reason === 'strava_denied') {
  action = <AsyncButton className="link-button" onClick={onConnectStrava}>Reconnect Strava</AsyncButton>;
 } else if (status.state === 'needs_fit') {
  action = <Link to={`/activities/${rideId}?fit=1`}>Add FIT file</Link>;
 } else if (status.state === 'retry' || (status.state === 'unknown' && status.reason === 'saved_file')) {
  action = <Link to={`/activities/${rideId}`}>Open ride</Link>;
 }
 return <p className={`activity-data-status activity-data-status-${status.state}`}>
  {text}{action && <> {action}</>}
  {error && <span role="alert" className="activity-data-status-error"> {error}</span>}
 </p>;
}

function Card({label, value, sub}: {label: string; value: string | number; sub: string}) {
 return <article className="card"><span>{label}</span><strong>{value}</strong><small>{sub}</small></article>;
}
