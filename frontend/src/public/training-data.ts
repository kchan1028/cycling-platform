import type {CanonicalStep, CanonicalStructure, CanonicalTarget} from '../types/types';

// Power zones exactly as the app computes them (backend performance view):
// six levels as a % of FTP, based on Allen & Coggan's power levels. The app
// stops at 150% and does not show a separate neuromuscular level.
export const POWER_ZONES = [
 {zone: 'Z1', name: 'Recovery', low: 0, high: 55, color: '#758092',
  use: 'Very easy spinning: recovery rides, and the easy half of interval sessions.'},
 {zone: 'Z2', name: 'Endurance', low: 55, high: 75, color: '#8ecbff',
  use: 'Long steady riding; the bulk of most endurance training time.'},
 {zone: 'Z3', name: 'Tempo', low: 75, high: 90, color: '#9cff78',
  use: 'Sustained, moderately hard efforts; the upper part is often called "sweet spot".'},
 {zone: 'Z4', name: 'Threshold', low: 90, high: 105, color: '#ffb84d',
  use: 'Efforts around FTP, typically in blocks of about 8–20 minutes.'},
 {zone: 'Z5', name: 'VO2max', low: 105, high: 120, color: '#ff7070',
  use: 'Hard intervals of roughly 3–8 minutes with similar recovery.'},
 {zone: 'Z6', name: 'Anaerobic', low: 120, high: 150, color: '#d170ff',
  use: 'Short, very hard efforts of seconds to about two minutes.'},
] as const;

const step = (kind: CanonicalStep['kind'], seconds: number, target: CanonicalTarget, label = '', extra: Partial<CanonicalStep> = {}): CanonicalStep =>
 ({kind, label, instruction: '', duration: {type: 'time', seconds}, target, cadence: null, ramp: false, ...extra});
const ftp = (low: number, high: number): CanonicalTarget => ({type: 'power_ftp', low, high});
const min = (m: number) => m * 60;

export interface ExampleWorkout {key: string; name: string; type: string; summary: string; structure: CanonicalStructure}

// Real, exportable examples in the app's canonical workout format.
export const EXAMPLES: Record<string, ExampleWorkout> = {
 endurance: {key: 'endurance', name: 'Endurance 90', type: 'Endurance', summary: '90 minutes steady at 60–70% FTP',
  structure: {version: 1, steps: [
   step('warmup', min(10), ftp(50, 60), 'Warmup'),
   step('work', min(70), ftp(60, 70), 'Steady endurance', {instruction: 'Conversational effort; smooth, consistent pressure.'}),
   step('cooldown', min(10), ftp(0, 55), 'Cooldown'),
  ]}},
 recovery: {key: 'recovery', name: 'Recovery spin 45', type: 'Recovery', summary: '45 minutes below 55% FTP',
  structure: {version: 1, steps: [
   step('recovery', min(45), ftp(0, 55), 'Easy spin', {cadence: {low: 85, high: 95}, instruction: 'Keep it genuinely easy.'}),
  ]}},
 threshold: {key: 'threshold', name: 'Threshold 3 × 10', type: 'Threshold', summary: '3 × 10 min at 95–100% FTP with 5 min recovery',
  structure: {version: 1, steps: [
   step('warmup', min(15), ftp(50, 70), 'Warmup'),
   {kind: 'repeat', count: 3, steps: [
    step('work', min(10), ftp(95, 100), 'Threshold', {instruction: 'Even pacing from the first minute.'}),
    step('recovery', min(5), ftp(45, 55), 'Recover'),
   ]},
   step('cooldown', min(10), ftp(0, 60), 'Cooldown'),
  ]}},
 vo2: {key: 'vo2', name: 'VO2max 5 × 3', type: 'VO2', summary: '5 × 3 min at 110–120% FTP with 3 min recovery',
  structure: {version: 1, steps: [
   step('warmup', min(15), ftp(50, 70), 'Warmup'),
   {kind: 'repeat', count: 5, steps: [
    step('work', min(3), ftp(110, 120), 'VO2max'),
    step('recovery', min(3), ftp(40, 55), 'Recover'),
   ]},
   step('cooldown', min(10), ftp(0, 60), 'Cooldown'),
  ]}},
 classic: {key: 'classic', name: 'VO2max 4 × 5', type: 'VO2', summary: '4 × 5 min at 105–110% FTP with 3 min recovery',
  structure: {version: 1, steps: [
   step('warmup', min(10), ftp(50, 65), 'Warmup'),
   {kind: 'repeat', count: 4, steps: [
    step('work', min(5), ftp(105, 110), 'Work'),
    step('recovery', min(3), ftp(50, 60), 'Recover'),
   ]},
   step('cooldown', min(10), ftp(0, 60), 'Cooldown'),
  ]}},
 sprints: {key: 'sprints', name: '30/30s', type: 'Anaerobic', summary: '10 × 30 s hard / 30 s easy',
  structure: {version: 1, steps: [
   step('warmup', min(15), ftp(50, 70), 'Warmup'),
   {kind: 'repeat', count: 10, steps: [
    step('work', 30, ftp(120, 140), 'Hard', {cadence: {low: 95, high: 110}}),
    step('recovery', 30, ftp(40, 55), 'Easy'),
   ]},
   step('recovery', min(5), ftp(0, 55), 'Easy spin'),
   step('cooldown', min(10), ftp(0, 60), 'Cooldown'),
  ]}},
 critSurges: {key: 'critSurges', name: 'Crit surges 2 × 10', type: 'Anaerobic', summary: '2 sets of 10 × 20 s at 130–150% FTP, floating at 80–90% FTP between',
  structure: {version: 1, steps: [
   step('warmup', min(15), ftp(50, 70), 'Warmup'),
   {kind: 'repeat', count: 10, steps: [
    step('work', 20, ftp(130, 150), 'Corner exit', {cadence: {low: 100, high: 115}, instruction: 'Jump hard, as if sprinting out of a corner.'}),
    step('work', 40, ftp(80, 90), 'Float', {instruction: 'Settle back to a crit cruising effort; don\'t freewheel.'}),
   ]},
   step('recovery', min(8), ftp(40, 55), 'Recover'),
   {kind: 'repeat', count: 10, steps: [
    step('work', 20, ftp(130, 150), 'Corner exit', {cadence: {low: 100, high: 115}}),
    step('work', 40, ftp(80, 90), 'Float'),
   ]},
   step('cooldown', min(10), ftp(0, 60), 'Cooldown'),
  ]}},
 openWarmup: {key: 'openWarmup', name: 'Lap-controlled warmup', type: 'Tempo', summary: 'Open warmup, then 2 × 15 min tempo',
  structure: {version: 1, steps: [
   {...step('warmup', 0, ftp(50, 65), 'Warmup until ready'), duration: {type: 'open'}, instruction: 'Press lap when warmed up.'},
   {kind: 'repeat', count: 2, steps: [
    step('work', min(15), ftp(76, 88), 'Tempo'),
    step('recovery', min(5), ftp(45, 55), 'Recover'),
   ]},
   step('cooldown', min(10), ftp(0, 60), 'Cooldown'),
  ]}},
 raceWarmup: {key: 'raceWarmup', name: 'Race warm-up 21', type: 'Warmup', summary: 'Build to threshold, two 15 s openers, 5 min easy',
  structure: {version: 1, steps: [
   step('warmup', min(8), ftp(50, 65), 'Build'),
   step('warmup', min(4), ftp(75, 85), 'Tempo'),
   step('warmup', min(2), ftp(95, 100), 'Threshold'),
   {kind: 'repeat', count: 2, steps: [
    step('work', 15, ftp(120, 150), 'Opener', {instruction: 'Short and sharp; not a full sprint.'}),
    step('recovery', 45, ftp(50, 60), 'Easy'),
   ]},
   step('recovery', min(5), ftp(50, 60), 'Settle', {instruction: 'Easy until the start.'}),
  ]}},
};

