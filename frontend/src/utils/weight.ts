import type {WeightUnit} from '../types/types';

const KILOGRAMS_PER_POUND = 0.45359237;

export function displayWeight(kilograms: number, unit: WeightUnit) {
 const value = unit === 'lb' ? kilograms / KILOGRAMS_PER_POUND : kilograms;
 return Math.round(value * 100) / 100;
}

export function weightInKilograms(value: number, unit: WeightUnit) {
 if (unit === 'kg') return value;
 return value * KILOGRAMS_PER_POUND;
}
