/** Numbers for the aerobic decoupling guide: the worked example and the chart's illustrative ride. */

export const STEADY_W = 200;
export const FIRST_HALF_HR = 130;
export const SECOND_HALF_HR = 137;
export const SMALLER_RISE_HR = 134;
export const WARMUP_MIN = 10;
export const STEADY_MIN = 120;

/** Watts per heartbeat. */
export const wattsPerBeat = (watts: number, bpm: number) => watts / bpm;

/** How far power per beat falls from the first half to the second, as a percentage of the first. */
export const decouplingPercent = (firstW: number, firstHr: number, secondW: number, secondHr: number) => {
 const first = wattsPerBeat(firstW, firstHr);
 return (first - wattsPerBeat(secondW, secondHr)) / first * 100;
};

export const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * An illustrative ride, one point a minute: a 10-minute warm-up, then 120 minutes at a steady 200 W with heart rate
 * rising in a straight line so the first and second hours average 130 and 137 bpm.
 */
export function exampleRide() {
 const startHr = FIRST_HALF_HR - (SECOND_HALF_HR - FIRST_HALF_HR) / 2;
 const riseHr = (SECOND_HALF_HR - FIRST_HALF_HR) * 2;
 const warmup = Array.from({length: WARMUP_MIN}, (_, m) => ({
  minute: m + 0.5, watts: 120 + (STEADY_W - 120) * (m + 0.5) / WARMUP_MIN, hr: 100 + (startHr - 100) * (m + 0.5) / WARMUP_MIN, warmup: true,
 }));
 const steady = Array.from({length: STEADY_MIN}, (_, m) => ({
  minute: WARMUP_MIN + m + 0.5, watts: STEADY_W, hr: startHr + riseHr * (m + 0.5) / STEADY_MIN, warmup: false,
 }));
 return [...warmup, ...steady];
}
