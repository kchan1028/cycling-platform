import {useEffect, useState} from 'react';
import {Link, useParams} from 'react-router-dom';
import CriticalPowerTest from '../components/CriticalPowerTest';
import GoalProgress from '../components/GoalProgress';
import ThresholdTrend from '../components/ThresholdTrend';
import type {ThresholdTrend as Trend} from '../utils/thresholdTrend';
import PedalQuadrants from '../components/PedalQuadrants';
import VariabilityTrend from '../components/VariabilityTrend';
import TrainingConsistency from '../components/TrainingConsistency';
import type {Consistency} from '../utils/trainingConsistency';
import AerobicProgress from '../components/AerobicProgress';
import BlockResponse from '../components/BlockResponse';
import PowerAtHeartRate from '../components/PowerAtHeartRate';
import SeasonComparison from '../components/SeasonComparison';
import type {AerobicProgress as AerobicProgressData} from '../utils/aerobicProgress';
import {API_BASE, apiFetch} from '../api';
import RideTypeSelect from '../components/RideTypeSelect';
import RpeDrift from '../components/RpeDrift';
import type {CyclingRideType} from '../api/trends';
import AnalysisLineChart from '../components/AnalysisLineChart';
import ChartHeading from '../components/ChartHeading';
import {loadFinding} from '../utils/chartFindings';
import {parseDateKey} from '../utils/calendarDates';
import './trainingAnalysis.css';
import {STRAVA_ENABLED} from '../features';

interface Model {
 date: string;
 status: 'estimated' | 'insufficient_efforts' | 'poor_fit';
 cp_watts: number | null;
 w_prime_joules: number | null;
 efforts: {seconds: number; watts: number; ride_id: number}[];
}

interface LoadDay {
 date: string;
 fitness: number;
 fatigue: number;
 form: number;
 projected: boolean;
 load_sources?: Partial<Record<LoadSource, number>>;
}

interface SeasonLoad {
 days: LoadDay[];
 race_date: string | null;
 projected_form: number | null;
 power_rides: number;
 estimated_rides: number;
 strength_sessions: number;
}

interface Analysis {
 athlete_name: string;
 today: string;
 power_model: Model;
 load: SeasonLoad;
 threshold_trend: Trend;
 consistency?: Consistency;
 aerobic_progress?: AerobicProgressData;
}

const dateLabel = (date: string) => parseDateKey(date).toLocaleDateString(undefined, {month: 'short', day: 'numeric'});
const dateFull = (date: string) => parseDateKey(date).toLocaleDateString(undefined, {dateStyle: 'long'});
const kilojoules = (joules: number | null) => joules === null ? '—' : `${(joules / 1000).toFixed(1)} kJ`;
const METRICS = [
 {name: 'Fitness', field: 'fitness', color: '#8ecbff', dash: []},
 {name: 'Fatigue', field: 'fatigue', color: '#ffb84d', dash: [6, 3]},
 {name: 'Form', field: 'form', color: '#9cff78', dash: [2, 3]},
] as const;

const LOAD_SOURCES = {
 measured_power: 'Measured power',
 heart_rate: 'Heart rate estimate',
 rpe: 'Perceived effort (RPE) estimate',
 estimated_power: 'Estimated power',
 unknown_power: 'Power with unknown source',
 duration: 'Duration estimate',
 strength: 'Strength training',
 planned: 'Planned workouts',
} as const;
type LoadSource = keyof typeof LOAD_SOURCES;

function LoadProvenance({day}: {day: LoadDay}) {
 const contributions = Object.entries(day.load_sources ?? {}) as [LoadSource, number][];
 return <div className="training-analysis-provenance" aria-label="Selected day load sources" role="status">
  <strong>Load added that day</strong>
  {contributions.length > 0 ? <ul>
   {contributions.map(([source, load]) => <li key={source}>{LOAD_SOURCES[source]} · {load}</li>)}
  </ul> : <p>{day.load_sources ? 'No new load' : 'Load sources unavailable'}</p>}
 </div>;
}

