import React, {useEffect, useState} from 'react';
import {Link, useParams} from 'react-router-dom';
import {getShared, type SharedEffort, type SharedPayload} from '../../api/shareLinks';
import {applyAppHead} from '../seo';
import RideRouteMap from '../../components/RideRouteMap';

const duration = (seconds: number) => {
 const minutes = Math.round(seconds / 60);
 return minutes >= 60 ? `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}` : `${minutes} min`;
};
const effortLabel = (seconds: number) => seconds < 60 ? `${seconds} s` : `${seconds / 60} min`;
const day = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, {day: 'numeric', month: 'long', year: 'numeric'});
const monthName = (month: string) => new Date(`${month}-15T12:00:00`).toLocaleDateString(undefined, {month: 'long', year: 'numeric'});

function Efforts({efforts}: {efforts: SharedEffort[]}) {
 if (!efforts.length) return null;
 return <><h2>Best efforts</h2><dl className="shared-efforts">
  {efforts.map(effort => <div key={effort.seconds}><dt>{effortLabel(effort.seconds)}</dt>
   <dd>{effort.watts} W{effort.new_best && <small className="shared-best"> New best</small>}</dd></div>)}
 </dl></>;
}

// A public page for one shared ride or monthly recap. Not indexed, and it shows only what the rider shared.
export default function SharedPage() {
 const {slug = ''} = useParams();
 const [data, setData] = useState<SharedPayload | null | undefined>(undefined);
 const [error, setError] = useState('');

 useEffect(() => {
  applyAppHead();   // noindex, nofollow: a shared page is for the people the rider sends it to
  let current = true;
  getShared(slug).then(value => { if (current) setData(value); }).catch(err => { if (current) setError(err.message); });
  return () => { current = false; };
 }, [slug]);

 return (
  <main className="shared-page">
   {error && <p role="alert">{error}</p>}
   {data === undefined && !error && <p role="status">Loading…</p>}
   {data === null && <><h1>This link isn’t available</h1><p>It was removed, or never existed.</p></>}
   {data?.kind === 'ride' && <article>
    <p className="kicker">{data.rider} · {day(data.date)}</p>
    <h1>{data.name}</h1>
    <dl className="shared-stats">
     <div><dt>Time</dt><dd>{duration(data.duration_seconds)}</dd></div>
     {data.distance_km != null && <div><dt>Distance</dt><dd>{data.distance_km.toFixed(1)} km</dd></div>}
     {data.elevation_m != null && <div><dt>Climbing</dt><dd>{Math.round(data.elevation_m)} m</dd></div>}
     {data.avg_power != null && <div><dt>Average power</dt><dd>{Math.round(data.avg_power)} W</dd></div>}
    </dl>
    <Efforts efforts={data.best_efforts}/>
    {data.route && data.route.length > 0 && <RideRouteMap segments={data.route}/>}
    {data.best_efforts.some(effort => effort.new_best) && <p className="shared-note">New bests are compared with the rider’s earlier rides uploaded as FIT files or from Wahoo.</p>}
   </article>}
   {data?.kind === 'recap' && <article>
    <p className="kicker">{data.rider} · monthly recap</p>
    <h1>{monthName(data.month)}</h1>
    <dl className="shared-stats">
     <div><dt>Rides</dt><dd>{data.rides}</dd></div>
     <div><dt>Time</dt><dd>{data.hours} h</dd></div>
     <div><dt>Distance</dt><dd>{data.distance_km.toFixed(0)} km</dd></div>
     {data.elevation_m != null && <div><dt>Climbing</dt><dd>{data.elevation_m.toLocaleString()} m</dd></div>}
    </dl>
    {data.biggest_ride && <p>Biggest ride: <strong>{data.biggest_ride.name}</strong>, {data.biggest_ride.hours} h on {day(data.biggest_ride.date)}.</p>}
    <Efforts efforts={data.best_efforts}/>
    <p className="shared-note">{data.sources_note}</p>
   </article>}
   <p className="shared-footer">Shared from <Link to="/">SurgeIQ Lab</Link>.</p>
  </main>
 );
}
