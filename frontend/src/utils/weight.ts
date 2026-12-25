import type {WeightUnit} from '../types/types';

const KILOGRAMS_PER_POUND = 0.45359237;

const inUnit = (kilograms: number, unit: WeightUnit) => unit === 'lb' ? kilograms / KILOGRAMS_PER_POUND : kilograms;

export function displayWeight(kilograms: number, unit: WeightUnit) {
 return Math.round(inUnit(kilograms, unit) * 100) / 100;
}

// The 0.1 steps a scale shows: a weight saved to 0.01 kg comes back as the number the rider typed, in either unit.
export function scaleWeight(kilograms: number, unit: WeightUnit) {
 return Math.round(inUnit(kilograms, unit) * 10) / 10;
}

export function weightInKilograms(value: number, unit: WeightUnit) {
 if (unit === 'kg') return value;
 return value * KILOGRAMS_PER_POUND;
}