function LoadChart({load, today}: {load: SeasonLoad; today: string}) {
 const [picked, setPicked] = useState<number>();
 const days = load.days;
 const todayIndex = days.findIndex(point => point.date === today);
 const selected = picked ?? todayIndex;
 const day = days[selected];
 const raceIndex = days.findIndex(point => point.date === load.race_date);

 return <section className="training-analysis-panel" aria-label="Fitness, fatigue and form">
  <ChartHeading kind="Fitness, fatigue and form" finding={loadFinding(days, todayIndex, load.projected_form)}/>
  {!day ? <p>Import rides with training load to see your season here: {STRAVA_ENABLED && 'connect Strava or '}upload FIT files from rides with a power meter or heart-rate strap.</p> : <>
   <div className="training-analysis-heading">
    <strong>{dateFull(day.date)}{day.projected ? ' (projected)' : ''}</strong>
    {load.race_date && <span>Goal race {dateLabel(load.race_date)}
     {load.projected_form !== null && ` · Projected form ${load.projected_form}`}
    </span>}
   </div>
   <dl className="training-analysis-stats">
    {METRICS.map(metric => <div key={metric.field}>
     <dt><i aria-hidden="true" style={{color: metric.color, borderTopStyle: metric.dash.length === 0 ? 'solid' : metric.dash[0] === 2 ? 'dotted' : 'dashed'}}/>{metric.name}</dt>
     <dd>{day[metric.field]}</dd>
    </div>)}
   </dl>
   <AnalysisLineChart lines={METRICS.map(metric => ({color: metric.color, dash: [...metric.dash], values: days.map(point => point[metric.field])}))}
    length={days.length} startLabel={dateLabel(days[0].date)} endLabel={dateLabel(days[days.length - 1].date)} unit="Load"
    projectionFrom={load.projected_form !== null ? todayIndex : undefined}
    raceIndex={raceIndex >= 0 ? raceIndex : undefined} selected={selected} onSelect={days.length > 1 ? setPicked : undefined}/>
   {days.length > 1 && <label className="training-analysis-slider">
    Explore by date
    <input type="range" min="0" max={days.length - 1} value={selected} aria-valuetext={dateFull(day.date)}
     onChange={event => setPicked(Number(event.target.value))}/>
   </label>}
   <LoadProvenance day={day}/>
   <p>Fitness tracks training load over a longer period (42 days). Fatigue reacts faster (7 days). Form is fitness minus fatigue.</p>
   {!!load.strength_sessions && <p>Includes {load.strength_sessions} strength {load.strength_sessions === 1 ? 'session' : 'sessions'} this season, counted as time at a moderate effort (about 42 an hour).</p>}
   {!!load.estimated_rides && <p>{load.estimated_rides} {load.estimated_rides === 1 ? 'ride uses' : 'rides use'} load estimated from heart rate, perceived effort, or duration.</p>}
   {load.projected_form !== null && <p>The shaded area uses published workouts. Unscheduled days count as rest. Race-day form is shown before the race.</p>}
   {load.race_date && raceIndex < 0 && <p>Schedule workouts before your goal race to see a projection.</p>}
  </>}
 </section>;
}

function PowerModel({model, isCoach}: {model: Model; isCoach: boolean}) {
 return <section className="training-analysis-panel" aria-label="Critical power and W′">
  <ChartHeading kind="Critical power and W′" finding={model.status === 'estimated'
   ? `Critical power ${Math.round(model.cp_watts!)} W, with ${kilojoules(model.w_prime_joules)} above it`
   : model.status === 'poor_fit' ? 'Recent efforts don’t give a reliable critical power fit'
   : 'Not enough hard efforts yet to fit critical power'}/>
  {model.status === 'estimated' ? <dl className="training-analysis-stats">
   <div><dt>Critical power</dt><dd>{Math.round(model.cp_watts!)} W</dd></div>
   <div><dt>Work above critical power</dt><dd>{kilojoules(model.w_prime_joules)}</dd></div>
  </dl> : <p>{model.status === 'poor_fit'
   ? 'Recent efforts do not form a reliable power curve. Analyzed rides with hard efforts of different lengths can improve the fit.'
   : `Analyze rides with power from the last 90 days (a power meter or smart trainer, imported from ${STRAVA_ENABLED ? 'Strava or ' : ''}FIT files). The fit needs at least three effort lengths between 3 and 20 minutes.`}</p>}
  <p>Estimates use the best recorded averages from the last 90 days. Easy rides alone can underestimate your capacity.</p>
  {!!model.efforts.length && <dl className="training-analysis-efforts">
   {model.efforts.map(effort => <div key={effort.seconds}>
    <dt>{effort.seconds / 60} min</dt>
    <dd>{isCoach ? `${Math.round(effort.watts)} W` : <Link to={`/activities/${effort.ride_id}`}>{Math.round(effort.watts)} W</Link>}</dd>
   </div>)}
  </dl>}
 </section>;
}

