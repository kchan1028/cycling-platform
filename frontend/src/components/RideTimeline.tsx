import React, {useEffect, useMemo, useRef, useState} from 'react';
import type {IntervalSensor, RideTimelineData, TargetBand, TimelineBucket, TimelineMetric} from '../api/rideAnalysis';
import {formatDistance, useDistanceUnit} from '../utils/distance';
import {elapsedTime} from '../utils/rideFormat';
import {distanceCoverage, DISTANCE_COVERAGE_LABELS} from '../utils/rideDistance';

// The sensor that records each trace, named when a ride is missing it.
const SENSOR: Partial<Record<TimelineMetric, string>> = {
 power: 'a power meter or smart trainer', heart_rate: 'a heart-rate strap or watch', cadence: 'a cadence sensor',
};
const METRICS: {key: TimelineMetric; label: string; color: string}[] = [
 {key: 'power', label: 'Power', color: '#bdabff'},
 {key: 'heart_rate', label: 'Heart rate', color: '#ff9ca6'},
 {key: 'cadence', label: 'Cadence', color: '#84e4ca'},
 {key: 'speed', label: 'Speed', color: '#91caff'},
 {key: 'elevation', label: 'Elevation', color: '#f4c778'},
];

export type TimelineRange = {start: number; end: number};
// An earlier ride's timeline laid over this one, aligned by elapsed time.
export type TimelineComparison = {label: string; data: RideTimelineData};
const COMPARE_COLOR = '#f5f7fb';
type PlannedBand = TargetBand & TimelineRange;
const EMPTY_BANDS: PlannedBand[] = [];
const EMPTY_SERIES: (TimelineBucket | null)[] = [];

function drawTrace(canvas: HTMLCanvasElement, series: (TimelineBucket | null)[], bucketSeconds: number,
 range: TimelineRange, color: string, minimum: number, maximum: number, bands: PlannedBand[], currentEnd: number,
 compare?: {series: (TimelineBucket | null)[]; bucketSeconds: number; elapsedSeconds: number}) {
 const width = canvas.clientWidth;
 const height = canvas.clientHeight;
 const ratio = Math.min(2, window.devicePixelRatio || 1);
 canvas.width = width * ratio;
 canvas.height = height * ratio;
 const context = canvas.getContext('2d');
 if (!context || width <= 0 || height <= 0) return;
 context.scale(ratio, ratio);
 const x = (second: number) => (second - range.start) / Math.max(1, range.end - range.start) * width;
 const y = (value: number) => 5 + (maximum - value) / (maximum - minimum) * (height - 10);

 context.strokeStyle = '#2a3649';
 context.lineWidth = 1;
 context.beginPath();
 for (let i = 1; i < 4; i++) {
  const column = width * i / 4;
  context.moveTo(column, 0);
  context.lineTo(column, height);
 }
 context.moveTo(0, height / 2);
 context.lineTo(width, height / 2);
 context.stroke();

 context.save();
 context.fillStyle = '#b9d8ff26';
 context.strokeStyle = '#b9d8ff';
 context.setLineDash([4, 3]);
 for (const band of bands) {
  if (band.start >= range.end || band.end <= range.start) continue;
  const left = x(band.start);
  const right = x(band.end);
  const top = y(band.high ?? maximum);
  const bottom = y(band.low);
  context.beginPath();
  if (band.ramp || band.low === band.high) {
   context.moveTo(left, bottom);
   context.lineTo(right, top);
  } else {
   context.rect(left, top, right - left, bottom - top);
   context.fill();
  }
  context.stroke();
 }
 context.restore();

 const startIndex = Math.max(0, Math.floor(range.start / bucketSeconds));
 const endIndex = Math.min(series.length, Math.ceil(range.end / bucketSeconds));
 context.strokeStyle = color;
 context.globalAlpha = 0.22;
 context.beginPath();
 for (let index = startIndex; index < endIndex; index++) {
  const bucket = series[index];
  if (!bucket) continue;
  const column = x((index * bucketSeconds + Math.min((index + 1) * bucketSeconds, currentEnd)) / 2);
  context.moveTo(column, y(bucket.low));
  context.lineTo(column, y(bucket.high));
 }
 context.stroke();

 context.globalAlpha = 1;
 drawAverageLine(context, series, bucketSeconds, currentEnd, range, x, y, color);
 if (compare) drawAverageLine(context, compare.series, compare.bucketSeconds, compare.elapsedSeconds, range, x, y, COMPARE_COLOR, true);
}

