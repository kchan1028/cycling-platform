// Worked numbers for the warm-up guide, from the example race warm-up in
// training-data.ts and the critical power guide's rider (CP 250 W, W′ 20 kJ).
import type {CanonicalStep} from '../types/types';
import {CP, W_PRIME} from './criticalPower';
import {EXAMPLES} from './training-data';

export const FTP = 250;
export const RACE_WARMUP = EXAMPLES.raceWarmup;

const seconds = (step: CanonicalStep) => (step.duration.type === 'time' ? step.duration.seconds : 0);
const range = (step: CanonicalStep) => (step.target.type === 'power_ftp' ? {low: step.target.low, high: step.target.high} : {low: 0, high: 0});

const flatSteps = () => RACE_WARMUP.structure.steps.flatMap(s => (s.kind === 'repeat' ? Array.from({length: s.count}, () => s.steps).flat() : [s]));
export const warmupMinutes = () => flatSteps().reduce((sum, s) => sum + seconds(s), 0) / 60;
// Time with a target that starts above FTP.
export const secondsAboveThreshold = () => flatSteps().filter(s => range(s).low > 100).reduce((sum, s) => sum + seconds(s), 0);

// W′ spent by holding a power for a time, and its share of the rider's W′.
export const wPrimeCost = (power: number, durationS: number) => Math.max(0, power - CP) * durationS;
export const wPrimeShare = (joules: number) => joules / W_PRIME;
