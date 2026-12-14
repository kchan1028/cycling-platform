import type {RideDistanceTrace} from '../api/rideAnalysis';

export const DISTANCE_COVERAGE_LABELS = {
 both: 'Both rides',
 current: 'This ride only',
 previous: 'Earlier ride only',
 gap: 'Distance gap',
};

export function distanceCoverage(metres: number, current: RideDistanceTrace, previous: RideDistanceTrace) {
 function covers(trace: RideDistanceTrace) {
  if (metres > trace.end_metres) return false;
  return trace.coverage[Math.min(trace.coverage.length - 1, Math.floor(metres / trace.bucket_metres))];
 }

 if (covers(current)) return covers(previous) ? 'both' : 'current';
 return covers(previous) ? 'previous' : 'gap';
}
