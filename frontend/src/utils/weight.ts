import type {WeightUnit} from '../types/types';

const KILOGRAMS_PER_POUND = 0.45359237;
// The range a rider's weight can be, matching the API (training/serializers), so a typo like 5 kg is caught.
export const MIN_WEIGHT_KG = 25;
export const MAX_WEIGHT_KG = 300;

export function displayWeight(kilograms: number, unit: WeightUnit) {
 const value = unit === 'lb' ? kilograms / KILOGRAMS_PER_POUND : kilograms;
 return Math.round(value * 100) / 100;
}

export function weightInKilograms(value: number, unit: WeightUnit) {
 if (unit === 'kg') return value;
 return value * KILOGRAMS_PER_POUND;
}
