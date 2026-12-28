import type {DayKind, StartingPoint, PlanFocus, PlanPreferences, PlanSession, Provenance} from '../../types/types';
import {STRAVA_ENABLED} from '../../features';

// Display helpers for the weekly plan. Coaching decisions live in the backend
// (training.services.coaching); these only format what it returns.

export function formatMinutes(total: number) {
 const h = Math.floor(total / 60), m = total % 60;
 return h ? `${h}h${m ? ` ${String(m).padStart(2, '0')}m` : ''}` : `${m}m`;
}

const parse = (key: string) => {
 const [y, m, d] = key.split('-').map(Number);
 return new Date(y, m - 1, d);
};

export function shortDate(key: string) {
 return parse(key).toLocaleDateString('en-US', {month: 'short', day: 'numeric'});
}

export function weekRange(start: string, end: string) {
 const a = parse(start), b = parse(end);
 const month = (date: Date) => date.toLocaleDateString('en-US', {month: 'short'});
 return a.getMonth() === b.getMonth() ? `${month(a)} ${a.getDate()}–${b.getDate()}` : `${month(a)} ${a.getDate()} – ${month(b)} ${b.getDate()}`;
}

export function addDays(key: string, days: number) {
 const date = parse(key);
 date.setDate(date.getDate() + days);
 return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export const shiftWeek = (start: string, weeks: number) => addDays(start, 7 * weeks);

export const PROVENANCE: Record<Provenance, {label: string; title: string}> = {
 strava: {label: 'Strava', title: 'As reported by Strava'},
 calculated: {label: 'Calculated', title: `Calculated by SurgeIQ Lab from your ${STRAVA_ENABLED ? 'Strava data' : 'rides'}`},
 coach: {label: 'Coach', title: 'Coach interpretation of the data'},
};

export const REPLACE_OPTIONS: {value: string; label: string}[] = [
 {value: 'recovery', label: 'Recovery spin'}, {value: 'endurance', label: 'Endurance'},
 {value: 'endurance_cadence', label: 'Endurance + cadence drills'}, {value: 'long_controlled', label: 'Group / long ride (controlled)'},
 {value: 'tempo', label: 'Tempo'}, {value: 'sweet_spot', label: 'Sweet spot'}, {value: 'threshold', label: 'Threshold'},
 {value: 'vo2', label: 'VO2max'}, {value: 'anaerobic', label: 'Anaerobic (1 min)'}, {value: 'sprint', label: 'Sprints'},
 {value: 'ftp_test', label: 'FTP test (20 min)'},
];

const DURATION_TYPES = ['recovery', 'endurance', 'endurance_cadence', 'long_controlled'];
const REPS_TYPES = ['endurance_cadence', 'tempo', 'sweet_spot', 'threshold', 'vo2', 'anaerobic', 'sprint'];

// Which edit controls a session offers (mirrors training.services.coaching.persist.adjust).
export function editOptions(session: PlanSession) {
 const type = session.session_type || '';
 const strength = session.workout_type === 'Strength';
 const rest = type === 'rest';
 return {
  duration: DURATION_TYPES.includes(type),
  reps: REPS_TYPES.includes(type),
  intensity: !strength && !rest && type !== 'ftp_test',
  replace: !strength,
  rest: !strength && !rest,
 };
}

export function sessionLine(session: PlanSession) {
 if (session.status === 'rest') return 'Rest';
 return [formatMinutes(session.duration_minutes), session.guidance.summary].filter(Boolean).join(' · ');
}

// Whole weeks from the start of the planned week to the race (null when
// there's no race or it's already past), and what that means for the plan.
// Block boundaries match the backend's season blocks (services/coaching/season.py).
export function weeksToRace(weekStart: string, raceDate: string | null | undefined) {
 if (!raceDate) return null;
 const days = Math.round((parse(raceDate).getTime() - parse(weekStart).getTime()) / 86400000);
 return days < 0 ? null : Math.floor(days / 7);
}

// The block is what the race date implies; the generated week shows the one
// actually applied. With a focus other than "let my data decide", the focus sets the week
// (the backend still puts a needed recovery week or race week first).
export function raceNote(weeks: number | null, focus: PlanFocus = 'auto') {
 if (weeks === null) return '';
 const block = weeks >= 11 ? 'base' : weeks >= 5 ? 'build' : weeks >= 2 ? 'peak' : 'taper';
 const lead = `${weeks} week${weeks === 1 ? '' : 's'} to go: ` + (focus === 'auto'
  ? `your race date puts this week in the ${block} block. A needed recovery or rebuilding week still comes first; the plan shows which it used.`
  : focus === 'easy'
   ? `the ${block} block, but you picked an easy week, so this week is easy.`
   : `the ${block} block, though the focus you picked sets this week unless race week, a needed recovery or rebuilding week, or too little recent riding comes first.`);
 // Full plans usually run 12+ weeks; shorter ones skip the early blocks.
 return weeks < 12 ? `${lead} That's shorter than a full 12-week build, so the early blocks are shortened or skipped.` : lead;
}

// The preferences to send from the plan-inputs form. Riding days chosen
// earlier are standing choices and go back unchanged; the backend takes this
// week's blocked days off them and adds the long-ride day.
export function planPreferences(previous: Partial<PlanPreferences>, form: {
 focus: PlanFocus; hours: string; restDays: number[]; longDay: string; strength: number; ftpTest?: boolean;
 dayHours?: (number | null)[]; dayKinds?: DayKind[];
}): PlanPreferences {
 const hours = form.hours.trim() === '' ? null : Number(form.hours);
 return {focus: form.focus, hours, rest_days: [...form.restDays].sort((a, b) => a - b), ride_days: (previous.ride_days || []).filter(d => Number.isInteger(d) && d >= 0 && d <= 6),
  long_day: form.longDay === '' ? null : Number(form.longDay), strength_per_week: form.strength, ftp_test: Boolean(form.ftpTest),
  ...(form.dayHours ? {day_hours: form.dayHours} : {}), ...(form.dayKinds ? {day_kinds: form.dayKinds} : {})};
}

export const DAY_KINDS: DayKind[] = ['either', 'hard', 'easy'];
export const MIN_DAY_HOURS = 0.5;
export const MAX_DAY_HOURS = 12;

// Each weekday's hours as typed: empty is no limit, otherwise 0.5 to 12 hours. 'invalid' if any isn't.
export function dayHours(texts: string[]): (number | null)[] | 'invalid' {
 const values = texts.map(text => text.trim() === '' ? null : Number(text));
 return values.every(value => value === null || (Number.isFinite(value) && value >= MIN_DAY_HOURS && value <= MAX_DAY_HOURS))
  ? values : 'invalid';
}

// A saved per-weekday setting as seven form values (older or missing saves give the defaults).
export function savedDays<T>(saved: T[] | undefined, fallback: T, valid: (value: T) => boolean): T[] {
 return Array.from({length: 7}, (_, day) => saved && saved.length === 7 && valid(saved[day]) ? saved[day] : fallback);
}

// A 20-minute all-out test: FTP is about 95% of its average power.
export const ftpFromTest = (average: number) => Math.round(average * 0.95);

// The FTP field as the change to send: undefined when it still shows the saved
// FTP, null when cleared (Strava's or the profile's is used again), else whole watts; 'invalid'
// for anything outside 1-2000 W.
export function ftpChange(text: string, saved: number | null | undefined): number | null | undefined | 'invalid' {
 const value = text.trim() === '' ? null : Number(text);
 if (value !== null && !(Number.isInteger(value) && value >= 1 && value <= 2000)) return 'invalid';
 return value === (saved ?? null) ? undefined : value;
}

// The beginner answers, or null while any is missing or out of range (the
// backend's limits: longest 30-600 min, 1-7 rides, usual ride 30-300 min; 30 is the shortest ride the planner plans).
export function startingPoint(form: {longest: string; rides: string; minutes: string}): StartingPoint | null {
 const whole = (text: string, low: number, high: number) => {
  const value = Number(text);
  return text.trim() !== '' && Number.isInteger(value) && value >= low && value <= high ? value : null;
 };
 const longest = whole(form.longest, 30, 600), rides = whole(form.rides, 1, 7), minutes = whole(form.minutes, 30, 300);
 return longest === null || rides === null || minutes === null ? null
  : {longest_minutes: longest, rides_per_week: rides, ride_minutes: minutes};
}

const FTP_SOURCE_NAME = {this_week: 'the FTP entered here', profile: 'your Profile FTP', strava: 'your Strava FTP'} as const;

// 'Your plan uses your Profile FTP: 250 W.' — which FTP the power targets come from.
export function ftpInUseNote(inUse?: {watts: number; source: keyof typeof FTP_SOURCE_NAME} | null): string {
 return inUse ? `Your plan uses ${FTP_SOURCE_NAME[inUse.source]}: ${inUse.watts} W.` : 'No FTP yet: add it in Profile.';
}

// What an empty FTP field falls back to, and that a later Profile FTP replaces the one entered here.
export function ftpFallbackNote(profileFtp?: number | null, stravaFtp?: number | null): string {
 if (profileFtp) return `leave it empty to use your Profile FTP (${profileFtp} W). Changing your Profile FTP later replaces this one.`;
 if (stravaFtp) return `leave it empty to use your Strava FTP (${stravaFtp} W). Confirming an FTP in Profile later replaces this one.`;
 return 'leave it empty to plan without power targets, or set your FTP in Profile.';
}