export default function TrainingAnalysis() {
 const {athleteId} = useParams();
 return <TrainingAnalysisPage key={athleteId ?? 'own'} athleteId={athleteId}/>;
}

function TrainingAnalysisPage({athleteId}: {athleteId?: string}) {
 const [analysis, setAnalysis] = useState<Analysis>();
 const [rideType, setRideType] = useState<CyclingRideType>('all');
 const [error, setError] = useState('');
 const [attempt, setAttempt] = useState(0);

 useEffect(() => {
  setAnalysis(undefined);
  setError('');
  const controller = new AbortController();
  const path = athleteId ? `/coach/athletes/${encodeURIComponent(athleteId)}/analysis/` : '/performance/analysis/';
  const query = rideType === 'all' ? '' : `?ride_type=${rideType}`;
  apiFetch(API_BASE + path + query, {signal: controller.signal})
   .then(response => response.json())
   .then(data => { if (!controller.signal.aborted) setAnalysis(data); })
   .catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
  return () => controller.abort();
 }, [athleteId, attempt, rideType]);

 return <div className="training-analysis">
  <Link to={athleteId ? `/coaching/${athleteId}` : '/performance/trends'}>{athleteId ? 'Athlete calendar' : 'Performance Trends'}</Link>
  <h1>Training Analysis</h1>
  <RideTypeSelect value={rideType} onChange={value => {
   setAnalysis(undefined);
   setError('');
   setRideType(value);
  }}/>
  {rideType !== 'all' && <p>Season load shows recorded rides of the selected type. Select All cycling to see strength sessions and planned load.</p>}
  {athleteId && analysis && <p>{analysis.athlete_name}</p>}
  {!analysis && !error && <p role="status">Loading training analysis…</p>}
  {error && <div className="training-analysis-panel">
   <p role="alert">{error}</p>
   <button type="button" className="outline" onClick={() => setAttempt(previous => previous + 1)}>Try again</button>
  </div>}
  {analysis && <>
   <LoadChart load={analysis.load} today={analysis.today}/>
   <SeasonComparison athleteId={athleteId} rideType={rideType}/>
   {analysis.consistency && <TrainingConsistency consistency={analysis.consistency} today={analysis.today}/>}
   {analysis.threshold_trend && <ThresholdTrend trend={analysis.threshold_trend} isCoach={Boolean(athleteId)}/>}
   <PowerModel model={analysis.power_model} isCoach={Boolean(athleteId)}/>
   <CriticalPowerTest athleteId={athleteId}/>
   <RpeDrift athleteId={athleteId} rideType={rideType}/>
   {analysis.aerobic_progress && <AerobicProgress progress={analysis.aerobic_progress} today={analysis.today} isCoach={Boolean(athleteId)}/>}
   <VariabilityTrend athleteId={athleteId} rideType={rideType}/>
   <PedalQuadrants athleteId={athleteId} rideType={rideType}/>
   <PowerAtHeartRate athleteId={athleteId} rideType={rideType}/>
   <BlockResponse athleteId={athleteId} rideType={rideType}/>
  </>}
  {/* The rider's goal; their coach sees it beside the athlete profile on the athlete's calendar. */}
  {!athleteId && <GoalProgress/>}
 </div>;
}
