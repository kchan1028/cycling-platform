// Worked examples for the over-under intervals guide, in the app's canonical
// workout format and scored with the same load estimate as the workout builder.
import type {CanonicalStep, CanonicalStructure, CanonicalTarget} from '../types/types';
import {estimateLoad} from './training-data';

/** The common targets (% of FTP), and the wider version some coaches use. */
export const UNDER = 95;
export const OVER = 105;
export const WIDE_UNDER = 90;
export const WIDE_OVER = 110;

/** The worked example's FTP and the FTPs in the target table. */
export const EXAMPLE_FTP = 240;
export const TABLE_FTPS = [200, 240, 280];
export const watts = (pct: number, ftp = EXAMPLE_FTP) => Math.round(ftp * pct / 100);

/** The classic session: 3 blocks of 12 minutes, each three rounds of 2 min under / 2 min over, with 5 minutes easy between. */
export const BLOCKS = 3;
export const ROUNDS = 3;
export const STEP_MINUTES = 2;
export const RECOVERY_MINUTES = 5;
export const BLOCK_MINUTES = ROUNDS * 2 * STEP_MINUTES;

const step = (kind: CanonicalStep['kind'], minutes: number, target: CanonicalTarget, label: string, instruction = ''): CanonicalStep =>
 ({kind, label, instruction, duration: {type: 'time', seconds: minutes * 60}, target, cadence: null, ramp: false});
const ftp = (low: number, high: number): CanonicalTarget => ({type: 'power_ftp', low, high});

const rounds = (under: number, over: number): CanonicalStep[] => Array.from({length: ROUNDS}, () => [
 step('work', STEP_MINUTES, ftp(under, under), 'Under', 'Just below FTP: settle, but don’t stop.'),
 step('work', STEP_MINUTES, ftp(over, over), 'Over', 'Just above FTP: lift the pace smoothly.'),
]).flat();

/** The whole session as the workout builder would build it: warmup, one repeat block, cooldown. */
export function overUnderSession(under = UNDER, over = OVER): CanonicalStructure {
 return {version: 1, steps: [
  step('warmup', 15, ftp(50, 70), 'Warmup'),
  {kind: 'repeat', count: BLOCKS, steps: [...rounds(under, over), step('recovery', RECOVERY_MINUTES, ftp(45, 55), 'Recover')]},
  step('cooldown', 10, ftp(0, 60), 'Cooldown'),
 ]};
}

export const sessionMinutes = () => estimateLoad(overUnderSession())!.seconds / 60;

/** Estimated load of the hard blocks alone: over-unders against the same time steady at FTP. */
export function blockLoads() {
 const overUnder = estimateLoad({version: 1, steps: [{kind: 'repeat', count: BLOCKS, steps: rounds(UNDER, OVER)}]})!.load;
 const steady = estimateLoad({version: 1, steps: [{kind: 'repeat', count: BLOCKS, steps: [step('work', BLOCK_MINUTES, ftp(100, 100), 'Steady')]}]})!.load;
 return {overUnder, steady};
}

/** Normalized power of an evenly split under/over block as a share of FTP (fourth-power mean, as normalized power uses). */
export const normalizedShare = (under = UNDER, over = OVER) => (((under / 100) ** 4 + (over / 100) ** 4) / 2) ** 0.25;
/** How much higher than FTP, in percent, to one decimal. */
export const normalizedExtraPct = () => Math.round((normalizedShare() - 1) * 1000) / 10;
