// Worked examples for the polarized vs pyramidal guide, built from the site's
// example workouts so the minutes match the workout figures.
import type {CanonicalStructure} from '../types/types';
import {EXAMPLES} from './training-data';
import {sweetSpotSession} from './sweetSpot';

// Three-zone model mapped (approximately) onto %FTP: easy below 75%, hard above 105%.
export const EASY_MAX = 75, HARD_MIN = 105;

export interface Day {day: string; name: string; short: string; structure: CanonicalStructure | null}
// `short` fits a narrow day tile on a phone; `name` is the full session name.
const ex = (key: string, short: string): Pick<Day, 'name' | 'short' | 'structure'> => ({name: EXAMPLES[key].name, short, structure: EXAMPLES[key].structure});
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const week = (items: (Pick<Day, 'name' | 'short' | 'structure'> | null)[]): Day[] =>
 items.map((d, i) => ({day: DAYS[i], name: d ? d.name : 'Rest', short: d ? d.short : 'Rest', structure: d ? d.structure : null}));

// Same shape of week: rest Monday, four easy rides, two harder days.
export const POLARIZED_WEEK = week([null, ex('vo2', '5 × 3'), ex('endurance', 'Easy'), ex('classic', '4 × 5'), ex('recovery', 'Easy'), ex('endurance', 'Easy'), ex('endurance', 'Easy')]);
export const PYRAMIDAL_WEEK = week([null, ex('threshold', '3 × 10'), ex('endurance', 'Easy'), {name: 'Sweet spot 3 × 15', short: '3 × 15', structure: sweetSpotSession(3, 15)}, ex('recovery', 'Easy'), ex('endurance', 'Easy'), ex('endurance', 'Easy')]);

// Minutes of timed %FTP work in each of the three zones (range midpoint, as the load estimate uses).
export function minutesByZone(days: Day[]) {
 const sec = {easy: 0, moderate: 0, hard: 0};
 for (const d of days) {
  for (const item of d.structure?.steps ?? []) {
   const children = item.kind === 'repeat' ? item.steps : [item];
   const count = item.kind === 'repeat' ? item.count : 1;
   for (const s of children) {
    if (s.duration.type !== 'time' || s.target.type !== 'power_ftp') continue;
    const mid = s.target.low === 0 ? s.target.high : (s.target.low + s.target.high) / 2;
    const zone = mid < EASY_MAX ? 'easy' : mid > HARD_MIN ? 'hard' : 'moderate';
    sec[zone] += s.duration.seconds * count;
   }
  }
 }
 return {easy: Math.round(sec.easy / 60), moderate: Math.round(sec.moderate / 60), hard: Math.round(sec.hard / 60)};
}

// Typical shapes, counted by session intent. Illustrative, not prescriptions.
export const MODELS = [
 {key: 'polarized', name: 'Polarized', split: [80, 5, 15]},
 {key: 'pyramidal', name: 'Pyramidal', split: [80, 15, 5]},
 {key: 'threshold', name: 'Threshold', split: [50, 45, 5]},
] as const;

// Total timed minutes in a week.
export const weekMinutes = (days: Day[]) => {
 const m = minutesByZone(days);
 return m.easy + m.moderate + m.hard;
};
