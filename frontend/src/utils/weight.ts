import type {WeightUnit} from '../types/types';

const KILOGRAMS_PER_POUND = 0.45359237;

export function displayWeight(kilograms: number, unit: WeightUnit) {
 if (unit === 'kg') return kilograms;
 return Math.round(kilograms / KILOGRAMS_PER_POUND * 100) / 100;
}

export function weightInKilograms(value: number, unit: WeightUnit) {
 if (unit === 'kg') return value;
 return value * KILOGRAMS_PER_POUND;
}