// Training-load estimate used by the public builder, matching the approach
// the app uses for plans: hours × intensity² × 100, with intensity taken from
// each step's %FTP target (range midpoint; "below X" counted at X).
export function estimateLoad(structure: CanonicalStructure) {
 let seconds = 0, weighted = 0, load = 0, timedPower = 0;
 const byZone = new Map<string, number>();
 for (const item of structure.steps) {
  const children = item.kind === 'repeat' ? item.steps : [item];
  const count = item.kind === 'repeat' ? item.count : 1;
  for (const child of children) {
   if (child.duration.type !== 'time') return null;
   const s = child.duration.seconds * count;
   seconds += s;
   const t = child.target;
   if (t.type === 'power_ftp') {
    const pct = t.low === 0 ? t.high : (t.low + t.high) / 2;
    weighted += pct / 100 * s;
    timedPower += s;
    load += (s / 3600) * (pct / 100) ** 2 * 100;
    const zone = POWER_ZONES.find(z => pct < z.high) || POWER_ZONES[POWER_ZONES.length - 1];
    byZone.set(zone.zone, (byZone.get(zone.zone) || 0) + s);
   }
  }
 }
 return {
  seconds,
  intensity: timedPower ? weighted / timedPower : null,
  load: timedPower === seconds && seconds > 0 ? Math.round(load) : null,
  byZone,
 };
}

// Fitness, fatigue and form exactly as the app computes them (backend
// compute_pmc_for_athlete): 42- and 7-day exponentially weighted averages of
// daily training load; form is fitness minus fatigue.
export function loadModel(daily: number[], start = 0) {
 let fitness = start, fatigue = start;
 return daily.map(load => {
  fitness += (load - fitness) / 42;
  fatigue += (load - fatigue) / 7;
  return {load, fitness, fatigue, form: fitness - fatigue};
 });
}

const sessionLoad = (key: string) => estimateLoad(EXAMPLES[key].structure)!.load!;
// Monday to Sunday; null is a rest day.
const BASE_WEEK = [null, 'endurance', 'recovery', 'endurance', null, 'endurance', 'recovery'];
const BUILD_WEEK = [null, 'classic', 'endurance', 'threshold', 'recovery', 'endurance', 'endurance'];
const EASY_WEEK = [null, 'endurance', null, 'recovery', null, 'endurance', 'recovery'];
// Three 4-week blocks: sessions grow ~10% a week for three weeks, then an easy week.
const BLOCK = [1, 1.1, 1.2, 0, 1.1, 1.2, 1.3, 0, 1.2, 1.3, 1.4, 0];

export interface ExampleDay {week: number; day: number; load: number; fitness: number; fatigue: number; form: number}

// An example 12-week build for a rider coming off steady base training, run
// through the app's load model. Illustrative only — not a real athlete's data.
export function exampleTrainingBlock(): ExampleDay[] {
 const week = (days: (string | null)[], scale = 1) => days.map(key => key ? Math.round(sessionLoad(key) * scale) : 0);
 const base = week(BASE_WEEK);
 const baseAverage = base.reduce((a, b) => a + b, 0) / 7;
 const block = BLOCK.flatMap(scale => scale ? week(BUILD_WEEK, scale) : week(EASY_WEEK));
 // Four base weeks settle the averages before the block starts; only the block is returned.
 return loadModel([...base, ...base, ...base, ...base, ...block], baseAverage).slice(28)
  .map((point, i) => ({week: Math.floor(i / 7) + 1, day: i % 7, ...point}));
}
