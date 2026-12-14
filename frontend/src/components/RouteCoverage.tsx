import {formatDistance, useDistanceUnit} from '../utils/distance';
import type {RideDistanceTrace} from '../api/rideAnalysis';
import {distanceCoverage, DISTANCE_COVERAGE_LABELS} from '../utils/rideDistance';

export default function RouteCoverage({current, previous}: {current: RideDistanceTrace; previous: RideDistanceTrace}) {
 const unit = useDistanceUnit();
 const total = Math.max(current.end_metres, previous.end_metres);
 const boundaries = new Set([0, total, current.end_metres, previous.end_metres]);
 for (const ride of [current, previous]) {
  for (let index = 1; index < ride.coverage.length; index++) {
   if (ride.coverage[index] !== ride.coverage[index - 1]) boundaries.add(index * ride.bucket_metres);
  }
 }
 const stops = [...boundaries].sort((left, right) => left - right);
 const segments = stops.slice(0, -1).map((start, index) => {
  const end = stops[index + 1];
  const midpoint = (start + end) / 2;
  return {start, end, kind: distanceCoverage(midpoint, current, previous)};
 });
 const lengths = {both: 0, current: 0, previous: 0, gap: 0};
 for (const {start, end, kind} of segments) lengths[kind] += end - start;
 function distance(metres: number) {
  return formatDistance(metres / 1000, unit, 2);
 }

 return <section className="route-coverage" aria-label="Recorded distance coverage">
  <p>Distance is measured from each ride’s start. Compare rides that started in the same place and went in the same direction.</p>
  <div className="route-coverage-strip" aria-hidden="true">
   {segments.map(({start, end, kind}) => <span key={start} className={kind} style={{width: `${100 * (end - start) / total}%`}}
    title={`${DISTANCE_COVERAGE_LABELS[kind]} · ${distance(start)} to ${distance(end)}`}/>)}
  </div>
  <ul>
   {(Object.keys(DISTANCE_COVERAGE_LABELS) as (keyof typeof DISTANCE_COVERAGE_LABELS)[]).filter(key => lengths[key] > 0).map(key =>
    <li key={key}><span className={key} aria-hidden="true"/>{DISTANCE_COVERAGE_LABELS[key]} · {distance(lengths[key])}</li>)}
  </ul>
 </section>;
}