function drawAverageLine(context: CanvasRenderingContext2D, series: (TimelineBucket | null)[], bucketSeconds: number,
 elapsedSeconds: number, range: TimelineRange, x: (second: number) => number, y: (value: number) => number,
 color: string, dashed = false) {
 const startIndex = Math.max(0, Math.floor(range.start / bucketSeconds));
 const endIndex = Math.min(series.length, Math.ceil(range.end / bucketSeconds));
 context.strokeStyle = color;
 context.lineWidth = dashed ? 1.4 : 1.6;
 context.setLineDash(dashed ? [5, 4] : []);
 context.beginPath();
 let last = false;
 for (let index = startIndex; index < endIndex; index++) {
  const bucket = series[index];
  if (!bucket) {
   last = false;
   continue;
  }
  const ordinate = y(bucket.average);
  // Each run of readings reaches the outer edges of its first and last buckets, so the line
  // still shows when zoomed into part of a bucket; gaps between runs stay open.
  if (!last) context.moveTo(x(index * bucketSeconds), ordinate);
  context.lineTo(x((index * bucketSeconds + Math.min((index + 1) * bucketSeconds, elapsedSeconds)) / 2), ordinate);
  // The last bucket ends where the earlier ride did, not at the bucket's full width.
  if (index + 1 === endIndex || !series[index + 1]) context.lineTo(x(Math.min((index + 1) * bucketSeconds, elapsedSeconds)), ordinate);
  last = true;
 }
 context.stroke();
 context.setLineDash([]);
}

