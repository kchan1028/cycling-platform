import React, {useEffect, useState} from 'react';
import ShareLinkButton from '../components/ShareLinkButton';
import {Link, useSearchParams} from 'react-router-dom';
import {ChevronLeft, ChevronRight, Share2} from 'lucide-react';
import {getMonthlyRecap, type MonthlyRecap} from '../api/trends';
import {formatDistance, useDistanceUnit} from '../utils/distance';
import LoadProblem from '../components/LoadProblem';
import './monthlyRecap.css';
import {STRAVA_ENABLED} from '../features';

// The earliest month the recap covers (the API refuses earlier ones).
const FIRST_MONTH = '2000-01';
const DURATION_LABEL: Record<number, string> = {5: '5 s', 60: '1 min', 300: '5 min', 1200: '20 min', 3600: '60 min'};
const hours = (value: number) => `${value % 1 ? value.toFixed(1) : value} h`;
const monthName = (month: string) => new Date(`${month}-15T12:00:00`).toLocaleDateString(undefined, {month: 'long', year: 'numeric'});
const shortDay = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, {month: 'short', day: 'numeric'});
const shiftMonth = (month: string, by: number) => {
 const [year, number] = month.split('-').map(Number);
 const shifted = new Date(Date.UTC(year, number - 1 + by, 1));
 return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}`;
};

// The headline is the month's finding: time ridden, against the month before.
export function recapTitle(recap: MonthlyRecap) {
 // The month alone, formatted as such: some locales put the year first.
 const name = new Date(`${recap.month}-15T12:00:00`).toLocaleDateString(undefined, {month: 'long'});
 if (!recap.rides) return `No rides in ${name}${recap.complete ? '' : ' yet'}`;
 const lead = `${hours(recap.hours)} on the bike in ${name}${recap.complete ? '' : ' so far'}`;
 const change = Math.round((recap.hours - recap.previous_hours) * 10) / 10;
 if (!recap.complete || !recap.previous_hours || !change) return lead;
 return `${lead}, ${hours(Math.abs(change))} ${change > 0 ? 'more' : 'less'} than the month before`;
}

export function recapText(recap: MonthlyRecap, unit: 'km' | 'mi') {
 const parts = [`${monthName(recap.month)}${recap.complete ? '' : ' so far'} on the bike: ${hours(recap.hours)}, ${recap.rides} ride${recap.rides === 1 ? '' : 's'}, ${formatDistance(recap.distance_km, unit, 0)}.`];
 // Only claimed when every ride has been analysed, so a shared record is a real one.
 if (recap.new_bests.length && recap.has_earlier_power && !recap.unanalyzed_rides) {
  parts.push(`New power bests: ${recap.new_bests.map(best => `${DURATION_LABEL[best.seconds]} ${best.watts} W`).join(', ')}.`);
 }
 if (recap.biggest_ride) parts.push(`Biggest ride: ${recap.biggest_ride.name}, ${hours(recap.biggest_ride.hours)}.`);
 if (recap.fitness) parts.push(`Fitness ${Math.round(recap.fitness.start)} → ${Math.round(recap.fitness.end)}.`);
 return parts.join(' ');
}

export default function MonthlyRecapPage() {
 const unit = useDistanceUnit();
 const [search, setSearch] = useSearchParams();
 const requested = search.get('month') ?? undefined;
 const [recap, setRecap] = useState<MonthlyRecap | null>(null);
 const [error, setError] = useState('');
 const [attempt, setAttempt] = useState(0);
 const [shared, setShared] = useState('');

 useEffect(() => {
  const controller = new AbortController();
  setRecap(null); setError(''); setShared('');
  getMonthlyRecap(requested, controller.signal).then(setRecap)
   .catch(err => { if (!controller.signal.aborted) setError(err.message); });
  return () => controller.abort();
 }, [requested, attempt]);

 const go = (month: string) => setSearch({month});
 const share = async () => {
  if (!recap) return;
  const text = recapText(recap, unit);
  try {
   if (navigator.share) {
    await navigator.share({title: `${monthName(recap.month)} recap`, text});
    setShared('Shared.');
   } else {
    await navigator.clipboard.writeText(text);
    setShared('Recap copied. Paste it wherever you share rides.');
   }
  } catch (err) {
   if ((err as Error).name !== 'AbortError') setShared('Couldn’t share the recap. Select the text above to copy it.');
  }
 };

 // Rounded once, so the change always matches the two numbers shown.
 const fitness = recap?.fitness && {start: Math.round(recap.fitness.start), end: Math.round(recap.fitness.end)};
 const elevation = recap?.elevation_m == null ? '—' : unit === 'mi'
  ? `${Math.round(recap.elevation_m * 3.28084).toLocaleString()} ft` : `${recap.elevation_m.toLocaleString()} m`;
 return <section className="monthly-recap">
  <Link className="training-analysis-link" to="/performance/trends">Performance Trends</Link>
  {error && <div><LoadProblem message={error} onRetry={() => setAttempt(previous => previous + 1)}/>
   {/* A mistyped or future month in the address fails every retry, so offer a way out. */}
   {requested && <p><Link to="/performance/recap">Go to this month</Link></p>}</div>}
  {!recap && !error && <p role="status">Loading your month…</p>}
  {recap && <>
   <header className="recap-header">
    <div>
     <span className="kicker">Monthly recap · {monthName(recap.month)}</span>
     <h1>{recapTitle(recap)}</h1>
    </div>
    <div className="recap-nav">
     <button type="button" className="outline" aria-label="Previous month" disabled={recap.month <= FIRST_MONTH}
      onClick={() => go(shiftMonth(recap.month, -1))}><ChevronLeft size={16}/></button>
     <button type="button" className="outline" aria-label="Next month" disabled={!recap.complete}
      onClick={() => go(shiftMonth(recap.month, 1))}><ChevronRight size={16}/></button>
    </div>
   </header>

   <dl className="recap-stats">
    <div><dt>Time</dt><dd>{hours(recap.hours)}</dd></div>
    <div><dt>Rides</dt><dd>{recap.rides}</dd></div>
    <div><dt>Distance</dt><dd>{formatDistance(recap.distance_km, unit, 0)}</dd></div>
    <div><dt>Climbing</dt><dd>{elevation}</dd></div>
   </dl>

   <section className="recap-panel" aria-labelledby="recap-bests">
    <h2 id="recap-bests">{recap.has_earlier_power ? 'New power bests' : 'Power marks'}</h2>
    {recap.unanalyzed_rides > 0 && <p className="recap-pending">{recap.unanalyzed_rides} Strava ride{recap.unanalyzed_rides === 1 ? ' hasn’t' : 's haven’t'} been
     analysed for power yet, so these may change. <Link to="/performance/trends">Open Performance Trends</Link> to analyse {recap.unanalyzed_rides === 1 ? 'it' : 'them'}.</p>}
    {recap.new_bests.length === 0 ? <p>No new power bests this month. Bests count rides with power from {STRAVA_ENABLED && 'Strava or '}FIT files.</p> : <>
     {!recap.has_earlier_power && <p>Your first month with power: these set the marks to beat.</p>}
     <ul className="recap-bests">{recap.new_bests.map(best => <li key={best.seconds}>
      <strong>{DURATION_LABEL[best.seconds]}: {best.watts} W</strong>
      {best.previous_watts != null && <span> (was {best.previous_watts} W)</span>}
      <span> · <Link to={`/activities/${best.ride_id}`} state={{from: `/performance/recap?month=${recap.month}`}}>{best.ride_name}</Link>, {shortDay(best.ride_date)}</span>
     </li>)}</ul>
    </>}
   </section>

   <section className="recap-panel" aria-labelledby="recap-biggest">
    <h2 id="recap-biggest">Biggest ride</h2>
    {recap.biggest_ride ? <p><Link to={`/activities/${recap.biggest_ride.id}`} state={{from: `/performance/recap?month=${recap.month}`}}>{recap.biggest_ride.name}</Link>
     {' '}· {shortDay(recap.biggest_ride.date)} · {hours(recap.biggest_ride.hours)}
     {recap.biggest_ride.distance_km != null && ` · ${formatDistance(recap.biggest_ride.distance_km, unit)}`}</p>
     : <p>No rides this month.</p>}
   </section>

   <section className="recap-panel" aria-labelledby="recap-fitness">
    <h2 id="recap-fitness">Fitness</h2>
    {fitness ? <p><strong>{fitness.start} → {fitness.end}</strong>
     {' '}({fitness.end === fitness.start ? 'no change' : `${fitness.end > fitness.start ? 'up' : 'down'} ${Math.abs(fitness.end - fitness.start)}`}).
     {' '}Fitness is your 42-day average training load, from power or, without it, heart rate.</p>
     : <p>No training load to measure yet. Rides with power or heart rate give a fitness figure.</p>}
   </section>

   <section className="recap-panel recap-share" aria-labelledby="recap-share">
    <h2 id="recap-share">Share your month</h2>
    <p className="recap-text">{recapText(recap, unit)}</p>
    <button type="button" onClick={() => void share()}><Share2 size={16} aria-hidden="true"/> Share recap</button>
    {shared && <p role="status">{shared}</p>}
    <ShareLinkButton month={recap.month}/>
    <p className="share-link-note">A public recap counts only rides uploaded as FIT files or from Wahoo{STRAVA_ENABLED && ': Strava’s terms don’t allow showing Strava data to other people'}.</p>
   </section>
  </>}
 </section>;
}
