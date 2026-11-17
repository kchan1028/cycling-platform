// Worked examples for the training load guide, all from the app's own load
// estimate and fitness/fatigue model in training-data.ts.
import {EXAMPLES, estimateLoad, exampleTrainingBlock, loadModel} from './training-data';

export const sessionLoad = (key: string) => estimateLoad(EXAMPLES[key].structure)!.load!;
export const SESSION_KEYS = ['recovery', 'endurance', 'vo2', 'threshold'] as const;

// A rider who has been averaging 40 a day steps up to 60 a day and holds it.
export const STEP = {from: 40, to: 60, days: 56};
export function stepResponse() {
 return loadModel(Array.from({length: STEP.days}, () => STEP.to), STEP.from).map((d, i) => ({day: i + 1, ...d}));
}
// Share of the gap between old and new daily load that a line has closed by a given day.
export const gapClosed = (value: number) => (value - STEP.from) / (STEP.to - STEP.from);

// Weekly summary of the 12-week example block drawn by LoadChart.
export function blockWeeks() {
 const days = exampleTrainingBlock();
 return Array.from({length: 12}, (_, w) => {
  const week = days.filter(d => d.week === w + 1);
  const end = week[week.length - 1];
  return {week: w + 1, load: week.reduce((sum, d) => sum + d.load, 0), fitness: end.fitness, fatigue: end.fatigue, form: end.form};
 });
}

// ---- Training load planner ------------------------------------------------
// Turns a plan described in hours into daily load (hours × intensity² × 100,
// the builder's estimate) and runs it through the app's fitness/fatigue model.
export const INTENSITIES = [
 {value: 0.6, label: 'Mostly easy riding'},
 {value: 0.7, label: 'Endurance with some tempo'},
 {value: 0.75, label: 'Endurance plus one or two interval sessions'},
 {value: 0.8, label: 'Several hard sessions a week'},
];
// Which weekdays (0 = Monday) carry the rides, spread through the week.
export const RIDE_DAYS: Record<number, number[]> = {
 2: [2, 5], 3: [1, 3, 5], 4: [1, 3, 5, 6], 5: [1, 2, 3, 5, 6], 6: [1, 2, 3, 4, 5, 6], 7: [0, 1, 2, 3, 4, 5, 6],
};
export const EASY_WEEK_SCALE = 0.6;

export interface PlanInput {
 weeks: number; hours: number; intensity: number; rideDays: number;
 growthPct: number;   // added to the first week's hours each build week, as % of it
 easyEvery: number;   // 0 = no easy weeks; 3 or 4 = every third or fourth week is easy
 recentHours: number; // what the rider has averaged lately, at the same intensity
}

export const loadPerHourAt = (intensity: number) => intensity ** 2 * 100;

// Hours for each week. Build weeks step up linearly; each easy week drops to 60%
// of the block's level and the next block starts one step higher, as in the guide's example.
export function weeklyHours(p: PlanInput): number[] {
 const g = p.growthPct / 100;
 return Array.from({length: p.weeks}, (_, w) => {
  if (!p.easyEvery) return p.hours * (1 + g * w);
  const block = Math.floor(w / p.easyEvery), inBlock = w % p.easyEvery;
  const level = p.hours * (1 + g * (block + Math.min(inBlock, p.easyEvery - 2)));
  return inBlock === p.easyEvery - 1 ? level * EASY_WEEK_SCALE : level;
 });
}

export function planDays(p: PlanInput) {
 const days = RIDE_DAYS[p.rideDays];
 const perHour = loadPerHourAt(p.intensity);
 const daily = weeklyHours(p).flatMap(h => Array.from({length: 7}, (_, d) => days.includes(d) ? Math.round(h / p.rideDays * perHour) : 0));
 const start = p.recentHours * perHour / 7;
 return loadModel(daily, start).map((point, i) => ({week: Math.floor(i / 7) + 1, day: i % 7, ...point}));
}

export function planSummary(p: PlanInput) {
 const days = planDays(p);
 const ends = Array.from({length: p.weeks}, (_, w) => days[w * 7 + 6]);
 const lowest = ends.reduce((lo, d) => (d.form < lo.form ? d : lo), ends[0]);
 const startFitness = p.recentHours * loadPerHourAt(p.intensity) / 7;
 return {days, startFitness, endFitness: ends[ends.length - 1].fitness, lowestForm: lowest.form, lowestWeek: lowest.week, endForm: ends[ends.length - 1].form, hours: weeklyHours(p)};
}

// ---- Season example (periodization guide) ---------------------------------
// A 16-week season for a rider on about 8 hours a week, five rides a week:
// 8 weeks base, 6 weeks build, 2 weeks taper. Illustrative, not a plan.
export const SEASON = {
 hours: 8, rideDays: 5, recentHours: 6,
 phases: [
  {label: 'Base', from: 1, to: 8, intensity: 0.68},
  {label: 'Build', from: 9, to: 14, intensity: 0.75},
  {label: 'Taper', from: 15, to: 16, intensity: 0.75},
 ],
 taperCuts: [0.4, 0.6], // volume cut in the last two weeks (Bosquet et al. 2007: 41–60%)
};

// Hours per week: base grows 5% a build week with every 4th week easy; build holds
// the base's top level (easy every 4th week); the taper cuts that level by 40% then 60%.
export function seasonWeeks() {
 const base = weeklyHours({weeks: 8, hours: SEASON.hours, intensity: 0.68, rideDays: SEASON.rideDays, growthPct: 5, easyEvery: 4, recentHours: SEASON.recentHours});
 const top = Math.max(...base);
 const build = Array.from({length: 6}, (_, w) => (w % 4 === 3 ? top * EASY_WEEK_SCALE : top));
 const taper = SEASON.taperCuts.map(c => top * (1 - c));
 const hours = [...base, ...build, ...taper];
 return hours.map((h, i) => {
  const phase = SEASON.phases.find(p => i + 1 >= p.from && i + 1 <= p.to)!;
  return {week: i + 1, hours: h, phase: phase.label, intensity: phase.intensity};
 });
}

export function seasonDays() {
 const days = RIDE_DAYS[SEASON.rideDays];
 const daily = seasonWeeks().flatMap(w => Array.from({length: 7}, (_, d) =>
  days.includes(d) ? Math.round(w.hours / SEASON.rideDays * loadPerHourAt(w.intensity)) : 0));
 const start = SEASON.recentHours * loadPerHourAt(0.68) / 7;
 return loadModel(daily, start).map((point, i) => ({week: Math.floor(i / 7) + 1, day: i % 7, ...point}));
}
