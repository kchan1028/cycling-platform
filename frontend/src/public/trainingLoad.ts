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
