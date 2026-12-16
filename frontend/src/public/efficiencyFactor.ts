/** Numbers for the Efficiency Factor guide: worked examples and an illustrative eight-week benchmark ride. */

/** Efficiency Factor: normalized power divided by average heart rate, in watts per beat. */
export const efficiencyFactor = (normalizedPower: number, avgHr: number) => normalizedPower / avgHr;

export const round2 = (n: number) => Math.round(n * 100) / 100;
export const ef2 = (normalizedPower: number, avgHr: number) => efficiencyFactor(normalizedPower, avgHr).toFixed(2);

/** The worked example: an easy steady ride, then the same power at a lower heart rate, then more power at the same heart rate. */
export const BASE = {watts: 180, hr: 135};
export const LOWER_HR = 130;
export const MORE_WATTS = 190;

/** Harder rides give a higher EF because heart rate doesn't rise in step with power. */
export const EASY = {watts: 150, hr: 120};
export const TEMPO = {watts: 220, hr: 150};
/** Rides of each kind mixed into one month's average. */
export const RIDES_EACH = 4;

/** The month's average EF: tempo rides alone, then with the same number of easy rides added. */
export function mixedAverages() {
 const tempo = round2(efficiencyFactor(TEMPO.watts, TEMPO.hr));
 const easy = round2(efficiencyFactor(EASY.watts, EASY.hr));
 return {tempo, easy, mixed: round2((RIDES_EACH * tempo + RIDES_EACH * easy) / (2 * RIDES_EACH))};
}

/** The benchmark ride: the same 180 W each week; week 5 was a hot day. */
export const BENCHMARK_W = 180;
export const HOT_WEEK = 5;
export const BENCHMARK_HR = [135, 134, 134, 132, 138, 131, 130, 129];
export const benchmark = () => BENCHMARK_HR.map((hr, i) => ({week: i + 1, hr, ef: round2(efficiencyFactor(BENCHMARK_W, hr))}));
