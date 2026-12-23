// Numbers for the time-off guide: the site's own fitness/fatigue model run through a break and a return,
// beside the VO2max losses measured by Coyle et al. (1984).
import {loadModel} from './training-data';

/** Steady daily load before the break, which is also the starting fitness number. */
export const STEADY_LOAD = 50;
export const CHART_WEEKS = 8;

const daysAt = (load: number, weeks: number): number[] => Array.from({length: weeks * 7}, () => load);

/** The model after each day of a break, from a steady STEADY_LOAD. */
export const breakDays = (weeks: number) => loadModel(daysAt(0, weeks), STEADY_LOAD);

/** Fitness, form and the share of fitness left after whole weeks off. */
export function afterBreak(weeks: number) {
 const days = breakDays(weeks);
 const {fitness, form} = days[days.length - 1];
 return {fitness, form, sharePct: fitness / STEADY_LOAD * 100};
}

/** VO2max as a % of its trained value by weeks off (Coyle et al., 1984: down 7% at 21 days, 16% at 56). */
export const VO2MAX_MEASURED = [{weeks: 0, pct: 100}, {weeks: 3, pct: 93}, {weeks: 8, pct: 84}];

/** Weekly load on return as a % of the usual week, by weeks off. A cautious convention, not from a study. */
export const RETURN_PLANS: {weeksOff: number; shares: number[]}[] = [
 {weeksOff: 2, shares: [50, 75, 100, 100, 100]},
 {weeksOff: 4, shares: [40, 55, 70, 85, 100]},
];

/** Fitness at the end of each week back, holding the usual load once the plan's shares run out. */
export function returnFitness(weeksOff: number, weeksBack: number) {
 const {shares} = RETURN_PLANS.find(p => p.weeksOff === weeksOff)!;
 const back = Array.from({length: weeksBack}, (_, i) => daysAt(STEADY_LOAD * (shares[i] ?? 100) / 100, 1)).flat();
 const days = loadModel([...daysAt(0, weeksOff), ...back], STEADY_LOAD);
 return Array.from({length: weeksBack}, (_, i) => days[(weeksOff + i + 1) * 7 - 1].fitness);
}

/** Heart rate in moderate riding ran 11% higher after 2–4 weeks off (Coyle, Hemmert & Coggan, 1986). */
export const HEART_RATE = {usual: 130, risePct: 11};
export const heartRateAfterBreak = () => Math.round(HEART_RATE.usual * (1 + HEART_RATE.risePct / 100));
