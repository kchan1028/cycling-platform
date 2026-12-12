import {createContext, useContext} from 'react';
import type {DistanceUnit} from '../types/types';

export const DistanceUnitContext = createContext<DistanceUnit>('km');

export const useDistanceUnit = () => useContext(DistanceUnitContext);

const KILOMETERS_PER_MILE = 1.609344;

export function distanceInKilometers(distance: number, unit: DistanceUnit) {
 return unit === 'mi' ? distance * KILOMETERS_PER_MILE : distance;
}

export function formatDistance(kilometers: number, unit: DistanceUnit = 'km', maximumFractionDigits = 1, minimumFractionDigits = 0) {
 if (kilometers == null) return '—';
 const distance = unit === 'mi' ? kilometers / KILOMETERS_PER_MILE : kilometers;
 return `${distance.toLocaleString(undefined, {minimumFractionDigits, maximumFractionDigits})} ${unit}`;
}
