import type {Ride} from '../types/types';

export const powerSourceLabel = {measured: 'Measured', estimated: 'Estimated', unknown: 'Source unknown'};

const CYCLING_TYPES = new Set(['Ride', 'VirtualRide', 'GravelRide', 'MountainBikeRide', 'EMountainBikeRide', 'EBikeRide', 'Velomobile', 'Handcycle']);

export function isCyclingRide(ride: Ride) {
 return CYCLING_TYPES.has(ride.sport_type ?? 'Ride');
}

export function elapsedTime(seconds: number) {
 const total = Math.max(0, Math.floor(seconds));
 const hours = Math.floor(total / 3600);
 const minutes = Math.floor(total / 60) % 60;
 const remainder = String(total % 60).padStart(2, '0');
 return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${remainder}` : `${minutes}:${remainder}`;
}

export function effortDuration(seconds: number) {
 if (seconds >= 3600) return `${seconds / 3600} h`;
 if (seconds >= 60) return `${seconds / 60} min`;
 return `${seconds} s`;
}