function TimelineTrack({metric, series, bucketSeconds, currentEnd, range, cursor, onMove, format, bands, compare, selection, onSelectRange}: {
 metric: typeof METRICS[number];
 series: (TimelineBucket | null)[];
 bucketSeconds: number;
 currentEnd: number;
 range: TimelineRange;
 cursor: number;
 onMove: (second: number) => void;
 format: (value: number) => string;
 bands: PlannedBand[];
 selection?: TimelineRange;
 onSelectRange?: (range: TimelineRange) => void;
 compare?: {label: string; series: (TimelineBucket | null)[]; bucketSeconds: number; elapsedSeconds: number};
}) {
 const canvas = useRef<HTMLCanvasElement>(null);
 const anchor = useRef<{pointerId: number; second: number}>();
 const [dragRange, setDragRange] = useState<TimelineRange>();
 const {minimum, maximum} = useMemo(() => {
  const first = Math.floor(range.start / bucketSeconds);
  const last = Math.ceil(Math.min(range.end, currentEnd) / bucketSeconds);
  const values = series.slice(first, Math.max(first, last)).filter((point): point is TimelineBucket => point !== null);
  const targets = bands.filter(band => band.start < range.end && band.end > range.start);
  // Compare and target values use the same scale as the visible ride data.
  const averages = compare ? compare.series.slice(Math.floor(range.start / compare.bucketSeconds),
   Math.ceil(Math.min(range.end, compare.elapsedSeconds) / compare.bucketSeconds)).flatMap(point =>
    point ? [point.average] : []) : [];
  const low = Math.min(...values.map(point => point.low), ...targets.map(band => band.low), ...averages);
  const high = Math.max(...values.map(point => point.high), ...targets.map(band => band.high ?? band.low), ...averages);
  if (!Number.isFinite(low) || !Number.isFinite(high)) return {minimum: 0, maximum: 1};

  const nonnegative = metric.key === 'power' || metric.key === 'speed' || metric.key === 'cadence';
  const focused = range.start > 0 || range.end < currentEnd;
  if (!focused) {
   const minimum = nonnegative ? 0 : Math.floor(low);
   return {minimum, maximum: Math.max(minimum + 1, Math.ceil(high))};
  }

  const precision = metric.key === 'speed' ? 10 : 1;
  const padding = Math.max(1 / precision, (high - low) * 0.08);
  const minimum = Math.floor((low - padding) * precision) / precision;
  const maximum = Math.ceil((high + padding) * precision) / precision;
  return {minimum: nonnegative ? Math.max(0, minimum) : minimum, maximum};
 }, [metric.key, series, bucketSeconds, currentEnd, range, bands, compare]);
 useEffect(() => {
  const target = canvas.current;
  if (!target) return;
  const draw = () => drawTrace(target, series, bucketSeconds, range, metric.color, minimum, maximum, bands, currentEnd, compare);
  const observer = new ResizeObserver(draw);
  observer.observe(target);
  draw();
  return () => observer.disconnect();
 }, [series, bucketSeconds, range, metric.color, minimum, maximum, bands, currentEnd, compare]);

 const index = Math.min(series.length - 1, Math.floor(cursor / bucketSeconds));
 const point = cursor <= currentEnd ? series[index] : null;
 // No reading after the earlier ride ended, even inside its last bucket.
 const comparePoint = compare && cursor <= compare.elapsedSeconds
  ? compare.series[Math.floor(cursor / compare.bucketSeconds)] ?? null : null;
 const span = Math.max(1, range.end - range.start);
 const position = (second: number) => (second - range.start) / span * 100;
 const selected = dragRange ?? selection;
 const selectedStart = selected ? Math.max(range.start, selected.start) : 0;
 const selectedEnd = selected ? Math.min(range.end, selected.end) : 0;

 function timeAtPointer(event: React.PointerEvent<HTMLDivElement>) {
  const box = event.currentTarget.getBoundingClientRect();
  const fraction = Math.max(0, Math.min(1, (event.clientX - box.left) / box.width));
  return Math.round(range.start + fraction * (range.end - range.start));
 }

 function beginSelection(event: React.PointerEvent<HTMLDivElement>) {
  if (event.button !== 0 || anchor.current) return;
  const second = timeAtPointer(event);
  if (!onSelectRange) {
   onMove(second);
   return;
  }
  event.preventDefault();
  event.currentTarget.setPointerCapture(event.pointerId);
  anchor.current = {pointerId: event.pointerId, second};
  setDragRange({start: second, end: second});
 }

 function updateSelection(event: React.PointerEvent<HTMLDivElement>) {
  if (anchor.current?.pointerId === event.pointerId) {
   const second = timeAtPointer(event);
   setDragRange({start: Math.min(anchor.current.second, second), end: Math.max(anchor.current.second, second)});
  } else if (!onSelectRange && event.pointerType === 'mouse') {
   onMove(timeAtPointer(event));
  }
 }

 function endSelection(event: React.PointerEvent<HTMLDivElement>) {
  if (anchor.current?.pointerId !== event.pointerId) return;
  const first = anchor.current.second;
  const last = timeAtPointer(event);
  anchor.current = undefined;
  setDragRange(undefined);
  if (event.type === 'pointerup' && first !== last) {
   onSelectRange?.({start: Math.min(first, last), end: Math.max(first, last)});
  }
 }

 return <div className="ride-chart-track" style={{'--trace-color': metric.color} as React.CSSProperties}>
  <div className="ride-chart-track-head">
   <strong>{metric.label}</strong>
   <span>{format(minimum)} – {format(maximum)}</span>
   <span className="ride-chart-value">{point ? format(point.average) : '—'}</span>
   {compare && <span className="ride-chart-compare-value">{compare.label}: {comparePoint ? format(comparePoint.average) : '—'}</span>}
  </div>
  <div className={`ride-chart-plot${onSelectRange ? ' ride-chart-selecting' : ''}`}
   onPointerDown={beginSelection} onPointerMove={updateSelection} onPointerUp={endSelection} onPointerCancel={endSelection}
   onLostPointerCapture={endSelection}>
   <canvas ref={canvas} aria-hidden="true"/>
   {selectedEnd > selectedStart && <span className="ride-chart-selection" aria-hidden="true"
    style={{left: `${position(selectedStart)}%`, right: `${100 - position(selectedEnd)}%`}}/>}
   <span className="ride-chart-cursor" aria-hidden="true" style={{left: `${position(cursor)}%`}}/>
  </div>
 </div>;
}

