import React, {useEffect, useRef, useState} from 'react';
import type {Map as LeafletMap, FitBoundsOptions, LatLngBounds, TileLayer} from 'leaflet';
import type {RideRoutePoint} from '../api/rideAnalysis';
import 'leaflet/dist/leaflet.css';
import './rideRouteMap.css';

const FIT_ROUTE: FitBoundsOptions = {padding: [28, 26], maxZoom: 16, animate: false};

function unwrapLongitude(segments: RideRoutePoint[][]): RideRoutePoint[][] {
 let previous: number | undefined;
 return segments.map(segment => segment.map(([latitude, longitude]) => {
  const next = previous === undefined ? longitude : longitude + 360 * Math.round((previous - longitude) / 360);
  previous = next;
  return [latitude, next];
 }));
}

export default function RideRouteMap({segments}: {segments: RideRoutePoint[][]}) {
 const container = useRef<HTMLDivElement>(null);
 const map = useRef<LeafletMap>();
 const bounds = useRef<LatLngBounds>();
 const [ready, setReady] = useState(false);
 const [showStreets, setShowStreets] = useState(false);
 const [mapError, setMapError] = useState(false);
 const [tileError, setTileError] = useState(false);
 const hasRoute = segments.some(segment => segment.length > 1);

 useEffect(() => {
  const target = container.current;
  if (!target || !hasRoute) return;
  let mounted = true;
  let observer: ResizeObserver | undefined;
  setReady(false);
  setMapError(false);
  import('leaflet').then(leaflet => {
   if (!mounted) return;
   const route = unwrapLongitude(segments.filter(segment => segment.length > 1));
   const instance = leaflet.map(target, {
    scrollWheelZoom: false, preferCanvas: true, maxZoom: 19, fadeAnimation: false, zoomAnimation: false,
   });
   map.current = instance;
   const line = leaflet.polyline(route, {color: '#076654', weight: 8, opacity: .95, interactive: false}).addTo(instance);
   leaflet.polyline(route, {color: '#62ffc6', weight: 4, interactive: false}).addTo(instance);
   const first = route[0][0];
   const last = route[route.length - 1].at(-1)!;
   leaflet.circleMarker(first, {radius: 8, color: '#13392d', weight: 2, fillColor: '#9cff78', fillOpacity: 1})
    .addTo(instance).bindTooltip('Start');
   leaflet.circleMarker(last, {radius: 5, color: '#26374c', weight: 2, fillColor: '#8ecbff', fillOpacity: 1})
    .addTo(instance).bindTooltip('Finish');
   bounds.current = line.getBounds();
   instance.fitBounds(bounds.current, FIT_ROUTE);
   observer = new ResizeObserver(() => {
    instance.invalidateSize({pan: false});
    if (bounds.current) instance.fitBounds(bounds.current, FIT_ROUTE);
   });
   observer.observe(target);
   setReady(true);
  }).catch(() => {if (mounted) setMapError(true);});
  return () => {
   mounted = false;
   observer?.disconnect();
   map.current?.remove();
   map.current = undefined;
   bounds.current = undefined;
  };
 }, [hasRoute, segments]);

 useEffect(() => {
  const instance = map.current;
  if (!instance || !ready || !showStreets) return;
  let mounted = true;
  let tiles: TileLayer | undefined;
  setTileError(false);
  import('leaflet').then(leaflet => {
   if (!mounted) return;
   tiles = leaflet.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, referrerPolicy: 'origin',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
   }).on('tileerror', () => setTileError(true)).addTo(instance);
  }).catch(() => {if (mounted) setTileError(true);});
  return () => {mounted = false; tiles?.remove();};
 }, [ready, showStreets, segments]);

 return <section className="ride-analysis-panel" aria-labelledby="ride-route-heading">
  <div className="ride-map-heading">
   <h2 id="ride-route-heading">Route map</h2>
   {ready && <div className="ride-map-actions">
    <button type="button" className="outline" aria-pressed={showStreets} onClick={() => setShowStreets(previous => !previous)}>Street map</button>
    <button type="button" className="outline" onClick={() => {
     if (bounds.current) map.current?.fitBounds(bounds.current, FIT_ROUTE);
    }}>Fit route</button>
   </div>}
  </div>
  {hasRoute ? <>
   {mapError && <p role="alert">The route map could not load.</p>}
   <div ref={container} className="ride-map-canvas" role="region" aria-label="Interactive ride route"/>
   {!ready && !mapError && <p role="status">Loading route map…</p>}
   <div className="ride-map-legend"><span>Start</span><span>Finish</span></div>
   {showStreets && tileError && <p role="status">Some street tiles are unavailable. Your route is still visible.</p>}
  </> : <p>No GPS route is available for this recording.</p>}
 </section>;
}
