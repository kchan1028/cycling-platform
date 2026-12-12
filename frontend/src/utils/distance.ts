import {createContext, useContext} from 'react';
import type {DistanceUnit} from '../types/types';

export const DistanceUnitContext = createContext<DistanceUnit>('km');

export const useDistanceUnit = () => useContext(DistanceUnitContext);

export function formatDistance(kilometers: number, unit: DistanceUnit = 'km', maximumFractionDigits = 1, minimumFractionDigits = 0) {
 if (kilometers == null) return '—';
 const distance = unit === 'mi' ? kilometers / 1.609344 : kilometers;
 return `${distance.toLocaleString(undefined, {minimumFractionDigits, maximumFractionDigits})} ${unit}`;
}
