// Worked numbers for the durability guide: how long a ride takes to reach each
// level of work, and how much of a fresh best is kept after it.

// The levels and average powers the guide's table uses; the levels match the app's.
export const WORK_LEVELS_KJ = [1000, 2000, 3000];
export const AVERAGE_POWERS = [150, 180, 220];

export const RIDER_KG = 75;
export const FRESH_20_MIN = 250;
export const AFTER_2000_KJ_20_MIN = 232;

// Minutes of riding at an average power (coasting included) to do this much work.
export const minutesToReach = (kilojoules: number, averageWatts: number) => (kilojoules * 1000) / averageWatts / 60;

export const formatDuration = (minutes: number) => {
 const total = Math.round(minutes);
 return `${Math.floor(total / 60)} h ${total % 60} min`;
};

export const kjPerKg = (kilojoules: number, kg: number) => kilojoules / kg;

// Share of the fresh best kept after the work, as a whole percentage.
export const retainedPercent = (after: number, fresh: number) => Math.round((100 * after) / fresh);
