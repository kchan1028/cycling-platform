import type {RideFueling} from '../types/types';

// Within this many grams an hour of the plan counts as on plan.
const ON_PLAN_GRAMS_PER_HOUR = 5;

// How the logged intake compares with the planned rate, or null when either is missing.
export function fuelingVersusPlan(fueling: RideFueling): string | null {
 if (fueling.per_hour === null || !fueling.target) return null;
 const difference = fueling.per_hour - fueling.target.per_hour;
 if (Math.abs(difference) <= ON_PLAN_GRAMS_PER_HOUR) return 'On plan';
 return `${Math.abs(difference)} g an hour ${difference < 0 ? 'under' : 'over'} the plan`;
}