export default function RideTimeline({data, range, setRange, compare, selection, onSelectRange, distanceAxis = false}: {
 data: RideTimelineData;
 range: TimelineRange;
 setRange: (range: TimelineRange) => void;
 compare?: TimelineComparison | null;
 distanceAxis?: boolean;
 selection?: TimelineRange;
 onSelectRange?: (range: TimelineRange) => void;
}) {
 const [cursor, setCursor] = useState(0);
 const [selecting, setSelecting] = useState(false);
 const [hidden, setHidden] = useState<TimelineMetric[]>([]);
 const unit = useDistanceUnit();
 const distance = distanceAxis ? data.distance : null;
 const earlierDistance = distance ? compare?.data.distance : null;
 const seriesByMetric = distance?.series ?? data.series;
 const earlierSeries = earlierDistance?.series ?? compare?.data.series;
 const bucketWidth = distance?.bucket_metres ?? data.bucket_seconds;
 const earlierWidth = earlierDistance?.bucket_metres ?? compare?.data.bucket_seconds ?? 1;
 const earlierEnd = earlierDistance?.end_metres ?? compare?.data.elapsed_seconds ?? 0;
 const end = distance ? Math.max(distance.end_metres, earlierEnd) : data.elapsed_seconds;
 const targetBands = useMemo(() => {
  const tracks: Partial<Record<TimelineMetric, PlannedBand[]>> = {};
  for (const {step, start_seconds, target_bands} of data.intervals) {
   if (distance || step.duration.type !== 'time' || !target_bands) continue;
   for (const [metric, band] of Object.entries(target_bands) as [IntervalSensor, TargetBand][]) {
    (tracks[metric] ??= []).push({...band, start: start_seconds, end: start_seconds + step.duration.seconds});
   }
  }
  return tracks;
 }, [data.intervals, distance]);
 const available = METRICS.filter(({key}) => distance
  ? seriesByMetric[key]?.some(Boolean) || earlierSeries?.[key]?.some(Boolean)
  : seriesByMetric[key]?.some(Boolean));
 // One stable object per metric, so the canvases redraw only when the comparison changes.
 const compared = useMemo(() => Object.fromEntries(METRICS.flatMap(metric => {
  const series = earlierSeries?.[metric.key]?.slice(0, Math.ceil(end / earlierWidth));
  return compare && (series?.some(Boolean) || distance)
   ? [[metric.key, {label: compare.label, series: series ?? [], bucketSeconds: earlierWidth, elapsedSeconds: earlierEnd}]] : [];
 })) as Partial<Record<TimelineMetric, {label: string; series: (TimelineBucket | null)[]; bucketSeconds: number;
  elapsedSeconds: number}>>,
 [compare, earlierEnd, earlierSeries, earlierWidth, end, distance]);
 const visible = available.filter(metric => !hidden.includes(metric.key));
 const current = Math.max(range.start, Math.min(range.end, cursor));
 const length = range.end - range.start;
 const fullRange = range.start === 0 && range.end === end;
 const axisLabel = distance ? 'Recorded distance' : 'Elapsed time';
 const axisValue = distance ? (metres: number) => formatDistance(metres / 1000, unit, 2) : elapsedTime;
 const coverageLabel = distance && earlierDistance
  ? DISTANCE_COVERAGE_LABELS[distanceCoverage(current, distance, earlierDistance)] : undefined;
 const cursorLabel = coverageLabel ? `${axisValue(current)} · ${coverageLabel}` : axisValue(current);
 const tickCount = 5;

 function metricValue(key: TimelineMetric, value: number) {
  if (key === 'speed') return `${(value * (unit === 'mi' ? 2.236936 : 3.6)).toFixed(1)} ${unit === 'mi' ? 'mph' : 'km/h'}`;
  if (key === 'elevation') return `${Math.round(value * (unit === 'mi' ? 3.28084 : 1))} ${unit === 'mi' ? 'ft' : 'm'}`;
  return `${Math.round(value)} ${key === 'power' ? 'W' : key === 'heart_rate' ? 'bpm' : 'rpm'}`;
 }

 function zoom() {
  const span = Math.max(bucketWidth * 4, length / 2);
  const start = Math.max(range.start, Math.min(range.end - span, current - span / 2));
  setRange({start, end: Math.min(range.end, start + span)});
 }

 return <div className="ride-chart">
  <div className="ride-chart-toolbar">
   <div className="ride-chart-filters" role="group" aria-label="Timeline metrics">
    {available.map(metric => <button key={metric.key} type="button" className="outline"
     aria-pressed={!hidden.includes(metric.key)} style={{'--trace-color': metric.color} as React.CSSProperties}
     onClick={() => setHidden(previous => previous.includes(metric.key) ? previous.filter(key => key !== metric.key) : [...previous, metric.key])}>
     <span aria-hidden="true"/>{metric.label}
    </button>)}
   </div>
   <div className="ride-chart-zoom">
    {onSelectRange && <button type="button" className="outline" aria-pressed={selecting} disabled={!visible.length}
     onClick={() => setSelecting(previous => !previous)}>Select interval</button>}
    <button type="button" className="outline" disabled={length <= bucketWidth * 4} onClick={zoom}>Zoom in</button>
    <button type="button" className="outline" disabled={fullRange} onClick={() => setRange({start: 0, end})}>Full ride</button>
   </div>
  </div>
  {selecting && onSelectRange && <p className="ride-chart-plan-key">Drag across a trace to select a start and end.</p>}
  {visible.some(metric => targetBands[metric.key]?.length) &&
   <p className="ride-chart-plan-key"><span aria-hidden="true"/> Planned targets</p>}
  {visible.map(metric => <TimelineTrack key={metric.key} metric={metric} series={seriesByMetric[metric.key] ?? EMPTY_SERIES}
   bucketSeconds={bucketWidth} currentEnd={distance?.end_metres ?? end} range={range} cursor={current} onMove={setCursor} bands={targetBands[metric.key] ?? EMPTY_BANDS}
   format={value => metricValue(metric.key, value)}
   compare={compared[metric.key]} selection={selection}
   onSelectRange={selecting && onSelectRange ? selected => {
    setSelecting(false);
    onSelectRange(selected);
   } : undefined}/>)}
  {visible.length ? <div className="ride-chart-axis" aria-hidden="true">
   {Array.from({length: tickCount}, (_, index) => (
    <span key={index}>{axisValue(range.start + length * index / (tickCount - 1))}</span>
   ))}
  </div> : <p>{distance && !available.length ? 'No speed, power, or heart-rate trace has usable distance samples.' :
   'Select a metric to show its trace.'}</p>}
  <label className="ride-chart-scrubber">
   <span>{axisLabel} <strong>{cursorLabel}</strong></span>
   <input type="range" aria-label={axisLabel} min={range.start} max={range.end} value={current}
    step={distance ? "any" : 1} aria-valuetext={cursorLabel} onChange={event => setCursor(Number(event.target.value))}/>
  </label>
  {!distance && METRICS.filter(metric => SENSOR[metric.key] && !available.includes(metric)).map(metric =>
   <p key={metric.key} className="ride-chart-missing">No {metric.label.toLowerCase()} in this recording: it needs {SENSOR[metric.key]}.</p>)}
 </div>;
}
