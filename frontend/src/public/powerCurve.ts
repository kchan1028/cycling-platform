/** Numbers for the power curve guide: an illustrative rider's best efforts in two 90-day periods. */

/** The critical power and W′ behind the last 90 days' 3 to 20-minute bests, so the curve has a realistic shape. */
export const CP_W = 245;
export const W_PRIME_J = 18000;

/** Best average power the critical power model gives for an all-out effort of this many seconds. */
export const cpModelWatts = (seconds: number) => CP_W + W_PRIME_J / seconds;

export interface CurvePoint {
 seconds: number;
 label: string;
 last: number;
 previous: number;
}

/** Best average power in watts for each duration: the last 90 days and the 90 before. */
export const CURVE: CurvePoint[] = [
 {seconds: 5, label: '5 seconds', last: 1000, previous: 990},
 {seconds: 15, label: '15 seconds', last: 800, previous: 790},
 {seconds: 30, label: '30 seconds', last: 600, previous: 590},
 {seconds: 60, label: '1 minute', last: 400, previous: 450},
 {seconds: 180, label: '3 minutes', last: cpModelWatts(180), previous: 330},
 {seconds: 300, label: '5 minutes', last: cpModelWatts(300), previous: 290},
 {seconds: 600, label: '10 minutes', last: cpModelWatts(600), previous: 262},
 {seconds: 1200, label: '20 minutes', last: cpModelWatts(1200), previous: 248},
 {seconds: 3600, label: '1 hour', last: 235, previous: 228},
 {seconds: 7200, label: '2 hours', last: 210, previous: 215},
];

/** The durations the guide's tables show. */
export const TABLE_SECONDS = [5, 30, 60, 300, 1200, 3600, 7200];
export const COMPARE_SECONDS = [5, 60, 300, 1200, 7200];

export const point = (seconds: number) => CURVE.find(p => p.seconds === seconds)!;
export const change = (seconds: number) => point(seconds).last - point(seconds).previous;

export const wattsPerKg = (watts: number, kg: number) => Math.round(watts / kg * 10) / 10;
